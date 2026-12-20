# Turn Timer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an optional, host-enforced turn timer to online games (off in practice mode), and lock in that a host can start an online game with only bots.

**Architecture:** `HostSession` owns a timer clock keyed on the step it is waiting for. On every state broadcast it attaches `view.timer = { remaining, total, seats }` per recipient; clients count down locally from receipt. On expiry the host applies forced steps (roll, bot choice for placements, robber, discards, end turn), one at a time.

**Tech Stack:** Plain JS (ESM), node:test, esbuild, Electron renderer.

**Spec:** `docs/superpowers/specs/2026-12-20-turn-timer-design.md`

## Global Constraints
- Timer options: Off / 60s / 90s / 120s, default 90s for online; practice (`online: false`) is always 0 (off).
- Nothing is built or traded for a timed-out player. The only forced steps are roll, setup placements, robber move, steal, road building, discard, cancelling their own open trade, and ending the turn.
- Bot seats and disconnected humans (`isBotSeat`) never get a timer.
- `src/game/rules.js` stays pure. No wall-clock time in it.
- Chat line on expiry: `${name} ran out of time.`

## Review Focus
- A 7 is rolled while the turn clock is running: the turn clock must pause during discards and resume with the remaining time.
- A timed-out player in `main` with an open trade offer: cancel it first, then `endTurn`.
- The current player disconnects while their clock is running: no timer (bots take over), and the clock must not fire against the bot.
- Rematch: the timer state resets, with no stale deadline from the last game.
- A forced action throws (for example, no legal road in `roadBuilding`): fall back to `endRoadBuilding`/`endTurn` so the game never stalls.

---

### Task 1: Host-side timer logic

**Files:**
- Modify: `src/net/session.js` (HostSession constructor, `setSettings`, `start`, `broadcastState`, `isBotSeat`, `leave`; new methods)
- Test: `tests/session.test.js`

**Interfaces:**
- Produces: `HostSession` option `turnTimer` (seconds, 0 = off; forced 0 when `online === false`); `lobby.turnTimer`; `setSettings({ turnTimer })`, clamped to `[0, 60, 90, 120]`; `this.now = () => Date.now()` (overridable in tests); `timerStep()` → `{ key, seats } | null`; `checkTimer()` applies one forced step if expired; each broadcast view carries `timer: { remaining: ms, total: ms, seats: number[] } | null`.

- [ ] **Step 1: Write failing tests** in `tests/session.test.js`:
  - `online host can start with only bots`: `new HostSession({ online: false, ... })` then `addBot()` and `start()` → `state.players.length === 2`. Also check that an online-config session (`online: true`, `open()` not called) allows the same.
  - `practice has no turn timer`: `online:false, turnTimer: 90` → `lobby.turnTimer === 0`, `view.timer === null`.
  - `turn timer forces roll then end turn`: online:true (no `open()`), `turnTimer: 60`, one remote human from the `table()` helper (adapt it to take options), fake `host.now`. Put state into `phase:'play', sub:'roll', current: humanSeat`. Advance now by 61s and call `checkTimer()` → `sub !== 'roll'`. If `sub === 'main'`, call `checkTimer()` again → `current` changed, and chat contains `ran out of time.`
  - `timer pauses for discards`: at 30s left on the turn clock, set `sub:'discard'` with `discards` for the remote human and broadcast. Advance 61s and call `checkTimer()` → the discard is resolved. Then `view.timer.remaining` ≈ 30000 for the current player.
  - `no timer for bots`: the current seat is a bot → `view.timer === null`.
- [ ] **Step 2:** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Step key for a forced discard: `discard:${turnNumber}`, seats = humans in `state.discards`. Otherwise `${phase}:${turnNumber}:${setupIndex}:${current}`, seats = `[current]`. Return null if no seat in the list is a timed human. On a key change, store `{ key, deadline }`. When entering discard, save the turn's remaining time; when leaving discard for the same turn, restore the deadline from it. Schedule one `setTimeout` per deadline (clear it on change, `leave()` and rematch). Forced step: discard → for each pending human seat, use `botAction` discard. Roll → `{type:'roll'}`. Setup/moveRaider/steal/roadBuilding → `botAction(state, seat, {})`, falling back to `endRoadBuilding`. Main → `cancelTrade` if `state.trade?.from === seat`, then `endTurn`. Post the chat line once per key. After a forced step, re-check with a 600 ms delay while still expired.
- [ ] **Step 4:** `npm test`. Expected: all PASS. Then `npm run harness -- fuzz --games 50 --compare 20 --chaos 0.3`. Expected: no failures.

### Task 2: UI — host setting, lobby display, countdown chip

**Files:**
- Modify: `src/renderer/app.js` (`showHostDialog`, `renderLobby`, `updateStatus`/HUD, `rematch`), `src/renderer/styles.css`

**Interfaces:**
- Consumes: `lobby.turnTimer`, `view.timer` from Task 1.

- [ ] **Step 1:** In the Host dialog, add a "Turn timer" button group: `Off, 60s, 90s, 120s`, with 90 selected by default. Pass it as `turnTimer` to `HostSession`.
- [ ] **Step 2:** On the lobby info line, append ` · ⏱ Ns per turn` or ` · No turn timer`.
- [ ] **Step 3:** When a view arrives, store `app.timerEnd = Date.now() + view.timer.remaining`. Add a 250 ms interval that renders a chip next to the status: `⏱ 0:42`. The chip gets the `.urgent` class (red) at ≤10s, and reads "Your time" when `seats` includes my seat. Hide it when `view.timer` is null.
- [ ] **Step 4:** `npm run build`. Expected: builds without errors. `npm test` still passes.
- [ ] **Step 5:** Commit (only on the user's request).
