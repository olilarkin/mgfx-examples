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

## Examples

| Example | About | Controls |
| :--- | :--- | :--- |
| [Lantern](lantern.js) | A light inside a carved brass shell throws patterns around a domed hall. | Drag to orbit, scroll to zoom, click to drop water or change the carving. **1–5** choose a carving, **A** toggles automatic changes, **Space** stops the lantern, **Tab** shows the sliders. |
| [Mycelium ball](mycelium_ball.js) | A million slime mould agents grow a living sculpture in 3D. | Drag to orbit, scroll to zoom, right-drag or **Shift**-drag to burn a hole. **1–4** choose a shape, **Space** mutates, **A** toggles automatic changes, **R** restarts, **Tab** shows the sliders. |
| [Pelagia](pelagia.js) | A bloom of luminous jellyfish with tentacles simulated on the GPU. | Drag to turn the nearest jellyfish, scroll to zoom, click to send a pulse. **1–3** change the pigments, **Space** pauses, **R** resets the view, **Tab** shows the sliders. |
| [Pinboard](pinboard.js) | A kinetic sculpture of 25,600 porcelain pins on springs, with rolling chrome balls. | Move to press the pins, click for a shock wave, drag to orbit, scroll to zoom. **1–5** choose a program, **A** toggles automatic changes, **B** drops the balls, **Tab** shows the sliders. |
| [Pool Synth](pool_synth.js) | A wave terrain synth that reads its waveforms from the surface of a swimming pool. | Play with `A W S E D F …`; **Z/X** shift octaves. Drag the water to make waves or elsewhere to orbit, scroll to zoom. **Space** toggles autoplay, **C** calms the water, **Tab** shows the sliders. |
| [Turnstone](turnstone.js) | A four-voice synth and step sequencer modelled in 3D. | Play with `A W S E D …`; **Z/X** shift octaves. Drag knobs, click pads to switch steps, drag elsewhere to orbit, scroll to zoom. **Space** starts the sequence, **R** resets the view. |
| [Mycelium](typescript/mycelium/main.ts) | Two million slime mould agents grow into the words you type, with a generative score. | Type a word, **Esc** clears it. Drag to stir, **1–5** choose a scene, **Tab** shows the sliders. |
| [In Bloom](typescript/bloom.ts) | A 25-second type specimen with petals made of commas and orbiting ampersands. | Drag to scrub. **1–5** jump to a scene, **Space** pauses. |
| [Koi pond](typescript/koi.ts) | Koi steer around a pond on animated Bézier paths. | Click to attract the fish, drag to move the ripple. **Space** pauses. |
| [The Long Way Up](typescript/escher.ts) | A red-cloaked walker climbs an endless Escher-inspired staircase. | Drag to scrub. **Space** pauses, **R** reverses. |
| [Spiral](typescript/sketch.ts) | A short introduction to gradients, events and animation. | Move the pointer to bend the spiral. **Space** reverses it. |
| [Alpacalypse](alpaca_tunnel.js) | A high-speed psychedelic tunnel shooter with alpacas. | **Left/Right** or **A/D** swing around the tunnel, **Space** or **B** fires a spit bomb. **Enter** starts, **P** pauses, **F1** toggles post-processing. |
| [Sample Accurate](sample_accurate.js) | A 78-second piece for sound and picture made of individually scheduled clicks. | **Space** plays or stops, **1–6** jump to a part, **Q** rounds starts to 128 samples, **P** shows the sliders, **Esc** quits. |
| [Kaleidoscope](kaleidoscope.js) | A psychedelic kaleidoscope in a single SkSL shader. | Click or press **Space** to change palette, scroll to zoom. **1–9** set the segments, **M** toggles the mirror, **Q/A** change the rotation speed. |
| [Wet Show](wet_show.js) | A 1960s liquid light show with oil and dye between glass plates. | Click to pour ink, drag to stir, tilt a laptop with a motion sensor to make it run. **1–4** switch plates, **T** toggles the tank, **Tab** shows the controls. [Guide](guides/wet_show.md) |
| [Jelly](jelly.js) | A 25-voice synth with a stretchable panel. | Play with `A W S E D F …`; **Z/X** shift octaves. Drag the case to bend the sound. **Space** toggles Hold, **Left/Right** change patch, **Esc** silences it. [Guide](guides/jelly.md) |
| [OS-72 oscilloscope](oscilloscope.js) | A dual-trace oscilloscope with test signals and a microphone input. | Drag or scroll the knobs. **1–4** select a view, **P** switches lines and particles, **Space** freezes the capture, **G** toggles the grid, **T** the trigger, **R** resets. [Guide](guides/oscilloscope.md) |
| [Helio-6](helio_6.js) | A six-voice synth with an arpeggiator, built from native MGFX widgets. | Play with `A W S E D F …`; **Z/X** shift octaves. **1–8** recall a patch, **I** inspects the widgets, **Esc** releases held notes. [Guide](guides/helio_6.md) |
| [Op Art](opart_demo.js) | Five moving optical patterns in the spirit of Bridget Riley and Victor Vasarely. | Move the mouse to steer the pattern. **1–5** choose a movement, **C** toggles colour, **A** toggles auto-cycle, **Space** pauses, **H** hides the labels. |
| [Image cube](image_cube.js) | A spinning WebGPU cube that shows two ways to load an image as a texture. | None. |
| [Triangle](triangle.js) | The smallest WebGPU example: one red triangle. | None. |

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
