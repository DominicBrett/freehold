# FREEHOLD

An original peer-to-peer hex-island trading and building game for Windows. You settle a randomized island and trade with rivals, racing to be the first to reach 10 victory points.

## Download and play (Windows)

**[⬇ Download FREEHOLD for Windows](https://github.com/DominicBrett/freehold/releases/latest/download/FREEHOLD-Setup-1.0.0.exe)**

You don't need anything else installed. Steps:

1. Click the download link above. Your browser saves `FREEHOLD-Setup-1.0.0.exe`, usually to your **Downloads** folder.
2. Open the file by double-clicking it.
3. Windows may show a blue box saying **"Windows protected your PC"**. This happens because the game is new and not signed by a large company. Click **More info**, then **Run anyway**.
4. Follow the installer. Click **Next** and then **Install**. The game starts when the installer finishes.
5. To play again later, double-click **FREEHOLD** on your Desktop, or type `FREEHOLD` into the Windows search bar.

**Prefer not to install anything?** Download the
[portable version](https://github.com/DominicBrett/freehold/releases/latest/download/FREEHOLD-Portable-1.0.0.exe)
instead. It's a single file that runs when you double-click it. The first start takes a few seconds.

All versions are on the [Releases page](https://github.com/DominicBrett/freehold/releases).

### Playing with friends

- **Host:** Choose **Play online**, then **Host a lobby**, then **Create lobby**. Send your friends the 6-letter lobby code.
- **Join:** Choose **Play online**, then **Join by code**, and type in the code. You can also pick the lobby from the list.
- **Play alone:** Choose **Practice vs bots** and set one difficulty for all opponents.

Everyone needs an internet connection to play online. There are no accounts and nothing to sign up for.

To uninstall, open **Settings → Apps** in Windows, find **FREEHOLD** and click **Uninstall**.

### Learn the game

Choose **Tutorial** on the main menu for a guided, six-point game on the island. Follow the gold markers to place your opening pieces, collect resources, move the Robber, trade with the bank and a rival, upgrade a city and earn Grand Road. Dice and rival moves are scripted. Use **Back** to repeat a step or **Exit tutorial** to return to the menu. **How to play** remains available as a reference during a match.

### Stats and match history

- **Stats** shows your win rate, streaks, average victory points, buildings, awards, trading, development cards and Robber activity. Production counts cards earned from dice rolls. The dice chart includes every player's rolls. Awards count when you hold them at the end.
- **Match history** lists completed games newest first. Expand a game to see the final standings, hidden points, bot levels, your activity and the dice distribution. Filter either page by practice difficulty or by online play, including hosted and joined games.
- Results are saved locally for this FREEHOLD profile when it receives the final score. Changing your display name keeps your history. A reconnect can recover the result while the host still has the match open. If the host has already closed the game or started a rematch, an offline player cannot retrieve the missing result. Older hosts provide final standings only.
- Tutorials and unfinished matches stay out of both pages. No account or history sync is required.

### Bot difficulty

In an online lobby, the host can add a bot and choose its level beside its name. Everyone can see the levels. They stay fixed during play and carry over to a rematch. New bots and stand-ins for disconnected players default to **3 · Skilled**.

| Level | How it plays |
| --- | --- |
| 1 · Rookie | Picks weak sites and accepts any legal trade it can afford. |
| 2 · Casual | Makes frequent mistakes but expects at least as many cards as it gives. |
| 3 · Skilled | Favors productive sites and keeps resources for imminent cities and settlements. |
| 4 · Expert | Plans expansion, competes for awards and watches the leader when trading. |
| 5 · Master | Plans multi-step wins, combines development cards with harbor trades and weighs the resources a rival would gain. |

### Exploring the island

- FREEHOLD starts in fullscreen. Use **F11** or the **Fullscreen** switch in Settings to play in a window.
- **Esc** cancels a placement, closes a dialog, or opens the game menu. The match continues while the menu is open.
- Gray actions are unavailable. A red ring marks each missing resource and the gold tabs show how many pieces you have left. Hover over an action for the exact cost and reason.
- Press **T** to trade. The bank keeps your selection for repeat exchanges while supplies last. Under **Players**, send an offer, select a reply to review it and confirm one deal. On another player's turn, use **Counteroffer** to edit either side of their proposal. Bots can negotiate too.
- Read **You give** and **You receive** from your side of the deal. If someone declines your counteroffer, a notice appears above the board and the decision stays in Activity.
- Each match starts with **Open to trades** enabled. Switch it off below the player list to withdraw your reply and silence incoming offers. You can still use the bank and make your own offers on your turn.
- Choose the smiley to send a painted emote. Click the speaker beside another player's name in the lobby or standings to mute their chat and emotes for the session. Click again to unmute. Trades and game activity remain visible.
- Hover over a resource to see your hand, the bank supply and your best exchange rate. Collapse Activity and Chat with the arrow, or press **Enter** to open chat.
- **W A S D** or the arrow keys move the camera around the island. Drag with the left mouse button to rotate, drag with the right to pan, and scroll to zoom. **Home** returns to the overview.
- Press **H** or select the eye button for a scenic view without the HUD or tile labels. Press **H** again or **Esc** to return. The HUD also returns when your turn begins.
- Hover over a marked settlement site to preview the neighboring resources, production numbers and harbor rate.
- **High** graphics use soft shadows. On compatible GPUs they also add contact shadows, a glow around bright light, and distance haze. When you zoom in, the distant background softens. **Settings → Performance** skips those effects and limits the resolution on high-density screens.

### Features
- **Online lobbies, peer to peer.** Host or browse lobbies and make them open or password protected. Players can also join by a 6-letter code. Peers find each other through public Nostr relays (via [Trystero](https://github.com/dmotz/trystero)), and the game traffic itself flows directly between players over encrypted WebRTC. No server needs to be run.
- **The host is authoritative.** The host validates every move, and each player receives only what they are allowed to see. Other players' hands and the card deck stay hidden.
- **Dropping out is handled.** If a player disconnects, a bot plays their seat until they rejoin from the lobby list.
- **Bots** can fill seats, or you can practice offline against 1–3 bots. They take an unused blue, red, orange or black set of pieces. You can choose your own colour in your profile.
- **Maps** are randomized from the standard 19-tile set. 6s and 8s are never adjacent, and there are 9 harbors (four 3:1 and five 2:1).
- **Players** each get a unique portrait (16 to choose from) and colour, plus emotes and chat.
- **Audio.** Twelve orchestral pieces by [Scott Buckley](https://www.scottbuckley.com.au/) play offline and crossfade over the island. See the current title or skip ahead in **Settings → Audio**. The master, music and effects sliders control the mix. Music and effects have separate switches, and the HUD has a quick mute button. [Track list, credits and licences](src/audio/assets/CREDITS.md).
- **Terrain and weather.** Wind moves through fields of grain, pines and broadleaf trees. Worn tracks connect the meadows, clay terraces, snowy ridges and half-buried ruins. Look inside the mountain mines to find a pair of glowing eyes that blink from time to time. Waves break along rocky beaches and sunlight ripples across the shallows.
- **Wildlife.** Sheep choose fresh grazing spots and scatter when a bear hunts from a neighbouring forest. The bones fade before a new sheep joins the flock. Once any player reaches 7 public victory points, two lambs join each wool pasture. On rare occasions a whale washes ashore for three player turns before slipping back into the sea.
- **Road traffic.** Horse-drawn wagons and cattle herders appear as soon as a continuous road connects two settlements or cities. They pass through intermediate towns and skip dead ends. The kerbs and two inset rows of paving show who owns each stretch. Roads of different colors can form one route. To require city upgrades at both ends, choose **Settings → Road traffic → Upgraded cities only**.
- **Shipping.** A settlement or city on either end of a harbor adds a crane. Merchants furl their sails and exchange cargo at these piers. Most patrols pass peacefully, but sometimes the two ships shorten sail and trade broadsides. Right-drag to pan out to the ships and press **Home** to return to the island.

These animations run locally and leave resources, turn timing and scoring unchanged.

## Develop

```sh
npm install
npm test          # wildlife, routes, rules, harness and every tests/scenarios/**/*.json
npm run build && npx --no-install electron tests/trading-ui.cjs  # offscreen Windows UI checks
npx --no-install electron tests/progress-ui.cjs  # tutorial, stats and match history
npx --no-install electron tests/audio-ui.cjs  # check local playback after building
npm start         # build the renderer and launch Electron
npm run dist      # build release/FREEHOLD-Setup-*.exe and FREEHOLD-Portable-*.exe
```

`release/` is not committed. To publish a new build, change `version` in `package.json`, run `npm run dist`, then run
`gh release create vX.Y.Z release/FREEHOLD-Setup-X.Y.Z.exe release/FREEHOLD-Portable-X.Y.Z.exe`.
If the version changes, update the two download links at the top of this README too.

To run several local instances with separate profiles, use `FREEHOLD.exe --profile=2`.

### Testing game logic

`tests/harness/` is a test harness for the rules engine. It can set up any
position, force dice and steals, assert legal and illegal moves, run seeded bots,
fuzz with random legal moves and replay recorded games. Scenarios can be written
as JSON files with no code. See [tests/harness/README.md](tests/harness/README.md).

```sh
npm run harness -- board --seed 1     # hex, vertex and edge ids for a map
npm run scenarios                     # run tests/scenarios/**/*.json
npm run harness -- fuzz --games 50    # random-play fuzzing with invariant checks
npm run harness -- sim --games 100    # bot-only games and statistics
```

### Layout
| Path | What |
|---|---|
| `src/game/` | Pure rules engine (`rules.js`), board geometry and map generation (`board.js`), AI (`bot.js`) |
| `src/net/session.js` | Lobby directory, host-authoritative host and client sessions |
| `src/render/` | Three.js terrain, pieces, wildlife, road traffic and shipping |
| `src/renderer/` | HTML, CSS and the app controller (menus, lobby, HUD) |
| `src/audio/` | Soundtrack player, effects mixer, local recordings and credits |
| `src/ui/` | Portraits, development cards and interface icons |
| `src/renderer/art/` | Local artwork, terrain textures and generation prompts |
| `src/main/main.cjs` | Electron main process |
| `tests/harness/`, `tests/scenarios/` | Rules test harness and JSON scenarios |
| `scripts/harness.mjs` | Harness command line (`npm run harness -- help`) |
