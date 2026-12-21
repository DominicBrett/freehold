import { playableSave } from '../net/checkpoint.js';

// One entry per table. Only the host can save a complete game. Guests keep
// a shortcut with the public code and name, never a hand or password.
const PREFIX = 'freehold.continue.v1.';
const key = lobby => PREFIX + lobby.id;

export function saveGame(session, storage = localStorage) {
  const data = session.save();
  if (!playableSave(data)) throw new Error('The game could not be saved.');
  storage.setItem(key(data.lobby), JSON.stringify({ savedAt: Date.now(), data }));
}

export function rememberTable(lobby, storage = localStorage) {
  const { id, name, locked } = lobby;
  storage.setItem(key(lobby), JSON.stringify({ savedAt: Date.now(), table: { id, name, locked } }));
}

export function forgetGame(lobby, storage = localStorage) {
  storage.removeItem(key(lobby));
}

export function savedGames(storage = localStorage) {
  const list = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (!k?.startsWith(PREFIX)) continue;
    try {
      const { savedAt, data, table } = JSON.parse(storage.getItem(k));
      if (!Number.isFinite(savedAt) || Math.abs(savedAt) > 8640000000000000) continue;
      const lobby = data ? data.lobby : table;
      if (!lobby || k !== key(lobby) || !/^[A-Z2-9]{6}$/.test(lobby.id) || typeof lobby.name !== 'string') continue;
      if (data && !playableSave(data)) continue;
      if (data?.online === false && lobby.name === 'Practice') lobby.name = 'Vs Bots';
      list.push({ savedAt, data, lobby });
    } catch { /* A damaged slot must not hide other saved games. */ }
  }
  return list.sort((a, b) => b.savedAt - a.savedAt);
}
