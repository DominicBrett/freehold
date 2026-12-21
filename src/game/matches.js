import { RESOURCES, emptyHand, botLevel } from './constants.js';
import { piecesUsed, hiddenVP, totalVP } from './rules.js';

// Only count accepted actions, at the host. The activity log is truncated and
// a reconnecting player may have missed any number of intermediate states.
function counters() {
  return { production: emptyHand(), bankTrades: 0, playerTrades: 0, bought: 0,
    steals: 0, robbed: 0, discarded: 0, bestRoad: 0 };
}

export function startMatch(id, state) {
  return { id, players: state.players.map(counters), rolls: Array(11).fill(0) };
}

export function countEvents(match, state) {
  const players = match.players;
  for (const e of state.events) {
    const p = players[e.player];
    switch (e.type) {
      case 'roll':
        match.rolls[e.dice[0] + e.dice[1] - 2]++;
        break;
      case 'produce':
        if (e.roll == null) break; // exclude starting cards
        e.gains.forEach((gain, i) => {
          for (const r of RESOURCES) players[i].production[r] += gain[r];
        });
        break;
      case 'trade':
        if (e.with == null) p.bankTrades++;
        else {
          p.playerTrades++;
          players[e.with].playerTrades++;
        }
        break;
      case 'buyDev': p.bought++; break;
      case 'discard': p.discarded += e.count; break;
      case 'steal':
        p.steals++;
        players[e.target].robbed++;
        break;
    }
  }
  players.forEach((p, i) => { p.bestRoad = Math.max(p.bestRoad, state.roadLengths[i]); });
}

const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;

// Build a small, local record from the final view. Never persist a session,
// private hands, chat, a reconnect token, or the player's current display name
// as an identifier. Seat numbers are stable from setup to the final score.
export function matchRecord(session, view, now = Date.now()) {
  const { mySeat: me } = session;
  if (session.tutorial || view.phase !== 'ended' || !Number.isInteger(me) ||
      !view.players[me] || view.players[me].isBot || !Number.isInteger(view.winner) || !view.players[view.winner]) return null;
  const stats = view.match;
  const own = stats?.players?.[me];
  if (own?.absentAtFinish || session.lobby?.seats?.[me]?.connected === false) return null;
  const details = own && stats.rolls?.length === 11 && Array.isArray(stats.rolls) ? counters() : null;
  if (details) {
    for (const k of Object.keys(details)) {
      if (k !== 'production') details[k] = count(own[k]);
    }
    for (const r of RESOURCES) details.production[r] = count(own.production?.[r]);
    details.rolls = stats.rolls.map(count);
    details.duration = count(stats.duration);
  }
  return {
    // Older hosts send final scores without event counters or a match ID.
    id: stats?.id || `${session.lobby.id}-${view.board.seed}`,
    mode: session.online === false ? 'practice' : session.isHost ? 'host' : 'join',
    endedAt: now, me, winner: view.winner, target: count(view.winPoints), turns: count(view.turnNumber),
    players: view.players.map((p, i) => ({
      name: String(p.name).slice(0, 32), avatar: count(p.avatar), color: String(p.color).slice(0, 12),
      difficulty: p.isBot ? botLevel(p.difficulty).level : null,
      vp: totalVP(view, i), hidden: hiddenVP(view, i), knights: count(p.knights),
      ...piecesUsed(view, i), length: count(view.roadLengths[i]),
      grandRoad: view.longestRoad === i, guard: view.largestArmy === i,
    })),
    details,
  };
}

// History is newest first. Recompute from the same rows for every filter so
// the overview and the history cannot drift apart.
export function summarize(matches) {
  const totals = {
    ...counters(), games: matches.length, wins: 0, streak: 0, bestStreak: 0,
    points: 0, turns: 0, road: 0, settlement: 0, city: 0, knights: 0,
    grandRoad: 0, guard: 0, hidden: 0, rolls: Array(11).fill(0), detailed: 0,
  };
  let run = 0;
  for (const m of matches) {
    const p = m.players[m.me];
    if (m.me === m.winner) {
      totals.wins++;
      run++;
      totals.bestStreak = Math.max(totals.bestStreak, run);
    } else run = 0;
    totals.points += p.vp;
    totals.turns += m.turns;
    for (const k of ['road', 'settlement', 'city', 'knights', 'hidden', 'grandRoad', 'guard']) totals[k] += +p[k];
    totals.bestRoad = Math.max(totals.bestRoad, p.length, m.details?.bestRoad ?? 0);
    if (!m.details) continue;
    totals.detailed++;
    for (const k of ['bankTrades', 'playerTrades', 'bought', 'steals', 'robbed', 'discarded']) totals[k] += m.details[k];
    for (const r of RESOURCES) totals.production[r] += m.details.production[r];
    m.details.rolls.forEach((n, i) => { totals.rolls[i] += n; });
  }
  const firstLoss = matches.findIndex(m => m.me !== m.winner);
  totals.streak = firstLoss === -1 ? totals.games : firstLoss;
  totals.winRate = totals.games ? totals.wins * 100 / totals.games : null;
  return totals;
}
