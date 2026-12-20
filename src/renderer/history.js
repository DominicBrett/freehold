import { RESOURCES } from '../game/constants.js';
import { matchRecord } from '../game/matches.js';

// One key per game keeps repeated final snapshots idempotent, even across
// reconnects, without rewriting a growing log or overwriting another window.
const PREFIX = 'freehold.match.v1.';

export function saveResult(session, view, storage = localStorage) {
  const record = matchRecord(session, view);
  if (!record) return;
  const key = PREFIX + record.id;
  if (storage.getItem(key) === null) storage.setItem(key, JSON.stringify(record));
}

function validRecord(m) {
  const integer = Number.isSafeInteger;
  return m && ['practice', 'host', 'join'].includes(m.mode) && integer(m.endedAt) && Math.abs(m.endedAt) <= 8640000000000000 &&
    integer(m.target) && integer(m.turns) && Array.isArray(m.players) &&
    m.players.length >= 2 && m.players.length <= 4 &&
    integer(m.me) && integer(m.winner) && m.players[m.me] && m.players[m.winner] &&
    m.players.every(p => p && typeof p.name === 'string' &&
      [p.avatar, p.vp, p.hidden, p.knights, p.road, p.settlement, p.city, p.length].every(integer) &&
      typeof p.grandRoad === 'boolean' && typeof p.guard === 'boolean') &&
    (!m.details || (Array.isArray(m.details.rolls) && m.details.rolls.length === 11 &&
      m.details.rolls.every(integer) && RESOURCES.every(r => integer(m.details.production?.[r])) &&
      ['duration', 'bestRoad', 'playerTrades', 'bankTrades', 'bought', 'steals', 'robbed', 'discarded']
        .every(k => integer(m.details[k]))));
}

export function loadMatches(storage = localStorage) {
  const matches = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    try {
      const m = JSON.parse(storage.getItem(key));
      if (validRecord(m)) matches.push(m);
    } catch { /* A damaged entry should not hide any other results. */ }
  }
  return matches.sort((a, b) => b.endedAt - a.endedAt);
}
