# Multiplayer

Open **Battle a friend**. Both players need the same version of the game, because each device works out the battle for
itself. The game warns you if the versions differ.

## Room code

1. One player taps **Create Room**, then **Send invite link**.
2. The other opens the link. The game starts in their browser and joins the room, with nothing to install.

You can also read out the five-letter code. The other player types it in and taps **Join Room**.

This works over the internet, and between the app and the browser version. A free public server (PeerJS) introduces the
two devices; after that they talk to each other directly. If their networks don't allow that, the messages go through a
relay server instead.

The room stays open until someone is connected. If joining doesn't work the first time, just try again with the same code.

## Local Wi-Fi

This needs the Android app on both phones, but no internet.

1. Connect both phones to the same Wi-Fi, or to one phone's hotspot.
2. On the **Local Wi-Fi** tab, one player taps **Host LAN Game**.
3. The other types the LAN code (or the IP address under it) and taps **Join LAN Game**.

## Match rules

Whoever creates the room sets the rules at the top of the screen: match length (1, 2, 3, 5 or 8 minutes), mana rate,
starting mana, arena and which [twists](How-to-play.md#twists) are on. **Standard** puts them back to normal. Both players
have the same tower and troop strength.

You play with your own decks, or [draft](Game-modes.md#draft) them from the same 18 cards.

## Boss fight together

Under **Game**, choose **Boss fight together** and a boss. You'll hold one castle side by side instead of fighting each
other. See [Game modes](Game-modes.md#boss-fights).

## When the connection is slow

Cards take a moment to land online, because both devices have to know about them first. The delay is set from your
connection when the match starts. If the other side goes quiet, the battle waits, and ends after 12 seconds.
