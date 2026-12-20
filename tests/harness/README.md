# FREEHOLD rules harness

Tools for testing the game logic (`src/game/`) in specific situations without
playing through a whole game. The harness drives the real rules engine, so it
tests the logic the app runs. It can:

- **Set up any position.** Pieces, hands, development cards, the Robber, the bank
  and the board can be set directly, with resources and cards conserved.
- **Force luck.** Dice and steals can be fixed, so every step is deterministic.
- **Check outcomes.** It asserts what is legal, what is rejected (and why) and what
  the state looks like afterwards.
- **Check invariants.** After every action it checks resource conservation, piece
  limits, the distance rule, road connectivity, awards and phase bookkeeping.
- **Run bots.** All seats or some of them, reproducible from a seed.
- **Fuzz.** Random legal moves, checking invariants, redaction, that the game
  never deadlocks and that `legalActions` agrees with `applyAction`.
- **Record and replay** games as traces.

There are two ways to use it: **JSON scenario files**, which need no code, and the
**JavaScript API** for anything more involved.

## Quick start

```sh
npm run harness -- board --seed 1          # see hex/vertex/edge ids for a map
npm run scenarios                          # run every tests/scenarios/*.json
npm run harness -- scenario my.json --verbose
npm run harness -- state my.json --legal   # final state + legal actions
npm run harness -- sim --games 100         # bot-only games, stats
npm run harness -- fuzz --games 50 --compare 20
npm run harness -- replay .scratch/harness/fuzz-failure.json --steps
npm test                                   # includes all scenarios + harness tests
```

Every `tests/scenarios/**/*.json` file is run by `npm test` (`tests/harness.test.js`),
so adding a scenario file adds a test. Scenarios are grouped by topic:

| Folder | Covers |
|--------|--------|
| `setup/` | Snake order, the distance rule, second-settlement resources, phase guards |
| `building/` | Placement rules, blocking, piece supply limits |
| `production/` | Settlement and city yields, the Robber's block, bank shortages |
| `raider/` | 7s, discard amounts, choosing victims, knights before the roll |
| `awards/` | Grand Road (ties, cuts, transfers, forks) and Mightiest Guard |
| `dev-cards/` | Timing, each progress card, edge cases, hidden information |
| `trading/` | Offer lifecycle, harbors, stale offers and acceptances |
| `endgame/` | Every way to win, off-turn wins, custom targets |
| `bots/` | Full bot games, bots standing in for dropped players |
| `robustness/` | Malformed network input must be rejected cleanly |

## Board ids and references

The board is always the same 19-hex shape: hex ids 0–18, vertex ids 0–53 and edge
ids 0–71. Only terrain, numbers and harbor types change with the seed. Run
`npm run harness -- board --seed N` (add `--full` for every vertex) to see them.

Anywhere an action or setup takes a vertex, edge or hex, you can use a reference:

| Kind   | Forms |
|--------|-------|
| vertex | `29`, `"13:N"`, `{ "hex": 13, "corner": "N" }`, `{ "hex": 13, "corner": 5 }` |
| edge   | `40`, `[29, 32]` (two adjacent vertex refs), `["13:N", "13:NE"]`, `{ "hex": 13, "side": 0 }` |
| hex    | `13` |

Corners run clockwise from the upper right: `NE SE S SW NW N` (index 0–5, the same
order as `GEO.hexes[h].vertices`). Side *i* joins corner *i* and corner *i+1*.
Corner refs depend only on geometry, so they work on every seed. Use `tiles` in
the setup to pin the terrain or numbers a scenario relies on.

## Scenario files

```json
{
  "name": "Rolling 7: discards, Robber move and a forced steal",
  "description": "optional",
  "game": { "players": 3, "seed": 1, "startingPlayer": 0, "winPoints": 10 },
  "setup": {
    "pieces": { "1": { "settlements": ["13:N"], "roads": [[29, 32]] } },
    "hands": { "1": { "timber": 3, "clay": 3, "wool": 3 } },
    "play": { "current": 0, "sub": "roll", "turn": 4 }
  },
  "steps": [
    { "act": "roll", "dice": 7 },
    { "expect": { "sub": "discard", "discards": { "$eq": { "1": 4 } } } },
    { "player": 1, "act": { "type": "discard", "resources": { "timber": 3 } }, "fails": "exactly 4" },
    { "player": 1, "act": { "type": "discard", "resources": { "timber": 2, "clay": 2 } } },
    { "act": { "type": "moveRaider", "hex": 13 }, "steal": "wool" }
  ]
}
```

`game.players` is a count (2–4) or a list of names or player objects. A player
such as `{ "name": "Rival", "difficulty": 5 }` sets that bot's level. Levels
range from 1 to 5 and default to 3. Without a `setup.play`, the
game starts in the setup phase (snake-order placement).

### Setup keys

They are applied in this order, whatever order the file lists them in:

| Key | Meaning |
|-----|---------|
| `tiles` | `{ "4": { "terrain": "hills", "number": 8 } }` changes tiles. Terrains: forest, hills, pasture, fields, mountains, desert. |
| `harbors` | `{ "0": "ore" }` sets the type of harbor 0–8 (`any` = 3:1). |
| `winPoints` | Points needed to win. |
| `autoSetup` | `true`: bots play the opening placements, seeded and reproducible. |
| `pieces` | `{ "0": { "settlements": [...], "cities": [...], "roads": [...], "path": { "from": 16, "length": 14 } } }`. The distance rule is checked; road costs are not. `path` lays a chain of roads that avoids other players' buildings and existing roads (useful for long-road and road-supply setups). |
| `raider` | Hex id. |
| `knights` | `{ "0": 2 }`: knights already played. The cards come out of the deck and the Mightiest Guard award is refreshed. |
| `dev` | `{ "0": ["knight", { "type": "monopoly", "playable": false }] }`. Cards come out of the deck. They are playable unless `playable: false` (bought this turn). |
| `deckTop` | `["yearOfPlenty", "knight"]`: the next cards `buyDev` draws, in order. |
| `deckSize` | Shrinks the deck to N cards. |
| `hands` | `{ "0": { "ore": 3 } }` sets the hand exactly, moving cards to or from the bank. Missing resources mean 0. |
| `bank` | `{ "grain": 2 }` sets the bank count. The difference moves to or from the **last** player's hand. |
| `play` | `{ "current": 0, "sub": "roll" \| "main", "turn": 5 }` (or `true`) skips the rest of setup. No starting resources are handed out. |
| `raw` | An object merged into the state's top level. This is the escape hatch, e.g. `{ "devPlayed": true }`. |

Resources: `timber clay wool grain ore`. Development cards: `knight roadBuilding
yearOfPlenty monopoly university market greatHall chapel library` (the last five
are victory points).

### Steps

Each step has exactly one of these keys. Any step may also carry `"note"`, which
is shown when the step fails.

| Step | Meaning |
|------|---------|
| `{ "act": <action>, "player": p }` | Apply an action. `player` defaults to the current player. An action is an object or a bare type string (`"roll"`, `"endTurn"`, `"buyDev"`, `"endRoadBuilding"`, `"cancelTrade"`). |
| … `"dice": 8` or `[3, 5]` | Force the roll. |
| … `"steal": "ore"` | Force what a `steal` (or a `moveRaider` with exactly one victim) takes. |
| … `"fails": true` or `"text"` | The action must be **rejected**, with a message containing the text (case-insensitive). The state is unchanged. |
| … `"raw": true` | Send the action exactly as written, without resolving refs. Use this to test malformed input such as `"vertex": "29"` or `"type": "constructor"`. Also works on `can` and `cannot`. |
| `{ "expect": { path: matcher } }` | Check the probe (below). |
| `{ "can": <action> }` / `{ "cannot": <action> }` | Legality check without applying the action. |
| `{ "legal": { "player": p, "includes": [...], "excludes": [...], "count": n, "types": [...] } }` | Check the legal action list. `includes` and `excludes` match partially. `types` is the sorted set of action types. |
| `{ "bots": true }` | Bots play every seat to the end of the game. |
| `{ "bots": { "seats": [1, 2], "until": { path: matcher }, "maxSteps": 500, "decline": true, "expectReason": "waiting" } }` | Bots play some seats. They stop when `until` matches, the game ends, or a non-bot seat must act (`waiting`). `decline` makes non-bot seats turn down bot trade offers. |
| `{ "set": { ...setup keys } }` | Edit the state mid-scenario. |
| `{ "print": true }` | Add a state summary to the transcript (`--verbose`). |

Actions (see `HANDLERS` in `src/game/rules.js`):

```
placeSettlement {vertex}   placeRoad {edge}   placeCity {vertex}   roll   endTurn
buyDev   playDev {card, resource? (monopoly), resources? [r, r] (yearOfPlenty)}
moveRaider {hex}   steal {target}   discard {resources}   endRoadBuilding
setTradeOpen {open}   bankTrade {give, get}   offerTrade {give, want}   respondTrade {id, accept}
counterTrade {id, give, want}   rejectCounter {id, with, counterId}
confirmTrade {id, with, counterId?}   cancelTrade
```

Use the original offer's `id` for each response. The player making a counteroffer
supplies `give` from their own hand and requests `want` from the active player.
To confirm or reject it, pass their seat as `with` and the current
`trade.counters[seat].id` as `counterId`. Omit `counterId` to confirm an
acceptance of the original terms.

### Expect paths and matchers

Paths are dotted, as in `players.0.hand.ore`, `vp.1` or `bank.grain`. Paths starting
`view.N.` read the redacted state player N receives (`view.-1.` is a spectator), so
hidden information can be checked, e.g. `"view.1.players.0.hand": null` or
`"view.2.events.1.secret": { "$exists": false }`. The probe holds:

```
phase sub current turn dice diceSum raider winner winPoints discards freeRoads
devPlayed trade bank deck longestRoad largestArmy roadLengths buildings roads
vp[] hand[] cards[]                       per-player shortcuts
players[i]: name hand cards dev[] devCount playable[] knights vp publicVP
            piecesLeft{settlement,city,road} ratios{resource: n} roadLength
            settlements[] cities[] roads[]
events[] eventTypes[]                     produced by the last action
log[]                                     last 10 log lines, names filled in
steps                                     actions applied so far
```

How values match:

- Objects match **partially**: only the keys you list are compared.
- Arrays and plain values match **exactly**.
- Operators: `$eq` (exact deep match, for checking that nothing extra is present),
  `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$contains` (an array element that
  matches, or a substring), `$len`, `$exists`, `$not` and `$match` (a
  case-insensitive regex).

When a step fails, the runner prints the step, every mismatch and a summary of the
state.

## JavaScript API

```js
import { Game, findHex, findVertices, pathFrom } from './harness/index.js';

const g = new Game({ players: 3, seed: 1 })   // setup phase, p0 to place
  .withSettlement(0, '13:N')
  .withRoads(0, [[29, 32], [32, 41]])
  .withHand(0, { timber: 1, clay: 1, grain: 2 })
  .withDev(1, 'knight')                        // playable next time it's p1's turn
  .startPlay({ current: 0, sub: 'roll', turn: 3 });

g.roll(8);                                    // forced dice
g.act(0, { type: 'placeRoad', edge: [41, 42] });
g.fails(0, 'buyDev', /not enough/i);          // must be rejected; returns the message
g.can(1, 'roll');                             // false
g.endTurn();
g.playDev('knight');
g.moveRaider(13, { steal: 'grain' });
g.probe().players[1].hand;                    // same object scenario "expect" sees
console.log(g.summary());                     // readable state dump
```

| Group | Methods |
|-------|---------|
| Builders (direct edits, conserving) | `withSettlement(s)`, `withCity`, `withRoad(s)`, `withRoadPath`, `withHand`, `addCards`, `withBank`, `withDev`, `withDeckTop`, `withDeckSize`, `withKnights`, `withRaider`, `withTile`, `withHarbor`, `withWinPoints`, `startPlay`, `autoSetup`, `mutate(fn)` |
| Acting (through the rules) | `act(p, action, { dice, steal, rng, raw })`, `do(action, opts)` (current player), `roll(dice)`, `endTurn()`, `moveRaider(hex, { steal })`, `steal(target, { resource })`, `discard(p, res)`, `playDev(card, params)`, `trade(give, want, partner)`, `pass(dice)` |
| Assertions | `fails(p, action, match, { raw })`, `can(p, action, { raw })` |
| Bots | `botMove(p)`, `runBots({ seats, until, maxSteps, decline })`, `playToEnd()` |
| Queries | `pending()`, `legal(p)`, `vp(p)`, `handOf(p)`, `cards(p)`, `view(p)` (redacted), `probe()`, `summary()`, `board({ full })`, `log(n)` |
| Traces | `trace()`, `Game.replay(trace, { upTo })`, `clone()`, `Game.fromState(state)` |

Other exports:

- **Board lookups:**
  - `findHexes` / `findHex(state, { terrain, resource, number, coastal, notRaider })`
  - `findVertices` / `findVertex(state, { touches, resource, number, hexCount, harbor, free, empty, settleableBy })`
  - `pathFrom(vertex, length)`, `edgesAt`, `otherEnd`
- **Invariants:** `findViolations(state)`, `findLeaks(state, viewer)` and `assertSound`.
- **Legal moves:** `legalActions(state, p)`, plus `bruteForceLegal` and `compareLegal`,
  which cross-check `legalActions` against `applyAction`.
- **Whole games:** `botGame`, `simulate` and `fuzz` (`chaos` option), plus `corrupt` for
  making malformed copies of legal actions.
- **Scenarios:** `runScenario`, `loadScenario`, `match` and `checkExpect`.

Rules for `act`:

- The action goes through `applyAction`.
- A rejected action throws `RuleError`, with the action and phase added to the
  message (`e.ruleMessage` holds the engine's text).
- Invariants are checked after every action. Pass `invariants: false` to the
  constructor to turn this off.
- A `dice` or `steal` option the action never used is an error. This catches
  scripting mistakes.

## Randomness and determinism

- **Rules.** `applyAction` takes its randomness from an rng: two draws per roll and
  one per steal. The harness queues forced values and otherwise draws from a stream
  seeded by `seed`.
- **Bots.** Each seat gets a seeded rng and a virtual clock. The bot reads them as
  `memo.rng` and `memo.now`, so bot games replay exactly.
- **Traces.** A trace records every draw, plus the full state wherever builder
  edits happened between actions.

## Fuzzing and simulation

`fuzz` plays games that mix random legal moves with bot moves. It reports a
failure when any of these happens:

- an invariant breaks,
- a bot proposes an illegal move,
- `legalActions` lists a move the rules reject,
- no player can act (a deadlock),
- a redacted view leaks hidden cards,
- with `--chaos F`, a corrupted copy of a legal move (a bad id, resource or hand, or a
  type such as `constructor`) is accepted or crashes instead of throwing a `RuleError`,
- with `--compare N`, `legalActions` and brute force disagree at a sampled step.

The CLI writes the failing game's trace to `.scratch/harness/fuzz-failure.json`.
Inspect it with `replay --steps`, then turn the situation into a scenario file as a
regression test. `trading/stale-responses.json` and `robustness/*.json` came from
failures found this way.

## Adding a scenario (checklist for agents)

1. Run `npm run harness -- board --seed 1 --full` and pick vertices and hexes. Or
   use corner refs and pin tiles with `tiles`.
2. Write `tests/scenarios/<folder>/<topic>.json`. Set up only what matters: `pieces`,
   `hands`, `dev`, then `play`.
3. Force every roll with `dice` and every contested steal with `steal`.
4. Check each rule outcome with `expect`, and each prohibition with `fails` and
   part of the message.
5. Run `npm run harness -- scenario tests/scenarios/<folder>/<topic>.json --verbose`, then
   `npm test`.
