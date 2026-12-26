# MGFX examples

JavaScript and TypeScript sketches for [MGFX](https://github.com/olilarkin/mgfx), a graphics framework for audiovisual artworks, games and audio plugin interfaces.

| | | |
| :---: | :---: | :---: |
| [![Lantern](screenshots/lantern.jpg)](lantern.js)<br>[Lantern](lantern.js) | [![Mycelium ball](screenshots/mycelium_ball.jpg)](mycelium_ball.js)<br>[Mycelium ball](mycelium_ball.js) | [![Pelagia](screenshots/pelagia.jpg)](pelagia.js)<br>[Pelagia](pelagia.js) |
| [![Pinboard](screenshots/pinboard.jpg)](pinboard.js)<br>[Pinboard](pinboard.js) | [![Pool Synth](screenshots/pool_synth.jpg)](pool_synth.js)<br>[Pool Synth](pool_synth.js) | [![Turnstone](screenshots/turnstone.jpg)](turnstone.js)<br>[Turnstone](turnstone.js) |
| [![Mycelium](screenshots/mycelium.jpg)](typescript/mycelium/main.ts)<br>[Mycelium](typescript/mycelium/main.ts) | [![In Bloom](screenshots/bloom.jpg)](typescript/bloom.ts)<br>[In Bloom](typescript/bloom.ts) | [![Koi pond](screenshots/koi.jpg)](typescript/koi.ts)<br>[Koi pond](typescript/koi.ts) |
| [![The Long Way Up](screenshots/escher.jpg)](typescript/escher.ts)<br>[The Long Way Up](typescript/escher.ts) | [![Spiral](screenshots/sketch.jpg)](typescript/sketch.ts)<br>[Spiral](typescript/sketch.ts) | [![Alpacalypse](screenshots/alpaca_tunnel.jpg)](alpaca_tunnel.js)<br>[Alpacalypse](alpaca_tunnel.js) |
| [![Sample Accurate](screenshots/sample_accurate.jpg)](sample_accurate.js)<br>[Sample Accurate](sample_accurate.js) | [![Kaleidoscope](screenshots/kaleidoscope.jpg)](kaleidoscope.js)<br>[Kaleidoscope](kaleidoscope.js) | [![Wet Show](screenshots/wet_show.jpg)](wet_show.js)<br>[Wet Show](wet_show.js) |
| [![Jelly](screenshots/jelly.jpg)](jelly.js)<br>[Jelly](jelly.js) | [![OS-72 oscilloscope](screenshots/oscilloscope.jpg)](oscilloscope.js)<br>[OS-72 oscilloscope](oscilloscope.js) | [![Helio-6](screenshots/helio_6.jpg)](helio_6.js)<br>[Helio-6](helio_6.js) |
| [![Op Art](screenshots/opart_demo.jpg)](opart_demo.js)<br>[Op Art](opart_demo.js) | [![Image cube](screenshots/image_cube.jpg)](image_cube.js)<br>[Image cube](image_cube.js) | [![Triangle](screenshots/triangle.jpg)](triangle.js)<br>[Triangle](triangle.js) |
| [![Guitar tuner](screenshots/guitar_tuner.jpg)](guitar_tuner.js)<br>[Guitar tuner](guitar_tuner.js) | | |

Some sketches have a guide to their controls: [Wet Show](guides/wet_show.md), [Jelly](guides/jelly.md), [OS-72 oscilloscope](guides/oscilloscope.md), [Helio-6](guides/helio_6.md) and [Guitar tuner](guides/guitar_tuner.md).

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
