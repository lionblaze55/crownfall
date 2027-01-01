#!/usr/bin/env python3
"""Puts the game together: joins the files in src/ into one page that runs from a single file.

    python3 build.py               writes dist/index.html
    python3 build.py some/folder   writes some/folder/index.html (the Android build does this)
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"

# Each file only uses things defined in the ones before it, so the order matters.
ORDER = [
    "data.js", "story.js", "economy.js",                        # game data, crowns and chests
    "sim.js", "ai.js",                                          # rules and computer opponent
    "art.js", "paint.js", "gl.js", "art3d.js", "render.js",     # graphics
    "audio.js", "net.js", "account.js", "save.js", "game.js",   # sound, multiplayer, saves, battle
    "updates.js", "chest.js", "ui.js", "modes.js", "store.js",  # menus
    "learn.js",                                                 # the training camp
    "lobby.js", "trade.js",                                     # playing with a friend
]


def build(out_dir):
    strict = "'use strict';\n"
    scripts = "\n".join((SRC / name).read_text(encoding="utf-8").replace(strict, "", 1) for name in ORDER)
    page = (SRC / "shell.html").read_text(encoding="utf-8")
    page = page.replace("<!--SCRIPTS-->", f"<script>\n{strict}{scripts}\n</script>")
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / "index.html"
    out.write_text(page, encoding="utf-8")
    print(f"{out}: {len(page) // 1024} KB")


if __name__ == "__main__":
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist")
