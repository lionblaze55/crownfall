# Changing the game

Most changes are in the data files. After a change, run `python3 build.py` and open `dist/index.html` in a browser.

## Cards

Cards are in `CARDS` in [`src/data.js`](../src/data.js), one per line, with every field explained above the table.
Changing numbers is safe. Then:

- `node test/rules.js` checks that nothing gets stuck.
- `node test/balance.js cards` shows each card's win rate in random decks.
- `node tools/cards-page.js` updates the [card list](Cards.md) in this wiki.

Don't rename the ids (`knight`, `giant`). Saves and multiplayer use them. `n` is the name players see.

For a new card, add a line at the end of `CARDS` (account codes store cards by their place in the table), then give it a look in `look()` in `art3d.js`, a 2D look in `art.js` and sounds in `SFX` in
`audio.js`. Its tier, `rar`, decides which chests it turns up in and what it costs.

The abilities are fields too: `shield`, `slow`, `chain` and `chainRng`, `ramp`, `healEvery` with `healAmt` and `healRad`,
`burn`, `pool`, `shotPool`, `fireproof`, `regen`, `swim`, `hatch` with `hatchT`, and `rage` for spells. They're explained
above `CARDS`. `node test/rules.js` has a small staged fight for each, which is a good place to copy from.

## Campaign stages

Acts I and II are in `STAGES` in `data.js`, Act III in `story.js`.

| Field | Meaning |
|---|---|
| `theme` | The arena, a key of `THEMES` |
| `deck` | Eight card ids |
| `ai` | How well it plays; see the top of `ai.js` |
| `mul` | Health and damage of its troops and towers, 1 is the same as yours |
| `chest` | A chest for the first win, if any |
| `av` | Its portrait |
| `rules` | Special rules, below |

`rules` can have:

| Rule | Example | Effect |
|---|---|---|
| `storm` | `9` | Lightning strikes a random spot every 9 seconds, hurting both sides |
| `erate` | `[1, 1.12]` | Mana rate of the player and the opponent |
| `towerHp` | `[1, 1.25]` | Tower health of the player and the opponent |
| `startE` | `[7, 5]` | Starting mana of the player and the opponent |

Dialogue is in `STORY` in `story.js`, in the same order as the stages. `node test/balance.js campaign` shows how often a
decent player beats each stage.

## Crowns, chests and challenges

Everything about earning and spending is in [`src/economy.js`](../src/economy.js):

| What | Where |
|---|---|
| Chest prices, odds and number of cards | `CHESTS` |
| Card prices, and crowns for destroying a spare | `CARD_PRICE`, `REFUND` |
| What battles pay | `PAY`, `PAY_TIMES`, `LEVEL_CROWNS`, `stagePay` |
| Daily crowns | `STREAK` |
| Weekly challenges, and the chest for finishing them | `TASKS`, `WEEK_CHEST` |
| Free chests for new players | `WELCOME` |

`node test/economy.js` checks the rules, then plays thousands of days and prints how long different players need to collect
the cards. With the current numbers, five matches a day gets you half the cards in about three weeks and all of them in
a bit over fifteen months. Run `node tools/cards-page.js` afterwards to update the [store page](Store.md).

How a chest looks is in `LOOKS` and `model` in [`src/chest.js`](../src/chest.js). `TIER_FX` there sets how big the show is
for each tier.

## Arenas

An arena is a set of ground colours in `THEMES` (`data.js` or `story.js`), plus in `render.js` its light and hills in
`MOOD`, its scenery in `SC` and its weather in `WXK`. Its background sound is in `AMB` in `audio.js`. Add it to a region in
`REGIONS` so the map knows where it belongs, and give it a name in `ARENA_N` in `ui.js`.

The game plays on two lanes everywhere. `LANE_SETS` in `data.js` also has layouts with one, three and four lanes, each
with its own tower and one castle, and the rules, bots and arenas all follow them: `Sim.create({ lanes: 3, ... })`, or
`lanes: 3` in `Battle.start`. No menu offers them.

## Twists and modes

| What | Where |
|---|---|
| Cards that change by day or night | `WHEN` in `data.js` |
| What each region's arenas do | `ARENA_FX` in `data.js` for the text, `updArena` in `sim.js` for the effect |
| How fast bridges wear and for how long they're gone | `BRIDGE` in `data.js` |
| Comeback powers | `POWERS` in `data.js`, `usePower` in `sim.js` |
| Gauntlet perks and how tough its bots get | `PERKS` in `data.js`, `foePower` in `modes.js` |
| Bosses | their unit in `UNITS`, theme and helpers in `BOSSES`, moves in `bossAct` in `sim.js`, looks in `golem` in `art3d.js` |
| Which stage brings in which twist | `FEAT_FROM` in `story.js` |

A battle has a twist only if it's asked for: `Sim.create({ feat: { day: true, arena: true, bridge: true, power: true } })`.

## Sounds and music

Every sound is a short recipe in `R` in `audio.js`. Songs are chord and melody patterns in `SONG`.

## Your own version

If you publish a fork, change `REPO` in `AppUpdater.kt` so it looks for updates in your repository, and the
`applicationId` in `app/build.gradle.kts` so it can be installed next to the original.
