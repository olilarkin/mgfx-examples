# Wet Show

[Wet Show](../javascript/wet_show.js) simulates a 1960s liquid light show with oil and dye between glass plates. It runs on WebGPU and generates the projection without any media files.

![Wet Show tilted on a phone](../screenshots/wet_show_tilt.jpg)

Run it from the root of the repository:

```sh
mgfx run javascript/wet_show.js --width 1280 --height 720 --watch
```

Press **1–4** to switch plates. Try **3** (Squeeze) to see the blue drops merge and stretch apart. Click to pour ink or drag to stir. **Tab** opens the controls for colours, viscosity, surface tension and coalescence. Close the panel with **Tab** to stir again.

On an Apple silicon MacBook with a motion sensor, tilt the laptop and the liquid runs downhill. The position it starts in counts as level. Press **L** to take a new one, and set **Tilt** in the controls to change how strongly it reacts.

It also works on a phone or tablet: `mgfx compile javascript/wet_show.js --web -o site` makes a page for a browser with WebGPU. Put it on an HTTPS server. An iPhone asks for permission to use motion at the first tap. Turning the screen takes a new level.

The rounded border is a tank that holds the liquid and the drops in, so the drops gather at the low side when you tilt. Press **T** or clear **Tank** in the controls to let the liquid flow past the edge instead. Switching it starts the plate again.
