import { RESOURCES, RESOURCE_INFO, BOT_LEVELS, botLevel, handTotal } from '../game/constants.js';
import { summarize } from '../game/matches.js';
import { icon } from '../ui/icons.js';
import { avatarHTML, esc, resIcon } from './markup.js';
import { loadMatches } from './history.js';

const modes = { all: 'All games', practice: 'Vs Bots', online: 'Online', host: 'Hosted', join: 'Joined' };
const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const number = n => n.toLocaleString();
const value = (label, n) => `<div><dt>${label}</dt><dd>${number(n)}</dd></div>`;
const group = (symbol, title, rows) => `<section><h3>${icon(symbol)}${title}</h3><dl>${rows.map(pair => value(...pair)).join('')}</dl></section>`;

function duration(ms) {
  const minutes = Math.floor(ms / 60000);
  if (!minutes) return '&lt;1 min';
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function productionChart(hand) {
  const max = Math.max(...Object.values(hand), 1);
  return `<section><h3>${icon('cards')} Your production <small>${number(handTotal(hand))} cards</small></h3>
    <div class="production-chart">${RESOURCES.map(r => `
      <div>${resIcon(r)} ${RESOURCE_INFO[r].name}
        <span class="production-track"><i style="width:${100 * hand[r] / max}%;background:${RESOURCE_INFO[r].color}"></i></span>
        <b>${number(hand[r])}</b></div>`).join('')}</div></section>`;
}

export function diceChart(rolls) {
  const max = Math.max(...rolls, 1);
  return `<section><h3>${icon('roll')} Table rolls <small>${number(rolls.reduce((n, v) => n + v, 0))} rolls</small></h3>
    <div class="dice-chart">${rolls.map((n, i) => `
      <div title="${i + 2} rolled ${number(n)} times"><span>${number(n)}</span>
        <i style="height:${n * 60 / max}%"></i><b>${i + 2}</b></div>`).join('')}</div></section>`;
}

function overview(matches) {
  const t = summarize(matches);
  const rate = +t.winRate.toFixed(1);
  const avg = n => (n / t.games).toFixed(1);
  const tracked = n => t.detailed ? n : '—';
  return `
    <div class="score-strip">
      <div class="win-ring" style="--rate:${rate}%"><div><strong>${rate}%</strong>Win rate</div></div>
      <dl>${value('Games', t.games)}${value('Wins', t.wins)}${value('Losses', t.games - t.wins)}
        ${value('Avg. VP', avg(t.points))}${value('Win streak', t.streak)}${value('Best streak', t.bestStreak)}</dl>
    </div>
    <div class="record-grid">
      ${group('city', 'Building', [['Roads built', t.road], ['Settlements founded', t.settlement + t.city],
        ['Cities built', t.city], ['Longest route', t.bestRoad], ['Avg. table turns', avg(t.turns)]])}
      ${group('crown', 'Cards & awards', [['Development cards bought', tracked(t.bought)], ['Knights played', t.knights],
        ['Hidden VP', t.hidden], ['Grand Road finishes', t.grandRoad], ['Mightiest Guard finishes', t.guard]])}
      ${group('trade', 'Trade & Robber', [['Player trades', tracked(t.playerTrades)], ['Bank & harbor trades', tracked(t.bankTrades)],
        ['Cards stolen', tracked(t.steals)], ['Cards lost to theft', tracked(t.robbed)], ['Cards discarded', tracked(t.discarded)]])}
    </div>
    ${t.detailed ? `<div class="record-charts">${productionChart(t.production)}${diceChart(t.rolls)}</div>` : ''}
    <p class="record-note">Only games you finish count. Production counts cards from dice rolls. Awards count when held at the end of a game.
      ${t.detailed !== t.games ? `Detailed activity is available for ${t.detailed} of ${t.games} games. Older hosts provide final standings only.` : ''}</p>`;
}

function standings(m) {
  const rows = m.players.map((p, i) => ({ ...p, i })).sort((a, b) =>
    Number(b.i === m.winner) - Number(a.i === m.winner) || b.vp - a.vp);
  return `<table><thead><tr><th>Player</th><th>VP</th><th>Hidden VP</th><th>Settlements</th><th>Cities</th><th>Roads</th><th>Route</th><th>Knights</th><th>Awards</th></tr></thead>
    <tbody>${rows.map(p => `
      <tr class="${p.i === m.me ? 'mine' : ''}">
        <td><div class="row">${avatarHTML(p.avatar, p.color, 28)}
          <div>${esc(p.name)}${p.i === m.winner ? ' ' + icon('crown') : ''}
          <small>${p.i === m.me ? 'You' : p.difficulty ? botLevel(p.difficulty).name + ' bot' : 'Player'}</small></div></div></td>
        <td><b>${p.vp}</b></td><td>${p.hidden}</td><td>${p.settlement}</td><td>${p.city}</td>
        <td>${p.road}</td><td>${p.length}</td><td>${p.knights}</td>
        <td>${[p.grandRoad && 'Grand Road', p.guard && 'Mightiest Guard'].filter(Boolean).join('<br>') || '—'}</td></tr>`).join('')}</tbody>
  </table>`;
}

function matchDetails(m) {
  const d = m.details;
  return standings(m) + (d ? `
    <dl class="match-totals">${value('Player trades', d.playerTrades)}${value('Bank trades', d.bankTrades)}
      ${value('Cards bought', d.bought)}${value('Stolen', d.steals)}${value('Lost to theft', d.robbed)}
      ${value('Discarded', d.discarded)}${value('Best route', d.bestRoad)}</dl>
    <div class="record-charts">${productionChart(d.production)}${diceChart(d.rolls)}</div>`
    : '<p class="record-note">This host provided final standings only.</p>');
}

function matchRow(m, index) {
  const won = m.me === m.winner;
  const opponents = m.players.filter((_, i) => i !== m.me);
  const levels = new Set(opponents.map(p => p.difficulty));
  const mode = m.mode === 'practice' && levels.size === 1
    ? botLevel(opponents[0].difficulty).name + (opponents.length === 1 ? ' bot' : ' bots') : modes[m.mode];
  return `<details class="match" data-index="${index}">
    <summary>
      <b class="${won ? 'win' : 'loss'}">${won ? 'Victory' : 'Defeat'}</b>
      <span>${date.format(m.endedAt)}<small>${time.format(m.endedAt)}</small></span>
      <span>${mode}<small>${m.players.length} players</small></span>
      <div class="opponents"><div>${opponents.map(p => avatarHTML(p.avatar, p.color, 30)).join('')}</div>
        <span>${won ? 'You' : esc(m.players[m.winner].name)} won<small>vs ${opponents.map(p => esc(p.name)).join(', ')}</small></span></div>
      <span>${m.players[m.me].vp} VP<small>Goal ${m.target}</small></span>
      <span>${m.turns} turns<small>${m.details ? duration(m.details.duration) : '—'}</small></span>
      ${icon('down')}
    </summary>
    <div class="match-details"></div>
  </details>`;
}

export function showRecords(ui, page, profile, back, practice) {
  let all;
  try { all = loadMatches(); } catch { all = null; }
  ui.innerHTML = `<main class="screen">
    <div class="records panel">
      <header>
        <button class="btn small secondary" data-back>← Main menu</button>
        <nav aria-label="Local results">${[['stats', 'Stats'], ['history', 'Match history']].map(([id, title]) =>
          `<button data-page="${id}">${icon(id)}${title}</button>`).join('')}</nav>
        <div class="row">${avatarHTML(profile.avatar, profile.color, 34)}<div>${esc(profile.name)}<small>Saved on this device</small></div></div>
      </header>
      <div class="records-filter">
        <div class="tabbar" aria-label="Game mode">${Object.entries(modes).map(([id, label]) =>
          `<button class="t" data-mode="${id}">${label}</button>`).join('')}</div>
        <select data-level aria-label="Bot difficulty" hidden>
          <option value="">All difficulties</option>
          ${BOT_LEVELS.map(b => `<option value="${b.level}">${b.name}</option>`).join('')}
        </select>
        <span data-count></span>
      </div>
      <div class="record-body" tabindex="0"></div>
    </div></main>`;
  ui.querySelector('[data-back]').onclick = back;
  const body = ui.querySelector('.record-body');
  const level = ui.querySelector('[data-level]');
  let mode = 'all';
  const draw = () => {
    for (const button of ui.querySelectorAll('[data-page]')) button.setAttribute('aria-pressed', button.dataset.page === page);
    for (const b of ui.querySelectorAll('[data-mode]')) {
      b.classList.toggle('on', b.dataset.mode === mode);
      b.setAttribute('aria-pressed', b.dataset.mode === mode);
    }
    level.hidden = mode !== 'practice';
    const matches = (all || []).filter(m => {
      if (mode === 'online') return m.mode !== 'practice';
      if (mode === 'practice' && level.value) return m.mode === mode && m.players.some(p => p.difficulty === Number(level.value));
      return mode === 'all' || m.mode === mode;
    });
    ui.querySelector('[data-count]').textContent = `${matches.length} completed ${matches.length === 1 ? 'game' : 'games'}`;
    body.scrollTop = 0;
    body.onclick = null;
    if (!matches.length) {
      body.innerHTML = `<div class="records-empty">${icon(page === 'stats' ? 'crown' : 'history')}
        <h2>${!all ? 'Local results unavailable' : 'No completed games yet'}</h2>
        <p>${!all ? 'Check that FREEHOLD can access local storage.' : all.length ? 'Try a different filter to see more results.' :
          'Finish a game against bots or online to see your stats and match history here. Tutorials and unfinished games don’t count.'}</p>
        ${all && !all.length ? '<button class="btn" data-play>Play vs bots</button>' : ''}</div>`;
      body.querySelector('[data-play]')?.addEventListener('click', practice);
    } else if (page === 'stats') {
      body.innerHTML = overview(matches);
    } else {
      body.innerHTML = '';
      let shown = 0;
      const more = document.createElement('button');
      more.className = 'btn small secondary more-matches';
      more.textContent = 'Show more games';
      more.onclick = () => {
        more.remove();
        const batch = matches.slice(shown, shown + 25);
        body.insertAdjacentHTML('beforeend', batch.map((m, i) => matchRow(m, shown + i)).join(''));
        shown += batch.length;
        if (shown < matches.length) body.appendChild(more);
      };
      more.onclick();
      body.onclick = event => {
        const row = event.target.closest('summary')?.parentElement;
        if (row && !row.open) row.querySelector('.match-details').innerHTML = matchDetails(matches[row.dataset.index]);
      };
    }
  };
  ui.querySelectorAll('[data-page]').forEach(b => { b.onclick = () => { page = b.dataset.page; draw(); }; });
  ui.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => { mode = b.dataset.mode; draw(); }; });
  level.onchange = draw;
  draw();
}
