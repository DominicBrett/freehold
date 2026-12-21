// A private host checkpoint. Never put this in a public lobby or a player's view.
// Store durations so moving between clocks and time spent on disk are harmless.
export const REJOIN_MS = 5 * 60 * 1000;

export function checkpoint(host, live = false) {
  const now = host.now();
  const remaining = clock => clock && {
    key: clock.key, left: Math.max(0, clock.paused ?? (clock.deadline - now)), paused: clock.paused != null,
  };
  const { seats, ...lobby } = host.lobby;
  // Bot offers have a 20-second reply window. Keep their time relative to
  // the start of the match while saved or waiting in the resume lobby.
  const botMemos = structuredClone(host.botMemos);
  if (!host.waitingClocks) {
    for (const memo of Object.values(botMemos)) {
      if (memo.offerTime != null) memo.offerTime -= host.startedAt;
    }
  }
  return structuredClone({
    version: 1, online: host.online, pwHash: host.pwHash || '', nextPlayerId: host.nextPlayerId,
    lobby: { ...lobby, seats: seats.map(({ peerId, rejoinUntil, lastChat, lastEmote, ...s }) => ({
      ...s, ...(live && { peerId }),
      ...(rejoinUntil != null && { grace: Math.max(0, rejoinUntil - now) }),
    })) },
    state: host.state, match: host.match, botMemos,
    clocks: host.waitingClocks ?? {
      turn: remaining(host.turnClock), discard: remaining(host.discardClock), timedOutKey: host.timedOutKey,
      elapsed: host.state ? Math.max(0, now - host.startedAt) : 0,
    },
    ...(live && { generation: host.generation }),
  });
}

export function restoreClocks(host, clocks, age = 0) {
  const now = host.now();
  const restore = c => c && ({
    key: c.key, deadline: now + c.left - age, paused: c.paused ? c.left : null,
  });
  host.turnClock = restore(clocks.turn);
  host.discardClock = restore(clocks.discard);
  host.timedOutKey = clocks.timedOutKey;
  host.startedAt = now - clocks.elapsed - age;
  for (const memo of Object.values(host.botMemos)) {
    if (memo.offerTime != null) memo.offerTime += host.startedAt;
  }
  host.waitingClocks = null;
}

export function playableSave(data) {
  const { lobby, state, match } = data || {};
  const seats = lobby?.seats;
  return data?.version === 1 && typeof data.online === 'boolean' && lobby?.started === true &&
    /^[A-Z2-9]{6}$/.test(lobby.id) && typeof lobby.name === 'string' &&
    (!lobby.locked || !!data.pwHash) && Array.isArray(seats) && seats.length >= 2 && seats.length <= 4 &&
    seats.filter(s => s?.host && s.kind === 'human').length === 1 &&
    state?.v === 1 && ['setup', 'play'].includes(state.phase) && seats[state.current] &&
    state.board?.hexes?.length === 19 && lobby.board?.seed === state.board.seed && state.bank && state.buildings &&
    state.roads && Array.isArray(state.log) && Array.isArray(state.events) && data.botMemos &&
    Array.isArray(state.devDeck) && state.players?.length === seats.length &&
    seats.every((s, i) => s?.profile && (s.kind === 'bot' || (s.kind === 'human' && (s.host || s.claimHash))) &&
      state.players[i]?.hand && Array.isArray(state.players[i].dev)) &&
    typeof match?.id === 'string' && match.players?.length === seats.length && match.rolls?.length === 11 &&
    Number.isFinite(data.clocks?.elapsed);
}
