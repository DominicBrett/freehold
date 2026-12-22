// FREEHOLD — application controller (menus, lobby, in-game HUD).
import { BoardView, coastRadius, colorHex } from '../render/scene.js';
import { avatarHTML, esc, resIcon, teamAttrs } from './markup.js';
import { displayName, offensive, safeName, chatText } from '../game/moderation.js';
import { credits } from './credits.js';
import { saveResult } from './history.js';
import { saveGame, rememberTable, forgetGame, savedGames } from './saves.js';
import { DiceTray } from '../render/dice.js';
import { diceChart, showRecords } from './records.js';
import { GEO } from '../game/board.js';
import {
  RESOURCES, RESOURCE_INFO, TERRAIN, COSTS, PIECE_LIMITS, DEV_INFO, PLAYER_COLORS, handTotal, isVPCard,
  BANK_PER_RESOURCE, WIN_POINTS, emptyHand, DEFAULT_COLORS, BOT_LEVELS, DEFAULT_BOT_DIFFICULTY, botLevel,
} from '../game/constants.js';
import {
  validSettlementSpots, validRoadSpots, validCitySpots, validRaiderHexes, stealTargets,
  tradeRatios, playableDev, piecesLeft, publicVP, totalVP, describeSub, canAfford, hasTradePartner, canBuildFreeRoad,
} from '../game/rules.js';
import { Directory, HostSession, ClientSession, TURN_TIMERS, DEFAULT_TURN_TIMER } from '../net/session.js';
import { TutorialSession, lessons, matchesLesson } from '../net/tutorial.js';
import { icon, crest, hourglass, tilePosition } from '../ui/icons.js';
import { actionEmblem } from '../ui/commands.js';
import { portrait, AVATARS, AVATAR_COUNT } from '../ui/avatars.js';
import { audio } from '../audio/audio.js';
import { devCardHTML } from '../ui/cards.js';
import { Updates } from './updates.js';
import { version as VERSION } from '../../package.json';

const REJOIN_TIMEOUT_MS = 12000;
const $ = (sel, root = document) => root.querySelector(sel);
const ui = $('#ui');
const modalRoot = $('#modal-root');
const turnClock = `<div class="turn-clock" data-clock role="timer" hidden>
  ${hourglass}<div><small></small><b></b></div>
  <span class="clock-track" aria-hidden="true"><i></i></span>
</div>`;

// --------------------------------------------------------------------------
// helpers
// --------------------------------------------------------------------------
function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem('freehold.profile') || 'null');
    if (p?.name) return { ...p, name: safeName(p.name) };
  } catch {}
  const names = ['Wanderer', 'Pioneer', 'Settler', 'Voyager', 'Drifter', 'Homesteader'];
  const profile = {
    name: names[Math.floor(Math.random() * names.length)] + ' ' + Math.floor(10 + Math.random() * 90),
    avatar: Math.floor(Math.random() * AVATAR_COUNT),
    color: DEFAULT_COLORS[Math.floor(Math.random() * DEFAULT_COLORS.length)],
  };
  saveProfile(profile);
  return profile;
}

function saveProfile(p) {
  try { localStorage.setItem('freehold.profile', JSON.stringify(p)); } catch {}
}

function toast(text, { big = false, err = false, life = 2.6 } = {}) {
  const el = document.createElement('div');
  el.className = `toast${big ? ' big' : ''}${err ? ' err' : ''}`;
  el.style.setProperty('--life', `${life}s`);
  el.innerHTML = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), (life + 0.5) * 1000);
  return el;
}

function openModal(html, { onMount, onClose, dismissable = true, cls = 'parchment', wide = false, key = null, timed = false } = {}) {
  openQuickTrade(null);
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal ${cls} ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${timed ? turnClock : ''}${html}</div>`;
  if (key) wrap.dataset.key = key;
  const origin = document.activeElement;
  const close = () => {
    if (!wrap.isConnected) return;
    wrap.remove();
    onClose?.();
    queueMicrotask(() => origin?.focus({ preventScroll: true }));
  };
  wrap.close = close;
  if (dismissable) {
    wrap.dismiss = close;
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  }
  modalRoot.appendChild(wrap);
  if (timed) renderClock();

  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  onMount && onMount(wrap.querySelector('.modal'), close);
  return close;
}

function closeKeyedModal(key) {
  modalRoot.querySelectorAll(`[data-key="${key}"]`).forEach((m) => m.close());
}

function closeAllModals() {
  for (const m of [...modalRoot.children].reverse()) m.close();
}

function confirmModal(title, text, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    openModal(`<h2>${title}</h2><p>${text}</p><div class="actions"><button class="btn secondary" data-no>Cancel</button><button class="btn ${danger ? 'danger' : ''}" data-yes>${okLabel}</button></div>`, {
      dismissable: false,
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = () => { close(); resolve(false); };
        m.querySelector('[data-yes]').onclick = () => { close(); resolve(true); };
      },
    });
  });
}

const costHTML = (cost, hand) => Object.entries(cost).map(([r, n]) => {
  const paid = hand ? Math.min(n, hand[r] || 0) : n;
  return resIcon(r).repeat(paid) + `<span class="shortfall">${resIcon(r)}</span>`.repeat(n - paid);
}).join('');

function handToHTML(h) {
  const parts = RESOURCES.filter((r) => h[r] > 0).map((r) => `${h[r]}×${resIcon(r)}`);
  return parts.join(' ') || '—';
}

// --------------------------------------------------------------------------
// app state
// --------------------------------------------------------------------------
const app = {
  profile: loadProfile(),
  directory: null,
  session: null,
  screen: 'title',
  view: null,
  buildMode: null,
  sideTab: 'log',
  unread: new Set(),
  lastSeq: -1,

  myTurnNotified: -1,
};
window.__freehold = app; // for debugging

const canvas = $('#board');
const board = new BoardView(canvas);
try {
  app.centerDice = localStorage.getItem('freehold.centerDice') === 'true';
  app.rollsOpen = localStorage.getItem('freehold.rollsOpen') === 'true';
  app.pauseLobby = localStorage.getItem('freehold.pauseLobby') === 'true';
} catch {}
try { app.chatDisabled = localStorage.getItem('freehold.chatDisabled') === 'true'; } catch { app.chatDisabled = false; }
// Snow starts to fall once a game is on screen, so the first island whitens slowly.
try {
  app.marks = localStorage.getItem('freehold.marks') === 'true';
  app.christmas = localStorage.getItem('freehold.christmas') === 'true';
} catch {}
board.setMarks(!!app.marks);
board.setChristmas(!!app.christmas);
audio.setFestive(!!app.christmas);
board.onPoke = kind => audio.nudge(kind);
board.setAutoRotate(true);
app.board = board;
app.audio = audio;
board.onKraken = cue => audio.kraken(cue);

// Listen at the camera's focus. Surf reaches the ports and falls away inland.
board.controls.addEventListener('change', () => {
  if (app.screen !== 'game') return;
  const { x, z } = board.controls.target;
  const inland = coastRadius(Math.atan2(z, x)) - Math.hypot(x, z);
  const proximity = Math.max(0, Math.min(1, 1 - inland / 2.2));
  audio.setShore(proximity * Math.min(1, 6 / board.controls.getDistance()));
});

// Start music on first interaction (and immediately in Electron)
const kickAudio = () => {
  audio.ensure();
  audio.startMusic();
  window.removeEventListener('pointerdown', kickAudio);
  window.removeEventListener('keydown', kickAudio);
};
window.addEventListener('pointerdown', kickAudio);
window.addEventListener('keydown', kickAudio);
setTimeout(() => { try { audio.ensure(); if (audio.ctx?.state === 'running') audio.startMusic(); } catch {} }, 300);

// global UI sounds
document.addEventListener('click', (e) => {
  const b = e.target.closest('button, .abtn, .lobby-item, .opt, .sw, .rp.click, .steal-opt, .devcard, .tab, .t');
  if (b && !b.disabled && !b.hasAttribute('data-nosound')) audio.play('click');
});

function playerName(view, p) {
  const pl = view.players[p];
  return `<span class="pname" ${teamAttrs(pl.color)}>${esc(pl.name)}</span>`;
}

function formatLog(view, msg) {
  return esc(msg).replace(/\{p(\d)\}/g, (_, i) => playerName(view, Number(i)));
}

// --------------------------------------------------------------------------
// Title screen
// --------------------------------------------------------------------------
function showTitle() {
  app.screen = 'title';
  audio.setShore(0);
  board.running = false;
  closeAllModals();
  board.clearPieces();
  board.setMode(null);
  board.setAutoRotate(true);
  app.modeSig = null;
  let saves = [];
  try { saves = savedGames(); } catch { /* Play is still available without local storage. */ }
  ui.innerHTML = `
    <main class="title-screen">
      <div class="logo">
        <div class="seal">${crest}</div>
        <h1>FREEHOLD</h1>
      </div>
      <nav class="menu">
        ${saves.length ? `<button class="nav-item" data-act="continue">${icon('continue')}Continue game${icon('arrow')}</button>` : ''}
        ${[['online','Play online'],['practice','Play vs bots'],['tutorial','Tutorial'],['rules','How to play'],
          ['stats','Stats'],['history','Match history'],['settings','Settings'],['credits','Credits'],['quit','Quit game']].map(([id,label]) =>
          `<button class="nav-item" data-act="${id}">${icon(id)}${label}${icon('arrow')}</button>`).join('')}
      </nav>
      <button class="profile-chip panel" data-act="profile" title="Edit profile">
        ${avatarHTML(app.profile.avatar, app.profile.color, 46)}
        <span>${esc(app.profile.name)}<small>${esc(AVATARS[app.profile.avatar].name)}</small></span>${icon('edit')}
      </button>
      <div class="version">FREEHOLD &nbsp; / &nbsp; v${VERSION}</div>
      <button class="update-note panel" data-act="update" hidden></button>
      <button class="news panel" data-act="news">
        <span class="still"><img src="./video/whats-new.jpg" alt="">${icon('play')}</span>
        <span>What’s new<small>Watch the film</small></span>
      </button>
    </main>`;
  ui.querySelector('[data-act="online"]').onclick = async () => { if (await canPlayOnline()) showOnline(); };
  ui.querySelector('[data-act="continue"]')?.addEventListener('click', () => showSaves(saves));
  ui.querySelector('[data-act="practice"]').onclick = showPracticeSetup;
  ui.querySelector('[data-act="tutorial"]').onclick = startTutorial;
  ui.querySelector('[data-act="rules"]').onclick = showRules;
  for (const page of ['stats', 'history']) {
    ui.querySelector(`[data-act="${page}"]`).onclick = () => {
      app.screen = 'records';
      showRecords(ui, page, app.profile, showTitle, showPracticeSetup);
    };
  }
  ui.querySelector('[data-act="settings"]').onclick = showSettings;
  ui.querySelector('[data-act="news"]').onclick = showNews;
  ui.querySelector('[data-act="credits"]').onclick = () => openModal(credits(), { key: 'credits', wide: true });
  ui.querySelector('[data-act="quit"]').onclick = () => window.close();
  ui.querySelector('[data-act="profile"]').onclick = () => showProfileEditor();
  ui.querySelector('[data-act="update"]').onclick = showUpdate;
  drawUpdateNote();
  updates.check().then(offerUpdate);
}

// --------------------------------------------------------------------------
// Updates: ask on the title screen, and require the latest version online
// --------------------------------------------------------------------------
const updates = app.updates = new Updates({ current: VERSION, bridge: window.freeholdUpdates });
updates.onChange = () => { drawUpdateNote(); drawUpdate(); };

function drawUpdateNote() {
  const note = ui.querySelector('[data-act="update"]');
  if (!note) return;
  const status = {
    idle: 'Needed to play online',
    downloading: `Downloading… ${updates.percent}%`,
    ready: 'Restart to finish updating',
    failed: 'Download failed',
  }[updates.phase];
  note.hidden = !updates.version;
  note.innerHTML = `${icon('update')}<span>Update to v${updates.version}<small>${status}</small></span>`;
}

// Ask once per release, and never on top of another dialog.
function offerUpdate() {
  if (app.screen === 'title' && !modalRoot.children.length && updates.shouldAsk) showUpdate();
}

function showUpdate() {
  openModal('<div data-update-body></div>', { key: 'update', dismissable: false });
  drawUpdate();
}

function drawUpdate() {
  const body = modalRoot.querySelector('[data-update-body]');
  if (!body) return;
  const { version, phase, percent, portable } = updates;
  if (!version) return closeKeyedModal('update');
  if (phase === 'downloading' && body.dataset.phase === phase) {
    // Leave the button in place so progress can't swallow a click.
    body.querySelector('progress').value = percent;
    body.querySelector('[data-percent]').textContent = `${percent}%`;
    return;
  }
  body.dataset.phase = phase;
  const later = label => `<button class="btn secondary" data-later>${label}</button>`;
  body.innerHTML = {
    idle: `<h2>Update available</h2>
      <p>FREEHOLD v${version} is out, and you have v${VERSION}. You need the latest version to <b>play online</b>. Everything else works without it.</p>
      ${portable ? '<p class="muted">Your browser will download the new portable file. Close this copy and open the new one to finish.</p>' : ''}
      <div class="actions">${later('Not now')}${portable
        ? '<button class="btn" data-open>Download</button>' : '<button class="btn" data-update>Update now</button>'}</div>`,
    downloading: `<h2>Downloading v${version}</h2>
      <progress max="100" value="${percent}"></progress>
      <p><span data-percent>${percent}%</span> <span class="muted">· You can hide this and keep playing.</span></p>
      <div class="actions">${later('Hide')}</div>`,
    ready: `<h2>Update ready</h2>
      <p>FREEHOLD will close, install v${version} and open again.${app.session ? ' This closes your table.' : ''}</p>
      <p class="muted">If you choose Later, it installs when you quit the game.</p>
      <div class="actions">${later('Later')}<button class="btn" data-install>Restart now</button></div>`,
    failed: `<h2>Couldn’t download the update</h2>
      <p>Check your connection and try again, or download v${version} from GitHub in your browser.</p>
      <div class="actions">${later('Not now')}<button class="btn secondary" data-open>Open GitHub</button>
        <button class="btn" data-update>Try again</button></div>`,
  }[phase];
  const close = () => { updates.decline(); closeKeyedModal('update'); };
  body.querySelector('[data-later]').onclick = close;
  body.querySelector('[data-update]')?.addEventListener('click', () => updates.download());
  body.querySelector('[data-open]')?.addEventListener('click', () => { updates.open(); close(); });
  body.querySelector('[data-install]')?.addEventListener('click', e => { e.target.disabled = true; updates.install(); });
}

function explainLock(state) {
  if (state === 'outdated') return showUpdate();
  openModal(`<h2>Couldn’t check for updates</h2>
    <p>Online play needs the latest version, and FREEHOLD couldn’t reach GitHub to check. Try again in a moment. Everything else still works.</p>
    <div class="actions"><button class="btn" data-close>OK</button></div>`);
}

// Call before starting anything online. A game already in progress is never checked.
let checkingOnline = false;
async function canPlayOnline() {
  if (checkingOnline) return false;
  checkingOnline = true;
  const { screen, session } = app;
  let closeWait;
  const wait = setTimeout(() => {
    closeWait = openModal('<h2>Checking for updates…</h2><p><span class="loading"></span></p>', { dismissable: false });
  }, 400);
  const state = await updates.check();
  clearTimeout(wait);
  closeWait?.();
  checkingOnline = false;
  if (app.screen !== screen || app.session !== session) return false; // they moved on
  if (state !== 'current') explainLock(state);
  return state === 'current';
}

// A short film of everything added since the last release.
function showNews() {
  const { muted, master } = audio.settings;
  audio.hush(true);
  openModal(`
    <h2>What’s new</h2>
    <video src="./video/whats-new.mp4" poster="./video/whats-new.jpg" controls autoplay playsinline
      controlslist="nodownload noplaybackrate" disablepictureinpicture></video>
    <div class="actions"><button class="btn" data-close>Close</button></div>`, {
    key: 'news',
    onMount: (m) => {
      const film = m.querySelector('video');
      film.volume = master;
      film.muted = muted;
      film.focus({ preventScroll: true });
    },
    onClose: () => audio.hush(false),
  });
}

function updateRejoinButtons() {
  for (const row of modalRoot.querySelectorAll('[data-rejoin-code]')) {
    const table = app.directory.lobbies.get(row.dataset.rejoinCode);
    row.querySelector('[data-continue]').disabled = !table;
    row.querySelector('[data-progress]').textContent = table ? `Hosted by ${table.host}` : 'No host online';
  }
}

function showSaves(saves) {
  if (saves.some(save => !save.data)) ensureDirectory();
  openModal(`
    <h2>Continue game</h2>
    <div class="save-list">${saves.map(({ lobby, data, savedAt }, i) => {
      const online = !data || data.online;
      const state = data?.state;
      const progress = !data ? '' :
        `${state.phase === 'setup' ? 'Setup' : 'Turn ' + state.turnNumber} · ${state.players.length} players · ${state.winPoints} VP`;
      return `<div class="saved-game" ${!data ? `data-rejoin-code="${esc(lobby.id)}"` : ''}>
        ${icon(online ? 'online' : 'practice')}
        <div><strong>${esc(lobby.name)}${online ? ' · ' + esc(lobby.id) : ''}</strong>
          <small data-progress>${esc(progress)}</small><small>${esc(new Date(savedAt).toLocaleString())}</small>
        </div>
        <button class="btn small" data-continue="${i}">${!data ? 'Rejoin' : online ? 'Reopen' : 'Continue'}</button>
        <button class="forget" data-forget="${i}" title="${data ? 'Delete save' : 'Forget table'}" aria-label="Remove ${esc(lobby.name)}">×</button>
      </div>`;
    }).join('')}</div>
    <div class="actions"><button class="btn secondary" data-close>Back</button></div>`, {
    key: 'saves',
    onMount(m, close) {
      updateRejoinButtons();
      m.querySelectorAll('[data-continue]').forEach(b => b.onclick = async () => {
        const { lobby, data } = saves[b.dataset.continue];
        if (!data) {
          close();
          return lobby.locked ? askPasswordAndJoin(lobby.id, { rejoin: true }) : joinLobby(lobby.id, '', { rejoin: true });
        }
        if (data.online && !await canPlayOnline()) return;
        try {
          const session = HostSession.restore(data, { directory: data.online ? ensureDirectory() : null });
          b.disabled = true;
          await session.open();
          close();
          attachSession(session);
        } catch (e) {
          b.disabled = false;
          toast(esc(e.message), { err: true });
        }
      });
      m.querySelectorAll('[data-forget]').forEach(b => b.onclick = async () => {
        const { lobby, data } = saves[b.dataset.forget];
        if (!await confirmModal(data ? 'Delete saved game?' : 'Forget table?', data
          ? `Delete the saved game for ${esc(lobby.name)} from this device?`
          : `Remove the shortcut for ${esc(lobby.id)}? You can still join by code.`, 'Remove', true)) return;
        forgetGame(lobby);
        showTitle();
        if (saves.length > 1) showSaves(savedGames());
      });
    },
  });
}

// --------------------------------------------------------------------------
// Profile editor
// --------------------------------------------------------------------------
function showProfileEditor({ takenAvatars = [], takenColors = [], onSave } = {}) {
  const p = { ...app.profile };
  openModal(`
    <h2>Your Settler</h2>
    <label class="field">Name</label>
    <input class="input" maxlength="18" data-name value="${esc(p.name)}" />
    <label class="field">Portrait — <span data-avname></span></label>
    <div class="avatar-grid" data-avs></div>
    <label class="field">Colour</label>
    <div class="color-row" data-cols></div>
    <div class="actions"><button class="btn secondary" data-close>Cancel</button><button class="btn" data-save>Save</button></div>`, {
    onMount: (m, close) => {
      const draw = () => {
        m.querySelector('[data-avname]').textContent = AVATARS[p.avatar].name;
        m.querySelector('[data-avs]').innerHTML = AVATARS.map((a, i) =>
          `<div class="opt ${i === p.avatar ? 'sel' : ''} ${takenAvatars.includes(i) && i !== app.profile.avatar ? 'taken' : ''}" data-i="${i}" title="${esc(a.name)}">${portrait(i)}</div>`).join('');
        m.querySelector('[data-cols]').innerHTML = PLAYER_COLORS.map((c) =>
          `<div class="sw ${c.id === p.color ? 'sel' : ''} ${takenColors.includes(c.id) && c.id !== app.profile.color ? 'taken' : ''}" data-c="${c.id}" title="${c.name}" style="background:${c.hex}"></div>`).join('');
        m.querySelectorAll('.opt').forEach((o) => (o.onclick = () => { p.avatar = Number(o.dataset.i); draw(); }));
        m.querySelectorAll('.sw').forEach((o) => (o.onclick = () => { p.color = o.dataset.c; draw(); }));
      };
      draw();
      m.querySelector('[data-save]').onclick = () => {
        const name = displayName(m.querySelector('[data-name]').value);
        if (offensive(name)) return toast('Please choose a name without offensive language.', { err: true });
        if (!name) return toast('Please enter a name', { err: true });
        p.name = name;
        app.profile = p;
        saveProfile(p);
        close();
        if (onSave) onSave(p);
        else if (app.screen === 'title') showTitle();
      };
    },
  });
}

// --------------------------------------------------------------------------
// Settings
// --------------------------------------------------------------------------
function refreshTrack() {
  const title = $('[data-track]');
  if (!title) return;
  const playing = audio.settings.musicOn && audio.soundtrack?.title;
  title.textContent = playing || (audio.settings.musicOn ? 'Soundtrack' : 'Music off');
  $('[data-next-track]').disabled = !playing;
  const { name, licence, url } = audio.soundtrack?.credit ?? { name: 'Scott Buckley', licence: 'CC BY 4.0', url: 'https://www.scottbuckley.com.au/library/' };
  const terms = licence === 'CC BY 4.0' ? `<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">${licence}</a>` : licence;
  $('[data-track-credit]').innerHTML = `Music by <a href="${url}" target="_blank" rel="noopener">${name}</a> · ${terms}`;
}
audio.onTrackChange = refreshTrack;

function refreshRollChart() {
  const el = ui.querySelector('[data-roll-chart]');
  if (!el || !app.view) return;
  const { rolls } = app.view;
  const count = ui.querySelector('[data-roll-count]');
  count.textContent = '';
  if (!Array.isArray(rolls) || rolls.length !== 11 || !rolls.every(n => Number.isSafeInteger(n) && n >= 0)) {
    el.textContent = app.session?.tutorial ? 'The tutorial uses scripted rolls.' : 'Roll counts unavailable for this table.';
    return;
  }
  const total = rolls.reduce((n, v) => n + v, 0);
  count.textContent = `${total} roll${total === 1 ? '' : 's'}`;
  el.innerHTML = diceChart(rolls);
}

function showSettings() {
  const s = audio.settings;
  const quality = localStorage.getItem('freehold.quality') || 'high';
  openModal(`
    <h2>Settings</h2>
    <h3>Audio</h3>
    <button class="display-row" data-tog="muted" aria-pressed="${!!s.muted}">${icon('mute')} Mute all sound<span class="toggle ${s.muted ? 'on' : ''}"></span></button>
    ${['master', 'music', 'sfx'].map((k) => `
      <div class="slider-row">
        <div>${{ master: 'Master volume', music: 'Music', sfx: 'Sound effects' }[k]}</div>
        <input type="range" aria-label="${k} volume" min="0" max="100" value="${Math.round(s[k] * 100)}" data-vol="${k}">
        <div data-val="${k}">${Math.round(s[k] * 100)}</div>
        ${k === 'master' ? '<div></div>' : `<button class="toggle ${s[k + 'On'] ? 'on' : ''}" data-tog="${k}On" aria-label="${k === 'sfx' ? 'Sound effects' : 'Music'}" aria-pressed="${!!s[k + 'On']}"></button>`}
      </div>`).join('')}
    <div class="soundtrack">
      <div><strong data-track aria-live="polite"></strong>
        <div class="muted" data-track-credit></div>
      </div>
      <button class="btn secondary small" data-next-track>Next track ${icon('end')}</button>
    </div>
    <h3 id="display-settings">Display</h3>
    <button class="display-row" data-center-dice aria-pressed="${!!app.centerDice}">${icon('roll')} Roll dice in the center<span class="toggle ${app.centerDice ? 'on' : ''}"></span></button>
    <button class="display-row" data-marks aria-pressed="${!!app.marks}">${icon('hide')}
      <span>Improved visibility<small>Large symbols above the Robber, settlements and cities</small></span><span class="toggle ${app.marks ? 'on' : ''}"></span></button>
    <button class="display-row" data-christmas aria-pressed="${!!app.christmas}">${icon('snow')}
      <span>Christmas<small>Falling snow, fairy lights, festive jumpers and carols</small></span><span class="toggle ${app.christmas ? 'on' : ''}"></span></button>
    <button class="display-row" data-fs>${icon('focus')} Fullscreen <kbd>F11</kbd><span class="toggle"></span></button>
    <div class="quality-options" role="radiogroup" aria-labelledby="display-settings">
      <label><input type="radio" name="q" value="high" ${quality === 'high' ? 'checked' : ''}><span>High<small>Cinematic lighting</small></span></label>
      <label><input type="radio" name="q" value="low" ${quality === 'low' ? 'checked' : ''}><span>Performance<small>Shadows off</small></span></label>
    </div>
    <h3>Chat</h3>
    <button class="display-row" data-disable-chat aria-pressed="${app.chatDisabled}">
      ${icon('chatOff')} Disable chat and emotes<span class="toggle ${app.chatDisabled ? 'on' : ''}"></span>
    </button>
    <div class="muted">Applies to lobbies and games on this device. Trades and game notices stay visible.</div>
    <div class="actions"><button class="btn" data-close>Done</button></div>`, {
    key: 'settings',
    onMount: (m) => {
      const toggle = (selector, name, apply) => {
        m.querySelector(selector).onclick = ({ currentTarget: button }) => {
          app[name] = !app[name];
          try { localStorage.setItem(`freehold.${name}`, String(app[name])); } catch {}
          button.setAttribute('aria-pressed', String(app[name]));
          button.querySelector('.toggle').classList.toggle('on', app[name]);
          apply?.(app[name]);
        };
      };
      toggle('[data-center-dice]', 'centerDice');
      toggle('[data-marks]', 'marks', on => board.setMarks(on));
      toggle('[data-christmas]', 'christmas', on => { board.setChristmas(on); audio.setFestive(on); });
      refreshTrack();
      m.querySelector('[data-next-track]').onclick = () => audio.soundtrack.next();
      m.querySelectorAll('[data-vol]').forEach((inp) => {
        inp.style.setProperty('--volume', inp.value + '%');
        inp.oninput = () => {
          const k = inp.dataset.vol;
          audio.set(k, inp.value / 100);
          inp.style.setProperty('--volume', inp.value + '%');
          m.querySelector(`[data-val="${k}"]`).textContent = inp.value;
        };
        inp.onchange = () => audio.play('click');
      });
      m.querySelectorAll('[data-tog]').forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.tog;
          audio.set(k, !audio.settings[k]);
          (b.querySelector('.toggle') || b).classList.toggle('on', audio.settings[k]);
          b.setAttribute('aria-pressed', String(audio.settings[k]));
          refreshMute();
        };
      });
      m.querySelectorAll('input[name=q]').forEach((r) => (r.onchange = () => {
        localStorage.setItem('freehold.quality', r.value);
        applyQuality();
      }));
      m.querySelector('[data-disable-chat]').onclick = ({ currentTarget: button }) => {
        app.chatDisabled = !app.chatDisabled;
        try { localStorage.setItem('freehold.chatDisabled', String(app.chatDisabled)); } catch {}
        button.setAttribute('aria-pressed', String(app.chatDisabled));
        button.querySelector('.toggle').classList.toggle('on', app.chatDisabled);
        if (!app.session) return;
        app.session.chatDisabled = app.chatDisabled;
        if (app.screen === 'game') {
          updatePlayers();
          showJournal('log', ui.querySelector('.sidepanel').classList.contains('folded'));
        }
        refreshChat();
      };
      m.querySelector('[data-fs]').onclick = toggleFullscreen;
      refreshFullscreen();
    },
  });
}

function applyQuality() {
  let q = 'high';
  try { q = localStorage.getItem('freehold.quality') || 'high'; } catch {}
  board.setQuality(q === 'high');
}

async function refreshFullscreen() {
  const button = modalRoot.querySelector('[data-fs]');
  if (!button) return;
  const active = window.freeholdWindow ? await window.freeholdWindow.isFullscreen() : !!document.fullscreenElement;
  button.setAttribute('aria-pressed', String(active));
  button.querySelector('.toggle').classList.toggle('on', active);
}

async function toggleFullscreen() {
  try {
    if (window.freeholdWindow) await window.freeholdWindow.toggleFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    await refreshFullscreen();
  } catch {
    toast('Could not change display mode', { err: true });
  }
}
document.addEventListener('fullscreenchange', refreshFullscreen);

// --------------------------------------------------------------------------
// Rules
// --------------------------------------------------------------------------
function showRules() {
  const goal = app.view?.winPoints ?? WIN_POINTS;
  const pages = ['First turns', 'Building', 'Trading', 'Cards & awards', 'Controls'];
  const row = (art, name, detail) => `<div class="guide-row">${art}<div><b>${name}</b> ${detail}</div></div>`;
  openModal(`
    <h2>How to play</h2>
    <nav class="tabbar" aria-label="How to play topics">${pages.map((name, i) =>
      `<button class="t" data-topic="${i}">${name}</button>`).join('')}</nav>
    <div class="rules" tabindex="0">
      <section>
        <h3>Reach ${goal} victory points on your turn</h3>
        <p>Each settlement is worth 1 point and each city is worth 2. Expand along roads, upgrade your settlements and collect awards or hidden points to reach the goal.</p>
        <h3>Choose your first two sites</h3>
        <p>Hover over a marked corner to see the tiles it touches. Look for several resources and a mix of numbers. The red 6s and 8s produce most often. Timber and clay let you build roads early.</p>
        <p>Click a corner for a free settlement, then choose an adjoining edge for a free road. Everyone places one pair, then the order reverses. Your second settlement earns one card from each neighboring tile except the Dunes.</p>
        <h3>Roll, trade and build</h3>
        <p>Press <kbd>R</kbd> to roll. <b>Everyone collects</b> from matching tiles. If an 8 rolls and you have a settlement and a city touching a Meadow marked 8, you get 3 wool. The Robber blocks the tile he occupies.</p>
        <p>Trade and build in any order, as often as you can afford. Press <kbd>E</kbd> to pass the dice. Keep watching the board for income and offers between turns.</p>
        <h3>When a 7 rolls</h3>
        <p>No tiles produce. Anyone with more than 7 resource cards chooses half to discard, rounded down. With 9 cards you discard 4. Development cards are safe.</p>
        <p>The roller moves the Robber to a different tile and steals one random resource from a neighboring opponent with cards. If several qualify, choose one.</p>
      </section>
      <section hidden>
        <h3>Spend cards from your hand</h3>
        <p>Gray actions are unavailable. A red ring marks each missing card. The gold tab shows your remaining pieces. Hover for the exact cost or reason you can’t build.</p>
        ${row(actionEmblem('road'), 'Road · 1 timber and 1 clay', 'Extend a road or start from your own building. An opponent’s building blocks the way. Roads alone score no points.')}
        ${row(actionEmblem('settlement'), 'Settlement · 1 timber, 1 clay, 1 wool and 1 grain', 'Follow your road to an empty corner. Leave at least one empty corner between buildings, even your own. Each settlement earns 1 point and collects 1 card per producing tile.')}
        ${row(actionEmblem('city'), 'City · 2 grain and 3 ore', 'Upgrade your own settlement. A city earns 2 points in total and collects 2 cards per producing tile. The settlement returns to your supply.')}
        ${row(actionEmblem('dev'), 'Development card · 1 wool, 1 grain and 1 ore', 'Draw the top card into your hand. Other players see only how many cards you hold.')}
        <h3>Know the land</h3>
        <div class="guide-resources">${Object.values(TERRAIN).filter((t) => t.resource).map(({name, resource}) =>
          `<span>${resIcon(resource)}${name}<b>${RESOURCE_INFO[resource].name}</b></span>`).join('')}</div>
        <p>Spent cards return to the bank. If the bank can’t pay everyone for a resource, nobody gets that resource this roll. A sole collector takes what remains.</p>
      </section>
      <section hidden>
        <h3>Trade with other players</h3>
        <p>After rolling, press <kbd>T</kbd> and choose <b>Players</b>. Use + and − to choose what you give and what you receive. Only the player taking a turn can start and confirm a deal.</p>
        <p><b>Open to trades</b> starts on under the player list. Switch it off to withdraw your reply and pause incoming offers. You can still start trades on your turn and use the bank.</p>
        <p>Choose a player’s reply to see the terms. Switch between replies to compare them. <b>Confirm trade</b> exchanges cards with that player and closes all replies. You can also reject a counteroffer or cancel the whole offer.</p>
        <h3>Make a counteroffer</h3>
        <p>On someone else’s turn, press <kbd>Y</kbd> to accept, <kbd>N</kbd> to decline or choose <b>Counteroffer</b>. The other player sees when you’re drafting. Change either row and send it back. You can edit or withdraw your reply until the other player confirms. Bots wait up to 20 seconds for replies.</p>
        <p class="guide-example">Suppose you’re offered ${resIcon('grain')} grain for ${resIcon('clay')} clay, but you have wool instead. Remove the clay under <b>You give</b>, add ${resIcon('wool')} wool and send your counteroffer.</p>
        <h3>Use the bank or a harbor</h3>
        <p>Choose <b>Bank & harbors</b> to swap four identical cards for one different card in stock. A building at either end of a harbor cuts the cost to three of any one kind or two of the pictured resource. Your best rate applies automatically.</p>
        <p>Press <b>Trade</b> again to repeat the exchange while both sides have enough cards.</p>
      </section>
      <section hidden>
        <h3>Development cards</h3>
        <p>Click a card in your hand to play it before rolling or during trading and building. You can play one Knight or Progress card per turn, starting on the turn after you buy it.</p>
        ${Object.values(DEV_INFO).filter((d) => d.kind !== 'vp').map((d, i) =>
          row(`<span class="goods" style="background-position:${tilePosition(7 + i)}"></span>`, `${d.name} × ${d.count}`, d.text)).join('')}
        <p><b>Victory points</b> count immediately, even on the turn you buy them. Each of the five landmark cards is worth 1 hidden point. The game reveals them automatically at the end.</p>
        <h3>Two awards worth 2 points each</h3>
        <p><b>Grand Road</b> goes to the first player with a continuous route of at least 5 roads. Count each edge once and follow one path at forks. An opponent can break your route by building on it.</p>
        <p><b>Mightiest Guard</b> goes to the first player to play 3 Knights. To take either award from its holder, beat their count. A tie leaves the holder in place.</p>
      </section>
      <section hidden>
        <h3>At the table</h3>
        <p><kbd>R</kbd> Roll &nbsp; <kbd>T</kbd> Trade &nbsp; <kbd>E</kbd> End turn</p>
        <p><kbd>1</kbd> Road &nbsp; <kbd>2</kbd> Settlement &nbsp; <kbd>3</kbd> City &nbsp; <kbd>4</kbd> Buy a development card</p>
        <p><kbd>Esc</kbd> cancels placement, closes a dialog or opens the game menu. Play continues while menus are open.</p>
        <h3>Save or rejoin</h3>
        <p>Choose <b>Save &amp; exit</b> when playing against bots or hosting online to pause the game. Open <b>Continue game</b> on the same device to resume. Friends can rejoin with the same code.</p>
        <p>Leaving a live table passes the crown to another connected player. Rejoin from <b>Continue game</b> within five minutes. When the countdown beside your name ends, a level 3 bot takes over for the rest of the game.</p>
        <h3>Chat and emotes</h3>
        ${row(emoteArt(0), 'Say hello', `Press <kbd>Enter</kbd> for chat or choose ${icon('emote')} in the upper right to send an emote.`)}
        ${row(icon('mute'), 'Mute a player', 'Click the speaker beside their name in the lobby or standings. This hides their chat and emotes for you until you unmute them or leave. You still see trades and game events.')}
        ${row(icon('chatOff'), 'Mute the table', 'Use the chat bubble beside the Chat tab to mute incoming messages and emotes. To turn them off completely on this device, open Settings and choose Disable chat and emotes.')}
        <h3>Explore the island</h3>
        <p>Left-drag to rotate, right-drag to pan and scroll to zoom. Move with <kbd>W A S D</kbd> or the arrow keys. Press <kbd>Home</kbd> to reset the camera.</p>
        <p><kbd>H</kbd> hides or restores the interface. <kbd>F11</kbd> switches between fullscreen and a window.</p>
      </section>
    </div>
    <div class="actions"><button class="btn secondary" data-next></button><button class="btn" data-close>Got it</button></div>`, {
    key: 'rules', wide: true,
    onMount(m) {
      const tabs = m.querySelectorAll('[data-topic]');
      const sections = m.querySelectorAll('.rules section');
      const next = m.querySelector('[data-next]');
      const show = (index) => {
        tabs.forEach((tab, i) => {
          tab.classList.toggle('on', i === index);
          tab.setAttribute('aria-pressed', String(i === index));
          sections[i].hidden = i !== index;
        });
        m.querySelector('.rules').scrollTop = 0;
        next.hidden = index === pages.length - 1;
        next.textContent = next.hidden ? '' : `Next · ${pages[index + 1]}`;
        next.onclick = () => show(index + 1);
      };
      tabs.forEach((tab, i) => { tab.onclick = () => show(i); });
      show(0);
    },
  });
}

// --------------------------------------------------------------------------
// Practice setup (local host, no network)
// --------------------------------------------------------------------------
function showPracticeSetup() {
  openModal(`
    <h2>Play vs bots</h2>
    <label class="field">Opponents</label>
    <div class="row" data-n>${[1, 2, 3].map((n) => `<button class="btn ${n === 3 ? '' : 'secondary'} small" data-v="${n}">${n} bot${n > 1 ? 's' : ''}</button>`).join('')}</div>
    <fieldset class="bot-levels">
      <legend>Bot difficulty</legend>
      <div>${BOT_LEVELS.map(({ level, name }) => `
        <label class="btn small">
          <input type="radio" name="difficulty" value="${level}" ${level === DEFAULT_BOT_DIFFICULTY ? 'checked' : ''}>
          <b>${level}</b> ${name}
        </label>`).join('')}
      </div>
      <div class="muted" data-level-info aria-live="polite">${botLevel(DEFAULT_BOT_DIFFICULTY).description}</div>
    </fieldset>
    <label class="field">Points to win</label>
    <div class="row" data-vp>${[8, 10, 12].map((n) => `<button class="btn ${n === 10 ? '' : 'secondary'} small" data-v="${n}">${n}</button>`).join('')}</div>
    <div class="actions"><button class="btn secondary" data-close>Cancel</button><button class="btn" data-go>Start game ${icon('arrow')}</button></div>`, {
    onMount: (m, close) => {
      let n = 3, vp = 10;
      const group = (sel, set) => m.querySelectorAll(`${sel} button`).forEach((b) => (b.onclick = () => {
        m.querySelectorAll(`${sel} button`).forEach((x) => x.classList.add('secondary'));
        b.classList.remove('secondary');
        set(Number(b.dataset.v));
      }));
      group('[data-n]', (v) => (n = v));
      group('[data-vp]', (v) => (vp = v));
      const difficulty = () => Number(m.querySelector('[name=difficulty]:checked').value);
      m.querySelector('.bot-levels').onchange = () => {
        m.querySelector('[data-level-info]').textContent = botLevel(difficulty()).description;
      };
      m.querySelector('[data-go]').onclick = async () => {
        const level = difficulty();
        close();
        const s = new HostSession({ profile: app.profile, online: false, maxPlayers: n + 1, winPoints: vp, name: 'Vs Bots' });
        await s.open();
        for (let i = 0; i < n; i++) s.addBot(level);
        attachSession(s);
        s.start();
      };
    },
  });
}

// --------------------------------------------------------------------------
// Online: lobby browser
// --------------------------------------------------------------------------
function ensureDirectory() {
  if (!app.directory) {
    app.directory = new Directory();
    app.directory.on('change', updateRejoinButtons);
    app.directory.start();
  }
  return app.directory;
}

function showOnline() {
  app.screen = 'online';
  audio.setShore(0);
  board.running = false;
  board.setMode(null);
  app.modeSig = null;
  const dir = ensureDirectory();
  board.setAutoRotate(true);
  ui.innerHTML = `
    <div class="screen">
      <div class="browser panel dark">
        <header>
          <button class="btn secondary small" data-back>← Back</button>
          <h2 style="font-size:28px">Lobbies</h2>
          <div class="spacer"></div>
          <span class="muted" data-netstatus style="font-size:13px"></span>
        </header>
        <div class="lobby-list" data-list></div>
        <div class="row" style="margin-top:14px">
          <button class="btn" data-host>＋ Host a lobby</button>
          <div class="spacer"></div>
          <input class="input" style="width:150px;text-transform:uppercase" maxlength="6" placeholder="Lobby code" data-code>
          <button class="btn secondary" data-join>Join by code</button>
        </div>
      </div>
    </div>`;
  ui.querySelector('[data-back]').onclick = showTitle;
  ui.querySelector('[data-host]').onclick = showHostDialog;
  ui.querySelector('[data-join]').onclick = () => {
    const code = ui.querySelector('[data-code]').value.trim().toUpperCase();
    if (code.length < 4) return toast('Enter a lobby code', { err: true });
    const known = dir.lobbies.get(code);
    if (!known || known.locked) askPasswordAndJoin(code, { unknown: !known });
    else joinLobby(code, '');
  };
  const draw = () => {
    if (app.screen !== 'online') return;
    const list = dir.list();
    const peers = dir.peerCount();
    ui.querySelector('[data-netstatus]').innerHTML = `<span class="net-dot ${peers ? 'on' : ''}"></span> ${peers ? `Online · ${peers} player${peers === 1 ? '' : 's'} browsing` : 'Searching for players…'}`;
    const el = ui.querySelector('[data-list]');
    if (!list.length) {
      el.innerHTML = `<div class="empty"><div style="font-size:42px" class="emoji">${icon('online')}</div><p>No open lobbies yet.<br>Host one and invite your friends with the lobby code!</p><p style="font-size:12px">Lobbies are discovered peer-to-peer. It can take a few seconds for them to appear.</p></div>`;
      return;
    }
    el.innerHTML = list.map((l) => `
      <div class="lobby-item" data-id="${esc(l.id)}">
        <div class="emoji" style="font-size:28px">${icon('online')}</div>
        <div style="flex:1;min-width:0">
          <div class="name">${esc(l.name)}</div>
          <div class="meta">Host: ${esc(l.host)} · Code ${esc(l.id)}</div>
        </div>
        ${l.locked ? '<span class="pill lock">Password</span>' : '<span class="pill open">Open</span>'}
        ${l.status !== 'open' ? `<span class="pill playing">${l.status === 'paused' ? 'Paused' : 'In game'}</span>` : ''}
        <div class="count">${l.players}/${l.max}</div>
      </div>`).join('');
    el.querySelectorAll('.lobby-item').forEach((it) => (it.onclick = () => {
      const l = dir.lobbies.get(it.dataset.id);
      if (!l) return;
      // in-progress games accept only returning players; the host decides and replies with a reason
      if (l.status === 'open' && l.players >= l.max) return toast('That lobby is full', { err: true });
      if (l.locked) askPasswordAndJoin(l.id);
      else joinLobby(l.id, '');
    }));
  };
  draw();
  const off = dir.on('change', draw);
  const timer = setInterval(() => { if (app.screen !== 'online') { clearInterval(timer); off(); } else draw(); }, 2000);
}

function askPasswordAndJoin(id, { unknown = false, rejoin = false } = {}) {
  openModal(`
    <h2>${unknown ? 'Join lobby' : 'Password required'}</h2>
    <p>${unknown ? `Joining lobby <b>${esc(id)}</b>. Leave the password empty if the lobby has none.` : 'This lobby is protected.'}</p>
    <input class="input" type="password" data-pw placeholder="Password" maxlength="40">
    <div class="actions"><button class="btn secondary" data-close>Cancel</button><button class="btn" data-ok>Join</button></div>`, {
    onMount: (m, close) => {
      const inp = m.querySelector('[data-pw]');
      inp.focus();
      const go = () => { close(); joinLobby(id, inp.value, { rejoin }); };
      m.querySelector('[data-ok]').onclick = go;
      inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    },
  });
}

async function joinLobby(id, password, { rejoin = false } = {}) {
  const directory = ensureDirectory();
  const offline = 'The host is offline. You can rejoin when they reopen the table.';
  // The host may have left while the password prompt was open.
  if (rejoin && !directory.lobbies.has(id)) return toast(offline, { err: true, life: 5 });
  // A dropped player can always return to a live game. Its host only seats returning players.
  if (directory.lobbies.get(id)?.status !== 'playing' && !await canPlayOnline()) return;
  const closeWait = openModal(`<h2>Joining…</h2><p><span class="loading"></span>&nbsp; Connecting directly to the host's computer. This usually takes 2–10 seconds.</p><div class="actions"><button class="btn secondary" data-close>Cancel</button></div>`, { dismissable: false });
  const s = new ClientSession({ profile: app.profile, directory });
  const off = rejoin ? directory.on('change', () => {
    if (!directory.lobbies.has(id)) s.close(offline);
  }) : null;
  let cancelled = false;
  modalRoot.lastElementChild.querySelector('[data-close]').addEventListener('click', () => { cancelled = true; s.leave(); });
  try {
    await s.join(id, password, rejoin ? REJOIN_TIMEOUT_MS : undefined);
    closeWait();
    if (cancelled) return s.leave();
    audio.play('join');
    attachSession(s);
  } catch (e) {
    closeWait();
    if (!cancelled) {
      audio.play('error');
      openModal(`<h2>Couldn't join</h2><p>${esc(e.message)}</p><div class="actions"><button class="btn" data-close>OK</button></div>`);
    }
  } finally { off?.(); }
}

function showHostDialog() {
  openModal(`
    <h2>Host a lobby</h2>
    <label class="field">Lobby name</label>
    <input class="input" data-name maxlength="40" value="${esc(app.profile.name)}'s island">
    <label class="field">Password (optional — leave empty for an open lobby)</label>
    <input class="input" data-pw type="password" maxlength="40" placeholder="No password">
    <label class="field">Max players</label>
    <div class="row" data-max>${[2, 3, 4].map((n) => `<button class="btn ${n === 4 ? '' : 'secondary'} small" data-v="${n}">${n}</button>`).join('')}</div>
    <label class="field">Points to win</label>
    <div class="row" data-vp>${[8, 10, 12].map((n) => `<button class="btn ${n === 10 ? '' : 'secondary'} small" data-v="${n}">${n}</button>`).join('')}</div>
    <label class="field">Turn timer</label>
    <div class="row" data-timer>${TURN_TIMERS.map((n) => `<button class="btn ${n === DEFAULT_TURN_TIMER ? '' : 'secondary'} small" data-v="${n}">${n ? `${n}s` : 'Off'}</button>`).join('')}</div>
    <div class="actions"><button class="btn secondary" data-close>Cancel</button><button class="btn" data-go>Create lobby</button></div>`, {
    onMount: (m, close) => {
      let max = 4, vp = 10, turnTimer = DEFAULT_TURN_TIMER;
      const group = (sel, set) => m.querySelectorAll(`${sel} button`).forEach((b) => (b.onclick = () => {
        m.querySelectorAll(`${sel} button`).forEach((x) => x.classList.add('secondary'));
        b.classList.remove('secondary');
        set(Number(b.dataset.v));
      }));
      group('[data-max]', (v) => (max = v));
      group('[data-vp]', (v) => (vp = v));
      group('[data-timer]', (v) => (turnTimer = v));
      m.querySelector('[data-go]').onclick = async () => {
        const name = displayName(m.querySelector('[data-name]').value, 40) || `${app.profile.name}'s island`;
        if (offensive(name)) return toast('Please choose a different lobby name.', { err: true });
        const pw = m.querySelector('[data-pw]').value;
        if (!await canPlayOnline() || !m.isConnected) return;
        close();
        const s = new HostSession({ profile: app.profile, name, password: pw, maxPlayers: max, winPoints: vp, turnTimer, online: true, directory: ensureDirectory() });
        await s.open();
        attachSession(s);
      };
    },
  });
}

// --------------------------------------------------------------------------
// Session wiring
// --------------------------------------------------------------------------
function attachSession(s) {
  if (app.session && app.session !== s) app.session.leave();
  app.session = s;
  s.chatDisabled = app.chatDisabled;
  app.view = null;
  app.lastSeq = -1;

  app.buildMode = null;
  app.unread.clear();
  app.myTurnNotified = -1;
  const syncSeats = lobby => {
    const now = Date.now();
    app.rejoinEnds = lobby.seats.map(seat => seat.rejoinMs == null ? null : now + seat.rejoinMs);
    if (s.online && lobby.started && !s.remembered && !(s.isHost && !s.guests.length)) {
      try { rememberTable(lobby); s.remembered = true; } catch {}
    }
  };
  if (s.lobby) syncSeats(s.isHost ? s.publicLobby() : s.lobby);
  s.on('replace', next => {
    if (app.session !== s) return;
    app.session = null; // the room now belongs to the replacement
    closeAllModals();
    attachSession(next);
  });
  s.on('reconnecting', code => {
    if (app.session !== s) return;
    openModal(`<h2>Reconnecting…</h2><p>Looking for the host of ${esc(code)}. Your seat is reserved for five minutes.</p>
      <div class="actions"><button class="btn secondary" data-exit>Return to menu</button></div>`, {
      key: 'reconnecting', dismissable: false,
      onMount(m) { m.querySelector('[data-exit]').onclick = () => leaveSession(false); },
    });
  });
  s.on('reconnected', message => {
    if (app.session !== s) return;
    closeKeyedModal('reconnecting');
    renderChatMessages(ui.querySelector('[data-msgs]'));
    toast(esc(message), { big: true, life: 5 });
  });
  s.on('lobby', (lobby) => {
    if (app.session !== s) return;
    syncSeats(lobby);
    if (!lobby.started || lobby.resuming) {
      if (!lobby.started) s.remembered = false;
      if (app.screen === 'game') {
        // rematch: back to lobby
        app.view = null;
        closeAllModals();
      }
      if (app.screen !== 'lobby') showLobby();
      else renderLobby();
    } else if (app.screen === 'game') {
      updatePlayers();
    }
  });
  s.on('state', (view) => { if (app.session === s) onState(view); });
  s.on('draft', (id, seats) => {
    if (app.session !== s || !app.view?.trade || app.view.trade.id !== id || app.view.trade.from !== me()) return;
    app.view.drafting = seats;
    updateOffer();
  });
  s.on('chat', (msg) => { if (app.session === s) onChat(msg); });
  s.on('emote', (msg) => { if (app.session === s) onEmote(msg); });
  s.on('error', (msg) => {
    if (app.session !== s) return;
    if (modalRoot.querySelector('[data-key="trade"]')) app.tradeRedraw();
    audio.play('error');
    toast(esc(msg), { err: true });
  });
  s.on('closed', (reason, saved) => {
    if (app.session !== s) return;
    app.session = null;
    app.view = null;
    showTitle();
    openModal(`<h2>${saved ? 'Game saved' : 'Disconnected'}</h2><p>${esc(reason)}</p><div class="actions"><button class="btn" data-close>OK</button></div>`);
  });
  if (s.lobby && (!s.lobby.started || s.lobby.resuming)) showLobby();
  // On reconnect the host can send the current view alongside the welcome.
  else if (s.view) onState(s.view);
}

async function leaveSession(ask = true, save = false) {
  const s = app.session;
  if (!s) return showTitle();
  const inGame = app.view && app.view.phase !== 'ended';
  const lastHost = () => s.isHost && s.online && !s.guests.length && (inGame || s.lobby.resuming);
  if (lastHost()) save = true;
  if (ask && inGame) {
    const message = save ? (s.online
      ? `Pause the game for everyone? Reopen ${esc(s.lobby.id)} from Continue game when you’re ready to play.`
      : 'Pick up where you left off from Continue game on this device.')
      : s.online ? `${s.isHost ? 'Hosting passes to ' + esc(s.guests[0].profile.name) + '. ' : ''}Rejoin ${esc(s.lobby.id)} within five minutes or a level 3 bot takes your seat.`
      : 'Any progress since your last save will be lost.';
    const ok = await confirmModal(save ? 'Save &amp; exit?' : 'Leave game?', message, save ? 'Save &amp; exit' : 'Leave', !save);
    if (!ok || app.session !== s || app.view?.phase === 'ended') return;
  }
  if (lastHost()) save = true;
  if (save) {
    try { saveGame(s); }
    catch { return toast('Couldn’t save the game. Check your local storage and try again.', { err: true, life: 5 }); }
  }
  s.leave({ saved: save });
  app.session = null;
  app.view = null;
  if (s.online === false || s.lobby?.started) showTitle();
  else {
    closeAllModals();
    showOnline();
    const state = await updates.check();
    if (state !== 'current' && app.screen === 'online') { showTitle(); explainLock(state); }
  }
  if (save) toast('Game saved on this device.');
}

// --------------------------------------------------------------------------
// Lobby room
// --------------------------------------------------------------------------
function showLobby() {
  app.screen = 'lobby';
  audio.setShore(0);
  board.running = true;
  app.modeSig = null;
  closeAllModals();
  board.clearPieces();
  board.setMode(null);
  board.setAutoRotate(!app.pauseLobby);
  board.focusOverview(false);
  const s = app.session;
  ui.innerHTML = `
    <div class="lobby-room">
      <div class="seats panel" data-seats></div>
      <div class="center">
        <div class="panel lobby-bar" data-bar></div>
      </div>
      <div class="chat panel" style="height:min(560px,80vh);align-self:start">
        <div class="chat-header"><h3>Chat</h3><button class="player-mute" data-mute-chat></button></div>
        <div class="msgs" data-msgs></div>
        <form data-chat><input class="input" style="background:rgba(0,0,0,.3);color:#fff;border-color:rgba(255,255,255,.15)" maxlength="200" placeholder="Say something…"><button class="btn small">Send</button></form>
      </div>
    </div>`;
  bindChat();
  renderLobby();
}

function botDifficultyControl(seat, i, isHost) {
  if (seat.kind !== 'bot') return '';
  const selected = botLevel(seat.difficulty);
  if (!isHost) return `<div class="bot-level">${selected.level} · ${selected.name}</div>`;
  return `<select class="bot-level" data-difficulty="${i}" aria-label="Difficulty for ${esc(seat.profile.name)}" title="${selected.description}">
    ${BOT_LEVELS.map(({ level, name }) => `<option value="${level}" ${level === selected.level ? 'selected' : ''}>${level} · ${name}</option>`).join('')}
  </select>`;
}

function renderLobby() {
  const s = app.session;
  if (!s || !s.lobby) return;
  const L = s.lobby;
  board.setBoard(L.board);
  if (board.robberHex == null) board.moveRobber(L.board.hexes.findIndex(h => h.terrain === 'desert'), false);
  const seatsEl = ui.querySelector('[data-seats]');
  if (!seatsEl) return;
  const seatsHTML = L.seats.map((seat, i) => `
    <div class="seat" ${teamAttrs(seat.profile.color)}>
      ${avatarHTML(seat.profile.avatar, seat.profile.color, 52)}
      <div style="flex:1;min-width:0">
        <div class="nm">${esc(seat.profile.name)} ${i === s.mySeat ? '<span class="muted">(you)</span>' : ''}</div>
        <div class="sub">${seat.host ? icon('crown') + ' Host · ' : ''}${seat.kind === 'bot' ? icon('knight') + ' Bot · ' : ''}${esc(AVATARS[seat.profile.avatar].name)}</div>
        ${L.resuming && !seat.connected ? '<div class="waiting-seat">Waiting to rejoin</div>' : ''}
        ${botDifficultyControl(seat, i, s.isHost && !L.resuming)}
      </div>
      ${i === s.mySeat && !L.resuming ? '<button class="btn secondary small" data-edit>Edit</button>' : muteButton(i)}
      ${s.isHost && i !== s.mySeat && !L.resuming ? `<button class="btn danger small" data-kick="${i}" title="Remove">✕</button>` : ''}
    </div>`).join('');
  const empty = L.resuming ? 0 : Math.max(0, L.max - L.seats.length);
  const timer = L.turnTimer ? `${hourglass} ${L.turnTimer}s per turn` : 'No turn timer';
  seatsEl.innerHTML = `
    <div class="row"><h2 style="font-size:24px">${esc(L.name)}</h2></div>
    <div class="lobby-details muted">
      <span>${L.locked ? icon('lock') + ' Password protected' : icon('online') + ' Open lobby'} · ${L.winPoints} points to win</span>
      ${s.online !== false ? `<span class="lobby-clock">${timer}</span>` : ''}
    </div>
    ${L.resuming ? '<p class="resume-note">Game paused. Once play resumes, the countdown starts for any missing players.</p>' : ''}
    ${seatsHTML}
    ${Array.from({ length: empty }).map(() => `<div class="seat emptyseat">${s.isHost ? '<button class="btn secondary small" data-addbot>＋ Add bot</button>' : 'Waiting for player…'}</div>`).join('')}`;
  seatsEl.querySelector('[data-edit]')?.addEventListener('click', () => {
    const others = L.seats.filter((_, i) => i !== s.mySeat);
    showProfileEditor({
      takenAvatars: others.map((o) => o.profile.avatar),
      takenColors: others.map((o) => o.profile.color),
      onSave: (p) => s.setMyProfile(p),
    });
  });
  seatsEl.querySelectorAll('[data-kick]').forEach((b) => (b.onclick = () => s.removeSeat(Number(b.dataset.kick))));
  seatsEl.querySelectorAll('[data-addbot]').forEach((b) => (b.onclick = () => s.addBot()));
  seatsEl.querySelectorAll('[data-difficulty]').forEach((select) => {
    select.onchange = () => {
      s.setBotDifficulty(Number(select.dataset.difficulty), Number(select.value));
      seatsEl.querySelector(`[data-difficulty="${select.dataset.difficulty}"]`)?.focus();
    };
  });

  const bar = ui.querySelector('[data-bar]');
  bar.innerHTML = `
    ${s.online !== false ? `<div class="col" style="gap:2px;align-items:center"><span class="muted" style="font-size:12px">LOBBY CODE</span><span class="code-box">${esc(L.id)}</span></div>` : ''}
    <button class="btn secondary" data-leave>Leave</button>
    <button class="btn secondary" data-rotation>${app.pauseLobby ? 'Resume rotation' : 'Pause rotation'}</button>
    ${s.isHost && !L.resuming ? `<button class="btn secondary" data-reroll>${icon('roll')} New map</button>` : ''}
    ${s.isHost ? `<button class="btn big" data-start ${L.seats.length < 2 ? 'disabled' : ''}>${L.resuming ? 'Continue game' : 'Start game'}</button>` : '<span class="muted">Waiting for the host to start…</span>'}`;
  bar.querySelector('[data-leave]').onclick = () => leaveSession(false);
  bar.querySelector('[data-rotation]').onclick = ({ currentTarget: button }) => {
    app.pauseLobby = !app.pauseLobby;
    try { localStorage.setItem('freehold.pauseLobby', String(app.pauseLobby)); } catch {}
    board.setAutoRotate(!app.pauseLobby);
    button.textContent = app.pauseLobby ? 'Resume rotation' : 'Pause rotation';
  };
  bar.querySelector('[data-reroll]')?.addEventListener('click', () => s.rerollMap());
  bar.querySelector('[data-start]')?.addEventListener('click', () => {
    try { L.resuming ? s.resume() : s.start(); } catch (e) { toast(esc(e.message), { err: true }); }
  });
}

function refreshMute() {
  const button = ui.querySelector('[data-mute]');
  if (!button) return;
  const muted = !!audio.settings.muted;
  button.innerHTML = icon(muted ? 'mute' : 'sound');
  button.title = muted ? 'Unmute sound' : 'Mute sound';
  button.setAttribute('aria-pressed', String(muted));
}

function bindChat() {
  const form = ui.querySelector('[data-chat]');
  form.onsubmit = (e) => {
    e.preventDefault();
    if (app.chatDisabled) return;
    const input = form.querySelector('input');
    if (!input.value.trim()) return;
    const text = chatText(input.value);
    if (!text) return toast('Message not sent. Please rephrase it without offensive language.', { err: true });
    app.session.sendChat(text);
    input.value = '';
  };
  ui.querySelector('[data-mute-chat]').onclick = () => {
    app.session.chatMuted = !app.session.chatMuted;
    refreshChat();
  };
  refreshChat();
}

function refreshChat() {
  const muted = app.session.chatMuted;
  const disabled = app.chatDisabled;
  const button = ui.querySelector('[data-mute-chat]');
  if (!button) return;
  button.title = muted ? 'Unmute chat and emotes' : 'Mute chat and emotes';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-pressed', String(muted));
  button.innerHTML = icon(muted ? 'chatOff' : 'chat');
  for (const el of ui.querySelectorAll('.lobby-room .chat, [data-emotebtn], [data-mute-chat]'))
    el.classList.toggle('hidden', disabled);
  for (const el of ui.querySelectorAll('[data-chat] input, [data-chat] button')) el.disabled = disabled;
  if (muted || disabled) {
    app.unread.clear();
    ui.querySelectorAll('.bubble').forEach(el => el.remove());
  }
  if (disabled && ui.querySelector('[data-emotes]')) toggleEmotes(false);
  renderChatMessages(ui.querySelector('[data-msgs]'));
  renderTabs();
}

function muteButton(i) {
  const s = app.session;
  const seat = s.lobby.seats[i];
  if (app.chatDisabled || s.tutorial || i === s.mySeat || !seat) return '';
  const muted = s.muted.has(s.playerId(i));
  const label = `${muted ? 'Unmute' : 'Mute'} chat and emotes from ${esc(seat.profile.name)}`;
  return `<button class="player-mute" data-mute-player="${i}" aria-pressed="${muted}" title="${label}" aria-label="${label}">${icon(muted ? 'mute' : 'sound')}</button>`;
}

ui.addEventListener('click', (event) => {
  const button = event.target.closest('[data-mute-player]');
  if (!button) return;
  const s = app.session;
  const i = Number(button.dataset.mutePlayer);
  const id = s.playerId(i);
  if (s.muted.has(id)) s.muted.delete(id);
  else {
    s.muted.add(id);
    app.unread.delete(id);
    ui.querySelector(`.pcard[data-seat="${i}"] .bubble`)?.remove();
  }
  button.outerHTML = muteButton(i);
  renderChatMessages(ui.querySelector('[data-msgs]'));
  renderTabs();
});

function renderChatMessages(el) {
  if (!el || !app.session) return;
  el.innerHTML = app.chatDisabled ? '' : app.session.chat.filter((m) => !app.session.isMuted(m)).map(chatLine).join('');
  el.scrollTop = el.scrollHeight;
}

function chatLine(m) {
  if (m.system) return `<div class="msg sys">${esc(m.text)}</div>`;
  const seats = app.session.lobby.seats;
  const seat = m.playerId == null ? seats[m.seat] : seats.find((s) => s.playerId === m.playerId);
  return `<div class="msg"><span class="who" ${seat ? teamAttrs(seat.profile.color) : ''}>${esc(m.name)}:</span> ${esc(m.text)}</div>`;
}

function onChat(msg) {
  if (app.session.isMuted(msg)) return;
  if (msg.notice) toast(esc(msg.text), { big: msg.notice === 'host', err: msg.notice === 'disconnect', life: 5 });
  if (app.chatDisabled) return;
  const el = ui.querySelector('[data-msgs]');
  if (el) {
    el.insertAdjacentHTML('beforeend', chatLine(msg));
    el.scrollTop = el.scrollHeight;
  }
  if (app.screen === 'game' && (app.sideTab !== 'chat' || ui.querySelector('.sidepanel.folded')) && !msg.system) {
    app.unread.add(msg.playerId ?? app.session.playerId(msg.seat));
    renderTabs();
  }
  if (!msg.system && msg.seat !== app.session?.mySeat) audio.play('chat');
}

// --------------------------------------------------------------------------
// Game screen
// --------------------------------------------------------------------------
function startTutorial() {
  attachSession(new TutorialSession(app.profile));
}

function updateCoach() {
  const s = app.session;
  const el = ui.querySelector('[data-coach]');
  if (!el) return;
  const step = s.lesson;
  el.hidden = !step;
  if (!step) return;
  const index = s.past.length;
  el.innerHTML = `
    <header>${icon('tutorial')} Tutorial <span>${index + 1} / ${lessons.length}</span></header>
    <progress value="${index + 1}" max="${lessons.length}" aria-label="Tutorial progress"></progress>
    <div aria-live="polite">
      <h2>${step.title}</h2><p>${step.text}</p>
      <div class="coach-task">${icon(step.symbol)}<b>${step.task}</b></div>
    </div>
    <footer><button data-prev ${index ? '' : 'disabled'}>← Back</button><button data-exit>Exit tutorial</button></footer>`;
  el.querySelector('[data-prev]').onclick = () => {
    app.buildMode = null;
    app.justDrew = null;
    s.back();
  };
  el.querySelector('[data-exit]').onclick = () => leaveSession(false);
}

// Keep the target attached to the same 3D marker while the camera moves.
function positionTutorialTarget() {
  if (!app.session?.tutorial) return;
  const target = ui.querySelector('[data-target]');
  const marker = board.mode && board.markerGroup.children[0];
  if (!target) return;
  target.hidden = !marker;
  if (!marker) return;
  board.camera.updateMatrixWorld();
  const pos = marker.position.clone().project(board.camera);
  target.style.left = `${(1 + pos.x) * 50}%`;
  target.style.top = `${(1 - pos.y) * 50}%`;
  target.setAttribute('aria-label', app.session.lesson.task);
}
board.controls.addEventListener('change', positionTutorialTarget);
window.addEventListener('resize', positionTutorialTarget);

function showGame() {
  app.screen = 'game';
  document.querySelectorAll('.confetti').forEach(el => el.remove());
  board.running = true;
  closeAllModals();
  app.sideTab = 'log';
  board.setAutoRotate(false);
  board.focusOverview(false);
  ui.innerHTML = `
    <div class="hud ${app.session.tutorial ? 'guided' : ''}">
      ${app.session.tutorial ? '<aside class="panel" data-coach></aside><button data-target hidden></button>' : ''}
      <section class="standings panel" aria-label="Standings">
        <header>${icon('crown')}<span data-goal></span></header>
        <div class="players" data-players></div>
        <button class="trade-switch" data-trade-open role="switch" aria-checked="true">
          ${icon('trade')} Open to trades <span class="toggle on" aria-hidden="true"></span>
        </button>
        <details class="roll-stats" ${app.rollsOpen ? 'open' : ''}>
          <summary>${icon('stats')} Roll distribution <small data-roll-count></small>${icon('down')}</summary>
          <div data-roll-chart></div>
        </details>
      </section>
      <div class="inspect panel hidden" data-inspect></div>
      <div class="turn-header">
        <div class="status" data-status>
          <div class="banner"><div role="status"></div>${turnClock}</div>
        </div>
        <div data-trade-result role="status"></div>
      </div>
      <div class="dice-wrap hidden" data-dice>
        <div class="dice-tray" data-tray></div>
        <div class="dice-sum" data-dsum></div>
      </div>
      <div class="map-tools panel">
        <button data-zoom="1" title="Zoom in">${icon('plus')}</button>
        <button data-zoom="-1" title="Zoom out">${icon('minus')}</button>
        <button data-focus title="Reset view (Home)">${icon('focus')}</button>
        <button data-hide title="Toggle scenic view (H)">${icon('hide')}</button>
      </div>
      <div class="topright">
        <div class="bank panel" data-bank title="Bank"></div>
        <div class="tools panel">
          <button data-mute></button>
          <button data-emotebtn title="Emotes" aria-expanded="false" aria-controls="emotes">${icon('emote')}</button>
          <button data-costs title="Building costs">${icon('costs')}</button>
          <button data-settings title="Settings">${icon('settings')}</button>
          <button data-menu title="Game menu (Esc)">${icon('menu')}</button>
        </div>
      </div>
      <div class="sidepanel panel">
        <div class="journal-head"><div class="tabs" data-tabs></div>
          <button class="player-mute" data-mute-chat></button>
          <button data-fold aria-label="Collapse activity and chat" title="Collapse" aria-expanded="true">${icon('down')}</button>
        </div>
        <div class="log" data-log></div>
        <div class="chat hidden" data-chatwrap style="flex:1;min-height:0">
          <div class="msgs" data-msgs></div>
          <form data-chat><input class="input" style="background:rgba(0,0,0,.3);color:#fff;border-color:rgba(255,255,255,.15)" maxlength="200" placeholder="Message…"><button class="btn small">Send</button></form>
        </div>
      </div>
      <div data-offer></div>
      <div data-hint></div>
      <div class="bottombar">
        <div class="hand panel" data-hand></div>
        <div data-quick></div>
        <div class="actions panel" data-actions></div>
      </div>
      <div class="devhand" data-devhand></div>
      <div class="emote-picker panel hidden" data-emotes id="emotes"></div>
    </div>`;
  const target = ui.querySelector('[data-target]');
  if (target) {
    target.onclick = () => board.mode?.onPick(board.mode.ids[0]);
    target.onpointermove = e => inspectSite(e, board.mode?.ids[0]);
    target.onpointerleave = () => ui.querySelector('[data-inspect]')?.classList.add('hidden');
  }
  mountDice();
  ui.querySelector('.roll-stats').ontoggle = ({ currentTarget }) => {
    app.rollsOpen = currentTarget.open;
    try { localStorage.setItem('freehold.rollsOpen', String(app.rollsOpen)); } catch {}
  };
  ui.querySelector('[data-hand]').onclick = ({ target }) => {
    const r = target.closest('.rcard')?.dataset.r;
    if (r) openQuickTrade(r === quick.give ? null : r);
  };
  ui.querySelector('[data-settings]').onclick = showSettings;
  ui.querySelector('[data-focus]').onclick = () => board.focusOverview();
  ui.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => board.zoom(Number(b.dataset.zoom)));
  let scenicHint;
  ui.querySelector('[data-hide]').onclick = () => {
    const scenic = ui.querySelector('.hud').classList.toggle('scenic');
    board.setScenic(scenic);
    scenicHint?.remove();
    if (scenic) scenicHint = toast('Press H to return to the game');
    else updateHand();
  };
  refreshMute();
  ui.querySelector('[data-mute]').onclick = () => {
    audio.set('muted', !audio.settings.muted);
    refreshMute();
  };
  ui.querySelector('[data-trade-open]').onclick = () => {
    app.session.act({ type: 'setTradeOpen', open: !app.view.players[me()].openToTrades });
  };
  ui.querySelector('[data-costs]').onclick = showCosts;
  ui.querySelector('[data-menu]').onclick = showGameMenu;
  const ep = ui.querySelector('[data-emotes]');
  ep.innerHTML = EMOTES.map(([code, label], index) => `<button aria-label="${label}" data-e="${code}">${emoteArt(index)}</button>`).join('') +
    '<div class="emote-caption">Choose an emote</div>';
  ui.querySelector('[data-emotebtn]').onclick = () => toggleEmotes(ep.classList.contains('hidden'));
  const caption = ep.querySelector('.emote-caption');
  ep.onpointerover = ep.onfocusin = (event) => {
    caption.textContent = event.target.closest('[data-e]')?.ariaLabel || 'Choose an emote';
  };
  ep.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => {
    const now = Date.now();
    if (app.lastEmote && now - app.lastEmote < 1300) return;
    app.lastEmote = now;
    app.session.sendEmote(b.dataset.e);
    toggleEmotes(false);
  }));
  bindChat();
  ui.querySelector('[data-fold]').onclick = () => {
    const folded = ui.querySelector('.sidepanel').classList.contains('folded');
    showJournal(app.sideTab, !folded);
  };
  renderTabs();
}

function showGameMenu() {
  const s = app.session;
  const guided = s.tutorial;
  const canSave = s.isHost && !guided && app.view.phase !== 'ended';
  openModal(`
    <div class="seal">${crest}</div>
    <h2>${guided ? 'Tutorial' : 'Game menu'}</h2>
    <p class="muted">${guided ? 'Guided game' : s.online ? `Online · ${esc(s.lobby.id)}` : 'Vs Bots'} · ${app.view.winPoints} VP to win</p>
    <div class="col">
      <button class="btn" data-close>Resume game</button>
      ${canSave ? `<button class="btn secondary" data-save-game>${icon('save')} Save &amp; exit</button>` : ''}
      <button class="btn secondary" data-settings>${icon('settings')} Settings</button>
      <button class="btn secondary" data-help>${icon('rules')} How to play</button>
      <button class="btn secondary" data-leave>${icon('quit')} ${guided ? 'Exit tutorial' : 'Leave game'}</button>
    </div>
    <p class="muted">${guided ? 'Tutorials don’t count towards your stats.' : 'Play continues while this menu is open.'}
      ${s.online && !s.isHost ? '<br>Only the host can save and pause the table.' : ''}</p>`, {
    key: 'game-menu',
    onMount(m, close) {
      m.querySelector('[data-settings]').onclick = showSettings;
      m.querySelector('[data-help]').onclick = showRules;
      m.querySelector('[data-save-game]')?.addEventListener('click', () => { close(); leaveSession(true, true); });
      m.querySelector('[data-leave]').onclick = () => { close(); leaveSession(!guided); };
    },
  });
}

// Expose the yield at a legal building site before committing the move.
canvas.addEventListener('pointermove', e => inspectSite(e, board.hover));
function inspectSite(e, id) {
  if(app.screen !== 'game') return;
  const tip = ui.querySelector('[data-inspect]');
  if (board.scenic || e.buttons || board.mode?.kind !== 'vertex' || id == null) {
    tip.classList.add('hidden');
    return;
  }
  const v=GEO.vertices[id];
  const port=app.view.board.harbors.find(h=>v.edges.includes(h.edge));
  tip.innerHTML=v.hexes.map(id=>{
    const tile=app.view.board.hexes[id];
    const r=TERRAIN[tile.terrain].resource;
    return r ? `<span>${resIcon(r)} ${RESOURCE_INFO[r].name} <b>${tile.number}</b></span>` : '';
  }).join('') + (port ? `<span>${port.type==='any' ? '3:1' : resIcon(port.type)+' 2:1'} harbor</span>` : '');
  tip.classList.toggle('hidden',!tip.innerHTML);
  const hud = tip.parentElement;
  const scale = hud.offsetWidth / innerWidth;
  tip.style.left = Math.min(e.clientX * scale + 23, hud.offsetWidth - tip.offsetWidth - 10) + 'px';
  tip.style.top = Math.min(e.clientY * scale + 15, hud.offsetHeight - tip.offsetHeight - 10) + 'px';
}
canvas.addEventListener('pointerleave',()=>ui.querySelector('[data-inspect]')?.classList.add('hidden'));

// Keep the original wire values so earlier clients can still display reactions.
const EMOTES = [
  ['👋', 'Ahoy!'], ['😄', 'Woolly good!'], ['😂', 'Baa-ha-ha!'], ['😮', 'Holy sheep!'],
  ['😢', 'My last grain!'], ['😡', 'Baa humbug!'], ['👍', 'Hooves up!'], ['👏', 'Wool played!'],
  ['🤝', 'Deal!'], ['🤔', 'Seems sheepish…'], ['😈', 'Fleeced!'], ['🙏', 'Spare a brick?'],
  ['GG', 'Good game!'], ['Nice!', 'What a roll!'], ['Oops', 'Oops…'], ['Hurry!', 'Time is grain!'],
];

function emoteArt(index) {
  return `<span class="emote-art" style="background-position:${tilePosition(index)}" aria-hidden="true"></span>`;
}

function toggleEmotes(open) {
  if (open && app.chatDisabled) return;
  ui.querySelector('[data-emotes]').classList.toggle('hidden', !open);
  ui.querySelector('[data-emotebtn]').setAttribute('aria-expanded', String(open));
}

document.addEventListener('pointerdown', (event) => {
  if (ui.querySelector('[data-emotes]:not(.hidden)') && !event.target.closest('[data-emotebtn], [data-emotes]')) toggleEmotes(false);
  if (quick.give && !event.target.closest('[data-quick], .rcard')) openQuickTrade(null);
});

// One small renderer draws the dice for the whole session.
let diceTray = null;
function mountDice() {
  try {
    diceTray ??= new DiceTray();
    diceTray.mount(ui.querySelector('[data-tray]'));
  } catch (error) {
    console.warn('Unable to draw the dice', error);
  }
}

function showDice(dice, animate = true) {
  const wrap = ui.querySelector('[data-dice]');
  if (!wrap || !dice) return;
  wrap.classList.remove('hidden');
  wrap.setAttribute('aria-label', `Rolled ${dice[0]} and ${dice[1]}`);
  clearTimeout(wrap.returnTimer);
  clearTimeout(wrap.sumTimer);
  wrap.classList.toggle('centered', animate && !!app.centerDice);
  if (animate && app.centerDice) wrap.returnTimer = setTimeout(() => wrap.classList.remove('centered'), 1550);
  diceTray?.show(dice, animate);
  const sum = ui.querySelector('[data-dsum]');
  sum.classList.remove('landed');
  sum.textContent = '';
  wrap.sumTimer = setTimeout(() => {
    sum.textContent = dice[0] + dice[1];
    if (animate) sum.classList.add('landed');
  }, animate ? 900 : 0);
}

function showJournal(tab, folded = false) {
  app.sideTab = tab;
  const fold = ui.querySelector('[data-fold]');
  fold.title = folded ? 'Expand' : 'Collapse';
  fold.setAttribute('aria-expanded', String(!folded));
  fold.setAttribute('aria-label', fold.title + (app.chatDisabled ? ' activity' : ' activity and chat'));
  ui.querySelector('.sidepanel').classList.toggle('folded', folded);
  ui.querySelector('[data-log]').classList.toggle('hidden', tab !== 'log');
  ui.querySelector('[data-chatwrap]').classList.toggle('hidden', tab !== 'chat');
  if (!folded) {
    const chat = tab === 'chat';
    const area = ui.querySelector(chat ? '[data-msgs]' : '[data-log]');
    area.scrollTop = area.scrollHeight;
    if (chat) {
      app.unread.clear();
      ui.querySelector('[data-chat] input').focus();
    }
  }
  renderTabs();
}

function renderTabs() {
  const el = ui.querySelector('[data-tabs]');
  if (!el) return;
  el.innerHTML = `<button class="tab ${app.sideTab === 'log' ? 'on' : ''}" data-t="log">${icon('log')} Activity</button>`;
  if (!app.chatDisabled) el.insertAdjacentHTML('beforeend', `<button class="tab ${app.sideTab === 'chat' ? 'on' : ''}" data-t="chat">${icon('chat')} Chat${app.unread.size ? '<span class="dot"></span>' : ''}</button>`);
  el.querySelectorAll('.tab').forEach((t) => (t.onclick = () => showJournal(t.dataset.t)));
}

function showCosts() {
  openModal(`<h2>Building costs</h2>
    <div class="costs" style="font-size:16px;gap:10px 16px;margin-top:12px">
      <span class="e">${costHTML(COSTS.road)}</span><span><b>Road</b>: 0 VP</span>
      <span class="e">${costHTML(COSTS.settlement)}</span><span><b>Settlement</b>: 1 VP</span>
      <span class="e">${costHTML(COSTS.city)}</span><span><b>City</b>: 2 VP</span>
      <span class="e">${costHTML(COSTS.dev)}</span><span><b>Development card</b></span>
    </div>
    <p style="margin-top:14px">Grand Road (5+ continuous segments): 2 VP · Mightiest Guard (3+ Knights played): 2 VP</p>
    <div class="actions"><button class="btn" data-close>Close</button></div>`);
}

// ----- state handling -------------------------------------------------------
function onState(view) {
  if (view.phase === 'ended' && !app.session.tutorial) {
    try { forgetGame(app.session.lobby); } catch {}
    try { saveResult(app.session, view); }
    catch { toast('Couldn’t save this match. Check your local storage.', { err: true, life: 5 }); }
  }
  const first = !app.view;
  const prev = app.view;
  app.view = view;
  refreshRollChart();
  app.timerEnd = view.timer ? Date.now() + view.timer.remaining : null;
  const needsAttention = view.phase === 'ended' || view.trade || view.sub === 'discard' ||
    (view.current === me() && prev?.current !== me());
  if (ui.querySelector('.hud.scenic') && needsAttention) ui.querySelector('[data-hide]').click();
  const entering = app.screen !== 'game';
  if (entering) showGame();
  if (entering || first || view.seq < app.lastSeq) board.clearPieces();
  const isNew = view.seq > app.lastSeq;
  app.lastSeq = view.seq;
  board.syncState(view);
  if (isNew && !first) processEvents(view, prev);
  if (first && view.dice) showDice(view.dice, false);
  if (app.session.tutorial && !isNew) {
    ui.querySelector('[data-dice]').classList.toggle('hidden', !view.dice);
    if (view.dice) showDice(view.dice, false);
  }
  if (view.phase === 'ended' && prev?.phase !== 'ended') celebrateWin(view);
  updateHUD();
  updateBoardMode();
  if (app.session.tutorial) updateCoach();
  checkRequiredModals();
}

function me() {
  return app.session?.mySeat ?? -1;
}

function processEvents(view, prev) {
  const mine = me();
  const session = app.session;
  showCounterResult(view, prev, mine);
  // The proposer sees all counters. A rejection changes the reply without a trade event.
  if (prev.trade?.from === mine && view.trade?.id === prev.trade.id &&
      Object.keys(prev.trade.counters || {}).some(seat => view.trade.responses[seat] === 'rejected')) {
    audio.play('reject');
  }
  for (const e of view.events || []) {
    switch (e.type) {
      case 'roll': {
        audio.play('dice');
        showDice(e.dice, true);
        const sum = e.dice[0] + e.dice[1];
        setTimeout(() => {
          if (app.session !== session || (session.tutorial && app.view.seq < view.seq)) return;
          board.highlightRoll(sum);
          if (sum !== 7) board.showProduction(view, sum);
        }, 900);
        break;
      }
      case 'produce': {
        if (e.roll == null && e.vertex != null) board.showSetupGain(view, e.vertex);
        const g = e.gains?.[mine];
        if (g && handTotal(g) > 0) {
          setTimeout(() => {
            if (app.session !== session) return;
            audio.play('produce');
            bumpCards(g);
          }, e.roll == null ? 200 : 1000);
        }
        break;
      }
      case 'seven':
        setTimeout(() => {
          if (app.session !== session) return;
          audio.play('seven');
          if (!session.tutorial) toast(`<span class="emoji">🏴‍☠️</span> The Robber strikes!`, { big: true });
        }, 900);
        break;
      case 'build':
        audio.play(e.what === 'city' ? 'city' : e.what === 'road' ? 'road' : 'settlement');
        break;
      case 'raider':
        audio.play('robber');
        break;
      case 'steal':
        audio.play('steal', view.events.some(event => event.type === 'raider') ? 0.38 : 0);
        if (e.target === mine) toast(`${playerName(view, e.player)} stole ${e.secret ? resIcon(e.secret.resource) : 'a card'} from you!`, { err: true });
        else if (!session.tutorial && e.player === mine && e.secret) toast(`You stole ${resIcon(e.secret.resource)} from ${playerName(view, e.target)}`);
        break;
      case 'buyDev':
        audio.play('card');
        if (e.player === mine && e.secret) {
          app.justDrew = { type: e.secret.card, at: performance.now() };
          if (!session.tutorial) toast(`You drew <b>${DEV_INFO[e.secret.card].name}</b>`);
        }
        break;
      case 'playDev':
        audio.play('reveal');
        if (!session.tutorial) showCardReveal(e.card, e.player === mine ? 'You played' : `${playerName(view, e.player)} played`);
        break;
      case 'monopoly':
        if (e.player !== mine) toast(`${playerName(view, e.player)} claimed all ${resIcon(e.resource)} (${e.total})`, { err: true });
        break;
      case 'award':
        if (session.tutorial) break;
        if (view.phase !== 'ended') audio.play('award', 0.48);
        toast(`${playerName(view, e.player)} ${e.award === 'road' ? 'built the <b>Grand Road</b> 🛤️' : 'now leads the <b>Mightiest Guard</b> 🛡️'}`, { big: true });
        break;
      case 'trade':
        if (e.player === mine || e.with === mine) audio.play('trade');
        break;
      case 'offer':
        if (e.player !== mine && view.trade) audio.play('offer');
        break;
      case 'tradeResponse':
        if (e.counter && view.trade?.from === mine) audio.play('offer');
        break;
      case 'offerWithdrawn':
        if (e.player !== mine && prev.trade && !prev.trade.counters?.[mine]) toast(`${playerName(view, e.player)} withdrew their trade offer`);
        break;
      case 'discard':
        audio.play('card');
        break;
      case 'turn':
        if (e.player === mine) {
          audio.play('turn');
          if (!session.tutorial) toast('Your turn!', { big: true, life: 1.6 });
        }
        break;
    }
  }
}

function bumpCards(g) {
  for (const r of RESOURCES) {
    if (!g[r]) continue;
    const c = ui.querySelector(`.rcard[data-r="${r}"]`);
    if (c) {
      c.classList.remove('bump');
      void c.offsetWidth;
      c.classList.add('bump');
    }
  }
}

function updateHUD() {
  updatePlayers();
  updateStatus();
  updateBank();
  updateActions();
  updateHand();
  updateOffer();
  updateLog();
  updateHint();
}

function updatePlayers() {
  const v = app.view;
  const el = ui.querySelector('[data-players]');
  if (!v || !el) return;
  const seats = app.session.lobby?.seats || [];
  const prevBubbles = {};
  ui.querySelector('[data-goal]').textContent = `${v.winPoints} VP to win`;
  const toggle = ui.querySelector('[data-trade-open]');
  const open = v.players[me()]?.openToTrades;
  toggle.hidden = open == null || v.phase === 'ended';
  toggle.setAttribute('aria-checked', String(!!open));
  toggle.querySelector('.toggle').classList.toggle('on', !!open);
  toggle.title = open ? 'Pause incoming offers and withdraw your current reply' : 'Receive trade offers again';
  el.querySelectorAll('.bubble').forEach((b) => (prevBubbles[b.dataset.seat] = b));
  el.innerHTML = v.players.map((p, i) => {
    const active = v.phase !== 'ended' && v.current === i;
    const offline = seats[i] && seats[i].kind === 'human' && !seats[i].connected;
    const host = app.session.online && seats[i]?.host;
    const reserved = offline && v.phase !== 'ended' && app.rejoinEnds?.[i] != null;
    const tag = offline ? (reserved ? `<small class="rejoin" title="Level 3 bot takes over when this timer ends">Offline <b role="timer" data-rejoin="${i}"></b></small>` : '<small>Offline</small>')
      : p.isBot ? `<small title="${botLevel(p.difficulty).name}">Bot ${botLevel(p.difficulty).level}</small>`
      : i === me() ? '<small class="self">You</small>' : '';
    const vp = publicVP(v, i);
    const hidden = i === me() ? totalVP(v, i) - vp : 0;
    return `
      <div class="pcard ${active ? 'active' : ''} ${offline ? 'offline' : ''}" ${teamAttrs(p.color)} data-seat="${i}">
        ${active ? '<div class="turn-arrow"></div>' : ''}
        ${avatarHTML(p.avatar, p.color, 44)}
        <div class="info">
          <div class="nm">${host ? `<small class="host-mark" title="Host" aria-label="Host">${icon('crown')}</small>` : ''}<span title="${esc(p.name)}">${esc(p.name)}</span>${tag}${muteButton(i)}</div>
          <div class="stats">
            <span title="Resource cards">${icon('cards')} ${p.handCount}</span>
            <span title="Development cards">${icon('dev')} ${p.devCount}</span>
            <span title="Knights played">${icon('knight')} ${p.knights}</span>
            <span title="Longest road">${icon('road')} ${v.roadLengths?.[i] ?? 0}</span>
          </div>
          ${v.longestRoad === i ? '<div class="badge">Grand Road +2</div>' : ''}
          ${v.largestArmy === i ? '<div class="badge">Mightiest Guard +2</div>' : ''}
        </div>
        <div class="vp" title="${vp} public victory points${hidden ? ` · ${hidden} hidden` : ''}">${vp}${hidden ? `<span>+${hidden}</span>` : ''}<small>VP</small></div>
      </div>`;
  }).join('');
  // keep running emote bubbles
  tickClock();
  for (const [seat, b] of Object.entries(prevBubbles)) {
    const card = el.querySelector(`.pcard[data-seat="${seat}"]`);
    if (card) card.appendChild(b);
  }
}

function updateStatus() {
  const v = app.view;
  const el = ui.querySelector('[data-status]');
  if (!el) return;
  const mine = v.current === me();
  el.classList.toggle('mine', mine && v.phase !== 'ended');
  let main, sub = '';
  if (v.phase === 'ended') {
    main = `${icon('crown')} ${playerName(v, v.winner)} wins!`;
  } else if (v.sub === 'discard') {
    const need = v.discards[me()];
    main = need ? `Discard ${need} cards` : 'Waiting for players to discard…';
    sub = Object.keys(v.discards).map((p) => playerName(v, Number(p))).join(', ');
  } else if (app.rejoinEnds?.[v.current] != null) {
    main = 'Waiting for reconnection';
    sub = playerName(v, v.current);
  } else if (mine) {
    main = { setupSettlement: 'Place your settlement', setupRoad: 'Place a road beside it', roll: 'Roll the dice', main: 'Trade and build', moveRaider: 'Move the Robber', steal: 'Choose who to rob', roadBuilding: `Place ${v.freeRoads} free road${v.freeRoads === 1 ? '' : 's'}` }[v.sub] || describeSub(v);
    sub = v.phase === 'setup' ? `Your setup · round ${v.setupIndex < v.players.length ? 1 : 2}` : `Your turn · ${v.turnNumber}`;
  } else {
    main = { setupSettlement: 'Placing a settlement', setupRoad: 'Laying a road', roll: 'Rolling the dice',
      main: 'Trading and building', moveRaider: 'Moving the Robber', steal: 'Choosing a player to rob',
      roadBuilding: 'Building roads' }[v.sub] || describeSub(v);
    sub = `${playerName(v, v.current)} · ${v.phase === 'setup' ? 'Setup' : 'Turn ' + v.turnNumber}`;
  }
  el.querySelector('[role="status"]').innerHTML = `${sub ? `<div class="sub"><span>${sub}</span></div>` : ''}<div>${main}</div>`;
  renderClock();
}

// Timed decisions can obscure the banner. Both readouts use the same host snapshot.
function renderClock() {
  const t = app.view?.timer;
  const mine = t?.seats.includes(me());
  for (const el of document.querySelectorAll('[data-clock]')) {
    el.hidden = !t || app.view.phase === 'ended';
    if (el.hidden) continue;
    el.classList.toggle('mine', mine);
    el.querySelector('small').textContent = mine ? 'Your time' : 'Time left';
  }
  tickClock();
}

function tickClock() {
  if (app.view && app.rejoinEnds?.some(t => t != null)) {
    for (const el of ui.querySelectorAll('[data-rejoin]')) {
      const left = Math.max(0, Math.ceil((app.rejoinEnds[el.dataset.rejoin] - Date.now()) / 1000));
      const text = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      if (el.textContent !== text) el.textContent = text;
    }
  }
  if (!app.view?.timer || app.timerEnd == null) return;
  const remaining = Math.max(0, app.timerEnd - Date.now());
  const fraction = Math.min(1, remaining / app.view.timer.total);
  const left = Math.ceil(remaining / 1000);
  const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  for (const el of document.querySelectorAll('[data-clock]:not([hidden])')) {
    el.style.setProperty('--remaining', fraction);
    el.classList.toggle('urgent', left <= 10);
    const value = el.querySelector('b');
    if (value.textContent !== time) value.textContent = time;
  }
}
setInterval(tickClock, 250);

function updateBank() {
  const v = app.view;
  const el = ui.querySelector('[data-bank]');
  if (!el) return;
  el.innerHTML = '<small>Bank</small>' + RESOURCES.map((r) => `<div class="b" title="${RESOURCE_INFO[r].name} in bank"><span class="e">${resIcon(r)}</span>${v.bank[r]}</div>`).join('') +
    `<div class="b" title="Development cards left"><span class="e">${resIcon('dev')}</span>${v.devDeckCount ?? 0}</div>`;
}

window.addEventListener('resize', () => { if (app.view) updateHand(); });

function updateHand() {
  const v = app.view;
  const el = ui.querySelector('[data-hand]');
  const dh = ui.querySelector('[data-devhand]');
  if (!el) return;
  const p = v.players[me()];
  if (!p || !p.hand) {
    el.innerHTML = '<span class="muted">Spectating</span>';
    if (dh) dh.innerHTML = '';
    return;
  }
  const ratios = tradeRatios(v, me());
  const focused = el.contains(document.activeElement) ? document.activeElement.dataset.r : null;
  el.innerHTML = RESOURCES.map((r) => `
    <button type="button" class="rcard r-${r} ${p.hand[r] ? '' : 'zero'}" data-r="${r}" aria-haspopup="dialog" aria-expanded="${quick.give === r}"
      aria-label="${RESOURCE_INFO[r].name}, ${p.hand[r]} in hand. Trade with the bank">
      <span class="ic">${resIcon(r)}<span class="cnt">${p.hand[r]}</span></span><span class="lbl">${RESOURCE_INFO[r].name}</span>
      <span class="hover-note"><b>${RESOURCE_INFO[r].name}</b>${p.hand[r]} in hand · ${v.bank[r]} in bank
        <span>Click to trade ${ratios[r]} for 1 at the bank</span></span>
    </button>`).join('');
  if (focused) el.querySelector(`[data-r="${focused}"]`).focus({ preventScroll: true });
  updateQuickTrade();
  if (dh) renderDevHand(dh, v, p);
}

// ----- quick bank trade -------------------------------------------------------
// Click a resource in the hand to see everything the bank gives for it. Each
// good is one click, and the menu stays open so that trades can be repeated.
const quick = { give: null, seq: -1, got: null };

function openQuickTrade(r) {
  if (quick.give === r) return;
  const opening = r && !quick.give;
  quick.give = r;
  quick.got = null;
  quick.seq = -1;
  ui.querySelectorAll('.rcard').forEach(c => c.setAttribute('aria-expanded', String(c.dataset.r === r)));
  updateQuickTrade(opening);
}

function quickTradeState(v, give) {
  const held = v.players[me()].hand[give], ratio = tradeRatios(v, me())[give];
  const name = RESOURCE_INFO[give].name;
  let note = '';
  if (v.phase !== 'play') note = v.phase === 'ended' ? 'The game is over' : 'The bank opens after setup';
  else if (v.current !== me()) note = 'You can trade on your turn';
  else if (v.sub === 'roll') note = 'Roll the dice first';
  else if (v.sub !== 'main') note = 'Finish the current move first';
  else if (held < ratio) note = `Collect ${ratio - held} more ${name}`;
  return { held, ratio, name, note };
}

function updateQuickTrade(opening = false) {
  const el = ui.querySelector('[data-quick]');
  if (!el) return;
  const v = app.view, { give } = quick;
  if (!give || !v?.players[me()]?.hand) { el.replaceChildren(); return; }
  const { held, ratio, name, note } = quickTradeState(v, give);
  const lesson = app.session.lesson;
  // One click makes one trade. Wait for the table to confirm it before the next.
  const settled = quick.seq !== v.seq;
  const got = settled ? quick.got : null;
  if (settled) quick.got = null;
  const goods = RESOURCES.filter(r => r !== give).map(get => {
    const empty = !v.bank[get];
    const allowed = !lesson || matchesLesson(lesson.action, { type: 'bankTrade', give, get });
    const label = RESOURCE_INFO[get].name;
    return `<button type="button" class="qt-good ${got === get ? 'got' : ''} ${lesson && allowed ? 'lesson-cue' : ''}" data-quick-get="${get}" data-nosound
      ${note || empty || !allowed || !settled ? 'disabled' : ''} aria-label="Trade ${ratio} ${name} for 1 ${label}">
      <span class="qt-art">${resIcon(get)}<b>+1</b></span><span class="nm">${label}</span>
      <span class="qt-cost">${empty ? 'Bank is out' : `−${ratio} ${resIcon(give)}`}</span></button>`;
  }).join('');
  const times = Math.floor(held / ratio);
  const focused = el.contains(document.activeElement) ? document.activeElement.dataset.quickGet : null;
  el.innerHTML = `<div class="quick-trade panel ${opening ? 'opening' : ''}" role="dialog" aria-label="Trade ${name} with the bank">
    <header><span><b>${ratio} ${name}</b> for 1</span><small class="${ratio < 4 ? 'harbor' : ''}">${ratio < 4 ? `${ratio}:1 harbor` : 'Bank rate 4:1'}</small></header>
    <div class="qt-goods">${goods}</div>
    <footer role="status"><span class="qt-pips" aria-hidden="true">${Array.from({ length: ratio }, (_, i) => `<i class="${i < held ? 'on' : ''}"></i>`).join('')}</span>
      ${note || (times > 1 ? `Enough for ${times} trades` : 'Enough for 1 trade')}</footer></div>`;
  const box = el.firstElementChild, bar = el.parentElement;
  const card = ui.querySelector(`.rcard[data-r="${give}"]`), hand = card.offsetParent;
  const middle = hand.offsetLeft + card.offsetLeft + card.offsetWidth / 2;
  const left = Math.max(0, Math.min(bar.clientWidth - box.offsetWidth, middle - box.offsetWidth / 2));
  box.style.left = `${Math.round(left)}px`;
  box.style.setProperty('--tip', `${Math.round(middle - left)}px`);
  el.querySelectorAll('[data-quick-get]').forEach(b => (b.onclick = () => {
    if (b.disabled) return;
    const get = b.dataset.quickGet;
    // A local table answers inside act(), so mark the trade as pending first.
    Object.assign(quick, { seq: app.view.seq, got: get });
    const { seq } = quick;
    app.session.act({ type: 'bankTrade', give, get });
    if (app.view?.seq === seq) updateQuickTrade();
    // If the table refuses the trade, no new state arrives to unlock the menu.
    setTimeout(() => {
      if (quick.give !== give || quick.seq !== seq || app.view?.seq !== seq) return;
      Object.assign(quick, { seq: -1, got: null });
      updateQuickTrade();
    }, 1500);
  }));
  if (got) bumpCards({ [got]: 1 });
  if (focused) {
    const again = el.querySelector(`[data-quick-get="${focused}"]`);
    (again.disabled ? card : again).focus({ preventScroll: true });
  }
}

// Development cards fan out along the bottom edge like a hand of cards.
const KIND_ORDER = { knight: 0, progress: 1, vp: 2 };
function renderDevHand(dh, v, p) {
  const playable = new Set(playableDev(v, me()));
  const cards = p.dev
    .map((d, idx) => ({ ...d, idx, fresh: d.turn >= v.turnNumber }))
    .sort((a, b) => KIND_ORDER[DEV_INFO[a.type].kind] - KIND_ORDER[DEV_INFO[b.type].kind] || a.type.localeCompare(b.type) || a.idx - b.idx);
  const n = cards.length;
  // sit in the gap between the resource cards and the action buttons
  // Work in the HUD's coordinate space so display scaling also scales the fan.
  const hand = ui.querySelector('[data-hand]');
  const actions = ui.querySelector('[data-actions]');
  const start = hand.offsetLeft + hand.offsetWidth;
  const gap = actions.offsetLeft - start;
  const avail = gap - 40;
  dh.style.left = `${Math.round(hand.parentElement.offsetLeft + start + gap / 2)}px`;
  const CARD_W = 108; // 180px face at scale(0.6)
  const spacing = n <= 1 ? 0 : Math.max(8, Math.min(86, (avail - CARD_W) / (n - 1)));
  const maxAngle = Math.min(24, n * 3.2);
  const drew = app.justDrew && performance.now() - app.justDrew.at < 1500 ? app.justDrew.type : null;
  let drewMarked = false;
  // the newest copy of the drawn type gets the draw animation
  const newestIdx = drew ? Math.max(...cards.filter((c) => c.type === drew).map((c) => c.idx)) : -1;
  dh.innerHTML = cards.map((c, i) => {
    const t = n <= 1 ? 0 : i / (n - 1) - 0.5; // -0.5 .. 0.5
    const vp = isVPCard(c.type);
    const can = !vp && playable.has(c.type);
    const enter = !drewMarked && c.idx === newestIdx;
    if (enter) drewMarked = true;
    const tip = vp ? 'Worth 1 victory point. Counts automatically.'
      : c.fresh ? 'Bought this turn. Playable from your next turn.'
      : can ? 'Click to play' : '';
    return devCardHTML(c.type, {
      cls: `in-hand ${can ? 'playable' : ''} ${!vp && !can ? 'unplayable' : ''} ${enter ? 'enter' : ''}`,
      attrs: `data-dev="${c.type}" tabindex="0" role="button" title="${esc(tip)}" style="--x:${(t * spacing * (n - 1)).toFixed(1)}px;--r:${(t * maxAngle).toFixed(2)}deg;--y:${(t * t * 4 * Math.min(12, n * 1.8)).toFixed(1)}px;--z:${i + 1}"`,
      badge: c.fresh && !vp ? '<div class="dc-new">NEW</div>' : '',
    });
  }).join('');
  dh.querySelectorAll('[data-dev]').forEach((d) => {
    d.onclick = () => playDevCard(d.dataset.dev);
    d.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) d.click();
    };
  });
}

// A big card shown briefly in the middle of the screen when someone plays one.
function showCardReveal(type, caption) {
  document.querySelectorAll('.card-reveal').forEach((n) => n.remove());
  const el = document.createElement('div');
  el.className = 'card-reveal';
  el.innerHTML = `<div class="cap">${caption}</div>${devCardHTML(type)}`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function updateActions() {
  const v = app.view;
  const el = ui.querySelector('[data-actions]');
  if (!el) return;
  const i = me();
  const p = v.players[i];
  const myTurn = v.phase === 'play' && v.current === i;
  const mainPhase = myTurn && v.sub === 'main';
  const hand = p?.hand || {};
  const left = p ? piecesLeft(v, i) : {};
  const can = {
    road: mainPhase && canAfford(hand, COSTS.road) && left.road > 0 && validRoadSpots(v, i).length > 0,
    settlement: mainPhase && canAfford(hand, COSTS.settlement) && left.settlement > 0 && validSettlementSpots(v, i).length > 0,
    city: mainPhase && canAfford(hand, COSTS.city) && left.city > 0 && validCitySpots(v, i).length > 0,
    dev: mainPhase && canAfford(hand, COSTS.dev) && (v.devDeckCount ?? 0) > 0,
  };
  if (app.buildMode && !can[app.buildMode]) app.buildMode = null;
  const btn = (key, label, enabled, k, primary = false) => {
    const guided = app.session.tutorial;
    const locked = guided && app.session.lesson?.button !== key;
    if (locked) enabled = primary = false;
    const cost = COSTS[key];
    const remaining = key === 'dev' ? v.devDeckCount ?? 0 : left[key];
    const stock = key === 'dev' ? `${remaining} cards in the deck` : remaining == null ? '' : `${remaining} of ${PIECE_LIMITS[key]} pieces left`;
    const price = Object.entries(cost || {});
    const missing = price.filter(([r, n]) => (hand[r] || 0) < n);
    const details = price.map(([r, n]) => `${n} ${RESOURCE_INFO[r].name}`).join(' · ');
    const name = { settlement: 'Settlement', dev: 'Development card', endRB: 'Stop building roads' }[key] || label;
    let reason = '';
    if (!enabled) {
      if (locked) reason = 'Follow the current tutorial step';
      else if (remaining === 0) reason = key === 'dev' ? 'The deck is empty' : 'No pieces left';
      else if (v.phase === 'setup') reason = 'Available after setup';
      else if (!myTurn) reason = 'Wait for your turn';
      else if (!mainPhase) reason = v.sub === 'roll' ? 'Roll the dice first' : 'Finish the current action first';
      else if (missing.length) reason = 'Need ' + missing.map(([r, n]) => `${n - (hand[r] || 0)} ${RESOURCE_INFO[r].name}`).join(', ');
      else reason = 'No available building site';
    }
    const tip = [stock, details, reason].filter(Boolean);
    const selected = app.buildMode === key;
    return `<button class="abtn ${selected ? 'on' : ''} ${primary ? 'primary' : ''}" data-a="${key}" ${enabled ? '' : 'disabled'}
      aria-label="${name}" ${k ? `aria-keyshortcuts="${k}"` : ''} ${cost ? `aria-description="${tip.join('. ')}"` : ''}
      ${left[key] == null ? '' : `aria-pressed="${selected}"`}>
      ${k ? `<kbd>${k}</kbd>` : ''}
      ${stock ? `<span class="stock ${remaining === 0 ? 'empty-stock' : ''}" aria-hidden="true">${remaining}</span>` : ''}
      ${actionEmblem(key)}<span class="action-label">${label}</span>
      ${cost ? `<span class="cost">${costHTML(cost, hand)}</span>` : ''}
      ${tip.length ? `<span class="hover-note" aria-hidden="true"><b>${name}</b>${tip.map(line => `<span>${line}</span>`).join('')}</span>` : ''}
    </button>`;
  };
  el.innerHTML =
    btn('trade', 'Trade', mainPhase, 'T') +
    btn('road', 'Road', can.road, '1') +
    btn('settlement', 'Settle', can.settlement, '2') +
    btn('city', 'City', can.city, '3') +
    btn('dev', 'Develop', can.dev, '4') +
    (myTurn && v.sub === 'roll' ? btn('roll', 'Roll dice', true, 'R', true)
      : myTurn && v.sub === 'roadBuilding' ? btn('endRB', 'Stop', true, null, true)
      : btn('end', 'End turn', mainPhase, 'E', mainPhase));
  el.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => doAction(b.dataset.a)));
}

function doAction(a) {
  const v = app.view;
  if (!v) return;
  const s = app.session;
  if (s.tutorial && a !== s.lesson?.button) return;
  switch (a) {
    case 'roll':
      if (v.current === me() && v.sub === 'roll') s.act({ type: 'roll' });
      break;
    case 'end':
      if (v.current === me() && v.sub === 'main') {
        app.buildMode = null;
        s.act({ type: 'endTurn' });
      }
      break;
    case 'trade':
      if (v.current === me() && v.sub === 'main') showTrade();
      break;
    case 'dev':
      if (v.current === me() && v.sub === 'main') s.act({ type: 'buyDev' });
      break;
    case 'endRB':
      s.act({ type: 'endRoadBuilding' });
      break;
    case 'road':
    case 'settlement':
    case 'city':
      app.buildMode = app.buildMode === a ? null : a;
      updateActions();
      updateBoardMode();
      updateHint();
      break;
  }
}

function updateBoardMode() {
  ui.querySelector('[data-inspect]')?.classList.add('hidden');
  const v = app.view;
  if (!v) return board.setMode(null);
  const i = me();
  const color = v.players[i]?.color;
  const act = (a) => app.session.act(a);
  let mode = null;
  if (v.phase !== 'ended' && v.current === i) {
    if (v.sub === 'setupSettlement') {
      mode = { kind: 'vertex', ids: validSettlementSpots(v, i, true), ghost: 'settlement', color, onPick: (id) => act({ type: 'placeSettlement', vertex: id }) };
    } else if (v.sub === 'setupRoad' || v.sub === 'roadBuilding') {
      mode = { kind: 'edge', ids: validRoadSpots(v, i), ghost: 'road', color, onPick: (id) => act({ type: 'placeRoad', edge: id }) };
    } else if (v.sub === 'moveRaider') {
      mode = { kind: 'hex', ids: validRaiderHexes(v), ghost: null, color: 'ivory', onPick: (id) => act({ type: 'moveRaider', hex: id }) };
    } else if (v.sub === 'main' && app.buildMode) {
      const done = () => { app.buildMode = null; };
      if (app.buildMode === 'road') mode = { kind: 'edge', ids: validRoadSpots(v, i), ghost: 'road', color, onPick: (id) => { done(); act({ type: 'placeRoad', edge: id }); } };
      if (app.buildMode === 'settlement') mode = { kind: 'vertex', ids: validSettlementSpots(v, i), ghost: 'settlement', color, onPick: (id) => { done(); act({ type: 'placeSettlement', vertex: id }); } };
      if (app.buildMode === 'city') mode = { kind: 'vertex', ids: validCitySpots(v, i), ghost: 'city', color, onPick: (id) => { done(); act({ type: 'placeCity', vertex: id }); } };
    }
  }
  if (mode && app.session.tutorial) {
    const a = app.session.lesson.action;
    mode.ids = mode.ids.filter(id => id === (a.vertex ?? a.edge ?? a.hex));
  }
  const sig = mode ? `${mode.kind}:${mode.ghost}:${mode.ids.join(',')}` : 'none';
  if (sig === app.modeSig) {
    if (board.mode && mode) board.mode.onPick = mode.onPick;
    return;
  }
  app.modeSig = sig;
  board.setMode(mode);
  positionTutorialTarget();
}

function updateHint() {
  const el = ui.querySelector('[data-hint]');
  if (!el) return;
  const v = app.view;
  let text = '';
  if (app.buildMode && v.sub === 'main') text = `Select a marked spot for your ${app.buildMode}. <kbd>Esc</kbd> Cancel`;
  else if (v.current === me() && v.sub === 'moveRaider') text = 'Click a tile to move the Robber there.';
  else if (v.current === me() && (v.sub === 'setupSettlement')) text = 'Select a marked corner to found your settlement.';
  else if (v.current === me() && (v.sub === 'setupRoad' || v.sub === 'roadBuilding')) text = 'Select a marked edge to lay a road.';
  el.innerHTML = text ? `<div class="hint-bar panel">${text}</div>` : '';
}

function updateLog() {
  const v = app.view;
  const el = ui.querySelector('[data-log]');
  if (!el) return;
  const intro = v.phase==='setup' ? `<div class="intro">
    Hover over a marked corner to preview its resources. More dots mean a roll is more likely.
  </div>` : '';
  el.innerHTML = intro + v.log.map(m => `<div>${formatLog(v, m)}</div>`).join('');
  el.scrollTop = el.scrollHeight;
}

// ----- trade offer box -------------------------------------------------------
// Also handle the case where a bot closes the entire offer in one action.
function showCounterResult(view, prev, mine) {
  const old = prev.trade;
  if (!old?.counters?.[mine] || view.players[mine]?.openToTrades === false) return;
  const same = view.trade?.id === old.id;
  if (same && view.trade.responses[mine] !== 'rejected') return;
  const trade = view.events.find(e => e.type === 'trade' && e.with != null);
  const accepted = trade?.with === mine;
  const expired = (view.trade && !same) || view.current !== old.from || view.events.some(e => e.type === 'offerWithdrawn');
  if (!accepted && !expired) audio.play('reject');
  const title = accepted ? 'Counteroffer accepted' : expired ? 'Offer closed' : 'Counteroffer declined';
  const name = playerName(view, old.from);
  const detail = accepted ? `${name} traded with you.`
    : trade ? `${name} traded with ${playerName(view, trade.with)}.`
    : expired ? `The original offer from ${name} ended.`
    : same ? `${name} kept the original offer open.` : `${name} closed the trade.`;

  const area = ui.querySelector('[data-trade-result]');
  const notice = document.createElement('div');
  notice.className = `counter-result panel${accepted ? ' accepted' : ''}`;
  notice.innerHTML = `${avatarHTML(view.players[old.from].avatar, view.players[old.from].color, 36)}
    <div><strong>${title}</strong>${detail}</div>
    <button aria-label="Dismiss trade notification">×</button>`;
  area.replaceChildren(notice);
  notice.querySelector('button').onclick = () => notice.remove();
  setTimeout(() => notice.remove(), 6500);
}

// Both boxes describe the deal from the viewer's side, including when reviewing a counter.
function offerLine(give, receive) {
  const side = (kind, label, hand) => {
    const goods = RESOURCES.filter(r => hand[r] > 0);
    return `<div class="side ${kind}">
      <h4>${label}</h4>
      <div class="offer-goods ${goods.length > 1 ? 'multiple' : ''}">
        ${goods.map(r => `<span>${resIcon(r)}<b>${hand[r]}</b> ${RESOURCE_INFO[r].name}</span>`).join('')}
      </div>
    </div>`;
  };
  return `<div class="offer-line">
    ${side('give', 'You give', give)}
    ${icon('trade')}
    ${side('receive', 'You receive', receive)}
  </div>`;
}

function updateOffer(review = app.tradeReview) {
  const v = app.view;
  const el = ui.querySelector('[data-offer]');
  if (!el) return;
  const t = v.trade;
  const i = me();
  app.tradeReview = null;
  if (!t || v.phase !== 'play') { el.innerHTML = ''; return; }
  const hand = v.players[i].hand;
  const act = (action) => app.session.act({ id: t.id, ...action });

  if (t.from === i) {
    // Never switch what the confirmation button buys when a reply changes.
    if (review?.id === t.id && (review.counterId != null
      ? t.counters?.[review.with]?.id === review.counterId
      : t.responses[review.with] === 'accept')) app.tradeReview = review;
    const selected = app.tradeReview?.with;
    const counter = t.counters?.[selected];
    const give = counter ? counter.want : t.give;
    const get = counter ? counter.give : t.want;
    const canPay = canAfford(hand, give);
    const labels = { accept: 'Accepted', counter: 'Counteroffer', decline: 'Declined', rejected: 'Rejected', closed: 'Trades off' };
    const replies = v.players.map((p, k) => {
      if (k === i) return '';
      const status = t.responses[k];
      const editing = Array.isArray(v.drafting) && v.drafting.includes(k);
      const ready = status === 'accept' || status === 'counter';
      return `<button class="resp ${status || ''}${editing ? ' drafting' : ''}" data-review="${k}" aria-pressed="${selected === k}" ${ready ? '' : 'disabled'}>
        ${avatarHTML(p.avatar, p.color, 26)}
        <span><b title="${esc(p.name)}">${esc(p.name)}</b><small>${editing ? 'Drafting counter…' : labels[status] || 'Waiting…'}</small></span>
      </button>`;
    }).join('');
    el.innerHTML = `<div class="offer-box panel">
      <strong>${counter ? 'Counteroffer from ' + playerName(v, selected) : selected != null ? 'Trade with ' + playerName(v, selected) : 'Your offer'}</strong>
      ${offerLine(give, get)}
      <div class="resp-list" aria-live="polite">${replies}</div>
      <div class="offer-actions">
        <button class="btn secondary small" data-cancel>Cancel offer</button>
        ${counter ? '<button class="btn danger small" data-reject data-nosound>Reject counter</button>' : ''}
        ${selected != null ? `<button class="btn good small" data-with="${selected}" data-nosound ${canPay && v.sub === 'main' ? '' : 'disabled'}>${!canPay ? 'Short on cards' : v.sub === 'main' ? 'Confirm trade' : 'Finish action first'}</button>`
          : '<span class="muted">Select a reply to review it</span>'}
      </div></div>`;
    el.querySelectorAll('[data-review]').forEach((button) => {
      const seat = Number(button.dataset.review);
      button.onclick = () => updateOffer(selected === seat ? null : { id: t.id, with: seat, counterId: t.counters?.[seat]?.id });
    });
    el.querySelector('[data-with]')?.addEventListener('click', () => act({ type: 'confirmTrade', ...review }));
    el.querySelector('[data-reject]')?.addEventListener('click', () => act({ type: 'rejectCounter', ...review }));
    el.querySelector('[data-cancel]').onclick = () => act({ type: 'cancelTrade' });
    return;
  }

  const response = t.responses[i];
  const counter = t.counters?.[i];
  const canPay = canAfford(hand, t.want);
  const messages = {
    accept: 'Accepted. Waiting for confirmation…', decline: 'You declined.',
    counter: 'Counteroffer sent. Waiting for confirmation…', rejected: 'Counteroffer declined. The original offer is still open.',
  };
  el.innerHTML = `<div class="offer-box panel">
    <strong>Offer from ${playerName(v, t.from)}</strong>
    ${offerLine(t.want, t.give)}
    ${counter ? `<div class="counter-summary">Your counteroffer · Give ${handToHTML(counter.give)} · Receive ${handToHTML(counter.want)}</div>` : ''}
    ${response ? `<div class="${response === 'rejected' ? 'counter-declined' : 'muted'}">${messages[response]}</div>` : ''}
    <div class="offer-actions">
      ${response === 'accept' ? '' : `<button class="btn good small" data-acc aria-keyshortcuts="Y" ${canPay ? '' : 'disabled'}>${!canPay ? 'Short on cards' : counter ? 'Accept original' : 'Accept'} <kbd>Y</kbd></button>`}
      ${t.counters ? `<button class="btn small" data-counter>${counter ? 'Edit counter' : 'Counteroffer'}</button>` : ''}
      ${response === 'decline' ? '' : `<button class="btn secondary small" data-dec aria-keyshortcuts="N">${counter || response === 'accept' ? 'Withdraw' : 'Decline'} <kbd>N</kbd></button>`}
    </div></div>`;
  el.querySelector('[data-acc]')?.addEventListener('click', () => act({ type: 'respondTrade', accept: true }));
  el.querySelector('[data-dec]')?.addEventListener('click', () => act({ type: 'respondTrade', accept: false }));
  el.querySelector('[data-counter]')?.addEventListener('click', () => showTrade(t));
}

// ----- trade modal ------------------------------------------------------------
function guideTrade(modal, expected, tab, give, get, offer) {
  const bank = tab === 'bank';
  const submit = modal.querySelector(bank ? '[data-bank]' : '[data-offer]');
  const action = bank ? { type: 'bankTrade', give, get } : { type: 'offerTrade', ...offer };
  const cue = selector => modal.querySelector(selector).classList.add('lesson-cue');
  if (matchesLesson(expected, action)) return submit.classList.add('lesson-cue');
  submit.disabled = true;
  if (expected.type === 'bankTrade') {
    if (!bank) return cue('[data-tab=bank]');
    if (give !== expected.give) return cue(`[data-give="${expected.give}"]`);
    return cue(`[data-get="${expected.get}"]`);
  }
  if (bank) return cue('[data-tab=players]');
  // Highlight a minus button if the player has added an extra card.
  for (const side of ['give', 'want']) {
    for (const r of RESOURCES) {
      const delta = (expected[side][r] || 0) - offer[side][r];
      if (delta) return cue(`[data-side="${side}"][data-r="${r}"][data-d="${Math.sign(delta)}"]`);
    }
  }
}

function showTrade(incoming = null) {
  const i = me();
  const lesson = app.session.lesson;
  let tab = incoming ? 'players' : 'bank';
  let give = null, get = null;
  const previous = incoming?.counters[i];
  const offer = {
    give: { ...(previous?.give ?? incoming?.want ?? emptyHand()) },
    want: { ...(previous?.want ?? incoming?.give ?? emptyHand()) },
  };
  closeKeyedModal('trade');
  const session = app.session;
  if (incoming) session.editCounter(incoming.id, true);
  openModal('<div data-body></div>', {
    key: 'trade', wide: true, timed: true,
    onClose: () => { if (incoming) session.editCounter(incoming.id, false); },
    onMount: (m, close) => {
      const draw = () => {
        const v = app.view;
        if (v?.phase !== 'play') return close();
        if (incoming ? v.trade?.id !== incoming.id : v.current !== i || v.sub !== 'main') return close();
        const hand = v.players[i].hand;
        const ratios = tradeRatios(v, i);
        // A local host can redraw synchronously inside act(). Keep a repeatable
        // pair intact until the player or the bank runs short.
        if ((give && hand[give] < ratios[give]) || (get && !v.bank[get])) give = get = null;
        if (get === give) get = null;
        // How the hand changes if the trade on screen goes through.
        const delta = emptyHand();
        if (tab === 'bank') {
          if (give && get) {
            delta[give] -= ratios[give];
            delta[get] += 1;
          }
        } else {
          for (const r of RESOURCES) delta[r] = offer.want[r] - offer.give[r];
        }
        let body = incoming
          ? `<h2>Counteroffer</h2><div class="counter-summary">Original offer from ${playerName(v, incoming.from)} · You give ${handToHTML(incoming.want)} · You receive ${handToHTML(incoming.give)}</div>`
          : `<h2>Trade</h2><div class="tabbar"><button class="t ${tab === 'bank' ? 'on' : ''}" data-tab="bank">Bank & harbors</button><button class="t ${tab === 'players' ? 'on' : ''}" data-tab="players">Players</button></div>`;
        body += tradeHandBar(hand, delta);
        const original = incoming && RESOURCES.every((r) => offer.give[r] === incoming.want[r] && offer.want[r] === incoming.give[r]);
        if (tab === 'bank') {
          const bankPicker = (paying) => RESOURCES.map((r) => {
            const name = RESOURCE_INFO[r].name;
            const ratio = ratios[r];
            const selected = (paying ? give : get) === r;
            const disabled = paying ? hand[r] < ratio : !v.bank[r] || r === give;
            const stock = paying ? `You have ${hand[r]}` : `${v.bank[r]} in bank`;
            return `<button class="rp click ${selected ? 'sel' : ''} ${disabled ? 'dis' : ''}"
              data-${paying ? 'give' : 'get'}="${r}" aria-pressed="${selected}" ${disabled ? 'disabled' : ''}>
              <span class="ic">${resIcon(r)}</span><span class="nm">${name}</span>
              <span class="ratio">${paying ? `${ratio} for 1` : 'Get 1'}</span><span class="sub">${stock}</span>
            </button>`;
          }).join('');
          const label = give && get ? `Trade ${ratios[give]} ${resIcon(give)} → 1 ${resIcon(get)}`
            : give ? 'Choose what to receive' : get ? 'Choose what to give' : 'Choose resources';
          body += `<div class="trade-grid">
            <div><label class="field">You give</label><div class="res-picker">${bankPicker(true)}</div></div>
            <div><label class="field">You receive</label><div class="res-picker">${bankPicker(false)}</div></div>
          </div>
          <div class="actions"><button class="btn secondary" data-close>Close</button>
            <button class="btn" data-bank ${give && get ? '' : 'disabled'}>${label}</button></div>`;
        } else {
          const picker = (side, limit) => `<div class="res-picker">${RESOURCES.map((r) => {
            const n = offer[side][r];
            const max = limit ? limit[r] : BANK_PER_RESOURCE;
            const name = RESOURCE_INFO[r].name;
            const adjust = (d) => `<button data-side="${side}" data-r="${r}" data-d="${d}"
              aria-label="${d < 0 ? 'Remove' : 'Add'} ${name} ${side === 'give' ? 'to give' : 'to receive'}"
              ${(d < 0 ? n === 0 : n >= max) ? 'disabled' : ''}>${d < 0 ? '−' : '+'}</button>`;
            return `<div class="rp ${n ? 'sel' : ''} ${n > max ? 'over' : !max ? 'none' : ''}">
              <div class="trade-good" data-good title="Top half adds one, bottom half removes one">
                ${resIcon(r)}<b>${n}</b>
              </div>
              <div class="sub">${name}${limit ? ` · ${max} held` : ''}</div>
              <div class="pm">${adjust(-1)}${adjust(1)}</div>
            </div>`;
          }).join('')}</div>`;
          const covered = canAfford(hand, offer.give);
          const available = !!incoming || hasTradePartner(v, i);
          const valid = available && covered && handTotal(offer.give) > 0 && handTotal(offer.want) > 0;
          const hint = !available ? 'No other players are open to trades. You can still trade with the bank.'
            : !covered ? 'Reduce the highlighted amounts to match your hand.'
            : incoming ? 'Change either side with + or −. Only the player who made the offer can confirm.'
            : 'Players open to trades can accept, decline or counter. Select a reply to review it before confirming.';
          const submit = !incoming ? 'Send offer' : original ? 'Accept original offer' : 'Send counteroffer';
          body += `<label class="field">You give</label>${picker('give', hand)}
            <label class="field">You receive</label>${picker('want', null)}
            <p class="trade-help ${covered ? 'muted' : 'warning'}">${hint}</p>
            <div class="actions"><button class="btn secondary" data-close>Close</button><button class="btn" data-offer ${valid ? '' : 'disabled'}>${submit}</button></div>`;
        }
        m.querySelector('[data-body]').innerHTML = (lesson ? `<div class="trade-lesson">${icon('tutorial')}${lesson.task}</div>` : '') + body;
        if (lesson) guideTrade(m, lesson.action, tab, give, get, offer);
        m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
        m.querySelectorAll('[data-tab]').forEach((t) => (t.onclick = () => { tab = t.dataset.tab; draw(); }));
        m.querySelectorAll('[data-give]:not(.dis)').forEach((b) => (b.onclick = () => { give = b.dataset.give; draw(); }));
        m.querySelectorAll('[data-get]:not(.dis)').forEach((b) => (b.onclick = () => { get = b.dataset.get; draw(); }));
        m.querySelector('[data-bank]')?.addEventListener('click', (event) => {
          if (!give || !get || give === get || hand[give] < ratios[give] || !v.bank[get]) return;
          event.currentTarget.disabled = true;
          if (lesson) close();
          app.session.act({ type: 'bankTrade', give, get });
        });
        m.querySelectorAll('[data-good]').forEach((card) => (card.onclick = (event) => {
          const box = card.getBoundingClientRect();
          const d = event.clientY < box.top + box.height / 2 ? 1 : -1;
          card.parentElement.querySelector(`[data-d="${d}"]`).click();
        }));
        m.querySelectorAll('[data-side]').forEach((b) => (b.onclick = () => {
          const side = b.dataset.side, r = b.dataset.r, d = Number(b.dataset.d);
          offer[side][r] += d;
          if (d > 0) offer[side === 'give' ? 'want' : 'give'][r] = 0;
          draw();
        }));
        m.querySelector('[data-offer]')?.addEventListener('click', () => {
          const action = !incoming ? { type: 'offerTrade', ...offer }
            : original ? { type: 'respondTrade', id: incoming.id, accept: true }
            : { type: 'counterTrade', id: incoming.id, ...offer };
          app.session.act(action);
          close();
        });
      };
      draw();
      app.tradeRedraw = draw;
    },
  });
}

// The player's hand, always on show while trading, with the result of the trade being set up.
function tradeHandBar(hand, delta) {
  const changed = RESOURCES.some((r) => delta[r]);
  const after = handTotal(hand) + handTotal(delta);
  const short = RESOURCES.some((r) => hand[r] + delta[r] < 0);
  return `<div class="trade-hand">
    <span class="lbl">${short ? 'Missing cards' : changed ? 'Your hand after trade' : 'Your hand'}</span>
    ${RESOURCES.map((r) => {
      const d = delta[r];
      const amount = hand[r] + d;
      const result = amount < 0 ? `${-amount} short` : amount;
      return `<div class="th ${d < 0 ? 'loss' : d > 0 ? 'gain' : ''} ${hand[r] || d ? '' : 'zero'}" title="${RESOURCE_INFO[r].name} · ${hand[r]} held">
        ${resIcon(r)}<b>${hand[r]}</b>${d ? `<span class="arrow">→</span><b class="after">${result}</b>` : ''}</div>`;
    }).join('')}
    ${short ? '' : `<span class="total">${after} card${after === 1 ? '' : 's'}</span>`}
  </div>`;
}

// ----- dev cards ----------------------------------------------------------------
function playDevCard(type) {
  const v = app.view;
  if (isVPCard(type)) return toast(`${DEV_INFO[type].name} is worth 1 victory point and counts automatically.`);
  if (!playableDev(v, me()).includes(type)) {
    if (v.current !== me()) return toast('You can only play cards on your turn.', { err: true });
    if (v.devPlayed) return toast('Only one development card per turn.', { err: true });
    const ready = v.players[me()].dev.some((d) => d.type === type && d.turn < v.turnNumber);
    if (type === 'roadBuilding' && ready && (v.sub === 'roll' || v.sub === 'main') && !canBuildFreeRoad(v, me())) {
      return toast('Road Building needs a road piece and an open edge to build on.', { err: true });
    }
    return toast("You can't play that card right now. Cards bought this turn become playable next turn.", { err: true });
  }
  if (type === 'knight' || type === 'roadBuilding') return app.session.act({ type: 'playDev', card: type });
  if (type === 'monopoly') {
    openModal(`<h2>${DEV_INFO.monopoly.icon} ${DEV_INFO.monopoly.name}</h2><p>Name a resource. Every other player gives you all of theirs.</p>
      <div class="res-picker" style="justify-content:center">${RESOURCES.map((r) => `<div class="rp click" data-r="${r}"><div class="ic">${resIcon(r)}</div><div class="n" style="font-size:12px">${RESOURCE_INFO[r].name}</div></div>`).join('')}</div>
      <div class="actions"><button class="btn secondary" data-close>Cancel</button></div>`, {
      timed: true,
      onMount: (m, close) => m.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { close(); app.session.act({ type: 'playDev', card: 'monopoly', resource: b.dataset.r }); })),
    });
  }
  if (type === 'yearOfPlenty') {
    const picks = [];
    openModal('<div data-body></div>', {
      timed: true,
      onMount: (m, close) => {
        const draw = () => {
          m.querySelector('[data-body]').innerHTML = `<h2>${DEV_INFO.yearOfPlenty.icon} ${DEV_INFO.yearOfPlenty.name}</h2><p>Take any 2 resources from the bank. You may take the same one twice.</p>
            <div class="res-picker" style="justify-content:center">${RESOURCES.map((r) => `<div class="rp click ${app.view.bank[r] - picks.filter((x) => x === r).length <= 0 ? 'dis' : ''}" data-r="${r}"><div class="ic">${resIcon(r)}</div><div class="n">${picks.filter((x) => x === r).length || ''}</div></div>`).join('')}</div>
            <p style="text-align:center;font-size:22px" class="emoji">${picks.map((r) => resIcon(r)).join(' ') || '—'}</p>
            <div class="actions"><button class="btn secondary" data-reset>Reset</button><button class="btn secondary" data-close>Cancel</button><button class="btn" data-ok ${picks.length === 2 ? '' : 'disabled'}>Take</button></div>`;
          m.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { if (picks.length < 2) picks.push(b.dataset.r); draw(); }));
          m.querySelector('[data-reset]').onclick = () => { picks.length = 0; draw(); };
          m.querySelector('[data-close]').onclick = close;
          m.querySelector('[data-ok]').onclick = () => { close(); app.session.act({ type: 'playDev', card: 'yearOfPlenty', resources: picks.slice() }); };
        };
        draw();
      },
    });
  }
}

// ----- required modals (discard, steal) --------------------------------------
function checkRequiredModals() {
  const v = app.view;
  const i = me();
  // discard
  const needDiscard = v.sub === 'discard' && v.discards[i];
  const discardKey = `discard-${v.turnNumber}`;
  if (needDiscard && !modalRoot.querySelector(`[data-key="${discardKey}"]`)) showDiscard(needDiscard, discardKey);
  if (!needDiscard) modalRoot.querySelectorAll('[data-key^="discard-"]').forEach((m) => m.remove());
  // steal
  const needSteal = v.current === i && v.sub === 'steal';
  if (needSteal && !modalRoot.querySelector('[data-key="steal"]')) showSteal();
  if (!needSteal) closeKeyedModal('steal');
  // trade modal refresh
  if (modalRoot.querySelector('[data-key="trade"]') && app.tradeRedraw) app.tradeRedraw();
  if (v.phase === 'ended') {
    closeKeyedModal('trade');
  }
}

function showDiscard(need, key) {
  const sel = emptyHand();
  openModal('<div data-body></div>', {
    key, timed: true,
    dismissable: false,
    onMount: (m, close) => {
      const draw = () => {
        const hand = app.view.players[me()].hand;
        const n = handTotal(sel);
        m.querySelector('[data-body]').innerHTML = `<h2>🏴‍☠️ The Robber strikes!</h2>
          <p class="discard-hint">You hold more than 7 cards. Choose <b>${need}</b> to discard (${n}/${need}).</p>
          <div class="res-picker" style="justify-content:center">${RESOURCES.map((r) => `
            <div class="rp ${sel[r] ? 'sel' : ''}"><div class="ic">${resIcon(r)}</div><div class="n">${sel[r]} / ${hand[r]}</div>
            <div class="pm"><button data-r="${r}" data-d="-1">−</button><button data-r="${r}" data-d="1" ${sel[r] >= hand[r] || n >= need ? 'disabled' : ''}>+</button></div></div>`).join('')}</div>
          <div class="actions"><button class="btn" data-ok ${n === need ? '' : 'disabled'}>Discard</button></div>`;
        m.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => {
          const r = b.dataset.r;
          sel[r] = Math.max(0, Math.min(hand[r], sel[r] + Number(b.dataset.d)));
          draw();
        }));
        m.querySelector('[data-ok]').onclick = () => { app.session.act({ type: 'discard', resources: { ...sel } }); close(); };
      };
      draw();
    },
  });
}

function showSteal() {
  const v = app.view;
  const targets = stealTargets(v, me());
  openModal(`<h2>Choose a player to rob</h2><p>You will take one random card from them.</p>
    <div class="steal-list">${targets.map((t) => {
      const p = v.players[t];
      return `<div class="steal-opt" data-t="${t}">${avatarHTML(p.avatar, p.color, 64)}<b>${esc(p.name)}</b><span>${icon('cards')} ${p.handCount} cards</span></div>`;
    }).join('')}</div>`, {
    key: 'steal', timed: true,
    dismissable: false,
    onMount: (m, close) => m.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { close(); app.session.act({ type: 'steal', target: Number(b.dataset.t) }); })),
  });
}

// ----- emotes --------------------------------------------------------------------
function onEmote(msg) {
  const index = EMOTES.findIndex(([code]) => code === msg.emote);
  if (index < 0 || !Number.isInteger(msg.seat) || app.session.isMuted(msg)) return;
  const label = EMOTES[index][1];
  audio.play('emote');
  const el = ui.querySelector(`.pcard[data-seat="${msg.seat}"]`);
  if (el) {
    el.querySelectorAll('.bubble').forEach((b) => b.remove());
    const b = document.createElement('div');
    b.className = 'bubble';
    b.setAttribute('role', 'status');
    b.dataset.seat = msg.seat;
    b.innerHTML = `${emoteArt(index)}<span>${label}</span>`;
    el.appendChild(b);
    setTimeout(() => b.remove(), 3200);
  }
  // in lobby, show in chat
  if (app.screen === 'lobby') {
    const seat = app.session.lobby.seats[msg.seat];
    onChat({ ...msg, name: seat?.profile.name || '?', text: label });
  }
}

// ----- winner ----------------------------------------------------------------------
function celebrateWin(view) {
  const session = app.session;
  audio.play(view.winner === me() ? 'win' : 'defeat');
  closeKeyedModal('trade');
  // Give the first volley a clear view, even after a winning upgrade.
  if (!session.tutorial) board.focusSky();
  setTimeout(() => {
    if (app.session === session && app.view?.phase === 'ended' && app.view.match?.id === view.match?.id)
      showWinner(view);
  }, session.tutorial ? 600 : 3900);
}

function showWinner(view) {
  confetti(colorHex(view.players[view.winner].color));
  if (app.session.tutorial) {
    closeAllModals();
    return openModal(`
      <div class="tutorial-win">
        <div class="seal">${icon('crown')}</div>
        <h2>Tutorial complete</h2>
        <p>Two settlements, a city and Grand Road earned you <b>6 VP</b>.</p>
        <dl><div><dt>Settlements</dt><dd>2 × 1 VP</dd></div><div><dt>City</dt><dd>2 VP</dd></div>
          <div><dt>Grand Road</dt><dd>2 VP</dd></div></dl>
        <p>In a standard game, aim for 10 VP on your turn. Try playing three Knights for Mightiest Guard, worth 2 VP. Beat the current holder’s count to take either award.</p>
        <p class="muted">This lesson stays out of your stats and match history.</p>
        <div class="actions"><button class="btn secondary" data-menu>Main menu</button>
          <button class="btn" data-practice>Play vs bots ${icon('arrow')}</button></div>
      </div>`, {
      key: 'tutorial-win', dismissable: false,
      onMount(m) {
        m.querySelector('[data-menu]').onclick = () => leaveSession(false);
        m.querySelector('[data-practice]').onclick = () => { leaveSession(false); showPracticeSetup(); };
      },
    });
  }
  const w = view.players[view.winner];
  const rows = view.players.map((p, i) => ({ p, i, vp: totalVP(view, i) })).sort((a, b) => b.vp - a.vp);
  const s = app.session;
  openModal(`
    <div class="winner">
      <div class="crown">${icon('crown')}</div>
      ${avatarHTML(w.avatar, w.color, 120)}
      <h2 style="font-size:34px">${esc(w.name)} wins!</h2>
      <table class="scores">${rows.map(({ p, i, vp }) => `
        <tr><td>${avatarHTML(p.avatar, p.color, 34)}</td><td><b>${esc(p.name)}</b></td><td>${vp} VP</td>
        <td style="font-size:12px">${view.longestRoad === i ? '🛤️ ' : ''}${view.largestArmy === i ? '🛡️ ' : ''}${(p.dev || []).filter((d) => isVPCard(d.type)).map((d) => DEV_INFO[d.type].icon).join('')}</td></tr>`).join('')}
      </table>
      <div class="actions" style="justify-content:center">
        <button class="btn secondary" data-close>View board</button>
        ${s?.isHost ? '<button class="btn" data-again>Play again</button>' : ''}
        <button class="btn secondary" data-menu>Main menu</button>
      </div>
    </div>`, {
    key: 'winner',
    onClose: () => board.focusOverview(),
    onMount: (m, close) => {
      m.querySelector('[data-menu]').onclick = () => { close(); leaveSession(false); };
      m.querySelector('[data-again]')?.addEventListener('click', async () => {
        if (s.online && !await canPlayOnline()) return;
        close();
        rematch();
      });
    },
  });
}

function rematch() {
  const s = app.session;
  if (!s?.isHost) return;
  s.stopTimers();
  s.state = null;
  s.view = null;
  s.lobby.started = false;
  s.lobby.seats = s.lobby.seats.filter((seat) => seat.kind === 'bot' || seat.connected);
  s.mySeat = s.lobby.seats.findIndex(seat => seat.host);
  s.rerollMap();
  if (s.online === false) {
    app.view = null;
    s.start();
  }
}

function confetti(team) {
  const colors = [team, '#ffd978', team, '#fff5db'];
  for (let i = 0; i < 120; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
    c.style.animationDelay = Math.random() * 0.8 + 's';
    c.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 6000);
  }
}

// ----- keyboard ----------------------------------------------------------------------
// WASD and the arrow keys pan the camera while held. Physical key codes, so the
// same keys work on any keyboard layout.
const PAN_KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1],
  KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const heldPan = new Set();
function syncPan() {
  let x = 0, y = 0;
  for (const k of heldPan) { x += PAN_KEYS[k][0]; y += PAN_KEYS[k][1]; }
  board.setPanInput(Math.sign(x), Math.sign(y));
}
function releasePan() {
  if (!heldPan.size) return;
  heldPan.clear();
  syncPan();
}
window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (!(k in PAN_KEYS) || e.ctrlKey || e.altKey || e.metaKey) return;
  if (app.screen !== 'game' || modalRoot.children.length) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  e.preventDefault();
  heldPan.add(k);
  syncPan();
});
window.addEventListener('keyup', (e) => {
  if (heldPan.delete(e.code)) syncPan();
});
window.addEventListener('blur', releasePan);
// Typing in chat or opening a dialog stops any panning in progress.
window.addEventListener('focusin', (e) => { if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) releasePan(); });
new MutationObserver(() => {
  const top = modalRoot.lastElementChild;
  if (top) releasePan();
  else setTimeout(offerUpdate, 400); // a dialog may have held back the update popup
  ui.inert = !!top;
  for (const layer of modalRoot.children) layer.inert = layer !== top;
}).observe(modalRoot, { childList: true });

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.querySelector('select:open')) return;
  if (e.key === 'Escape' && modalRoot.lastElementChild) {
    const top = modalRoot.lastElementChild;
    if (!e.repeat && !app.session?.tutorial && top.matches('[data-key^="discard-"], [data-key="steal"]')) showGameMenu();
    else top.dismiss?.();
    return;
  }
  if (e.key === 'F11') { e.preventDefault(); if (!e.repeat) toggleFullscreen(); return; }
  if (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (app.screen === 'records' && e.key === 'Escape' && !e.repeat) return showTitle();
  if (app.screen !== 'game' || !app.view) return;
  const k = e.key.toLowerCase();
  if (!modalRoot.children.length && k === 'h') return ui.querySelector('[data-hide]').click();
  if (ui.querySelector('.hud.scenic')) {
    if (k === 'escape') ui.querySelector('[data-hide]').click();
    return;
  }
  if (k === 'escape') {
    const emotes = ui.querySelector('[data-emotes]');
    if (e.repeat) return;
    if (quick.give) openQuickTrade(null);
    else if (!emotes.classList.contains('hidden')) toggleEmotes(false);
    else if (app.buildMode) {
      app.buildMode = null;
      updateActions();
      updateBoardMode();
      updateHint();
    } else showGameMenu();
    return;
  }
  if (modalRoot.children.length) return;
  if (k === 'y' || k === 'n') {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return;
    ui.querySelector(k === 'y' ? '[data-acc]:enabled' : '[data-dec]:enabled')?.click();
    return;
  }
  if (k === 'home') board.focusOverview();
  else if (k === 'r') doAction('roll');
  else if (k === 'e') doAction('end');
  else if (k === 't') doAction('trade');
  else if (k === '1') ui.querySelector('[data-a=road]')?.click();
  else if (k === '2') ui.querySelector('[data-a=settlement]')?.click();
  else if (k === '3') ui.querySelector('[data-a=city]')?.click();
  else if (k === '4') ui.querySelector('[data-a=dev]')?.click();
  else if (k === 'enter' && !app.session.tutorial && !app.chatDisabled) {
    if (e.target.closest('button')) return;
    showJournal('chat');
    e.preventDefault();
  }
});

window.addEventListener('beforeunload', () => {
  const s = app.session;
  try {
    if (s?.isHost && s.state && s.state.phase !== 'ended' && !s.guests.length) saveGame(s);
  } catch {}
  try { app.session?.leave(); } catch {}
  try { app.directory?.stop(); } catch {}
});

applyQuality();
showTitle();
