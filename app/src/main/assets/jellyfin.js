const JF_STORAGE_KEY = 'vlc_carbon_jellyfin_session';
const JF_DEVICE_ID = 'vlc-carbon-android';

const JellyfinAPI = {
  session: null,

  loadSession() {
    try {
      const raw = localStorage.getItem(JF_STORAGE_KEY);
      if (raw) this.session = JSON.parse(raw);
    } catch (_) {
      this.session = null;
    }
    return this.session;
  },

  saveSession(session) {
    this.session = session;
    localStorage.setItem(JF_STORAGE_KEY, JSON.stringify(session));
  },

  clearSession() {
    this.session = null;
    localStorage.removeItem(JF_STORAGE_KEY);
  },

  isConnected() {
    return Boolean(this.session && this.session.serverUrl && this.session.accessToken && this.session.userId);
  },

  normalizeUrl(url) {
    let u = url.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(u)) u = `http://${u}`;
    return u;
  },

  authHeader(token = null) {
    let h = `MediaBrowser Client="VLC Carbon", Device="Android", DeviceId="${JF_DEVICE_ID}", Version="1.0.0"`;
    if (token) h += `, Token="${token}"`;
    return h;
  },

  nativeFetch(url, method = 'GET', token = null, bodyObj = null) {
    const raw = window.AndroidVLC.httpRequest(
      url,
      method,
      this.authHeader(token),
      bodyObj ? JSON.stringify(bodyObj) : ''
    );
    const res = JSON.parse(raw);
    if (res.error) throw new Error(res.error);
    if (res.status === 204) return null;
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Jellyfin returned HTTP ${res.status}. Check URL and credentials.`);
    }
    return res.body ? JSON.parse(res.body) : null;
  },

  async login(serverUrl, username, password) {
    const base = this.normalizeUrl(serverUrl);
    const data = this.nativeFetch(
      `${base}/Users/AuthenticateByName`,
      'POST',
      null,
      { Username: username, Pw: password }
    );
    const session = {
      serverUrl: base,
      accessToken: data.AccessToken,
      userId: data.User.Id,
      username: data.User.Name,
    };
    this.saveSession(session);
    return session;
  },

  async request(path, method = 'GET', bodyObj = null) {
    if (!this.isConnected()) throw new Error('Not signed in to Jellyfin.');
    const { serverUrl, accessToken } = this.session;
    return this.nativeFetch(`${serverUrl}${path}`, method, accessToken, bodyObj);
  },

  imageUrl(itemId, type = 'Primary', maxWidth = 420, tag = null) {
    if (!this.isConnected() || !itemId) return '';
    const { serverUrl, accessToken } = this.session;
    let url = `${serverUrl}/Items/${itemId}/Images/${type}?maxWidth=${maxWidth}&quality=88&api_key=${encodeURIComponent(accessToken)}`;
    if (tag) url += `&tag=${encodeURIComponent(tag)}`;
    return url;
  },

  backdropUrl(item, maxWidth = 1200) {
    if (!item) return '';
    if (item.BackdropImageTags && item.BackdropImageTags.length > 0) {
      return this.imageUrl(item.Id, 'Backdrop', maxWidth, item.BackdropImageTags[0]);
    }
    if (item.ParentBackdropItemId && item.ParentBackdropImageTags && item.ParentBackdropImageTags.length > 0) {
      return this.imageUrl(item.ParentBackdropItemId, 'Backdrop', maxWidth, item.ParentBackdropImageTags[0]);
    }
    return this.imageUrl(item.SeriesId || item.Id, 'Primary', maxWidth);
  },

  cardImageUrl(item, landscape = false) {
    if (!item) return '';
    if (landscape) {
      if (item.ImageTags && item.ImageTags.Thumb) return this.imageUrl(item.Id, 'Thumb', 480, item.ImageTags.Thumb);
      if (item.BackdropImageTags && item.BackdropImageTags.length > 0) return this.imageUrl(item.Id, 'Backdrop', 480, item.BackdropImageTags[0]);
      if (item.ParentBackdropItemId && item.ParentBackdropImageTags && item.ParentBackdropImageTags.length > 0) {
        return this.imageUrl(item.ParentBackdropItemId, 'Backdrop', 480, item.ParentBackdropImageTags[0]);
      }
    }
    if (item.ImageTags && item.ImageTags.Primary) return this.imageUrl(item.Id, 'Primary', 320, item.ImageTags.Primary);
    return this.imageUrl(item.SeriesId || item.Id, 'Primary', 320);
  },

streamUrl(itemId) {
    const { serverUrl, accessToken } = this.session;
    return `${serverUrl}/Videos/${itemId}/stream?Static=true&api_key=${encodeURIComponent(accessToken)}`;
  },

  downloadUrl(itemId) {
    const { serverUrl } = this.session;
    return `${serverUrl}/Items/${itemId}/Download`;
  },

  async getHomeData() {
    const uid = this.session.userId;
    const fields = 'Overview,ParentId,SeriesId,SeasonId,Genres,CommunityRating,OfficialRating,RunTimeTicks,Path,MediaSources';
    const resumeRes = await this.request(`/Users/${uid}/Items/Resume?Limit=16&Recursive=true&Fields=${fields}&MediaTypes=Video`);
    const nextUpRes = await this.request(`/Shows/NextUp?UserId=${uid}&Limit=16&Fields=${fields}`);
    const latestMovies = await this.request(`/Users/${uid}/Items/Latest?IncludeItemTypes=Movie&Limit=16&Fields=${fields}`);
    const latestShows = await this.request(`/Users/${uid}/Items/Latest?IncludeItemTypes=Series&Limit=16&Fields=${fields}`);
    return {
      resume: (resumeRes && resumeRes.Items) || [],
      nextUp: (nextUpRes && nextUpRes.Items) || [],
      movies: Array.isArray(latestMovies) ? latestMovies : [],
      shows: Array.isArray(latestShows) ? latestShows : [],
    };
  },

 async getItemDetails(itemId) {
    const uid = this.session.userId;
    return this.request(`/Users/${uid}/Items/${itemId}`);
  },

  async search(query) {
    const uid = this.session.userId;
    const fields = 'Overview,ParentId,SeriesId,SeasonId,Genres,CommunityRating,OfficialRating,RunTimeTicks,Path,MediaSources';
    const res = await this.request(
      `/Users/${uid}/Items?SearchTerm=${encodeURIComponent(query)}&IncludeItemTypes=Movie,Series&Recursive=true&Limit=40&Fields=${fields}`
    );
    return (res && res.Items) || [];
  },

  async getSeasons(seriesId) {
    const uid = this.session.userId;
    const res = await this.request(`/Shows/${seriesId}/Seasons?UserId=${uid}&Fields=Overview`);
    return (res && res.Items) || [];
  },

  async getEpisodes(seriesId, seasonId) {
    const uid = this.session.userId;
    const fields = 'Overview,ParentId,SeriesId,SeasonId,Genres,CommunityRating,OfficialRating,RunTimeTicks,Path,MediaSources';
    const res = await this.request(`/Shows/${seriesId}/Episodes?SeasonId=${seasonId}&UserId=${uid}&Fields=${fields}`);
    return (res && res.Items) || [];
  },

  reportPlaybackStart(itemId, positionMs) {
    if (!this.isConnected() || !itemId) return;
    try {
      this.request('/Sessions/Playing', 'POST', {
        ItemId: itemId,
        CanSeek: true,
        PlayMethod: 'DirectStream',
        PositionTicks: Math.max(0, Math.floor(positionMs)) * 10000,
      });
    } catch (_) {}
  },

  reportPlaybackProgress(itemId, positionMs, isPaused) {
    if (!this.isConnected() || !itemId) return;
    try {
      this.request('/Sessions/Playing/Progress', 'POST', {
        ItemId: itemId,
        CanSeek: true,
        IsPaused: Boolean(isPaused),
        PlayMethod: 'DirectStream',
        PositionTicks: Math.max(0, Math.floor(positionMs)) * 10000,
      });
    } catch (_) {}
  },

  reportPlaybackStopped(itemId, positionMs) {
    if (!this.isConnected() || !itemId) return;
    try {
      this.request('/Sessions/Playing/Stopped', 'POST', {
        ItemId: itemId,
        PositionTicks: Math.max(0, Math.floor(positionMs)) * 10000,
      });
    } catch (_) {}
  },
};

window.JellyfinAPI = JellyfinAPI;
