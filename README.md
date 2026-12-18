# FREEHOLD

An original peer-to-peer hex-island trading and building game for Windows. You settle a randomized island and trade with rivals, racing to be the first to reach 10 victory points.

## Play

- **Install:** run `release/FREEHOLD-Setup-1.0.0.exe`. It creates Start Menu and Desktop shortcuts, so typing "FREEHOLD" in Windows Search finds the game.
- **No install:** run `release/FREEHOLD-Portable-1.0.0.exe`.

### Features
- **Online lobbies, peer to peer.** Host or browse lobbies and make them open or password protected. Players can also join by a 6-letter code. Peers find each other through public Nostr relays (via [Trystero](https://github.com/dmotz/trystero)), and the game traffic itself flows directly between players over encrypted WebRTC. No server needs to be run.
- **The host is authoritative.** The host validates every move, and each player receives only what they are allowed to see. Other players' hands and the card deck stay hidden.
- **Dropping out is handled.** If a player disconnects, a bot plays their seat until they rejoin from the lobby list.
- **Bots** can fill seats, or you can practice offline against 1–3 bots.
- **Maps** are randomized from the standard 19-tile set. 6s and 8s are never adjacent, and there are 9 harbors (four 3:1 and five 2:1).
- **Players** each get a unique portrait (16 to choose from) and colour, plus emotes and chat.
- **Audio:** procedurally generated folk music and sound effects. Master, music and effects each have a volume slider and an on/off toggle, and the HUD has a quick mute button.
- **Graphics:** a 3D low-poly island with an animated ocean and foam, soft shadows, drifting cloud shadows, sailing boats, windmills, kiln smoke, animated building drops, flying resource icons and 3D dice.

## Develop

```sh
npm install
npm test          # rules engine tests, including 300 simulated full games
npm start         # build the renderer and launch Electron
npm run dist      # build release/FREEHOLD-Setup-*.exe and FREEHOLD-Portable-*.exe
```

To run several local instances with separate profiles, use `FREEHOLD.exe --profile=2`.

### Layout
| Path | What |
|---|---|
| `src/game/` | Pure rules engine (`rules.js`), board geometry and map generation (`board.js`), AI (`bot.js`) |
| `src/net/session.js` | Lobby directory, host-authoritative host and client sessions |
| `src/render/` | Three.js board renderer |
| `src/renderer/` | HTML, CSS and the app controller (menus, lobby, HUD) |
| `src/audio/audio.js` | Procedural music and sound effects |
| `src/ui/avatars.js` | SVG portraits |
| `src/main/main.cjs` | Electron main process |
