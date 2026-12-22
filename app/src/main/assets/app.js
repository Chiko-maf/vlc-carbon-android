const jf = window.JellyfinAPI;
const vlc = window.AndroidVLC;
const SPEEDS = [0.75, 1.0, 1.25, 1.5, 2.0];

let playlist = [];
let currentIndex = -1;
let lastStatus = null;
let activeJfItem = null;
let pendingResumeMs = 0;
let lastJfSyncTime = 0;
let heroItem = null;
let hudTimer = null;
let toastTimer = null;
let isScrubbing = false;
let jfSearchTimer = null;

const jfView = document.getElementById('jfView');
const playerView = document.getElementById('playerView');
const jfHero = document.getElementById('jfHero');
const jfHeroBg = document.getElementById('jfHeroBg');
const jfHeroEyebrow = document.getElementById('jfHeroEyebrow');
const jfHeroTitle = document.getElementById('jfHeroTitle');
const jfHeroDesc = document.getElementById('jfHeroDesc');
const jfHeroPlayBtn = document.getElementById('jfHeroPlayBtn');
const jfHeroEpisodesBtn = document.getElementById('jfHeroEpisodesBtn');
const jfRows = document.getElementById('jfRows');
const jfSearchInput = document.getElementById('jfSearchInput');
const jfAccountBtn = document.getElementById('jfAccountBtn');
const jfLoginModal = document.getElementById('jfLoginModal');
const jfServerInput = document.getElementById('jfServerInput');
const jfUserInput = document.getElementById('jfUserInput');
const jfPassInput = document.getElementById('jfPassInput');
const jfLoginError = document.getElementById('jfLoginError');
const jfSignOutBtn = document.getElementById('jfSignOutBtn');
const jfSeriesModal = document.getElementById('jfSeriesModal');
const seriesBanner = document.getElementById('seriesBanner');
const seriesTitle = document.getElementById('seriesTitle');
const seriesOverview = document.getElementById('seriesOverview');
const seasonTabs = document.getElementById('seasonTabs');
const episodeList = document.getElementById('episodeList');

const mediaEyebrow = document.getElementById('mediaEyebrow');
const mediaTitle = document.getElementById('mediaTitle');
const mediaMeta = document.getElementById('mediaMeta');
const osdToast = document.getElementById('osdToast');
const playIcon = document.getElementById('playIcon');
const currentTime = document.getElementById('currentTime');
const totalTime = document.getElementById('totalTime');
const progressWrap = document.getElementById('progressWrap');
const progressFill = document.getElementById('progressFill');
const progressThumb = document.getElementById('progressThumb');
const chapterMarkers = document.getElementById('chapterMarkers');
const speedBtn = document.getElementById('speedBtn');
const audioBtn = document.getElementById('audioBtn');
const subBtn = document.getElementById('subBtn');

function formatTime(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function showToast(text) {
  osdToast.textContent = text;
  osdToast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => osdToast.classList.remove('show'), 1600);
}

function closeModals() {
  jfLoginModal.classList.add('hidden');
  jfSeriesModal.classList.add('hidden');
}

function resetHudTimer() {
  playerView.classList.remove('hud-hidden');
  clearTimeout(hudTimer);
  if (lastStatus && lastStatus.is_playing && !isScrubbing) {
    hudTimer = setTimeout(() => {
      if (lastStatus && lastStatus.is_playing && !isScrubbing) {
        playerView.classList.add('hud-hidden');
      }
    }, 3000);
  }
}

function showLibrary() {
  if (activeJfItem && lastStatus) {
    jf.reportPlaybackStopped(activeJfItem, lastStatus.time_ms);
  }
  activeJfItem = null;
  vlc.stop();
  vlc.setFullscreen(false);
  playerView.classList.add('hidden');
  jfView.classList.remove('hidden');
  if (jf.isConnected()) loadJellyfinHome();
  else renderJfDisconnected();
}

function showPlayer() {
  jfView.classList.add('hidden');
  playerView.classList.remove('hidden');
  vlc.setFullscreen(true);
  resetHudTimer();
}

function updateJfAccountUI() {
  if (jf.isConnected()) {
    jfAccountBtn.textContent = jf.session.username;
    jfSignOutBtn.classList.remove('hidden');
  } else {
    jfAccountBtn.textContent = 'Sign In';
    jfSignOutBtn.classList.add('hidden');
  }
}

function openJfLoginModal() {
  jfLoginError.classList.add('hidden');
  if (jf.session) {
    jfServerInput.value = jf.session.serverUrl || '';
    jfUserInput.value = jf.session.username || '';
  }
  jfPassInput.value = '';
  jfLoginModal.classList.remove('hidden');
}

function renderJfDisconnected() {
  jfHero.classList.add('hidden');
  jfRows.innerHTML = `
    <div class="jf-empty">
      <h2 style="color: var(--text-primary); font-size: 20px;">Connect Jellyfin</h2>
      <p>Sign in to direct-play your movies and shows with libVLC.</p>
      <button class="primary-btn" id="jfEmptyConnectBtn">Connect Server</button>
    </div>
  `;
  const btn = document.getElementById('jfEmptyConnectBtn');
  if (btn) btn.addEventListener('click', openJfLoginModal);
}

function formatItemLabel(item) {
  if (item.Type === 'Episode') {
    const s = item.ParentIndexNumber != null ? `S${String(item.ParentIndexNumber).padStart(2, '0')}` : '';
    const e = item.IndexNumber != null ? `E${String(item.IndexNumber).padStart(2, '0')}` : '';
    const code = `${s}${e}`;
    return {
      title: item.SeriesName ? `${item.SeriesName}${code ? ` · ${code}` : ''}` : item.Name,
      sub: item.Name,
      eyebrow: 'JELLYFIN · EPISODE',
    };
  }
  return {
    title: item.Name,
    sub: item.ProductionYear ? `${item.ProductionYear} · Direct Play` : 'Jellyfin · Direct Play',
    eyebrow: item.Type === 'Movie' ? 'JELLYFIN · MOVIE' : 'JELLYFIN',
  };
}

function getResumeMs(item) {
  const ticks = item && item.UserData && item.UserData.PlaybackPositionTicks;
  return ticks && ticks > 0 ? Math.floor(ticks / 10000) : 0;
}

function getProgressPct(item) {
  if (!item || !item.UserData || !item.RunTimeTicks) return 0;
  return Math.max(0, Math.min(100, ((item.UserData.PlaybackPositionTicks || 0) / item.RunTimeTicks) * 100));
}

function jfItemToEntry(item) {
  const lbl = formatItemLabel(item);
  return {
    name: lbl.title,
    subtitle: lbl.sub,
    eyebrow: lbl.eyebrow,
    target: jf.streamUrl(item.Id),
    jfItemId: item.Id,
    resumeMs: getResumeMs(item),
  };
}

function playIndex(idx) {
  if (idx < 0 || idx >= playlist.length) return;
  if (activeJfItem && lastStatus) {
    jf.reportPlaybackStopped(activeJfItem, lastStatus.time_ms);
  }
  currentIndex = idx;
  const item = playlist[idx];
  activeJfItem = item.jfItemId || null;
  pendingResumeMs = item.resumeMs || 0;
  lastJfSyncTime = 0;

  mediaEyebrow.textContent = item.eyebrow || 'JELLYFIN';
  mediaTitle.textContent = item.name;
  mediaMeta.textContent = item.subtitle || '';
  chapterMarkers.innerHTML = '';

  showPlayer();
  vlc.open(item.target);
  if (activeJfItem) jf.reportPlaybackStart(activeJfItem, pendingResumeMs);
}

function playJellyfinItem(item, queueList = null, startIndex = 0) {
  closeModals();
  if (queueList && queueList.length > 0) {
    playlist = queueList.map(jfItemToEntry);
    playIndex(startIndex);
  } else {
    playlist = [jfItemToEntry(item)];
    playIndex(0);
  }
}

async function openSeriesModal(seriesItem) {
  seriesTitle.textContent = seriesItem.Name || 'Series';
  seriesOverview.textContent = seriesItem.Overview || '';
  const bg = jf.backdropUrl(seriesItem, 900);
  seriesBanner.style.backgroundImage = bg ? `url("${bg}")` : 'none';
  seasonTabs.innerHTML = '';
  episodeList.innerHTML = '<div style="padding:16px;color:var(--text-secondary);">Loading seasons...</div>';
  jfSeriesModal.classList.remove('hidden');

  try {
    const seasons = await jf.getSeasons(seriesItem.Id);
    if (!seasons || seasons.length === 0) {
      episodeList.innerHTML = '<div style="padding:16px;color:var(--text-secondary);">No seasons found.</div>';
      return;
    }
    seasons.forEach((season, idx) => {
      const btn = document.createElement('button');
      btn.className = `season-tab ${idx === 0 ? 'active' : ''}`;
      btn.textContent = season.Name || `Season ${idx + 1}`;
      btn.addEventListener('click', () => {
        seasonTabs.querySelectorAll('.season-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        loadSeasonEpisodes(seriesItem.Id, season.Id);
      });
      seasonTabs.appendChild(btn);
    });
    loadSeasonEpisodes(seriesItem.Id, seasons[0].Id);
  } catch (err) {
    episodeList.innerHTML = `<div style="padding:16px;color:var(--text-secondary);">${err.message}</div>`;
  }
}

async function loadSeasonEpisodes(seriesId, seasonId) {
  episodeList.innerHTML = '<div style="padding:16px;color:var(--text-secondary);">Loading episodes...</div>';
  try {
    const episodes = await jf.getEpisodes(seriesId, seasonId);
    episodeList.innerHTML = '';
    episodes.forEach((ep, idx) => {
      const row = document.createElement('div');
      row.className = 'ep-row';
      const pct = getProgressPct(ep);
      const thumb = jf.cardImageUrl(ep, true);
      const epNum = ep.IndexNumber != null ? `${ep.IndexNumber}. ` : '';
      row.innerHTML = `
        <div class="ep-thumb">
          ${thumb ? `<img src="${thumb}" loading="lazy" alt="">` : ''}
          ${pct > 1 ? `<div class="jf-progress-bar"><div class="jf-progress-fill" style="width:${pct.toFixed(1)}%"></div></div>` : ''}
        </div>
        <div class="ep-info">
          <div class="ep-title">${epNum}${ep.Name}</div>
          <div class="ep-desc">${ep.Overview || ''}</div>
        </div>
      `;
      row.addEventListener('click', () => playJellyfinItem(ep, episodes, idx));
      episodeList.appendChild(row);
    });
  } catch (err) {
    episodeList.innerHTML = `<div style="padding:16px;color:var(--text-secondary);">${err.message}</div>`;
  }
}

function handleJfCardClick(item) {
  if (item.Type === 'Series') openSeriesModal(item);
  else playJellyfinItem(item);
}

function buildJfRow(title, items, landscape = false) {
  if (!items || items.length === 0) return null;
  const section = document.createElement('div');
  const header = document.createElement('div');
  header.className = 'jf-row-header';
  header.textContent = title;
  const track = document.createElement('div');
  track.className = 'jf-row-track';

  items.forEach((item) => {
    const card = document.createElement('div');
    card.className = `jf-card ${landscape ? 'landscape' : ''}`;
    const imgUrl = jf.cardImageUrl(item, landscape);
    const pct = getProgressPct(item);
    const lbl = formatItemLabel(item);
    card.innerHTML = `
      <div class="jf-poster">
        ${imgUrl ? `<img src="${imgUrl}" loading="lazy" alt="">` : ''}
        ${pct > 1 ? `<div class="jf-progress-bar"><div class="jf-progress-fill" style="width:${pct.toFixed(1)}%"></div></div>` : ''}
      </div>
      <div class="jf-card-title">${lbl.title}</div>
      <div class="jf-card-sub">${lbl.sub}</div>
    `;
    card.addEventListener('click', () => handleJfCardClick(item));
    track.appendChild(card);
  });

  section.append(header, track);
  return section;
}

function renderJfHero(item) {
  heroItem = item;
  if (!item) {
    jfHero.classList.add('hidden');
    return;
  }
  const lbl = formatItemLabel(item);
  const bg = jf.backdropUrl(item, 1280);
  jfHeroBg.style.backgroundImage = bg ? `url("${bg}")` : 'none';
  jfHeroEyebrow.textContent = getResumeMs(item) > 0 ? 'CONTINUE WATCHING' : 'FEATURED ON JELLYFIN';
  jfHeroTitle.textContent = lbl.title;
  jfHeroDesc.textContent = item.Overview || lbl.sub;
  jfHeroPlayBtn.textContent = getResumeMs(item) > 0 ? 'Resume' : 'Play';
  jfHeroEpisodesBtn.classList.toggle('hidden', item.Type !== 'Series' && !item.SeriesId);
  jfHero.classList.remove('hidden');
}

async function loadJellyfinHome() {
  if (!jf.isConnected()) {
    renderJfDisconnected();
    return;
  }
  jfRows.innerHTML = '<div class="jf-empty">Loading library...</div>';
  try {
    const data = await jf.getHomeData();
    const featured = data.resume[0] || data.nextUp[0] || data.movies[0] || data.shows[0] || null;
    renderJfHero(featured);
    jfRows.innerHTML = '';
    [
      buildJfRow('Continue Watching', data.resume, true),
      buildJfRow('Next Up', data.nextUp, true),
      buildJfRow('Recently Added Movies', data.movies, false),
      buildJfRow('Recently Added Shows', data.shows, false),
    ].filter(Boolean).forEach(r => jfRows.appendChild(r));
  } catch (err) {
    jfHero.classList.add('hidden');
    jfRows.innerHTML = `<div class="jf-empty"><p>${err.message}</p><button class="ghost-btn small" id="jfRetryBtn">Reconnect</button></div>`;
    const btn = document.getElementById('jfRetryBtn');
    if (btn) btn.addEventListener('click', openJfLoginModal);
  }
}

async function runJfSearch(query) {
  if (!jf.isConnected()) return;
  if (!query.trim()) { loadJellyfinHome(); return; }
  jfHero.classList.add('hidden');
  jfRows.innerHTML = '<div class="jf-empty">Searching...</div>';
  try {
    const items = await jf.search(query.trim());
    jfRows.innerHTML = '';
    const row = buildJfRow(`Results for "${query.trim()}"`, items, false);
    if (row) jfRows.appendChild(row);
    else jfRows.innerHTML = '<div class="jf-empty">No matching shows or movies.</div>';
  } catch (err) {
    jfRows.innerHTML = `<div class="jf-empty">${err.message}</div>`;
  }
}

function pollStatus() {
  if (playerView.classList.contains('hidden')) return;
  try {
    const st = JSON.parse(vlc.getStatus());
    const prevEnded = lastStatus && lastStatus.state === 'ended';
    lastStatus = st;

    if (pendingResumeMs > 0 && st.length_ms > 0 && (st.state === 'playing' || st.state === 'paused')) {
      const targetMs = pendingResumeMs;
      pendingResumeMs = 0;
      vlc.setTime(targetMs);
      showToast(`Resumed at ${formatTime(targetMs)}`);
    }

    if (activeJfItem && (st.state === 'playing' || st.state === 'paused')) {
      const now = Date.now();
      if (now - lastJfSyncTime >= 12000) {
        lastJfSyncTime = now;
        jf.reportPlaybackProgress(activeJfItem, st.time_ms, !st.is_playing);
      }
    }

    playIcon.innerHTML = st.is_playing
      ? '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>'
      : '<path d="M8 5v14l11-7z"/>';

    if (!isScrubbing) {
      const pct = `${(st.position * 100).toFixed(2)}%`;
      progressFill.style.width = pct;
      progressThumb.style.left = pct;
      currentTime.textContent = formatTime(st.time_ms);
      totalTime.textContent = formatTime(st.length_ms);
    }

    if (st.length_ms > 0 && st.chapters && st.chapters.length > 1 && chapterMarkers.children.length === 0) {
      st.chapters.forEach(ch => {
        if (ch.time_offset_ms <= 0 || ch.time_offset_ms >= st.length_ms) return;
        const tick = document.createElement('div');
        tick.className = 'chapter-marker';
        tick.style.left = `${((ch.time_offset_ms / st.length_ms) * 100).toFixed(2)}%`;
        chapterMarkers.appendChild(tick);
      });
    }

    speedBtn.textContent = `${st.rate.toFixed(2).replace(/\.00$/, '.0')}x`;
    const activeSub = (st.sub_tracks || []).find(t => t.id === st.sub_track);
    subBtn.textContent = activeSub && activeSub.id !== -1 ? `CC: ${activeSub.name.slice(0, 7)}` : 'CC: Off';

    if (st.state === 'ended' && !prevEnded) {
      if (activeJfItem) jf.reportPlaybackStopped(activeJfItem, st.length_ms);
      if (currentIndex + 1 < playlist.length) playIndex(currentIndex + 1);
    }
  } catch (_) {}
}

function scrubToClientX(clientX) {
  const rect = progressWrap.getBoundingClientRect();
  const pos = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  progressFill.style.width = `${pos * 100}%`;
  progressThumb.style.left = `${pos * 100}%`;
  if (lastStatus && lastStatus.length_ms > 0) {
    currentTime.textContent = formatTime(lastStatus.length_ms * pos);
  }
  vlc.setPosition(pos);
}

progressWrap.addEventListener('touchstart', (e) => {
  isScrubbing = true;
  clearTimeout(hudTimer);
  scrubToClientX(e.touches[0].clientX);
});
progressWrap.addEventListener('touchmove', (e) => {
  if (isScrubbing) scrubToClientX(e.touches[0].clientX);
});
progressWrap.addEventListener('touchend', () => {
  isScrubbing = false;
  resetHudTimer();
});

document.getElementById('centerStage').addEventListener('click', (e) => {
  if (e.target.closest('.center-controls')) return;
  if (playerView.classList.contains('hud-hidden')) resetHudTimer();
  else playerView.classList.add('hud-hidden');
});

document.getElementById('backToLibBtn').addEventListener('click', showLibrary);
document.getElementById('playBtn').addEventListener('click', () => { vlc.togglePause(); resetHudTimer(); });
document.getElementById('back10Btn').addEventListener('click', () => { vlc.seekRelative(-10000); showToast('-10s'); resetHudTimer(); });
document.getElementById('fwd10Btn').addEventListener('click', () => { vlc.seekRelative(10000); showToast('+10s'); resetHudTimer(); });
document.getElementById('prevBtn').addEventListener('click', () => { if (currentIndex > 0) playIndex(currentIndex - 1); });
document.getElementById('nextBtn').addEventListener('click', () => { if (currentIndex + 1 < playlist.length) playIndex(currentIndex + 1); });

speedBtn.addEventListener('click', () => {
  const cur = lastStatus ? lastStatus.rate : 1.0;
  const idx = SPEEDS.findIndex(s => Math.abs(s - cur) < 0.05);
  const next = SPEEDS[(idx + 1) % SPEEDS.length];
  vlc.setRate(next);
  showToast(`Speed: ${next}x`);
  resetHudTimer();
});

audioBtn.addEventListener('click', () => {
  if (!lastStatus || !lastStatus.audio_tracks || lastStatus.audio_tracks.length === 0) return;
  const tracks = lastStatus.audio_tracks;
  const idx = tracks.findIndex(t => t.id === lastStatus.audio_track);
  const next = tracks[(idx + 1) % tracks.length];
  vlc.setAudioTrack(next.id);
  showToast(`Audio: ${next.name}`);
  resetHudTimer();
});

subBtn.addEventListener('click', () => {
  if (!lastStatus || !lastStatus.sub_tracks || lastStatus.sub_tracks.length === 0) return;
  const tracks = lastStatus.sub_tracks;
  const idx = tracks.findIndex(t => t.id === lastStatus.sub_track);
  const next = tracks[(idx + 1) % tracks.length];
  vlc.setSubTrack(next.id);
  showToast(`Subtitle: ${next.name}`);
  resetHudTimer();
});

jfAccountBtn.addEventListener('click', openJfLoginModal);
document.getElementById('jfRefreshBtn').addEventListener('click', loadJellyfinHome);
jfHeroPlayBtn.addEventListener('click', () => { if (heroItem) handleJfCardClick(heroItem); });
jfHeroEpisodesBtn.addEventListener('click', () => {
  if (!heroItem) return;
  const target = heroItem.Type === 'Series'
    ? heroItem
    : { Id: heroItem.SeriesId, Name: heroItem.SeriesName || heroItem.Name, Overview: heroItem.Overview || '' };
  openSeriesModal(target);
});

jfSearchInput.addEventListener('input', () => {
  clearTimeout(jfSearchTimer);
  jfSearchTimer = setTimeout(() => runJfSearch(jfSearchInput.value), 350);
});

document.getElementById('jfSignInSubmitBtn').addEventListener('click', async () => {
  const server = jfServerInput.value.trim();
  const user = jfUserInput.value.trim();
  const pass = jfPassInput.value;
  if (!server || !user) {
    jfLoginError.textContent = 'Enter your server URL and username.';
    jfLoginError.classList.remove('hidden');
    return;
  }
  jfLoginError.classList.add('hidden');
  try {
    await jf.login(server, user, pass);
    updateJfAccountUI();
    closeModals();
    loadJellyfinHome();
  } catch (err) {
    jfLoginError.textContent = err.message;
    jfLoginError.classList.remove('hidden');
  }
});

jfSignOutBtn.addEventListener('click', () => {
  jf.clearSession();
  updateJfAccountUI();
  closeModals();
  renderJfDisconnected();
});

document.querySelectorAll('.modal-close').forEach(btn => btn.addEventListener('click', closeModals));

jf.loadSession();
updateJfAccountUI();
if (jf.isConnected()) loadJellyfinHome();
else renderJfDisconnected();
setInterval(pollStatus, 300);
