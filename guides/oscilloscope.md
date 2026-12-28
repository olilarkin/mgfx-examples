# OS-72 oscilloscope

[OS-72](../javascript/oscilloscope.js) opens in X–Y mode with two sine waves at a 3:2 frequency ratio. Turn **CH 2 RATIO** to change the Lissajous figure, or select **DUAL** to see the waves separately. Try **FM** with **PERSIST** turned up to leave a phosphor trail.

![OS-72 oscilloscope showing a green Lissajous figure](oscilloscope.jpg)

Run it from the root of the repository:

```sh
mgfx run javascript/oscilloscope.js --watch
```

Use the **LINES / PARTICLES** switch below the vents or press **P** to change the trace. Both modes use at least 256 samples per channel per sweep. Press **Space** or click the glass to freeze the capture and compare both renderers on the same signal.

Particle mode places 4,096 glowing dots along the trace. They brighten where the beam moves slowly. Turn **JITTER** fully counterclockwise for a clean trace or clockwise to scatter the dots. The range is 0.0000–0.0200 and the default is 0.0020.

The knobs, pushbuttons and trace switch use native MGFX widgets. Drag a knob vertically, click a scale marking or scroll over it. Use **Tab** to move focus, the arrow keys to adjust a knob and **Enter** to activate a button or switch. **1–4** select CH 1, CH 2, DUAL and X–Y. **G** toggles the grid, **T** toggles rising-edge triggering and **R** resets the scope.

Press **POWER** to stop capture. The last trace collapses into a horizontal line, then a fading green dot. Press it again to resume, even during the fade.

The test signals are silent. **MIC** uses the default microphone for CH 1 in a Web Audio build and keeps a sine reference on CH 2. Select a test signal or switch off the scope to release the microphone. The voltage scale treats full-scale audio as 1 V.

To package the sketch, include the panel artwork with `mgfx compile javascript/oscilloscope.js --include images/oscilloscope.jpg -o oscilloscope`.
