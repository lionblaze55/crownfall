# Building and testing

## The game

You need Python 3 and a browser.

```
python3 build.py
```

writes `dist/index.html`, the complete game in one file. Open it in a browser.

A few things in the address help while working on it:

| Address | What it does |
|---|---|
| `?r2d=1` | Uses the 2D fallback instead of WebGL |
| `?local=host` and `?local=join` | Two tabs of the same browser play each other |
| `?debug=1` | Shows each step of a room code connection on screen |
| `?sig=127.0.0.1:9000` | Uses your own matchmaking server (`npx peerjs --port 9000`) for room codes |

## The Android app

You need JDK 17 or newer and the Android SDK with platform 35. Android Studio installs both. Point Gradle at the SDK with
`ANDROID_HOME`, or a `local.properties` file containing `sdk.dir=/path/to/sdk`.

| Command | Builds |
|---|---|
| `./gradlew assembleDebug` | `app/build/outputs/apk/debug/app-debug.apk` |
| `./gradlew assembleRelease` | `app/build/outputs/apk/release/app-release.apk` |
| `./gradlew installDebug` | Builds it and installs it on a connected phone |

The game is rebuilt from `src/` every time. Release builds need the signing key to install over a published version;
see [Releasing](Releasing.md#signing).

## Tests

```
npm install
npx playwright install chromium
npm test
./gradlew testDebugUnitTest
```

- `test/rules.js` runs without a browser. It checks that replayed matches come out identical, that every walking troop
  reaches the river from every tile over the right bridge, that troops don't get stuck
  in real matches, and that every ability, twist and boss does what it says.
- `test/economy.js` checks the chests, prices, daily crowns and challenges, and prints how long unlocking everything takes.
- `test/browser.js` plays the built game: the campaign, every arena, all sounds, the modes, the store, moving an account between two devices, the lobby and trading, room codes, LAN and the update popup.
  Screenshots go to `test/out/`.
- The Kotlin tests cover version comparison, release notes and the LAN sockets.

GitHub runs all of them on every push.

`npm run balance` isn't a test. It lets bots play the campaign and prints how often a decent player wins each stage.

## Style

`npm run format` formats the JavaScript. The big data tables are marked `prettier-ignore` so they keep one card or stage
per line.
