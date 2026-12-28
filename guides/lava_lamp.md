# Lava lamp

Run [Lava lamp](../javascript/lava_lamp.js) from the repository root with the WebGPU backend.

```sh
mgfx run javascript/lava_lamp.js --width 1280 --height 720
```

![Orange wax rising through purple liquid in a tapered glass lamp](../screenshots/lava_lamp.jpg)

The lamp starts warm. Click for a close-up, then press **C** to see the first plume form. Switch off the heater with **H** and watch the wax settle. Switch it back on to heat the same pool again.

| Control | Action |
| --- | --- |
| Click or **F** | Switch between the whole lamp and the vessel. |
| Scroll | Adjust magnification. |
| **Space** | Pause or resume the simulation. You can still zoom while paused. |
| **H** | Switch the bulb and heater off or restore the previous power. |
| **C** / **R** | Start with cool, settled wax or restore the warm starting arrangement. Both keep the current settings. |
| **Tab** | Show or hide heater power, speed, surface tension, viscosity, glow and zoom. Close the panel to use the mouse on the lamp. |

## How it works

WebGPU advances 896 equal-mass wax particles at 120 steps per simulated second. Heat enters through the base, diffuses between neighbours and escapes through the bath, walls and neck. Warm wax rises and cooler wax sinks. Short-range pressure resists compression, attraction holds drops together and viscous forces damp relative motion. The same particles can join the pool and rise again.

The surrounding liquid uses an approximate convection field with upward flow near the heater and a return current along the glass. Heat transfer and buoyancy are tuned for a time-lapse effect. The model assumes liquid wax throughout, including at the cold start. It does not predict real lamp warm-up times or operating temperatures.

The renderer builds a 3D density and temperature texture from the particles, refracts rays through the glass into the liquid and lights the wax from below. The [room backdrop](../images/lava_lamp.jpg) is the only image asset. Include it when exporting a standalone page for a WebGPU browser.

```sh
mgfx compile javascript/lava_lamp.js --web --include images/lava_lamp.jpg -o Lava-Lamp.html
```
