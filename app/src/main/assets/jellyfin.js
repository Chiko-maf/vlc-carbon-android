const JF_STORAGE_KEY = 'vlc_carbon_jellyfin_session';
const JF_SERVERS_KEY = 'vlc_carbon_saved_servers';
const JF_MAX_SERVERS = 5;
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
    this.migrateActiveSessionToSaved();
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

  getSavedServers() {
    try {
      const raw = localStorage.getItem(JF_SERVERS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.slice(0, JF_MAX_SERVERS) : [];
    } catch (_) {
      return [];
    }
  },

  persistSavedServers(list) {
    localStorage.setItem(JF_SERVERS_KEY, JSON.stringify(list.slice(0, JF_MAX_SERVERS)));
  },

  migrateActiveSessionToSaved() {
    if (!this.isConnected()) return;
    const list = this.getSavedServers();
    const key = this.serverEntryKey(this.session.serverUrl, this.session.userId);
    if (!list.some(s => s.id === key) && list.length < JF_MAX_SERVERS) {
      let hostName = this.session.serverUrl;
      try { hostName = new URL(this.session.serverUrl).hostname; } catch (_) {}
      list.unshift({
        id: key,
        name: this.session.serverName || hostName || 'Jellyfin Server',
        serverUrl: this.session.serverUrl,
        accessToken: this.session.accessToken,
        userId: this.session.userId,
        username: this.session.username,
        lastUsed: Date.now(),
      });
      this.persistSavedServers(list);
    }
  },

  serverEntryKey(serverUrl, userId) {
    return `${this.normalizeUrl(serverUrl).toLowerCase()}::${userId}`;
  },

  switchSavedServer(serverId) {
    const list = this.getSavedServers();
    const found = list.find(s => s.id === serverId);
    if (!found) return false;
    found.lastUsed = Date.now();
    this.persistSavedServers(list);
    this.saveSession({
      id: found.id,
      serverName: found.name,
      serverUrl: found.serverUrl,
      accessToken: found.accessToken,
      userId: found.userId,
      username: found.username,
    });
    return true;
  },

  renameSavedServer(serverId, newName) {
    const clean = (newName || '').trim();
    if (!clean) return false;
    const list = this.getSavedServers();
    const found = list.find(s => s.id === serverId);
    if (!found) return false;
    found.name = clean;
    this.persistSavedServers(list);
    if (this.session && this.serverEntryKey(this.session.serverUrl, this.session.userId) === serverId) {
      this.session.serverName = clean;
      this.saveSession(this.session);
    }
    return true;
  },

  deleteSavedServer(serverId) {
    const list = this.getSavedServers().filter(s => s.id !== serverId);
    this.persistSavedServers(list);
    if (this.session && this.serverEntryKey(this.session.serverUrl, this.session.userId) === serverId) {
      this.clearSession();
    }
    return list;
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
    let h = `MediaBrowser Client="VLC Carbon", Device="Android", DeviceId="${JF_DEVICE_ID}", Version="1.1.0"`;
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

  async login(serverUrl, username, password, customName = '') {
    const base = this.normalizeUrl(serverUrl);
    const data = this.nativeFetch(
      `${base}/Users/AuthenticateByName`,
      'POST',
      null,
      { Username: username, Pw: password }
    );

    const key = this.serverEntryKey(base, data.User.Id);
    const existingList = this.getSavedServers();
    const existingIdx = existingList.findIndex(s => s.id === key);

    if (existingIdx === -1 && existingList.length >= JF_MAX_SERVERS) {
      throw new Error(`Server limit reached (${JF_MAX_SERVERS}/${JF_MAX_SERVERS}). Delete a saved server first.`);
    }

    let resolvedName = (customName || '').trim();
    if (!resolvedName && existingIdx >= 0) {
      resolvedName = existingList[existingIdx].name;
    }
    if (!resolvedName) {
      try {
        const pub = this.nativeFetch(`${base}/System/Info/Public`, 'GET', null, null);
        if (pub && pub.ServerName) resolvedName = pub.ServerName;
      } catch (_) {}
    }
    if (!resolvedName) {
      try { resolvedName = new URL(base).hostname; } catch (_) { resolvedName = base; }
    }

    const entry = {
      id: key,
      name: resolvedName,
      serverUrl: base,
      accessToken: data.AccessToken,
      userId: data.User.Id,
      username: data.User.Name,
      lastUsed: Date.now(),
    };

    const nextList = [entry, ...existingList.filter(s => s.id !== key)].slice(0, JF_MAX_SERVERS);
    this.persistSavedServers(nextList);

    const session = {
      id: key,
      serverName: resolvedName,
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

  downloadUrl(item, preset = null) {
    const { serverUrl, accessToken } = this.session;
    if (!preset || preset.key === 'original') {
      return `${serverUrl}/Items/${item.Id}/Download?api_key=${encodeURIComponent(accessToken)}`;
    }
    const sourceId = (item.MediaSources && item.MediaSources[0] && item.MediaSources[0].Id) || item.Id;
    const params = [
      'Static=false',
      `MediaSourceId=${encodeURIComponent(sourceId)}`,
      'VideoCodec=h264',
      'AudioCodec=aac',
      `MaxWidth=${preset.maxWidth}`,
      `VideoBitrate=${preset.videoBitrate}`,
      `AudioBitrate=${preset.audioBitrate}`,
      'AudioChannels=2',
      'TranscodingMaxAudioChannels=2',
      'CopyTimestamps=true',
      `api_key=${encodeURIComponent(accessToken)}`,
    ].join('&');
    return `${serverUrl}/Videos/${item.Id}/stream.mp4?${params}`;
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

  async getMediaSegments(itemId) {
    if (!this.isConnected() || !itemId) return [];
    try {
      const res = await this.request(`/MediaSegments/${itemId}`);
      const list = (res && res.Items) || (Array.isArray(res) ? res : []);
      return list
        .map((s) => ({
          type: String(s.Type || '').toLowerCase(),
          startMs: Math.floor((s.StartTicks || 0) / 10000),
          endMs: Math.floor((s.EndTicks || 0) / 10000),
        }))
        .filter((s) => s.endMs > s.startMs && ['intro', 'outro', 'recap', 'preview', 'commercial'].includes(s.type));
    } catch (_) {
      return [];
    }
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