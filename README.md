# Crownfall

A lane battler for Android and the browser. Play cards to send troops over two bridges, knock down your opponent's towers
and keep yours standing. There's a campaign with a story, bots to practise on, boss fights for two, and battles with friends by
room code or on the same Wi-Fi.

**[Play in the browser](https://lionblaze55.github.io/crownfall/play/)** ·
**[Download](https://lionblaze55.github.io/crownfall/download.html)** ·
**[Website](https://lionblaze55.github.io/crownfall/)** ·
**[Wiki](https://lionblaze55.github.io/crownfall/wiki/)**

![Four battles: green fields, lava, ice and the eclipse](site/assets/shots/card.webp)

## Features

- 50 cards in five tiers: troops, buildings and spells. You start with eight.
- Battles pay crowns, and crowns buy chests with new cards. There are also daily crowns, weekly challenges and three cards
  for sale each week, and new players start with three free chests. Nothing costs real money.
- Your account stays on your device, and a code moves it to another one.
- A 30-stage campaign in three acts, across six regions.
- Night falls halfway through a battle, bridges break, arenas have a mind of their own, and losing a tower lets you pick a
  comeback power. You can switch any of that off.
- Gauntlet runs, drafted decks, and boss fights for two players.
- Multiplayer by room code over the internet, or on local Wi-Fi without internet, with a lobby where you can trade cards
  or give them away.
- Skirmishes against random bots, and custom battles with your own match length, mana rate, starting mana and arena.
- A training camp with eight short, hands-on lessons, and tips in the first battles.
- Five deck presets, with a shuffle button for when you can't decide.
- 21 arenas with their own weather and sounds.
- Updates itself from GitHub releases, if you want it to.
- No ads, sign-ups or tracking. The app is about a quarter of a megabyte, because all models, music and sounds are made
  by code.

## Install

Download the APK from the [download page](https://lionblaze55.github.io/crownfall/download.html) on your phone and open it.
Needs Android 7.0 or newer.

## Building

```
python3 build.py             # the game: dist/index.html
./gradlew assembleDebug      # the Android app
npm install && npm test      # the tests
```

See [Building and testing](docs/Building-and-testing.md), [Architecture](docs/Architecture.md) and
[Changing the game](docs/Modding.md). The whole wiki is in [docs/](docs/Home.md).

## Support

If you enjoy Crownfall, you can support its development on [Ko-fi](https://ko-fi.com/lionblaze55).

## License

GPL-3.0. See [LICENSE](LICENSE).
