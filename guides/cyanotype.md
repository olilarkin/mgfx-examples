# Cyanotype

Run [Cyanotype](../javascript/cyanotype.js) from the repository root. Four imaginary machines take turns on a sheet of Prussian blue paper. A wash passes across the drawing to reveal the next print. At the default nine seconds per plate, the whole sequence loops in 36 seconds.

```sh
mgfx run javascript/cyanotype.js --watch
```

![Libellula, a clockwork dragonfly printed in ivory on worn blue paper](../screenshots/cyanotype.jpg)

## Listening to a drawing

In a browser, press **0** to enable sound and hear the whole sheet in stereo. Press **1**, **2** or **3** to bring one drawing into focus. You can also scroll into a drawing and drag between the studies. As the camera moves, the other mechanisms fade out.

Click the right arrow to move from Libellula to Nereid. Press **2** and listen for a pulse as each blade passes the top of the propeller. Switch to **3** for the pair of ballast pumps. Watch the piston rings catch the light as the knock sounds at each reversal. Press **0** to return to the full sheet.

The drawing and the AudioWorklet follow the same audio clock. Both use the same shaft angles for mechanical contacts. The worklet calculates the exact sample of each strike between animation frames. Pause, then drag across the full sheet to hear individual contacts in either direction.

For speakers or headphones with extra latency, press **Tab** and adjust **visualDelay** in milliseconds while watching the propeller. Increase it if you hear the pulse after the blade reaches the top. Decrease it if you hear the pulse early. The default is zero, with the native MGFX audio queue already accounted for.

## The plates

| Plate | Invention | What to watch |
| --- | --- | --- |
| VII | Libellula | Two crank pins drive the dragonfly's wings. As a wing rises in the side elevation, it shortens in the plan. |
| VIII | Nereid | The diving vessel turns a three-bladed propeller, works two ballast pumps in opposition and opens its sampling claw. |
| IX | Zephyr | Seven pistons share a crank pin. The detail at lower right shows an eccentric cam lifting a spring-loaded follower. |
| X | Siderea | Four planets circle a brass sun at different speeds. The smaller studies show the lunar phases and a turning armillary sphere. |

## Controls

| Control | Action |
| --- | --- |
| Click the right arrow or oval plate number, or press **→**, **]** or **↓** | Advance to the next print. |
| Click the left arrow, or press **←**, **[** or **↑** | Return to the previous print. |
| **C** | Hold the current print while the mechanism runs, or resume cycling. |
| Click elsewhere or press **Space** | Pause or resume the mechanism and the cycle. |
| Drag left or right at full view | Turn the mechanism by hand. |
| **Shift + ←** or **Shift + →** | Pause and step the drive three degrees at a time. |
| **1**, **2**, **3** | Magnify the main mechanism or either detail drawing. |
| Scroll | Zoom around the pointer. Drag to pan while magnified. |
| **0** | Fit the whole sheet in the window. |
| **M** | Mute or restore sound without changing the volume setting. |
| **Tab** | Show or hide speed, grain, plate interval, volume and timing adjustment. Negative speed reverses the mechanism. |
| **R** | Return to Libellula and reset the motion, cycle, parameters and view. Mute is preserved. |

The side arrows stay in view when you zoom in. Changing plates returns to the full sheet and wraps around at either end of the collection. Zooming in, dragging or opening the parameter panel suspends the automatic plate change. Close the panel to use the mouse on the drawing.

The capital letters and moving parts are drawn with Canvas paths. Each sheet has its own pattern of fibres and scuffs. A SkSL shader adds uneven exposure, creases and dry brush edges. A subtle bloom softens the brightest lines on the GPU. The sketch uses no external assets or sound files.

Export a standalone page for a WebGPU browser or render the opening print with the following commands.

```sh
mgfx compile javascript/cyanotype.js --web -o Cyanotype.html
mgfx render javascript/cyanotype.js --width 1500 --height 1000 --time 0 -o plate.png
```
