# MGFX examples

JavaScript and TypeScript sketches for [MGFX](https://github.com/olilarkin/mgfx), a graphics framework for audiovisual artworks, games and audio plugin interfaces.

| | | |
| :---: | :---: | :---: |
| ![Lantern](screenshots/lantern.jpg)<br>Lantern | ![Mycelium ball](screenshots/mycelium_ball.jpg)<br>Mycelium ball | ![Pelagia](screenshots/pelagia.jpg)<br>Pelagia |
| ![Pinboard](screenshots/pinboard.jpg)<br>Pinboard | ![Pool Synth](screenshots/pool_synth.jpg)<br>Pool Synth | ![Turnstone](screenshots/turnstone.jpg)<br>Turnstone |
| ![Mycelium](screenshots/mycelium.jpg)<br>Mycelium | ![In Bloom](screenshots/bloom.jpg)<br>In Bloom | ![Koi pond](screenshots/koi.jpg)<br>Koi pond |
| ![The Long Way Up](screenshots/escher.jpg)<br>The Long Way Up | ![Spiral](screenshots/sketch.jpg)<br>Spiral | ![Alpacalypse](screenshots/alpaca_tunnel.jpg)<br>Alpacalypse |
| ![Sample Accurate](screenshots/sample_accurate.jpg)<br>Sample Accurate | ![Kaleidoscope](screenshots/kaleidoscope.jpg)<br>Kaleidoscope | ![Jelly](screenshots/jelly.jpg)<br>[Jelly](jelly.js) |

## Running

Install the `mgfx` command with Homebrew, or [build it from source](https://github.com/olilarkin/mgfx#building).

```sh
brew install olilarkin/tap/mgfx
```

Then run any sketch from the root of this repository:

```sh
mgfx run lantern.js
mgfx run jelly.js --watch
mgfx run typescript/koi.ts --width 960 --height 640
```

TypeScript sketches also need [esbuild](https://esbuild.github.io) on your PATH (`brew install esbuild`).

Add `--watch` to reload when you save the script, or `--fullscreen` to fill the screen. `mgfx run --help` lists the other options.

## Exporting

Render a Canvas2D sketch to a movie (this needs [ffmpeg](https://ffmpeg.org)):

```sh
mgfx render typescript/koi.ts --width 960 --height 640 --duration 10 --fps 60 -o koi.mp4
```

Capture a frame from a WebGPU sketch:

```sh
mgfx run pelagia.js --headless --frames 600 --screenshot pelagia.png
```

Package a sketch as a native executable:

```sh
mgfx compile lantern.js -o lantern
```

The [TypeScript notes](typescript/README.md) cover type checking and recording Mycelium. Their paths and commands assume the sketches are inside the main MGFX repository.
