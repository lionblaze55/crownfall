# Architecture

Crownfall is plain JavaScript without a framework or a build step beyond joining files. `build.py` puts everything in
`src/` into one `index.html`. The Android app is a small Kotlin shell that shows that page.

```
src/                the game
  shell.html        markup and styles for every screen
  data.js           cards, arenas, campaign stages, version
  story.js          Act III, regions, dialogue
  sim.js            the rules
  ai.js             the computer opponent
  art.js            2D drawing: icons, card backgrounds, 2D fallback
  paint.js          textures
  gl.js             WebGL renderer
  art3d.js          3D models
  render.js         draws the battle and the HUD
  audio.js          sound effects and music
  net.js            connections between two players
  game.js           runs a battle
  updates.js        update popup
  modes.js          draft, Gauntlet, boss fights and the comeback buttons
  ui.js             menus, saves, levels, story scenes, the tutorial, start-up
app/                the Android app
  MainActivity.kt   the screen with the game in it
  LanBridge.kt      sockets for local Wi-Fi games
  AppUpdater.kt     finds, downloads and installs releases
  UpdateBridge.kt   connects the updater to the page
  ShareBridge.kt    share sheet for invite links
docs/               this wiki
site/               the website
test/, tools/       tests, balance numbers, release script
```

Each file starts with a comment that explains what it does and how to change it.

## How a battle runs

`game.js` holds the state of the battle, `S`, and calls `Sim.step(S, commands)` 20 times a second. The commands are the
cards played that tick, by you, the AI or the other phone. `sim.js` changes `S` and lists what happened in `S.ev`.
`render.js` and `audio.js` read those events for effects and sounds, but never change `S`.

The screen updates more often than 20 times a second, so the renderer blends between the last two ticks.

## Multiplayer

Both phones run the whole battle and only send each other the cards they play. That keeps traffic tiny, but it means
the rules have to give exactly the same result on both. `sim.js` says at the top what that rules out: `Math.random`,
trigonometry, and anything that depends on object order.

A card you play is stamped with a tick a few ticks ahead. Neither phone runs a tick until it has both players' commands
for it. Every 40 ticks they compare a hash of the state. If the hashes ever differ, the host sends its state over and
the guest continues from that.

In a boss fight both players are on side 0. The host is in seat 0 and also runs the bot that plays the boss's helpers,
sending their cards along with its own. The guest is in seat 2. `teamOf` in `sim.js` turns a seat into a side.

## Between the page and Android

The page finds three objects on `window` when it runs in the app: `AndroidLan`, `AndroidUpdate` and `AndroidShare`. In a browser they're
missing, and the game hides what needs them.

## Saves

Everything is one JSON object in the page's `localStorage`, under `crownfall.save`. `Save` in `ui.js` reads and writes
it. The Android app id and the page's address must stay the same, or old saves are lost.
