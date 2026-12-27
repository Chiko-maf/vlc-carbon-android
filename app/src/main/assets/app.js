const jf = window.JellyfinAPI;
const vlc = window.AndroidVLC;
const SPEEDS = [0.75, 1.0, 1.25, 1.5, 2.0];
const DL_STORAGE_KEY = 'vlc_carbon_android_downloads';
const SETTINGS_KEY = 'vlc_carbon_settings';

const QUALITY_PRESETS = [
  { key: 'original', label: 'Original (Direct)', desc: 'Full untouched source · Zero server load', maxWidth: 0, videoBitrate: 0, audioBitrate: 0 },
  { key: '1080p', label: '1080p High', desc: '4 Mbps H.264 · Crisp for larger screens', maxWidth: 1920, videoBitrate: 4000000, audioBitrate: 192000 },
  { key: '720p', label: '720p Balanced', desc: '2 Mbps H.264 · Great mobile size & clarity', maxWidth: 1280, videoBitrate: 2000000, audioBitrate: 128000 },
  { key: '480p', label: '480p Compact', desc: '1 Mbps H.264 · Smallest offline footprint', maxWidth: 854, videoBitrate: 1000000, audioBitrate: 128000 },
];

const DEFAULT_SETTINGS = {
  theme: 'dark',
  accent: '#FF221B',
  posterSize: 'standard',
  cardRadius: 'rounded',
  showHero: true,
  autoSkipIntro: false,
  autoNext: true,
};

let settings = { ...DEFAULT_SETTINGS };
let playlist = [];
let currentIndex = -1;
let lastStatus = null;
let activeJfItem = null;
let pendingResumeMs = 0;
let resumeAttempts = 0;
let lastResumeAttemptAt = 0;
let resumeDeadlineAt = 0;
let playbackEndHandled = false;
let lastJfSyncTime = 0;
let heroItem = null;
let hudTimer = null;
let toastTimer = null;
let appToastTimer = null;
let isScrubbing = false;
let jfSearchTimer = null;
let homeLoadSeq = 0;
let searchReqSeq = 0;
let serverConnectSeq = 0;
let connectingServerId = null;
let renamingServerId = null;
let isAddingServer = false;
let backdropDownTarget = null;
let downloads = [];
let activeInfoItem = null;
let infoReqSeq = 0;
let infoEpReqSeq = 0;
let activeInfoEpisodes = [];
let activeInfoPlayTarget = null;
let pendingQualityItem = null;

// Background activity map so multiple async tasks drive the top bar cleanly
const bgTasks = new Map();

// Intro/Outro segment tracking
let activeSegments = [];
let chapterSegmentsDerived = false;
let currentVisibleSegment = null;
let autoSkippedIntroKey = null;

// DOM references
const topProgressBar = document.getElementById('topProgressBar');
const bgStatusPill = document.getElementById('bgStatusPill');
const bgStatusText = document.getElementById('bgStatusText');
const appToast = document.getElementById('appToast');
const jfView = document.getElementById('jfView');
const playerView = document.getElementById('playerView');
const jfHero = document.getElementById('jfHero');
const jfHeroBg = document.getElementById('jfHeroBg');
const jfHeroEyebrow = document.getElementById('jfHeroEyebrow');
const jfHeroTitle = document.getElementById('jfHeroTitle');
const jfHeroDesc = document.getElementById('jfHeroDesc');
const jfHeroPlayBtn = document.getElementById('jfHeroPlayBtn');
const jfHeroEpisodesBtn = document.getElementById('jfHeroEpisodesBtn');
const jfHeroInfoBtn = document.getElementById('jfHeroInfoBtn');
const jfHeroDownloadBtn = document.getElementById('jfHeroDownloadBtn');
const jfDownloadsBtn = document.getElementById('jfDownloadsBtn');
const jfRefreshBtn = document.getElementById('jfRefreshBtn');
const jfSettingsBtn = document.getElementById('jfSettingsBtn');
const jfDownloadsModal = document.getElementById('jfDownloadsModal');
const jfDownloadsList = document.getElementById('jfDownloadsList');
const jfInfoModal = document.getElementById('jfInfoModal');
const infoBanner = document.getElementById('infoBanner');
const infoEyebrow = document.getElementById('infoEyebrow');
const infoTitle = document.getElementById('infoTitle');
const infoMeta = document.getElementById('infoMeta');
const infoOverview = document.getElementById('infoOverview');
const infoPlayBtn = document.getElementById('infoPlayBtn');
const infoDownloadBtn = document.getElementById('infoDownloadBtn');
const infoDlWrap = document.getElementById('infoDlWrap');
const infoDlText = document.getElementById('infoDlText');
const infoDlCancelBtn = document.getElementById('infoDlCancelBtn');
const infoDlFill = document.getElementById('infoDlFill');
const infoEpisodesSection = document.getElementById('infoEpisodesSection');
const infoSeasonSummary = document.getElementById('infoSeasonSummary');
const infoSeasonTabs = document.getElementById('infoSeasonTabs');
const infoEpisodeList = document.getElementById('infoEpisodeList');
const jfRows = document.getElementById('jfRows');
const jfSearchInput = document.getElementById('jfSearchInput');
const jfAccountBtn = document.getElementById('jfAccountBtn');

const jfLoginModal = document.getElementById('jfLoginModal');
const serverListView = document.getElementById('serverListView');
const serverAddView = document.getElementById('serverAddView');
const serverRenameView = document.getElementById('serverRenameView');
const savedServersCount = document.getElementById('savedServersCount');
const savedServersList = document.getElementById('savedServersList');
const openAddServerBtn = document.getElementById('openAddServerBtn');
const backToServerListBtn = document.getElementById('backToServerListBtn');
const cancelAddServerBtn = document.getElementById('cancelAddServerBtn');
const backFromRenameBtn = document.getElementById('backFromRenameBtn');
const cancelRenameBtn = document.getElementById('cancelRenameBtn');
const saveRenameBtn = document.getElementById('saveRenameBtn');
const renameServerInput = document.getElementById('renameServerInput');
const jfServerNameInput = document.getElementById('jfServerNameInput');
const jfServerInput = document.getElementById('jfServerInput');
const jfUserInput = document.getElementById('jfUserInput');
const jfPassInput = document.getElementById('jfPassInput');
const jfLoginError = document.getElementById('jfLoginError');
const jfConnectHint = document.getElementById('jfConnectHint');
const jfSignOutBtn = document.getElementById('jfSignOutBtn');
const jfSignInSubmitBtn = document.getElementById('jfSignInSubmitBtn');

const jfSettingsModal = document.getElementById('jfSettingsModal');
const themeSeg = document.getElementById('themeSeg');
const accentSwatches = document.getElementById('accentSwatches');
const posterSizeSeg = document.getElementById('posterSizeSeg');
const cardRadiusSeg = document.getElementById('cardRadiusSeg');
const toggleHeroSwitch = document.getElementById('toggleHeroSwitch');
const toggleAutoSkipSwitch = document.getElementById('toggleAutoSkipSwitch');
const toggleAutoNextSwitch = document.getElementById('toggleAutoNextSwitch');

const jfQualityModal = document.getElementById('jfQualityModal');
const qualityItemTitle = document.getElementById('qualityItemTitle');
const qualityOptionsList = document.getElementById('qualityOptionsList');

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
const skipSegmentBtn = document.getElementById('skipSegmentBtn');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const speedBtn = document.getElementById('speedBtn');
const audioBtn = document.getElementById('audioBtn');
const subBtn = document.getElementById('subBtn');
const pipBtn = document.getElementById('pipBtn');

const ALL_MODALS = [jfLoginModal, jfInfoModal, jfDownloadsModal, jfSettingsModal, jfQualityModal];

// --- Global Tactile Ripple & Press Feedback ---

function bindGlobalTapFeedback() {
  const interactiveSelector = 'button, .server-item, .quality-option, .info-ep-row, .seg-btn, .swatch-btn';
  let activePressedEl = null;

  const releasePressed = () => {
    if (activePressedEl) {
      activePressedEl.classList.remove('is-pressed');
      activePressedEl = null;
    }
  };

  document.addEventListener('pointerdown', (e) => {
    const target = e.target.closest(interactiveSelector);
    if (!target || target.disabled) return;
    releasePressed();
    activePressedEl = target;
    target.classList.add('is-pressed');

    if (navigator.vibrate) {
      try { navigator.vibrate(10); } catch (_) {}
    }

    if (target.classList.contains('swatch-btn')) return;
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2.1;
    const ripple = document.createElement('span');
    ripple.className = 'tap-ripple';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left}px`;
    ripple.style.top = `${e.clientY - rect.top}px`;
    target.appendChild(ripple);
    setTimeout(() => ripple.remove(), 480);
  }, { passive: true });

  document.addEventListener('pointerup', releasePressed, { passive: true });
  document.addEventListener('pointercancel', releasePressed, { passive: true });
}

// --- Background Activity Bar & Status Pill ---

function setBgTask(key, label) {
  bgTasks.set(key, label);
  syncBgActivityUI();
}

function clearBgTask(key) {
  bgTasks.delete(key);
  syncBgActivityUI();
}

function syncBgActivityUI() {
  const activeLabels = Array.from(bgTasks.values());
  const busy = activeLabels.length > 0;
  topProgressBar.classList.toggle('hidden', !busy);

  const playerHidden = playerView.classList.contains('hidden');
  if (busy && playerHidden) {
    bgStatusText.textContent = activeLabels[activeLabels.length - 1];
    bgStatusPill.classList.remove('hidden');
  } else {
    bgStatusPill.classList.add('hidden');
  }
}

// --- Settings & Appearance ---

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (_) {
    settings = { ...DEFAULT_SETTINGS };
  }
  applySettings();
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  applySettings();
}

function applySettings() {
  const root = document.documentElement;
  if (settings.theme === 'light') root.setAttribute('data-theme', 'light');
  else root.removeAttribute('data-theme');

  root.style.setProperty('--accent', settings.accent || '#FF221B');

  const widths = { compact: ['104px', '186px'], standard: ['124px', '218px'], large: ['148px', '256px'] };
  const [cw, lw] = widths[settings.posterSize] || widths.standard;
  root.style.setProperty('--card-width', cw);
  root.style.setProperty('--card-landscape-width', lw);

  const radii = { sharp: '6px', rounded: '12px', soft: '18px' };
  root.style.setProperty('--card-radius', radii[settings.cardRadius] || '12px');

  if (heroItem) {
    jfHero.classList.toggle('hidden', !settings.showHero);
  }

  syncSettingsUI();
}

function syncSettingsUI() {
  themeSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === settings.theme));
  accentSwatches.querySelectorAll('.swatch-btn').forEach(b => b.classList.toggle('active', b.dataset.val === settings.accent));
  posterSizeSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === settings.posterSize));
  cardRadiusSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === settings.cardRadius));
  toggleHeroSwitch.checked = Boolean(settings.showHero);
  toggleAutoSkipSwitch.checked = Boolean(settings.autoSkipIntro);
  toggleAutoNextSwitch.checked = Boolean(settings.autoNext);
}

// --- Core Helpers & Modal Management ---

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
  toastTimer = setTimeout(() => osdToast.classList.remove('show'), 1800);
}

function showAppToast(text, isError = false) {
  if (!appToast) return;
  appToast.textContent = text;
  appToast.classList.toggle('err', Boolean(isError));
  appToast.classList.add('show');
  clearTimeout(appToastTimer);
  appToastTimer = setTimeout(() => appToast.classList.remove('show'), isError ? 3000 : 2200);
}

function setRefreshSpinning(active) {
  if (!jfRefreshBtn) return;
  jfRefreshBtn.classList.toggle('is-loading', Boolean(active));
}

function closeModalEl(modalEl) {
  if (!modalEl) return;
  modalEl.classList.add('hidden');
  if (modalEl === jfQualityModal) pendingQualityItem = null;
}

function hasOpenModal() {
  return ALL_MODALS.some(m => m && !m.classList.contains('hidden'));
}

function closeModals() {
  ALL_MODALS.forEach(m => {
    if (m) m.classList.add('hidden');
  });
  pendingQualityItem = null;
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

function updatePrevNextButtons() {
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex + 1 < playlist.length;
  prevBtn.classList.toggle('dimmed', !hasPrev);
  nextBtn.classList.toggle('dimmed', !hasNext);
}

function showLibrary() {
  if (activeJfItem && lastStatus) {
    jf.reportPlaybackStopped(activeJfItem, lastStatus.time_ms);
  }
  activeJfItem = null;
  pendingResumeMs = 0;
  activeSegments = [];
  currentVisibleSegment = null;
  skipSegmentBtn.classList.add('hidden');
  vlc.stop();
  vlc.setFullscreen(true);
  if (vlc.setOrientation) vlc.setOrientation('portrait');
  playerView.classList.add('hidden');
  jfView.classList.remove('hidden');
  syncBgActivityUI();
  if (jf.isConnected()) loadJellyfinHome(false);
  else renderJfDisconnected();
}

function showPlayer() {
  jfView.classList.add('hidden');
  playerView.classList.remove('hidden');
  syncBgActivityUI();
  vlc.setFullscreen(true);
  if (vlc.setOrientation) vlc.setOrientation('landscape');
  resetHudTimer();
}

// --- Saved Servers 2-Step Modal ---

function updateJfAccountUI() {
  if (jf.isConnected()) {
    jfAccountBtn.textContent = jf.session.serverName || jf.session.username || 'Server';
    jfSignOutBtn.classList.remove('hidden');
  } else {
    jfAccountBtn.textContent = 'Servers';
    jfSignOutBtn.classList.add('hidden');
  }
}

function showServerListView() {
  serverAddView.classList.add('hidden');
  serverRenameView.classList.add('hidden');
  serverListView.classList.remove('hidden');
  renderSavedServersList();
}

function showServerAddView() {
  const list = jf.getSavedServers();
  if (list.length >= JF_MAX_SERVERS) {
    showAppToast(`Limit reached (${JF_MAX_SERVERS}/${JF_MAX_SERVERS}). Delete a server first.`, true);
    return;
  }
  jfLoginError.classList.add('hidden');
  jfConnectHint.classList.toggle('hidden', !isAddingServer);
  serverListView.classList.add('hidden');
  serverRenameView.classList.add('hidden');
  serverAddView.classList.remove('hidden');
  if (!isAddingServer) {
    jfServerNameInput.value = '';
    jfServerInput.value = '';
    jfUserInput.value = '';
    jfPassInput.value = '';
  }
}

function showServerRenameView(srv) {
  renamingServerId = srv.id;
  renameServerInput.value = srv.name || '';
  serverListView.classList.add('hidden');
  serverAddView.classList.add('hidden');
  serverRenameView.classList.remove('hidden');
  setTimeout(() => renameServerInput.focus(), 60);
}

function renderSavedServersList() {
  const list = jf.getSavedServers();
  savedServersCount.textContent = `${list.length} / ${JF_MAX_SERVERS}`;
  openAddServerBtn.disabled = list.length >= JF_MAX_SERVERS;
  openAddServerBtn.textContent = list.length >= JF_MAX_SERVERS
    ? `Max ${JF_MAX_SERVERS} Servers`
    : '+ Add Server';

  savedServersList.innerHTML = '';

  if (list.length === 0) {
    savedServersList.innerHTML = `
      <div style="font-size:12.5px;color:var(--text-secondary);padding:16px 6px;text-align:center;">
        No saved servers yet. Tap <strong>+ Add Server</strong> below to connect one.
      </div>
    `;
    return;
  }

  const activeKey = jf.isConnected()
    ? jf.serverEntryKey(jf.session.serverUrl, jf.session.userId)
    : null;

  list.forEach((srv) => {
    const isCurrent = srv.id === activeKey;
    const isConnectingThis = srv.id === connectingServerId;
    const row = document.createElement('div');
    row.className = `server-item ${isCurrent ? 'active' : ''} ${isConnectingThis ? 'connecting' : ''}`;

    const info = document.createElement('div');
    info.className = 'server-item-info';
    info.innerHTML = `
      <div class="server-item-name">
        ${isConnectingThis ? '<span class="spinner accent-sm"></span>' : isCurrent ? '<span class="server-active-dot"></span>' : ''}
        <span>${srv.name}</span>
      </div>
      <div class="server-item-sub">${isConnectingThis ? 'Connecting...' : `${srv.username} · ${srv.serverUrl}`}</div>
    `;
    info.addEventListener('click', () => {
      selectSavedServer(srv);
    });

    const btns = document.createElement('div');
    btns.className = 'server-item-btns';

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'mini-icon-btn';
    renameBtn.title = 'Rename';
    renameBtn.textContent = '✎';
    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showServerRenameView(srv);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-icon-btn';
    delBtn.title = 'Delete';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      jf.deleteSavedServer(srv.id);
      if (connectingServerId === srv.id) {
        connectingServerId = null;
        clearBgTask('serverSwitch');
      }
      updateJfAccountUI();
      renderSavedServersList();
      showAppToast(`Removed ${srv.name}`);
      if (!jf.isConnected()) renderJfDisconnected();
    });

    btns.append(renameBtn, delBtn);
    row.append(info, btns);
    savedServersList.appendChild(row);
  });
}

function selectSavedServer(srv) {
  const mySeq = ++serverConnectSeq;
  connectingServerId = srv.id;
  renderSavedServersList();

  const switched = jf.switchSavedServer(srv.id);
  if (!switched) return;

  updateJfAccountUI();
  setBgTask('serverSwitch', `Connecting to ${srv.name}...`);
  showAppToast(`Switching to ${srv.name}...`);

  // Short visual beat so the row ripple + spinner visibly register before closing
  setTimeout(() => {
    closeModalEl(jfLoginModal);
    loadJellyfinHome(true, true).finally(() => {
      if (mySeq === serverConnectSeq) {
        connectingServerId = null;
        clearBgTask('serverSwitch');
        if (!jfLoginModal.classList.contains('hidden')) {
          renderSavedServersList();
        }
      }
    });
  }, 140);
}

function openJfLoginModal(startInAdd = false) {
  if (startInAdd) {
    showServerAddView();
  } else {
    showServerListView();
  }
  jfLoginModal.classList.remove('hidden');
}

function renderJfDisconnected() {
  setRefreshSpinning(false);
  clearBgTask('home');
  jfHero.classList.add('hidden');
  jfRows.innerHTML = `
    <div class="jf-empty">
      <h2 style="color: var(--text-primary); font-size: 20px;">Connect Jellyfin</h2>
      <p>Pick a saved server or add a new one to start watching.</p>
      <button type="button" class="primary-btn" id="jfEmptyConnectBtn">Choose Server</button>
    </div>
  `;
  const btn = document.getElementById('jfEmptyConnectBtn');
  if (btn) btn.addEventListener('click', () => openJfLoginModal(false));
}

function renderHomeSkeleton(serverName) {
  jfHero.classList.add('hidden');
  jfRows.innerHTML = `
    <div class="skel-wrap">
      <div class="skel-label">
        <div class="spinner accent-sm"></div>
        <span>Loading ${serverName}...</span>
      </div>
      <div>
        <div class="shimmer-box skel-title"></div>
        <div class="skel-track">
          <div class="shimmer-box skel-card wide"></div>
          <div class="shimmer-box skel-card wide"></div>
        </div>
      </div>
      <div>
        <div class="shimmer-box skel-title"></div>
        <div class="skel-track">
          <div class="shimmer-box skel-card"></div>
          <div class="shimmer-box skel-card"></div>
          <div class="shimmer-box skel-card"></div>
        </div>
      </div>
    </div>
  `;
}

// --- Formatting & Queue Helpers ---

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
  const ms = ticks && ticks > 0 ? Math.floor(ticks / 10000) : 0;
  const totalMs = item && item.RunTimeTicks ? Math.floor(item.RunTimeTicks / 10000) : 0;
  if (totalMs > 0 && ms > totalMs - 10000) return 0;
  return ms > 3000 ? ms : 0;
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
    itemType: item.Type || '',
    seriesId: item.SeriesId || null,
    seasonId: item.SeasonId || null,
    seasonNum: item.ParentIndexNumber != null ? item.ParentIndexNumber : null,
    resumeMs: getResumeMs(item),
  };
}

// --- Playback, Reliable Resume & Episode Auto-Queuing ---

function playIndex(idx, useResume = true) {
  if (idx < 0 || idx >= playlist.length) return;
  if (activeJfItem && lastStatus && lastStatus.time_ms > 0) {
    jf.reportPlaybackStopped(activeJfItem, lastStatus.time_ms);
  }
  currentIndex = idx;
  const item = playlist[idx];
  activeJfItem = item.jfItemId || null;
  pendingResumeMs = useResume ? (item.resumeMs || 0) : 0;
  resumeAttempts = 0;
  lastResumeAttemptAt = 0;
  resumeDeadlineAt = pendingResumeMs > 0 ? Date.now() + 15000 : 0;
  playbackEndHandled = false;
  lastJfSyncTime = 0;

  activeSegments = [];
  chapterSegmentsDerived = false;
  currentVisibleSegment = null;
  autoSkippedIntroKey = null;
  skipSegmentBtn.classList.add('hidden');

  mediaEyebrow.textContent = item.eyebrow || 'JELLYFIN';
  mediaTitle.textContent = item.name;
  mediaMeta.textContent = item.subtitle || '';
  chapterMarkers.innerHTML = '';
  updatePrevNextButtons();

  showPlayer();
  if (vlc.openAt) {
    vlc.openAt(item.target, pendingResumeMs);
  } else {
    vlc.open(item.target);
  }
  if (vlc.setMetadata) {
    vlc.setMetadata(item.name || 'VLC Carbon', item.subtitle || 'VLC Carbon');
  }
  if (activeJfItem) {
    jf.reportPlaybackStart(activeJfItem, pendingResumeMs);
    fetchSegmentsForCurrent(activeJfItem);
  }
}

async function fetchSegmentsForCurrent(itemId) {
  try {
    const segs = await jf.getMediaSegments(itemId);
    if (activeJfItem === itemId && segs && segs.length > 0) {
      activeSegments = segs;
    }
  } catch (_) {}
}

function deriveChapterSegments(chapters, lengthMs) {
  if (!Array.isArray(chapters) || chapters.length === 0) return [];
  const found = [];
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const name = String(ch.name || '').trim();
    if (!name) continue;
    const startMs = ch.time_offset_ms || 0;
    let endMs = ch.duration_ms > 0 ? startMs + ch.duration_ms : 0;
    if (endMs <= startMs) {
      const next = chapters[i + 1];
      endMs = next ? next.time_offset_ms : lengthMs;
    }
    if (endMs <= startMs + 3000) continue;

    let type = null;
    if (/\b(intro|opening|op|main\s*title|title\s*sequence)\b/i.test(name)) type = 'intro';
    else if (/\b(recap|previously)\b/i.test(name)) type = 'recap';
    else if (/\b(outro|credits|ending|ed|end\s*credits)\b/i.test(name)) type = 'outro';
    else if (/\b(preview|next\s*time)\b/i.test(name)) type = 'preview';

    if (type) found.push({ type, startMs, endMs });
  }
  return found;
}

async function ensureEpisodeQueue(item) {
  if (!jf.isConnected() || !item || item.Type !== 'Episode') return;
  try {
    let seriesId = item.SeriesId;
    let seasonId = item.SeasonId;
    if (!seriesId || !seasonId) {
      const details = await jf.getItemDetails(item.Id);
      if (details) {
        seriesId = details.SeriesId || seriesId;
        seasonId = details.SeasonId || seasonId;
      }
    }
    if (!seriesId) return;

    if (!seasonId) {
      const seasons = await jf.getSeasons(seriesId);
      const match = seasons.find(s => s.IndexNumber === item.ParentIndexNumber) || seasons[0];
      if (match) seasonId = match.Id;
    }
    if (!seasonId) return;

    const episodes = await jf.getEpisodes(seriesId, seasonId);
    if (!episodes || episodes.length === 0) return;
    if (activeJfItem !== item.Id) return;

    const idx = episodes.findIndex(ep => ep.Id === item.Id);
    if (idx < 0) return;

    playlist = episodes.map(jfItemToEntry);
    currentIndex = idx;
    updatePrevNextButtons();
  } catch (_) {}
}

async function advanceToNextEpisode(autoTriggered = false) {
  if (currentIndex >= 0 && currentIndex + 1 < playlist.length) {
    const nextItem = playlist[currentIndex + 1];
    showToast(`Up Next: ${nextItem.name}`);
    playIndex(currentIndex + 1, false);
    return true;
  }

  const cur = playlist[currentIndex];
  if (cur && cur.seriesId && jf.isConnected()) {
    try {
      const seasons = await jf.getSeasons(cur.seriesId);
      if (Array.isArray(seasons) && seasons.length > 0) {
        let sIdx = seasons.findIndex(s => s.Id === cur.seasonId);
        if (sIdx < 0 && cur.seasonNum != null) {
          sIdx = seasons.findIndex(s => s.IndexNumber === cur.seasonNum);
        }
        if (sIdx >= 0 && sIdx + 1 < seasons.length) {
          const nextSeason = seasons[sIdx + 1];
          const nextEps = await jf.getEpisodes(cur.seriesId, nextSeason.Id);
          if (nextEps && nextEps.length > 0) {
            playlist = nextEps.map(jfItemToEntry);
            showToast(`Up Next: ${playlist[0].name}`);
            playIndex(0, false);
            return true;
          }
        }
      }
    } catch (_) {}
  }

  if (autoTriggered) {
    showLibrary();
  } else {
    showToast('Last episode');
  }
  return false;
}

function goToPrevEpisode() {
  if (currentIndex > 0) {
    playIndex(currentIndex - 1, false);
  } else if (lastStatus && lastStatus.time_ms > 5000) {
    pendingResumeMs = 0;
    vlc.setTime(0);
    showToast('Restarted');
    resetHudTimer();
  } else {
    showToast('First episode');
  }
}

function playJellyfinItem(item, queueList = null, startIndex = 0) {
  closeModals();
  if (queueList && queueList.length > 0) {
    playlist = queueList.map(jfItemToEntry);
    playIndex(startIndex, true);
  } else {
    playlist = [jfItemToEntry(item)];
    playIndex(0, true);
    if (item.Type === 'Episode') {
      ensureEpisodeQueue(item);
    }
  }
}

function handlePlaybackEnded() {
  if (playbackEndHandled) return;
  playbackEndHandled = true;
  if (activeJfItem && lastStatus) {
    jf.reportPlaybackStopped(activeJfItem, lastStatus.length_ms || lastStatus.time_ms);
  }
  if (settings.autoNext) {
    advanceToNextEpisode(true);
  } else {
    showLibrary();
  }
}

window.onAndroidPlaybackEnded = handlePlaybackEnded;

// --- Cards & Home Rows ---

function handleJfCardClick(item) {
  if (item.Type === 'Series') openInfoModal(item);
  else playJellyfinItem(item);
}

function buildJfRow(title, items, landscape = false) {
  if (!items || items.length === 0) return null;
  const section = document.createElement('div');
  section.className = 'jf-row-section';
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
    const dlEntry = findDownload(item.Id);
    if (dlEntry && dlEntry.status === 'completed') {
      const dot = document.createElement('span');
      dot.className = 'jf-dl-dot';
      dot.dataset.dlDot = item.Id;
      dot.textContent = '✓';
      const posterEl = card.querySelector('.jf-poster');
      if (posterEl) posterEl.appendChild(dot);
    }
    bindCardTouchGestures(card, item);
    track.appendChild(card);
  });

  section.append(header, track);
  return section;
}

// --- Downloads & On-Demand Quality Picker ---

function loadDownloads() {
  try {
    const raw = localStorage.getItem(DL_STORAGE_KEY);
    downloads = raw ? JSON.parse(raw) : [];
  } catch (_) {
    downloads = [];
  }
  pollDownloads();
}

function saveDownloads() {
  localStorage.setItem(DL_STORAGE_KEY, JSON.stringify(downloads));
}

function findDownload(itemId) {
  return downloads.find(d => d.id === itemId) || null;
}

function isDlActive(entry) {
  return entry && (entry.status === 'pending' || entry.status === 'downloading' || entry.status === 'paused');
}

function dlPct(entry) {
  if (!entry) return 0;
  const denom = entry.total > 0 ? entry.total : (entry.estimatedTotal || 0);
  if (!denom || denom <= 0) return 0;
  return Math.min(99, Math.round((entry.downloaded / denom) * 100));
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function estimatePresetBytes(item, preset) {
  if (preset.key === 'original') {
    const src = item && item.MediaSources && item.MediaSources[0];
    return (src && src.Size > 0) ? src.Size : 0;
  }
  const ticks = item && item.RunTimeTicks;
  if (!ticks || ticks <= 0) return 0;
  const seconds = ticks / 10000000;
  const totalBitrate = preset.videoBitrate + preset.audioBitrate;
  return Math.round((totalBitrate * seconds) / 8);
}

function openQualityModal(item) {
  if (!jf.isConnected() || !item || item.Type === 'Series') return;
  const existing = findDownload(item.Id);
  if (existing && (isDlActive(existing) || existing.status === 'completed')) {
    openDownloadsModal();
    return;
  }
  pendingQualityItem = item;
  const lbl = formatItemLabel(item);
  qualityItemTitle.textContent = lbl.title;
  qualityOptionsList.innerHTML = '';

  QUALITY_PRESETS.forEach((preset) => {
    const estBytes = estimatePresetBytes(item, preset);
    const sizeLabel = estBytes > 0
      ? `${preset.key === 'original' ? '' : '~'}${formatBytes(estBytes)}`
      : (preset.key === 'original' ? 'Source' : 'Transcode');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quality-option';
    btn.innerHTML = `
      <div class="quality-opt-main">
        <span class="quality-opt-title">${preset.label}</span>
        <span class="quality-opt-desc">${preset.desc}</span>
      </div>
      <span class="quality-opt-size">${sizeLabel}</span>
    `;
    btn.addEventListener('click', () => {
      const targetItem = pendingQualityItem;
      closeModalEl(jfQualityModal);
      if (targetItem) startJfDownload(targetItem, preset);
    });
    qualityOptionsList.appendChild(btn);
  });

  jfQualityModal.classList.remove('hidden');
}

function detectExtension(item, preset) {
  if (preset && preset.key !== 'original') return 'mp4';
  if (item.Path && item.Path.includes('.')) {
    const ext = item.Path.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (ext && ext.length <= 5) return ext;
  }
  const container = item.MediaSources && item.MediaSources[0] && item.MediaSources[0].Container;
  if (container) {
    const first = container.split(',')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (first && first.length <= 5) return first;
  }
  return 'mkv';
}

function buildDownloadFileName(item, preset) {
  const ext = detectExtension(item, preset);
  const tag = preset && preset.key !== 'original' ? ` [${preset.key}]` : '';
  let base;
  if (item.Type === 'Episode') {
    const s = item.ParentIndexNumber != null ? `S${String(item.ParentIndexNumber).padStart(2, '0')}` : '';
    const e = item.IndexNumber != null ? `E${String(item.IndexNumber).padStart(2, '0')}` : '';
    base = `${item.SeriesName || 'Show'} - ${s}${e} - ${item.Name}`;
  } else {
    base = item.ProductionYear ? `${item.Name} (${item.ProductionYear})` : item.Name;
  }
  return `${base}${tag}.${ext}`;
}

function startJfDownload(item, preset = QUALITY_PRESETS[0]) {
  if (!jf.isConnected() || !item || item.Type === 'Series') return;
  const existing = findDownload(item.Id);
  if (existing && isDlActive(existing)) {
    openDownloadsModal();
    return;
  }
  const lbl = formatItemLabel(item);
  const fileName = buildDownloadFileName(item, preset);
  const url = jf.downloadUrl(item, preset);
  const estTotal = estimatePresetBytes(item, preset);
  const raw = vlc.startDownload(
    url,
    jf.authHeader(jf.session.accessToken),
    fileName,
    `${lbl.title} (${preset.key})`
  );
  const res = JSON.parse(raw);
  if (res.error) {
    downloads = [{
      id: item.Id,
      dlId: -1,
      title: lbl.title,
      subtitle: `${preset.label} · ${lbl.sub}`,
      eyebrow: item.Type === 'Episode' ? 'OFFLINE · EPISODE' : 'OFFLINE · MOVIE',
      quality: preset.key,
      filePath: '',
      downloaded: 0,
      total: 0,
      estimatedTotal: estTotal,
      status: 'error',
      error: res.error,
    }, ...downloads.filter(d => d.id !== item.Id)];
    showAppToast(res.error, true);
  } else {
    downloads = [{
      id: item.Id,
      dlId: res.downloadId,
      title: lbl.title,
      subtitle: `${preset.label} · ${lbl.sub}`,
      eyebrow: item.Type === 'Episode' ? 'OFFLINE · EPISODE' : 'OFFLINE · MOVIE',
      quality: preset.key,
      filePath: '',
      downloaded: 0,
      total: 0,
      estimatedTotal: estTotal,
      status: 'pending',
      error: null,
    }, ...downloads.filter(d => d.id !== item.Id)];
    showAppToast(`Downloading (${preset.label})`);
  }
  saveDownloads();
  updateDownloadUI();
  openDownloadsModal();
}

function pollDownloads() {
  let changed = false;
  downloads.forEach((entry) => {
    if (entry.dlId == null || entry.dlId < 0) return;
    if (!isDlActive(entry)) return;
    try {
      const st = JSON.parse(vlc.getDownloadStatus(entry.dlId));
      if (st.status === 'missing') {
        entry.status = 'error';
        entry.error = 'Download removed or missing';
        changed = true;
        return;
      }
      entry.status = st.status;
      entry.downloaded = st.downloaded || 0;
      entry.total = st.total || 0;
      if (st.file_path) entry.filePath = st.file_path;
      if (st.status === 'error') {
        entry.error = st.reason === 403
          ? 'Download forbidden (HTTP 403). Enable Allow media downloading in Jellyfin.'
          : `Failed (code ${st.reason})`;
      }
      changed = true;
    } catch (_) {}
  });
  if (changed) {
    saveDownloads();
    updateDownloadUI();
  }
}

function updateHeroDownloadBtn() {
  if (!heroItem || heroItem.Type === 'Series') {
    jfHeroDownloadBtn.classList.add('hidden');
    return;
  }
  const entry = findDownload(heroItem.Id);
  if (entry && isDlActive(entry)) jfHeroDownloadBtn.textContent = `Downloading ${dlPct(entry)}%`;
  else if (entry && entry.status === 'completed') jfHeroDownloadBtn.textContent = 'Downloaded';
  else jfHeroDownloadBtn.textContent = 'Download';
  jfHeroDownloadBtn.classList.remove('hidden');
}

function updateDownloadUI() {
  const activeCount = downloads.filter(isDlActive).length;
  jfDownloadsBtn.textContent = activeCount > 0 ? `Offline (${activeCount})` : 'Offline';
  updateHeroDownloadBtn();

  document.querySelectorAll('[data-dl-ep]').forEach((btn) => {
    const entry = findDownload(btn.dataset.dlEp);
    const done = entry && entry.status === 'completed';
    btn.classList.toggle('done', Boolean(done));
    btn.textContent = done ? 'Saved ✓' : isDlActive(entry) ? `${dlPct(entry)}%` : 'Save';
  });

  document.querySelectorAll('[data-dl-ep-bar]').forEach((bar) => {
    const entry = findDownload(bar.dataset.dlEpBar);
    const active = isDlActive(entry);
    bar.classList.toggle('hidden', !active);
    const fill = bar.querySelector('.dl-bar-fill');
    if (fill && active) fill.style.width = `${dlPct(entry)}%`;
  });

  if (!jfInfoModal.classList.contains('hidden')) {
    updateInfoModalDownloadUI();
  }
  if (!jfDownloadsModal.classList.contains('hidden')) {
    renderDownloadsList();
  }
}

function renderDownloadsList() {
  jfDownloadsList.innerHTML = '';
  if (downloads.length === 0) {
    jfDownloadsList.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-secondary);font-size:13px;">No offline downloads yet.</div>';
    return;
  }
  downloads.forEach((entry) => {
    const row = document.createElement('div');
    row.className = 'dl-item';
    const pct = dlPct(entry);
    const active = isDlActive(entry);
    const qTag = entry.quality ? `[${entry.quality}] · ` : '';
    let subText = '';
    if (active) {
      const denom = entry.total > 0 ? entry.total : (entry.estimatedTotal || 0);
      const approx = entry.total <= 0 && denom > 0 ? '~' : '';
      subText = denom > 0
        ? `${qTag}${entry.status === 'paused' ? 'Paused' : 'Downloading'} ${approx}${pct}% · ${formatBytes(entry.downloaded)} / ${approx}${formatBytes(denom)}`
        : `${qTag}${entry.status === 'pending' ? 'Preparing...' : `Downloading · ${formatBytes(entry.downloaded)}`}`;
    } else if (entry.status === 'completed') {
      subText = `${qTag}Saved offline · ${formatBytes(entry.downloaded || entry.total)}`;
    } else {
      subText = entry.error || 'Download failed';
    }

    const top = document.createElement('div');
    top.className = 'dl-item-top';
    const info = document.createElement('div');
    info.className = 'dl-item-info';
    const titleEl = document.createElement('div');
    titleEl.className = 'dl-item-title';
    titleEl.textContent = entry.title;
    const subEl = document.createElement('div');
    subEl.className = `dl-item-sub ${entry.status === 'error' ? 'err' : ''}`;
    subEl.textContent = subText;
    info.append(titleEl, subEl);

    const actions = document.createElement('div');
    actions.className = 'dl-item-actions';

    if (active) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ghost-btn small';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        if (entry.dlId >= 0) vlc.cancelDownload(entry.dlId);
        downloads = downloads.filter(d => d.id !== entry.id);
        saveDownloads();
        updateDownloadUI();
        showAppToast('Download cancelled');
      });
      actions.appendChild(cancelBtn);
    } else if (entry.status === 'completed' && entry.filePath) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'primary-btn';
      playBtn.style.padding = '6px 12px';
      playBtn.style.fontSize = '12px';
      playBtn.textContent = 'Play';
      playBtn.addEventListener('click', () => {
        closeModals();
        playlist = [{
          name: entry.title,
          subtitle: entry.subtitle || 'Offline file',
          eyebrow: entry.eyebrow || 'OFFLINE MEDIA',
          target: entry.filePath,
          jfItemId: null,
          resumeMs: 0,
        }];
        playIndex(0, false);
      });
      actions.appendChild(playBtn);
    }

    if (!active) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ghost-btn small';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => {
        vlc.deleteDownload(entry.dlId != null ? entry.dlId : -1, entry.filePath || '');
        downloads = downloads.filter(d => d.id !== entry.id);
        saveDownloads();
        updateDownloadUI();
        showAppToast('Download deleted');
      });
      actions.appendChild(delBtn);
    }

    top.append(info, actions);
    row.appendChild(top);

    if (active) {
      const bar = document.createElement('div');
      bar.className = 'dl-bar';
      const fill = document.createElement('div');
      fill.className = 'dl-bar-fill';
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      row.appendChild(bar);
    }
    jfDownloadsList.appendChild(row);
  });
}

function openDownloadsModal() {
  pollDownloads();
  renderDownloadsList();
  jfDownloadsModal.classList.remove('hidden');
}

// --- Card Touch Gestures (Short Press Play / Long Press Info) ---

function bindCardTouchGestures(card, item) {
  let pressTimer = null;
  let longPressed = false;
  let moved = false;
  let startX = 0;
  let startY = 0;

  const clearPress = () => {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    card.classList.remove('pressing');
  };

  card.addEventListener('touchstart', (e) => {
    if (!e.touches || e.touches.length !== 1) return;
    longPressed = false;
    moved = false;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    card.classList.add('pressing');
    pressTimer = setTimeout(() => {
      longPressed = true;
      pressTimer = null;
      card.classList.remove('pressing');
      if (navigator.vibrate) navigator.vibrate(25);
      openInfoModal(item);
    }, 420);
  }, { passive: true });

  card.addEventListener('touchmove', (e) => {
    if (!pressTimer || !e.touches || e.touches.length !== 1) return;
    const dx = Math.abs(e.touches[0].clientX - startX);
    const dy = Math.abs(e.touches[0].clientY - startY);
    if (dx > 10 || dy > 10) {
      moved = true;
      clearPress();
    }
  }, { passive: true });

  card.addEventListener('touchend', (e) => {
    clearPress();
    if (longPressed) {
      e.preventDefault();
    }
  });

  card.addEventListener('touchcancel', clearPress);

  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!longPressed) openInfoModal(item);
  });

  card.addEventListener('click', (e) => {
    if (longPressed || moved) {
      e.preventDefault();
      longPressed = false;
      moved = false;
      return;
    }
    if (item.Type === 'Series') {
      openInfoModal(item);
    } else {
      playJellyfinItem(item);
    }
  });
}

// --- Info & Episodes Modal ---

function formatRuntime(ticks) {
  if (!ticks || ticks <= 0) return '';
  const mins = Math.round(ticks / 600000000);
  if (mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function epShortCode(ep) {
  const s = ep.ParentIndexNumber != null ? `S${String(ep.ParentIndexNumber).padStart(2, '0')}` : '';
  const e = ep.IndexNumber != null ? `E${String(ep.IndexNumber).padStart(2, '0')}` : '';
  return `${s}${e}`;
}

function getEpisodeWatchInfo(ep) {
  const ud = (ep && ep.UserData) || {};
  const totalMs = ep && ep.RunTimeTicks ? Math.floor(ep.RunTimeTicks / 10000) : 0;
  const posMs = ud.PlaybackPositionTicks > 0 ? Math.floor(ud.PlaybackPositionTicks / 10000) : 0;
  let pct = 0;
  if (typeof ud.PlayedPercentage === 'number' && ud.PlayedPercentage > 0) {
    pct = Math.max(0, Math.min(100, ud.PlayedPercentage));
  } else if (totalMs > 0 && posMs > 0) {
    pct = Math.max(0, Math.min(100, (posMs / totalMs) * 100));
  }
  if (ud.Played) {
    return { status: 'watched', pct: 100, posMs, totalMs, label: 'Watched' };
  }
  if (posMs > 0 || (pct > 0 && pct < 100)) {
    const rounded = Math.max(1, Math.min(99, Math.round(pct)));
    const leftMin = totalMs > posMs ? Math.max(1, Math.ceil((totalMs - posMs) / 60000)) : 0;
    const detail = totalMs > 0
      ? `${formatTime(posMs)} / ${formatTime(totalMs)}${leftMin > 0 ? ` · ${leftMin}m left` : ''}`
      : formatTime(posMs);
    return { status: 'half', pct: Math.max(2, pct), posMs, totalMs, label: `${rounded}%`, detail };
  }
  return { status: 'unwatched', pct: 0, posMs: 0, totalMs, label: 'Unwatched' };
}

function extractInfoPills(item) {
  const pills = [];
  if (item.ProductionYear) pills.push(String(item.ProductionYear));
  if (item.OfficialRating) pills.push(item.OfficialRating);
  if (typeof item.CommunityRating === 'number' && item.CommunityRating > 0) {
    pills.push(`★ ${item.CommunityRating.toFixed(1)}`);
  }
  const rt = formatRuntime(item.RunTimeTicks);
  if (rt) pills.push(rt);

  const src = item.MediaSources && item.MediaSources[0];
  if (src) {
    const vStream = Array.isArray(src.MediaStreams)
      ? src.MediaStreams.find(s => s.Type === 'Video')
      : null;
    if (vStream) {
      let resTag = '';
      if (vStream.Height >= 2000 || vStream.Width >= 3800) resTag = '4K';
      else if (vStream.Height >= 1000 || vStream.Width >= 1800) resTag = '1080p';
      else if (vStream.Height >= 680 || vStream.Width >= 1200) resTag = '720p';
      else if (vStream.Height > 0) resTag = `${vStream.Height}p`;
      const codec = vStream.Codec ? vStream.Codec.toUpperCase() : '';
      const combo = [resTag, codec].filter(Boolean).join(' · ');
      if (combo) pills.push(combo);
    }
    const container = src.Container ? src.Container.split(',')[0].trim().toUpperCase() : '';
    const sizeStr = src.Size > 0 ? formatBytes(src.Size) : '';
    const fileTag = [container, sizeStr].filter(Boolean).join(' · ');
    if (fileTag) pills.push(fileTag);
  }

  if (Array.isArray(item.Genres)) {
    item.Genres.slice(0, 2).forEach(g => pills.push(g));
  }
  return pills;
}

function renderInfoModalContent(item) {
  const lbl = formatItemLabel(item);
  const bg = jf.backdropUrl(item, 1000);
  const isSeries = item.Type === 'Series';

  infoBanner.style.backgroundImage = bg ? `url("${bg}")` : 'none';
  infoEyebrow.textContent = isSeries ? 'SERIES' : item.Type === 'Episode' ? 'EPISODE' : 'MOVIE';
  infoTitle.textContent = lbl.title;
  infoOverview.textContent = item.Overview || 'No description available.';

  infoMeta.innerHTML = '';
  extractInfoPills(item).forEach((text) => {
    const pill = document.createElement('span');
    pill.className = 'info-meta-pill';
    pill.textContent = text;
    infoMeta.appendChild(pill);
  });

  if (isSeries && item.UserData) {
    if (item.UserData.Played) {
      const p = document.createElement('span');
      p.className = 'info-meta-pill';
      p.textContent = '✓ All Watched';
      infoMeta.appendChild(p);
    } else if (typeof item.UserData.UnplayedItemCount === 'number') {
      const p = document.createElement('span');
      p.className = 'info-meta-pill';
      p.textContent = `${item.UserData.UnplayedItemCount} unwatched`;
      infoMeta.appendChild(p);
    }
  }

  infoPlayBtn.textContent = isSeries
    ? 'Play'
    : getResumeMs(item) > 0
      ? `Resume · ${formatTime(getResumeMs(item))}`
      : 'Play';
  infoDownloadBtn.classList.toggle('hidden', isSeries);
  updateInfoModalDownloadUI();
}

function updateInfoModalDownloadUI() {
  if (!activeInfoItem || activeInfoItem.Type === 'Series') {
    infoDlWrap.classList.add('hidden');
    return;
  }
  const entry = findDownload(activeInfoItem.Id);
  if (!entry) {
    infoDownloadBtn.textContent = 'Download';
    infoDlWrap.classList.add('hidden');
    return;
  }
  if (isDlActive(entry)) {
    const pct = dlPct(entry);
    infoDownloadBtn.textContent = `Downloading ${pct}%`;
    const denom = entry.total > 0 ? entry.total : (entry.estimatedTotal || 0);
    infoDlText.textContent = denom > 0
      ? `Downloading ${pct}% · ${formatBytes(entry.downloaded)} / ${formatBytes(denom)}`
      : `Downloading · ${formatBytes(entry.downloaded)}`;
    infoDlFill.style.width = `${pct}%`;
    infoDlCancelBtn.textContent = 'Cancel';
    infoDlWrap.classList.remove('hidden');
  } else if (entry.status === 'completed') {
    infoDownloadBtn.textContent = 'Saved ✓';
    infoDlText.textContent = `Saved offline · ${formatBytes(entry.downloaded || entry.total)}`;
    infoDlFill.style.width = '100%';
    infoDlCancelBtn.textContent = 'Manage';
    infoDlWrap.classList.remove('hidden');
  } else if (entry.status === 'error') {
    infoDownloadBtn.textContent = 'Retry Download';
    infoDlText.textContent = entry.error || 'Download failed';
    infoDlFill.style.width = '0%';
    infoDlCancelBtn.textContent = 'Dismiss';
    infoDlWrap.classList.remove('hidden');
  } else {
    infoDownloadBtn.textContent = 'Download';
    infoDlWrap.classList.add('hidden');
  }
}

async function loadInfoSeasons(seriesId, highlightSeasonId = null, highlightEpisodeId = null, parentReqId = infoReqSeq) {
  infoEpisodesSection.classList.remove('hidden');
  infoSeasonTabs.innerHTML = '';
  infoSeasonSummary.textContent = '';
  infoEpisodeList.innerHTML = '<div class="loading-inline"><div class="spinner"></div><span>Loading seasons...</span></div>';
  activeInfoEpisodes = [];
  activeInfoPlayTarget = null;

  try {
    const seasons = await jf.getSeasons(seriesId);
    if (parentReqId !== infoReqSeq || jfInfoModal.classList.contains('hidden')) return;
    if (!seasons || seasons.length === 0) {
      infoEpisodeList.innerHTML = '<div style="padding:12px;color:var(--text-secondary);font-size:12.5px;">No seasons found.</div>';
      return;
    }

    let initialIdx = 0;
    if (highlightSeasonId) {
      const matchIdx = seasons.findIndex(s => s.Id === highlightSeasonId);
      if (matchIdx >= 0) initialIdx = matchIdx;
    } else {
      const s1 = seasons.findIndex(s => s.IndexNumber === 1);
      if (s1 >= 0) initialIdx = s1;
    }

    seasons.forEach((season, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `season-tab ${idx === initialIdx ? 'active' : ''}`;
      btn.textContent = season.Name || `Season ${idx + 1}`;
      btn.addEventListener('click', () => {
        infoSeasonTabs.querySelectorAll('.season-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        loadInfoEpisodes(seriesId, season.Id, highlightEpisodeId, parentReqId);
      });
      infoSeasonTabs.appendChild(btn);
    });

    loadInfoEpisodes(seriesId, seasons[initialIdx].Id, highlightEpisodeId, parentReqId);
  } catch (err) {
    if (parentReqId === infoReqSeq) {
      infoEpisodeList.innerHTML = `<div style="padding:12px;color:var(--text-secondary);font-size:12.5px;">${err.message}</div>`;
    }
  }
}

async function loadInfoEpisodes(seriesId, seasonId, highlightEpisodeId = null, parentReqId = infoReqSeq) {
  const epReqId = ++infoEpReqSeq;
  infoEpisodeList.innerHTML = '<div class="loading-inline"><div class="spinner"></div><span>Loading episodes...</span></div>';
  infoSeasonSummary.textContent = '';

  try {
    const episodes = await jf.getEpisodes(seriesId, seasonId);
    if (parentReqId !== infoReqSeq || epReqId !== infoEpReqSeq || jfInfoModal.classList.contains('hidden')) return;

    activeInfoEpisodes = episodes || [];
    infoEpisodeList.innerHTML = '';
    if (activeInfoEpisodes.length === 0) {
      infoEpisodeList.innerHTML = '<div style="padding:12px;color:var(--text-secondary);font-size:12.5px;">No episodes in this season.</div>';
      return;
    }

    let watchedCount = 0;
    let halfCount = 0;
    let resumeCandidate = null;
    let nextUnwatched = null;

    activeInfoEpisodes.forEach((ep, idx) => {
      const w = getEpisodeWatchInfo(ep);
      if (w.status === 'watched') watchedCount++;
      else if (w.status === 'half') {
        halfCount++;
        if (!resumeCandidate) resumeCandidate = { ep, idx, w };
      } else if (!nextUnwatched) {
        nextUnwatched = { ep, idx, w };
      }

      const row = document.createElement('div');
      row.className = `info-ep-row ${highlightEpisodeId && ep.Id === highlightEpisodeId ? 'current' : ''}`;

      const main = document.createElement('div');
      main.className = 'info-ep-main';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'info-ep-thumb';
      const thumbUrl = jf.cardImageUrl(ep, true);
      if (thumbUrl) {
        const img = document.createElement('img');
        img.src = thumbUrl;
        img.loading = 'lazy';
        img.alt = '';
        thumbWrap.appendChild(img);
      }
      if (w.status === 'watched') {
        const badge = document.createElement('span');
        badge.className = 'ep-watched-badge';
        badge.textContent = '✓';
        thumbWrap.appendChild(badge);
      }
      if (w.status === 'half' && w.pct > 0) {
        const bar = document.createElement('div');
        bar.className = 'jf-progress-bar';
        const fill = document.createElement('div');
        fill.className = 'jf-progress-fill';
        fill.style.width = `${w.pct.toFixed(1)}%`;
        bar.appendChild(fill);
        thumbWrap.appendChild(bar);
      }

      const meta = document.createElement('div');
      meta.className = 'info-ep-meta';

      const titleRow = document.createElement('div');
      titleRow.className = 'info-ep-title-row';
      const titleEl = document.createElement('div');
      titleEl.className = 'info-ep-title';
      const epNum = ep.IndexNumber != null ? `${ep.IndexNumber}. ` : '';
      titleEl.textContent = `${epNum}${ep.Name}`;
      const rtEl = document.createElement('span');
      rtEl.className = 'info-ep-runtime';
      rtEl.textContent = formatRuntime(ep.RunTimeTicks);
      titleRow.append(titleEl, rtEl);

      const statusRow = document.createElement('div');
      statusRow.className = 'info-ep-status-row';
      const statePill = document.createElement('span');
      statePill.className = `ep-state-pill ${w.status}`;
      statePill.textContent = w.status === 'watched' ? '✓ Watched' : w.status === 'half' ? `${w.label} watched` : 'Unwatched';
      statusRow.appendChild(statePill);
      if (w.status === 'half' && w.detail) {
        const progText = document.createElement('span');
        progText.className = 'ep-prog-text';
        progText.textContent = w.detail;
        statusRow.appendChild(progText);
      }

      const descEl = document.createElement('div');
      descEl.className = 'info-ep-desc';
      descEl.textContent = ep.Overview || 'No episode description.';
      meta.append(titleRow, statusRow, descEl);

      const dlEntry = findDownload(ep.Id);
      const dlDone = dlEntry && dlEntry.status === 'completed';
      const dlActive = isDlActive(dlEntry);
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = `ep-dl-btn ${dlDone ? 'done' : ''}`;
      dlBtn.dataset.dlEp = ep.Id;
      dlBtn.textContent = dlDone ? 'Saved ✓' : dlActive ? `${dlPct(dlEntry)}%` : 'Save';
      dlBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const cur = findDownload(ep.Id);
        if (cur && (cur.status === 'completed' || isDlActive(cur))) openDownloadsModal();
        else openQualityModal(ep);
      });

      main.append(thumbWrap, meta, dlBtn);
      row.appendChild(main);

      const dlBar = document.createElement('div');
      dlBar.className = `info-ep-dl-bar ${dlActive ? '' : 'hidden'}`;
      dlBar.dataset.dlEpBar = ep.Id;
      const dlFill = document.createElement('div');
      dlFill.className = 'dl-bar-fill';
      dlFill.style.width = `${dlActive ? dlPct(dlEntry) : 0}%`;
      dlBar.appendChild(dlFill);
      row.appendChild(dlBar);

      row.addEventListener('click', () => playJellyfinItem(ep, activeInfoEpisodes, idx));
      infoEpisodeList.appendChild(row);
    });

    const summaryParts = [`${watchedCount}/${activeInfoEpisodes.length} watched`];
    if (halfCount > 0) summaryParts.push(`${halfCount} in progress`);
    infoSeasonSummary.textContent = summaryParts.join(' · ');

    if (activeInfoItem && activeInfoItem.Type === 'Series') {
      const target = resumeCandidate || nextUnwatched || { ep: activeInfoEpisodes[0], idx: 0, w: getEpisodeWatchInfo(activeInfoEpisodes[0]) };
      activeInfoPlayTarget = target;
      const code = epShortCode(target.ep);
      if (target.w.status === 'half') infoPlayBtn.textContent = `Resume ${code} · ${formatTime(target.w.posMs)}`;
      else if (watchedCount === activeInfoEpisodes.length) infoPlayBtn.textContent = `Rewatch ${code}`;
      else infoPlayBtn.textContent = `Play ${code}`;
    }
  } catch (err) {
    if (parentReqId === infoReqSeq && epReqId === infoEpReqSeq) {
      infoEpisodeList.innerHTML = `<div style="padding:12px;color:var(--text-secondary);font-size:12.5px;">${err.message}</div>`;
    }
  }
}

async function openInfoModal(item) {
  if (!item) return;
  activeInfoItem = item;
  activeInfoEpisodes = [];
  activeInfoPlayTarget = null;
  const reqId = ++infoReqSeq;
  infoEpReqSeq++;

  renderInfoModalContent(item);
  jfInfoModal.classList.remove('hidden');

  const seriesId = item.Type === 'Series' ? item.Id : item.SeriesId;
  if (seriesId && jf.isConnected()) {
    loadInfoSeasons(seriesId, item.SeasonId || null, item.Type === 'Episode' ? item.Id : null, reqId);
  } else {
    infoEpisodesSection.classList.add('hidden');
  }

  if (jf.isConnected() && item.Id) {
    try {
      const full = await jf.getItemDetails(item.Id);
      if (reqId === infoReqSeq && full && activeInfoItem && activeInfoItem.Id === item.Id && !jfInfoModal.classList.contains('hidden')) {
        activeInfoItem = { ...item, ...full };
        renderInfoModalContent(activeInfoItem);
      }
    } catch (_) {}
  }
}

// --- Home & Search ---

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
  updateHeroDownloadBtn();
  jfHero.classList.toggle('hidden', !settings.showHero);
}

async function loadJellyfinHome(isManualRefresh = false, forceSkeleton = false) {
  if (!jf.isConnected()) {
    renderJfDisconnected();
    return;
  }
  const reqId = ++homeLoadSeq;
  const serverLabel = jf.session.serverName || 'server';
  const hasContent = Boolean(jfRows.querySelector('.jf-row-track'));

  setRefreshSpinning(true);
  setBgTask('home', isManualRefresh ? `Refreshing ${serverLabel}...` : `Loading ${serverLabel}...`);
  if (!hasContent || forceSkeleton) {
    renderHomeSkeleton(serverLabel);
  } else if (isManualRefresh) {
    showAppToast(`Refreshing ${serverLabel}...`);
  }

  try {
    const data = await jf.getHomeData();
    if (reqId !== homeLoadSeq) return;
    setRefreshSpinning(false);
    clearBgTask('home');

    const featured = data.resume[0] || data.nextUp[0] || data.movies[0] || data.shows[0] || null;
    renderJfHero(featured);
    jfRows.innerHTML = '';
    const built = [
      buildJfRow('Continue Watching', data.resume, true),
      buildJfRow('Next Up', data.nextUp, true),
      buildJfRow('Recently Added Movies', data.movies, false),
      buildJfRow('Recently Added Shows', data.shows, false),
    ].filter(Boolean);

    if (built.length > 0) {
      built.forEach(r => jfRows.appendChild(r));
    } else {
      jfRows.innerHTML = '<div class="jf-empty"><p>No movies or shows found on this server.</p></div>';
    }

    if (isManualRefresh) showAppToast(`Loaded ${serverLabel}`);
  } catch (err) {
    if (reqId !== homeLoadSeq) return;
    setRefreshSpinning(false);
    clearBgTask('home');
    jfHero.classList.add('hidden');
    jfRows.innerHTML = `
      <div class="jf-empty">
        <p>${err.message}</p>
        <div class="jf-empty-actions">
          <button type="button" class="primary-btn" id="jfRetryLoadBtn">Retry</button>
          <button type="button" class="ghost-btn small" id="jfRetryBtn">Servers</button>
        </div>
      </div>
    `;
    const retryBtn = document.getElementById('jfRetryLoadBtn');
    if (retryBtn) retryBtn.addEventListener('click', () => loadJellyfinHome(true, true));
    const srvBtn = document.getElementById('jfRetryBtn');
    if (srvBtn) srvBtn.addEventListener('click', () => openJfLoginModal(false));
    if (isManualRefresh) showAppToast(err.message, true);
  }
}

async function runJfSearch(query) {
  if (!jf.isConnected()) return;
  if (!query.trim()) {
    clearBgTask('search');
    loadJellyfinHome(false);
    return;
  }
  const reqId = ++searchReqSeq;
  setBgTask('search', `Searching "${query.trim()}"...`);
  jfHero.classList.add('hidden');
  jfRows.innerHTML = '<div class="loading-block"><div class="spinner"></div><span>Searching library...</span></div>';
  try {
    const items = await jf.search(query.trim());
    if (reqId !== searchReqSeq) return;
    clearBgTask('search');
    jfRows.innerHTML = '';
    const row = buildJfRow(`Results for "${query.trim()}"`, items, false);
    if (row) jfRows.appendChild(row);
    else jfRows.innerHTML = '<div class="jf-empty">No matching shows or movies.</div>';
  } catch (err) {
    if (reqId !== searchReqSeq) return;
    clearBgTask('search');
    jfRows.innerHTML = `<div class="jf-empty">${err.message}</div>`;
  }
}

// --- Status Polling, Verified Resume & Intro/Outro Skipper ---

function updateSkipSegmentUI(timeMs) {
  const seg = activeSegments.find(s => timeMs >= s.startMs && timeMs < s.endMs - 1000) || null;
  currentVisibleSegment = seg;
  if (!seg) {
    skipSegmentBtn.classList.add('hidden');
    return;
  }

  const segKey = `${activeJfItem || 'local'}_${seg.type}_${seg.startMs}`;
  if (seg.type === 'intro' && settings.autoSkipIntro && autoSkippedIntroKey !== segKey) {
    autoSkippedIntroKey = segKey;
    vlc.setTime(seg.endMs);
    showToast('Skipped Intro');
    skipSegmentBtn.classList.add('hidden');
    return;
  }

  const hasNextEp = currentIndex >= 0 && currentIndex + 1 < playlist.length;
  let label = 'Skip';
  if (seg.type === 'intro') label = 'Skip Intro';
  else if (seg.type === 'recap') label = 'Skip Recap';
  else if (seg.type === 'preview') label = 'Skip Preview';
  else if (seg.type === 'outro') label = hasNextEp ? 'Next Episode →' : 'Skip Credits';
  else label = 'Skip Segment';

  skipSegmentBtn.textContent = label;
  skipSegmentBtn.classList.remove('hidden');
}

function pollStatus() {
  if (playerView.classList.contains('hidden')) return;
  try {
    const st = JSON.parse(vlc.getStatus());
    const prevEnded = lastStatus && lastStatus.state === 'ended';
    lastStatus = st;

    if (pendingResumeMs > 0) {
      const now = Date.now();
      if (now > resumeDeadlineAt || resumeAttempts >= 6) {
        pendingResumeMs = 0;
      } else if (st.length_ms > 0 && (st.state === 'playing' || st.state === 'paused')) {
        const clampedTarget = Math.min(pendingResumeMs, Math.max(0, st.length_ms - 5000));
        if (Math.abs(st.time_ms - clampedTarget) <= 8000) {
          pendingResumeMs = 0;
          showToast(`Resumed at ${formatTime(clampedTarget)}`);
        } else if (st.is_seekable && (now - lastResumeAttemptAt >= 900)) {
          lastResumeAttemptAt = now;
          resumeAttempts++;
          vlc.setTime(clampedTarget);
        }
      }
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

    if (st.length_ms > 0 && st.chapters && st.chapters.length > 0) {
      if (st.chapters.length > 1 && chapterMarkers.children.length === 0) {
        st.chapters.forEach(ch => {
          if (ch.time_offset_ms <= 0 || ch.time_offset_ms >= st.length_ms) return;
          const tick = document.createElement('div');
          tick.className = 'chapter-marker';
          tick.style.left = `${((ch.time_offset_ms / st.length_ms) * 100).toFixed(2)}%`;
          chapterMarkers.appendChild(tick);
        });
      }
      if (!chapterSegmentsDerived && activeSegments.length === 0) {
        chapterSegmentsDerived = true;
        const fromChapters = deriveChapterSegments(st.chapters, st.length_ms);
        if (fromChapters.length > 0) activeSegments = fromChapters;
      }
    }

    if (st.state === 'playing' || st.state === 'paused') {
      updateSkipSegmentUI(st.time_ms);
    }

    speedBtn.textContent = `${st.rate.toFixed(2).replace(/\.00$/, '.0')}x`;
    const activeSub = (st.sub_tracks || []).find(t => t.id === st.sub_track);
    subBtn.textContent = activeSub && activeSub.id !== -1 ? `CC: ${activeSub.name.slice(0, 7)}` : 'CC: Off';

    if (st.state === 'ended' && !prevEnded) {
      handlePlaybackEnded();
    }
  } catch (_) {}
}

// --- Scrubber & Player Event Listeners ---

function scrubToClientX(clientX) {
  pendingResumeMs = 0;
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

skipSegmentBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!currentVisibleSegment) return;
  const seg = currentVisibleSegment;
  skipSegmentBtn.classList.add('hidden');
  currentVisibleSegment = null;
  if (seg.type === 'outro' && currentIndex >= 0 && currentIndex + 1 < playlist.length) {
    advanceToNextEpisode(false);
    return;
  }
  pendingResumeMs = 0;
  vlc.setTime(seg.endMs);
  showToast(seg.type === 'outro' ? 'Skipped Credits' : 'Skipped');
});

document.getElementById('backToLibBtn').addEventListener('click', showLibrary);
pipBtn.addEventListener('click', () => { if (vlc.enterPip) vlc.enterPip(); });
document.getElementById('playBtn').addEventListener('click', () => { vlc.togglePause(); resetHudTimer(); });
document.getElementById('back10Btn').addEventListener('click', () => { pendingResumeMs = 0; vlc.seekRelative(-10000); showToast('-10s'); resetHudTimer(); });
document.getElementById('fwd10Btn').addEventListener('click', () => { pendingResumeMs = 0; vlc.seekRelative(10000); showToast('+10s'); resetHudTimer(); });
prevBtn.addEventListener('click', () => { goToPrevEpisode(); resetHudTimer(); });
nextBtn.addEventListener('click', () => { advanceToNextEpisode(false); resetHudTimer(); });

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

// --- Library & Modal Event Listeners ---

bgStatusPill.addEventListener('click', () => {
  if (bgTasks.has('serverAdd') || bgTasks.has('serverSwitch')) {
    openJfLoginModal(bgTasks.has('serverAdd'));
  }
});

jfAccountBtn.addEventListener('click', () => openJfLoginModal(false));
openAddServerBtn.addEventListener('click', showServerAddView);
backToServerListBtn.addEventListener('click', showServerListView);
cancelAddServerBtn.addEventListener('click', showServerListView);
backFromRenameBtn.addEventListener('click', showServerListView);
cancelRenameBtn.addEventListener('click', showServerListView);

saveRenameBtn.addEventListener('click', () => {
  const newName = renameServerInput.value.trim();
  if (!newName || !renamingServerId) return;
  jf.renameSavedServer(renamingServerId, newName);
  renamingServerId = null;
  updateJfAccountUI();
  showServerListView();
  showAppToast('Server renamed');
});

jfSettingsBtn.addEventListener('click', () => {
  syncSettingsUI();
  jfSettingsModal.classList.remove('hidden');
});

jfRefreshBtn.addEventListener('click', () => {
  if (jf.isConnected()) {
    loadJellyfinHome(true, false);
  } else {
    showAppToast('Pick or add a Jellyfin server first');
    openJfLoginModal(false);
  }
});

jfHeroPlayBtn.addEventListener('click', () => { if (heroItem) handleJfCardClick(heroItem); });
jfDownloadsBtn.addEventListener('click', openDownloadsModal);

jfHeroDownloadBtn.addEventListener('click', () => {
  if (!heroItem || heroItem.Type === 'Series') return;
  const entry = findDownload(heroItem.Id);
  if (entry && (entry.status === 'completed' || isDlActive(entry))) openDownloadsModal();
  else openQualityModal(heroItem);
});

jfHeroInfoBtn.addEventListener('click', () => {
  if (heroItem) openInfoModal(heroItem);
});

infoPlayBtn.addEventListener('click', () => {
  if (!activeInfoItem) return;
  if (activeInfoItem.Type === 'Series') {
    if (activeInfoPlayTarget && activeInfoEpisodes.length > 0) {
      playJellyfinItem(activeInfoPlayTarget.ep, activeInfoEpisodes, activeInfoPlayTarget.idx);
    }
  } else {
    playJellyfinItem(activeInfoItem);
  }
});

infoDownloadBtn.addEventListener('click', () => {
  if (!activeInfoItem || activeInfoItem.Type === 'Series') return;
  const entry = findDownload(activeInfoItem.Id);
  if (entry && (entry.status === 'completed' || isDlActive(entry))) {
    closeModalEl(jfInfoModal);
    openDownloadsModal();
  } else {
    openQualityModal(activeInfoItem);
  }
});

infoDlCancelBtn.addEventListener('click', () => {
  if (!activeInfoItem) return;
  const entry = findDownload(activeInfoItem.Id);
  if (!entry) return;
  if (isDlActive(entry)) {
    if (entry.dlId >= 0) vlc.cancelDownload(entry.dlId);
    downloads = downloads.filter(d => d.id !== entry.id);
    saveDownloads();
    updateDownloadUI();
  } else if (entry.status === 'completed') {
    closeModalEl(jfInfoModal);
    openDownloadsModal();
  } else {
    downloads = downloads.filter(d => d.id !== entry.id);
    saveDownloads();
    updateDownloadUI();
  }
});

jfHeroEpisodesBtn.addEventListener('click', () => {
  if (!heroItem) return;
  const target = heroItem.Type === 'Series'
    ? heroItem
    : { Id: heroItem.SeriesId, Name: heroItem.SeriesName || heroItem.Name, Overview: heroItem.Overview || '' };
  openInfoModal(target);
});

jfSearchInput.addEventListener('input', () => {
  clearTimeout(jfSearchTimer);
  jfSearchTimer = setTimeout(() => runJfSearch(jfSearchInput.value), 350);
});

jfSignInSubmitBtn.addEventListener('click', async () => {
  const customName = jfServerNameInput.value.trim();
  const server = jfServerInput.value.trim();
  const user = jfUserInput.value.trim();
  const pass = jfPassInput.value;
  if (!server || !user) {
    jfLoginError.textContent = 'Enter your server URL and username.';
    jfLoginError.classList.remove('hidden');
    return;
  }

  const mySeq = ++serverConnectSeq;
  const displayLabel = customName || server;
  isAddingServer = true;
  jfLoginError.classList.add('hidden');
  jfConnectHint.classList.remove('hidden');
  jfSignInSubmitBtn.disabled = true;
  jfSignInSubmitBtn.innerHTML = '<span class="spinner sm"></span><span>Connecting...</span>';
  setBgTask('serverAdd', `Connecting to ${displayLabel}...`);

  try {
    const session = await jf.login(server, user, pass, customName, false);
    const stillLatest = mySeq === serverConnectSeq;

    if (stillLatest) {
      jf.saveSession(session);
      updateJfAccountUI();
      if (!jfLoginModal.classList.contains('hidden')) {
        closeModalEl(jfLoginModal);
      }
      showAppToast(`Connected to ${session.serverName}`);
      loadJellyfinHome(false, true);
    } else {
      showAppToast(`Saved ${session.serverName}`);
      if (!jfLoginModal.classList.contains('hidden')) {
        renderSavedServersList();
      }
    }
  } catch (err) {
    if (!jfLoginModal.classList.contains('hidden') && !serverAddView.classList.contains('hidden')) {
      jfLoginError.textContent = err.message;
      jfLoginError.classList.remove('hidden');
    } else {
      showAppToast(`${displayLabel}: ${err.message}`, true);
    }
  } finally {
    isAddingServer = false;
    clearBgTask('serverAdd');
    jfConnectHint.classList.add('hidden');
    jfSignInSubmitBtn.disabled = false;
    jfSignInSubmitBtn.textContent = 'Connect & Save';
  }
});

jfSignOutBtn.addEventListener('click', () => {
  serverConnectSeq++;
  connectingServerId = null;
  clearBgTask('serverSwitch');
  jf.clearSession();
  updateJfAccountUI();
  renderSavedServersList();
  renderJfDisconnected();
  showAppToast('Disconnected');
});

// Settings Controls
themeSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  settings.theme = btn.dataset.val;
  saveSettings();
});

accentSwatches.addEventListener('click', (e) => {
  const btn = e.target.closest('.swatch-btn');
  if (!btn) return;
  settings.accent = btn.dataset.val;
  saveSettings();
});

posterSizeSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  settings.posterSize = btn.dataset.val;
  saveSettings();
});

cardRadiusSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  settings.cardRadius = btn.dataset.val;
  saveSettings();
});

toggleHeroSwitch.addEventListener('change', () => {
  settings.showHero = toggleHeroSwitch.checked;
  saveSettings();
});

toggleAutoSkipSwitch.addEventListener('change', () => {
  settings.autoSkipIntro = toggleAutoSkipSwitch.checked;
  saveSettings();
});

toggleAutoNextSwitch.addEventListener('change', () => {
  settings.autoNext = toggleAutoNextSwitch.checked;
  saveSettings();
});

// Foolproof Modal Close (X buttons + Intentional Tap Outside Backdrop)
document.addEventListener('pointerdown', (e) => {
  backdropDownTarget = e.target.classList && e.target.classList.contains('modal-backdrop')
    ? e.target
    : null;
}, { passive: true });

document.addEventListener('click', (e) => {
  const closeBtn = e.target.closest('.modal-close');
  if (closeBtn) {
    e.preventDefault();
    e.stopPropagation();
    const parentBackdrop = closeBtn.closest('.modal-backdrop');
    if (parentBackdrop) closeModalEl(parentBackdrop);
    else closeModals();
    return;
  }
  if (e.target.classList && e.target.classList.contains('modal-backdrop') && backdropDownTarget === e.target) {
    e.preventDefault();
    closeModalEl(e.target);
  }
  backdropDownTarget = null;
});

// --- Boot ---

bindGlobalTapFeedback();
loadSettings();
loadDownloads();
jf.loadSession();
updateJfAccountUI();
if (jf.isConnected()) loadJellyfinHome(false, true);
else renderJfDisconnected();
setInterval(pollStatus, 300);
setInterval(pollDownloads, 1000);

window.onAndroidBack = function () {
  if (!jfQualityModal.classList.contains('hidden')) {
    closeModalEl(jfQualityModal);
    return true;
  }
  if (!jfLoginModal.classList.contains('hidden')) {
    if (!serverAddView.classList.contains('hidden') || !serverRenameView.classList.contains('hidden')) {
      showServerListView();
      return true;
    }
    closeModalEl(jfLoginModal);
    return true;
  }
  if (hasOpenModal()) {
    closeModals();
    return true;
  }
  if (!playerView.classList.contains('hidden')) {
    showLibrary();
    return true;
  }
  return false;
};

window.onAndroidMediaAction = function (action) {
  if (action === 'next') {
    if (currentIndex >= 0 && currentIndex + 1 < playlist.length) advanceToNextEpisode(false);
    else vlc.seekRelative(10000);
  } else if (action === 'prev') {
    if (currentIndex > 0) goToPrevEpisode();
    else vlc.seekRelative(-10000);
  }
};