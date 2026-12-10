# Decibel Drift

A voice-controlled spaceship game that runs in the browser. Your voice is the thruster: the louder you are, the higher the ship flies; when you go quiet, it sinks. Cross each one-screen map without touching an obstacle.

**Play:** https://4330cfheliochrome.github.io/decibel-drift/

## How to play

1. Open the page and click **START** (or press Enter).
2. Allow microphone access when the browser asks.
3. Speak, hum, or say "aaah" to rise. Stay quiet to sink.
4. Fly through the gates to the green finish line on the right.

You have one life per attempt. A crash restarts the same level.

## Features

- 30 unique levels (10 patterns x 3 difficulty tiers): Sine Path, Zigzag, Stairs Up, Stairs Down, Narrowing, Moving Gates, Mine Field, Random Walk, Wave Tunnel, Mixed
- Automatic microphone calibration (no setup screen)
- Progress saved in the browser; pick any unlocked level from the menu with the arrow buttons
- No dependencies, no build step

## Controls

| Input | Action |
| --- | --- |
| Voice volume | Ship height |
| Click / Enter / Space | Start, next level, retry |
| Left / Right arrows (menu) | Choose an unlocked level |
| `M` | Toggle mouse-height mode |
| Mouse (mouse mode) | Ship height follows the cursor |

If no microphone is available, the game falls back to mouse mode automatically.

## Run locally

The microphone requires HTTPS or `localhost`. Opening `index.html` directly usually works in Chrome; otherwise serve the folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page markup |
| `style.css` | Layout and canvas sizing |
| `game.js` | Game logic, level generation, audio input, rendering |
| `favicon.svg` | Tab icon |

## Deploy

GitHub Pages: Settings > Pages > Deploy from a branch > `main` / `(root)`.

## License

See [LICENSE](LICENSE).
