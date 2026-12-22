<p align="center">
  <a href="https://github.com/DominicBrett/freehold/releases/latest"><img src="docs/images/hero.jpg" alt="FREEHOLD. Settle the island. Trade with rivals. First to 10 points wins."></a>
</p>

<p align="center">
  <a href="https://github.com/DominicBrett/freehold/releases/latest/download/FREEHOLD-Setup-1.5.0.exe"><img src="docs/images/button-download.png" height="46" alt="Download for Windows"></a>
  &nbsp;
  <a href="https://github.com/DominicBrett/freehold/releases/latest/download/FREEHOLD-Portable-1.5.0.exe"><img src="docs/images/button-portable.png" height="46" alt="Portable version"></a>
  &nbsp;
  <a href="https://github.com/DominicBrett/freehold/raw/main/src/renderer/video/whats-new.mp4"><img src="docs/images/button-film.png" height="46" alt="Download the film"></a>
</p>

<p align="center">
  A hex-island trading and building game for Windows.<br>
  Play online with friends or offline against bots. No accounts and no server to run.
</p>

![A game in progress, with the island, the players, your resources and the build menu](docs/images/game.jpg)

## An island that answers back

Click around the island while you wait for your turn. Trees shake, sheep and cattle jump, travelers wave, birds scatter and the sea splashes. Every reaction has a sound that only you hear.

<p align="center"><img src="docs/images/island.webp" alt="Clicking the sea, the cattle, a wagon driver, the fisher and a snowy forest"></p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/sky.jpg" alt="The island beneath a cloudy sky"><br><b>A living sea and sky.</b> Clouds drift to a real horizon while merchants, patrols, dolphins and whales pass by.</td>
    <td width="50%"><img src="docs/images/wheat.jpg" alt="Wind crossing a wheat field"><br><b>Weather you can see.</b> Gusts roll through the wheat and sway the pines.</td>
  </tr>
  <tr>
    <td><img src="docs/images/shore.jpg" alt="A pier above clear water"><br><b>Working harbors.</b> Build beside a harbor and ships come in to trade at its crane.</td>
    <td><img src="docs/images/roll.jpg" alt="Two fields glowing after a roll of 8"><br><b>Easy to read.</b> Rolled fields light up, and markers stay clear at any zoom.</td>
  </tr>
  <tr>
    <td><img src="docs/images/christmas.jpg" alt="The island covered in snow"><br><b>Christmas on the island.</b> Turn it on in Settings for snow, fairy lights and orchestral carols.</td>
    <td><img src="docs/images/victory.jpg" alt="Fireworks above the island at night"><br><b>A proper victory.</b> Night falls and fireworks rise from the winner’s towns.</td>
  </tr>
</table>

## Get the game

You need Windows 10 or 11 (64-bit). Nothing else has to be installed.

1. [Download the installer](https://github.com/DominicBrett/freehold/releases/latest/download/FREEHOLD-Setup-1.5.0.exe) and open it.
2. If Windows says **“Windows protected your PC”**, choose **More info**, then **Run anyway**. The game isn’t signed with a paid certificate, so Windows doesn’t recognize it.
3. Follow the installer. The game starts when it finishes.

**Prefer not to install anything?** The [portable version](https://github.com/DominicBrett/freehold/releases/latest/download/FREEHOLD-Portable-1.5.0.exe) is a single file that runs when you open it. Older versions are on the [Releases page](https://github.com/DominicBrett/freehold/releases).

New to the game? Choose **Tutorial** on the main menu for a guided six-point game.

## Play with friends

- **Host:** Choose **Play online → Host a lobby → Create lobby**, then send your friends the 6-letter code.
- **Join:** Choose **Play online → Join by code**, or pick the lobby from the list.
- **Play alone:** Choose **Play vs bots** and set their difficulty.

Everyone online needs the latest version. The game offers to update itself when there’s a new one.

## Five levels of bot

| Level | How it plays |
| --- | --- |
| 1&nbsp;·&nbsp;Rookie | Picks weak sites and accepts any legal trade it can afford. |
| 2&nbsp;·&nbsp;Casual | Makes frequent mistakes but expects at least as many cards as it gives. |
| 3&nbsp;·&nbsp;Skilled | Favors productive sites and keeps resources for imminent cities and settlements. |
| 4&nbsp;·&nbsp;Expert | Plans expansion, competes for awards and watches the leader when trading. |
| 5&nbsp;·&nbsp;Master | Plans multi-step wins, combines development cards with harbor trades and weighs the resources a rival would gain. |

In an online lobby, the host can add bots and choose a level for each one. New bots start at **3 · Skilled**.

## What’s in the game

- **Direct online play.** Host open or password-protected lobbies. Players find each other through public Nostr relays (via [Trystero](https://github.com/dmotz/trystero)), and game traffic goes directly between them over encrypted WebRTC.
- **Games that survive a dropped connection.** Your seat is held for five minutes, and another player takes over if the host leaves. You can also save and finish later.
- **A new map every time.** Maps use the standard 19 tiles and 9 harbors. A 6 and an 8 are never adjacent.
- **Real trading.** Make offers, counteroffers and one-click bank trades.
- **An orchestral score.** Twelve pieces by [Scott Buckley](https://www.scottbuckley.com.au/), with twelve more for Christmas. See the [track list, credits and licenses](src/audio/assets/CREDITS.md).
- **Stats and match history.** Track win rates, streaks, dice and awards, all stored on your own device.

## Guides

<details>
<summary><b>Controls</b></summary>

| Input | Action |
| --- | --- |
| Left-drag | Rotate the camera |
| Right-drag, **W A S D** or arrow keys | Move the camera |
| Scroll | Zoom |
| **Home** | Return to the overview |
| **H** | Hide or show the interface |
| **R** / **E** | Roll the dice / end your turn |
| **T** | Trade |
| **1** to **4** | Build a road, a settlement or a city, or buy a development card |
| **Y** / **N** | Accept an offer / decline or withdraw it |
| **Enter** | Open chat |
| **Esc** | Cancel a placement, close a dialog or open the menu |
| **F11** | Switch between fullscreen and a window |

</details>

<details>
<summary><b>Playing a match</b></summary>

- **Building.** Gray actions are unavailable. A red ring marks each missing resource, and the gold tabs show your remaining pieces. Hover over an action for its cost, or over a marked site to preview its resources, numbers and harbor rate.
- **Trading with players.** Press **T**, set your terms under **Players** and send the offer. Then select a reply and confirm one deal. **Counteroffer** lets you edit either side, and your terms stay private until you send them.
- **Trading with the bank.** Click one of your resources in the bottom left, then the one you want. The menu stays open for repeat trades.
- **Quiet turns.** Switch off **Open to trades** below the player list to silence incoming offers. You can still make your own.
- **The Robber.** Only the occupied tile stops producing. Buildings on its corners still collect from their other tiles.
- **Dice.** **Settings → Roll dice in the center** gives you a closer look. **Roll distribution** in the player panel shows the table’s rolls so far.
- **Chat and emotes.** Click the speaker beside a player to mute them, or the speech bubble beside Chat to mute the table. **Settings → Disable chat and emotes** hides both. An offline English filter checks messages and names.

</details>

<details>
<summary><b>Graphics and visibility</b></summary>

- **High** adds soft shadows. On compatible GPUs it also adds contact shadows, a glow around bright light, distance haze and background softening when you zoom in.
- **Performance** skips those effects and limits the resolution on high-density screens.
- **Improved visibility** adds large symbols at a distance: gold crowns for cities, brass houses for settlements and a red hood for the Robber.
- **Pause rotation** in the lobby holds the map still while you inspect it.

</details>

<details>
<summary><b>Things to look for on the island</b></summary>

- Horse-drawn wagons and cattle herders travel any continuous road between two towns, even if its stretches belong to different players.
- A bear sometimes hunts the sheep from a neighboring forest. Two lambs join each pasture once a player reaches 7 public points.
- Something with glowing eyes lives in the mountain mines.
- Passing ships sometimes trade broadsides, and on rare occasions a Kraken rises beneath a merchant.
- In the snow, the Robber wears a scarf and you can see his breath.

These events only change what you see. Resources, timing and scoring stay the same.

</details>

<details>
<summary><b>Save, continue and reconnect</b></summary>

- **Save & exit** is in the game menu under **Esc**. When playing against bots it saves your position on this device. Online, only the host can save and close the table for everyone.
- **Continue game** appears on the title screen when you have saves or online tables to rejoin. Choose **Continue** beside **Vs Bots** or **Reopen** to host a saved match. The original code and password still work. Let friends return to their seats, then select **Continue game** in the lobby. Clocks stay paused while you wait.
- **Rejoin** uses the same FREEHOLD profile on the same device. The game tries to reconnect when a link drops. After restarting, use **Continue game → Rejoin** or enter the original code under **Play online**. Changing your display name keeps your seat.
- **Five minutes to return.** A countdown beside your name shows how long your seat is reserved. Other players can keep playing until the game needs your move. Your turn clock pauses while you are away. After five minutes, a level 3 bot takes over for the rest of the game. Saving pauses the countdown too.
- **Leave game** passes hosting to another connected human if the host leaves. The crown marks the current host. The old host can return as a player. If you are the last human online, leaving saves the table locally.

Use the same game build on every device. Saves and rejoin shortcuts are local to your FREEHOLD profile. Removing a shortcut keeps the live table open. Removing a saved game deletes that local copy.

</details>

<details>
<summary><b>Stats and match history</b></summary>

- **Stats** shows your win rate, streaks, average victory points, buildings, awards, trading, development cards and Robber activity. Production counts cards earned from dice rolls. The dice chart includes every player's rolls. Awards count when you hold them at the end.
- **Match history** lists completed games newest first. Expand a game to see the final standings, hidden points, bot levels, your activity and the dice distribution. Filter either page by bot difficulty or by online play, including hosted and joined games.
- Results are saved locally for this FREEHOLD profile. Changing your display name keeps your history. If the game ends while you’re disconnected, it counts as neither a win nor a loss for you. If you were connected at the finish but missed the final score, you can recover it by rejoining while the host still has the match open. Older hosts provide final standings only.
- Tutorials and unfinished matches stay out of both pages. No account or history sync is required.

</details>

<details>
<summary><b>Updating and uninstalling</b></summary>

FREEHOLD checks GitHub for a new release on the title screen and before you play online. Choose **Update now** to download and install it in the game. If you choose **Not now**, a notice stays in the bottom left until you update, and the popup returns when a newer version is out.

Online play needs the latest version and a working connection to GitHub. Bots, the tutorial and everything else work without either. A game in progress is never interrupted, and you can always rejoin a live one. The portable edition opens the new download in your browser. Version 1.3.0 and earlier can't update themselves, so download the installer once.

To uninstall, open **Settings → Apps** in Windows, find **FREEHOLD** and click **Uninstall**.

</details>

## Develop

<details>
<summary><b>Build, test and release</b></summary>

```sh
npm install
npm test          # wildlife, routes, rules, harness and every tests/scenarios/**/*.json
npm run build && npx --no-install electron tests/trading-ui.cjs  # offscreen Windows UI checks
npx --no-install electron tests/progress-ui.cjs  # tutorial, stats and match history
npx --no-install electron tests/recovery-ui.cjs  # three profiles, local signalling and real WebRTC
npx --no-install electron tests/audio-ui.cjs  # check local playback after building
npx --no-install electron tests/updates-ui.cjs  # update popup, notice and online lock
npx --no-install electron tests/scenery-ui.cjs  # click everything on the island that reacts
npm start         # build the renderer and launch Electron
npm run dist      # build release/FREEHOLD-Setup-*.exe and FREEHOLD-Portable-*.exe
```

`release/` is not committed. To publish a new build, change `version` in `package.json`, run `npm run dist`, then run
`gh release create vX.Y.Z release/FREEHOLD-Setup-X.Y.Z.exe release/FREEHOLD-Setup-X.Y.Z.exe.blockmap release/FREEHOLD-Portable-X.Y.Z.exe release/latest.yml`.
The in-game updater needs `latest.yml`. The blockmap lets it download only the parts that changed. Every published
release locks older versions out of online play until they update. Drafts and pre-releases don't.
If the version changes, update the download links in this README too.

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
| `src/net/session.js`, `src/net/checkpoint.js` | Lobby directory, host and client sessions, recovery and migration |
| `src/render/` | Three.js terrain, pieces, wildlife, road traffic and shipping |
| `src/renderer/` | HTML, CSS and the app controller (menus, lobby, HUD) |
| `src/audio/` | Soundtrack player, effects mixer, local recordings and credits |
| `src/ui/` | Portraits, development cards and interface icons |
| `src/renderer/art/` | Local artwork, terrain textures and generation prompts |
| `src/main/main.cjs` | Electron main process |
| `tests/harness/`, `tests/scenarios/` | Rules test harness and JSON scenarios |
| `scripts/harness.mjs` | Harness command line (`npm run harness -- help`) |

</details>
