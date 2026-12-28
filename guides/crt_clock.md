# CRT Clock

Run [CRT Clock](../javascript/crt_clock.js) from the repository root to see the local time and date. Click the red switch to watch the picture collapse to a line and then a dot. Switch it back on and the clock catches up as the tube warms.

```sh
mgfx run javascript/crt_clock.js
```

![Green seven-segment clock on a curved CRT showing 10:26:45 on December 27, 1976](../screenshots/crt_clock.jpg)

| Control | Action |
| --- | --- |
| Red switch or **Space** | Turn the display off or on. |
| Click the glass or press **C** | Cycle through green, amber and blue phosphors. |
| **H** | Toggle 24-hour and 12-hour time. |
| **V** | Start at 10:26:45 on December 27, 1976, or return to local time. |
| **Tab** | Open or close the controls for brightness, bloom, scanlines and clock settings. Close the panel to click the glass or switch again. |

The cabinet and reflections come from a blank screen image made with ImageGen from a reference photo. Two SkSL shaders draw the glowing segments and scanlines. Each segment fades independently. The date uses a small vector alphabet that follows the same curvature as the digits.

Offline renders use the 1976 starting time for repeatable captures. The standalone web page uses the live clock and requires WebGPU.

```sh
mgfx render javascript/crt_clock.js --width 960 --height 640 --time 0 -o clock.png
mgfx compile javascript/crt_clock.js --web --include images/crt_clock.jpg -o clock.html
```
