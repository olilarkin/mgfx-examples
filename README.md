# MGFX examples

JavaScript and TypeScript sketches for [MGFX](https://github.com/olilarkin/mgfx), a graphics framework for audiovisual artworks, games and audio plugin interfaces.

| | | |
| :---: | :---: | :---: |
| ![Lantern](screenshots/lantern.jpg)<br>Lantern | ![Mycelium ball](screenshots/mycelium_ball.jpg)<br>Mycelium ball | ![Pelagia](screenshots/pelagia.jpg)<br>Pelagia |
| ![Pinboard](screenshots/pinboard.jpg)<br>Pinboard | ![Pool Synth](screenshots/pool_synth.jpg)<br>Pool Synth | ![Turnstone](screenshots/turnstone.jpg)<br>Turnstone |
| ![Mycelium](screenshots/mycelium.jpg)<br>Mycelium | ![In Bloom](screenshots/bloom.jpg)<br>In Bloom | ![Koi pond](screenshots/koi.jpg)<br>Koi pond |
| ![The Long Way Up](screenshots/escher.jpg)<br>The Long Way Up | ![Spiral](screenshots/sketch.jpg)<br>Spiral | ![Alpacalypse](screenshots/alpaca_tunnel.jpg)<br>Alpacalypse |
| ![Sample Accurate](screenshots/sample_accurate.jpg)<br>Sample Accurate | ![Kaleidoscope](screenshots/kaleidoscope.jpg)<br>Kaleidoscope | ![Wet Show](screenshots/wet_show.jpg)<br>[Wet Show](wet_show.js) |
| ![Jelly](screenshots/jelly.jpg)<br>[Jelly](jelly.js) | ![OS-72 oscilloscope showing a green Lissajous figure](screenshots/oscilloscope.jpg)<br>[OS-72 oscilloscope](oscilloscope.js) | |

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

### Jelly

[Jelly](jelly.js) is a 25-voice synth with a stretchable WebGPU panel and a stereo Web Audio engine. Press **Space** to turn on Hold, play a chord, then drag the pink case sideways to bend the pitch or vertically to change the brightness. Let go to hear the chord spring back into tune.

- Play with the mouse or `A W S E D F T G Y H U J K O L P ; '`. **Z/X** shift octaves and **Esc** silences notes and echoes.
- Use **Left/Right** to browse eight patches. Drag or scroll a knob to adjust it, hold **Shift** for fine control, or double-click to restore the patch value.

### OS-72 oscilloscope

[OS-72](oscilloscope.js) opens in X–Y mode with two sine waves at a 3:2 frequency ratio. Turn **CH 2 RATIO** to change the Lissajous figure, or select **DUAL** to see the waves separately. Try **FM** with **PERSIST** turned up to leave a phosphor trail.

```sh
mgfx run oscilloscope.js --watch
```

Use the **LINES / PARTICLES** switch below the vents or press **P** to change the trace. Both modes use at least 256 samples per channel per sweep. Press **Space** or click the glass to freeze the capture and compare both renderers on the same signal.

Particle mode places 4,096 glowing dots along the trace. They brighten where the beam moves slowly. Turn **JITTER** fully counterclockwise for a clean trace or clockwise to scatter the dots. The range is 0.0000–0.0200 and the default is 0.0020.

The knobs, pushbuttons and trace switch use native MGFX widgets. Drag a knob vertically, click a scale marking or scroll over it. Use **Tab** to move focus, the arrow keys to adjust a knob and **Enter** to activate a button or switch. **1–4** select CH 1, CH 2, DUAL and X–Y. **G** toggles the grid, **T** toggles rising-edge triggering and **R** resets the scope.

Press **POWER** to stop capture. The last trace collapses into a horizontal line, then a fading green dot. Press it again to resume, even during the fade.

The test signals are silent. **MIC** uses the default microphone for CH 1 in a Web Audio build and keeps a sine reference on CH 2. Select a test signal or switch off the scope to release the microphone. The voltage scale treats full-scale audio as 1 V.

To package the sketch, include the panel artwork with `mgfx compile oscilloscope.js --include images/oscilloscope.jpg -o oscilloscope`.

### Wet Show

[Wet Show](wet_show.js) simulates a 1960s liquid light show with oil and dye between glass plates. It runs on WebGPU and generates the projection without any media files.

```sh
mgfx run wet_show.js --width 1280 --height 720 --watch
```

Press **1–4** to switch plates. Try **3** (Squeeze) to see the blue drops merge and stretch apart. Click to pour ink or drag to stir. **Tab** opens the controls for colours, viscosity, surface tension and coalescence. Close the panel with **Tab** to stir again.

On an Apple silicon MacBook with a motion sensor, tilt the laptop and the liquid runs downhill. The position it starts in counts as level. Press **L** to take a new one, and set **Tilt** in the controls to change how strongly it reacts.

It also works on a phone or tablet: `mgfx compile wet_show.js --web -o site` makes a page for a browser with WebGPU. Put it on an HTTPS server. An iPhone asks for permission to use motion at the first tap. Turning the screen takes a new level.

The rounded border is a tank that holds the liquid and the drops in, so the drops gather at the low side when you tilt. Press **T** or clear **Tank** in the controls to let the liquid flow past the edge instead. Switching it starts the plate again.

### Helio-6 widget example

[Helio-6](helio_6.js) is a playable six-voice synth with a panel inspired by Roland instruments of the late 1970s and early 1980s.

![Helio-6 with a note held, the live scope and stereo output meters](screenshots/helio_6.jpg)

```sh
mgfx run helio_6.js --watch
```

Press **I** and point at a control to inspect its native bounds, factory, tag, name and parameter value. Press **I** again to hide the inspector. In the source, start at `buildPanel()`. It uses all nine `mgfx.root` factories for vector and SVG knobs, sliders, switches, buttons, a scope, a spectrum, LED meters and a history display. Canvas 2D draws the panel, keycaps, keyboard and X-Y pad.

- **Play** with the mouse or `A W S E D F T G Y H U J K O L P ;`. Shift octaves with **Z/X**. **Esc** releases held notes.
- **Edit** by dragging knobs vertically or moving the faders. Hold **Shift** for fine knob adjustments. Drag the X-Y pad to move cutoff and resonance together.
- **Recall** a patch with **1–8** or click the patch number to browse by name. Click the name to edit it and press **Enter**. **Write** followed by a slot stores the sound for this session. **Init** loads a starting sound.
- **Sequence** a held chord with **Arp**. Drag the bars to set velocity and click the numbered steps to toggle their gates. **Hold** latches the notes.

The scope previews the oscillator mix at rest. In the window, playing a note starts the audio engine and feeds the monitor and meters. `mgfx render` runs the GUI silently.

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
