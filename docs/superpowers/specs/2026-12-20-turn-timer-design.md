# Turn timer — design (small change)

## Intent
Online games can stall when a player walks away. The host can turn on an optional turn timer
when hosting. Practice games against bots never use a timer. A host must be able to start an
online lobby with only themselves plus bots, for testing.

## Goals / non-goals
- Goal: the host sets the timer to Off / 60s / 90s / 120s (default 90s) in the Host dialog, and the lobby shows it.
- Goal: when the timer runs out, the game keeps moving, and nobody builds or trades for the player.
- Goal: solo online (host + bots) starts. This already works because bots count toward the two-seat minimum; a test will keep it that way.
- Non-goal: timers in practice mode, timers for bots or disconnected players (bots already play for those), and changing the timer after the game starts.

## Approaches
1. **Host-side timer in `HostSession` (picked).** The host already schedules bots there, and it owns the authoritative state. Clients get `timer.remaining` with each state broadcast and count down locally, so clock skew between peers doesn't matter.
2. Deadline stored inside the rules state: rejected. The rules engine is pure and deterministic, and wall-clock time would break harness replays.
3. Each client times its own turn: rejected. A player who has left can't time themselves out.

## Behaviour
- Clock scopes: one clock for the current player's turn (roll, robber, main, road building). Each setup placement turn gets a fresh clock. When a 7 forces discards, the players who must discard get their own clock, and the turn clock pauses until discards finish.
- On expiry: one forced step at a time, with a short delay between steps so animations can play. Roll; place setup pieces, move the robber, steal and finish road building using the bot's choice; discard using the bot's choice; in main, cancel the player's open trade, then end the turn. A system chat line says "X ran out of time."
- UI: a countdown chip next to the turn banner, red in the last 10 seconds.

## Left to the builder
The exact chip styling and placement, and how state carries the timer (`view.timer = { remaining, total, seats }`).
