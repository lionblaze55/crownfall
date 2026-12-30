# Privacy

Crownfall doesn't collect anything about you.

- Your progress, decks and settings are saved on your phone (or in your browser) and nowhere else.
- Room codes use PeerJS's free public server (0.peerjs.com) to introduce the two devices, and Google's and
  Cloudflare's STUN servers so they can find each other's address. They see your network address, as any
  server you connect to does. The battle itself goes directly between the two devices, or, encrypted, through one of
  PeerJS's relay servers if your networks don't allow a direct connection. Your player name, level,
  deck and the cards you own are sent only to the person you're playing.
- If you move your account with a code, both devices use the same PeerJS server to agree on which one keeps it. It sees
  your network address and a scrambled form of the account's random id, not your progress or name. Devices that never
  showed or entered a code don't do this.
- Local Wi-Fi games stay on your Wi-Fi.
- The app asks GitHub for the latest release to check for updates. You can turn that off in Settings.
- There are no ads, analytics, sign-ups, purchases or crash reporters. An account is just a random number on your device.

This website is hosted on GitHub Pages. GitHub may log visits as described in its own privacy statement. The
download button asks the GitHub API for the latest release from your browser.
