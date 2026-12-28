# Hourglass

Pour sand, rice or tiny glass beads through an hourglass. Each particle plays a sound when it lands. Press **T** to hear individual grains strike, scrape and settle at normal speed.

```sh
mgfx run javascript/hourglass.js --width 1200 --height 800
```

![Golden sand falling through a glass timer with brass rims](../screenshots/hourglass.jpg)

In a WebGPU browser, click the sketch to enable audio. Choose a filling with **1**, **2** or **3**, or press **Tab** and use the **Material** menu. Changing the filling starts a fresh pour and keeps your slider settings. The glass turns itself over after the last grain lands.

| Key | Filling | Motion and sound |
| --- | --- | --- |
| **1** | 6,144 sand grains | Fine golden grains form a pile with a soft, sliding rustle. |
| **2** | 2,304 rice kernels | Elongated ivory kernels tumble through the neck. Listen for a dry knock as one end hits and the other follows. |
| **3** | 3,584 glass beads | Round blue beads roll easily, bounce higher and ring with a bright clink. |

Press **Tab** and drag **Opening** during a pour. At normal speed, try **15** for roughly one grain per second or **30** for a loose patter. **100** restores the original flow. **0** closes the neck and lets any grains already in flight land. The setting carries over when you flip the glass or change materials.

| Control | Action |
| --- | --- |
| **T** | Switch between a trickle (15) and the full opening (100). |
| Hold the mouse button | Slow the pour while the controls are hidden. The grains keep their pitch. |
| Scroll | Zoom in or out. |
| **F** | Turn the glass, even during a pour. |
| **A** | Toggle automatic turns. |
| **Space** | Pause or resume. Let the last impacts ring out. |
| **R** | Refill the upper bulb with the selected material and start again. |
| **M** | Mute or restore sound. |
| **Tab** | Show or hide the grain count, playback controls and sliders. |

Turn **Glass** down to hear the filling alone, then raise it to bring out the resonances of the vessel. **Grit** controls the scrape as a grain slides across its neighbours. **Pitch** shifts the resonances in semitones and **Decay** stretches the time each grain takes to settle. **Reverb** controls the level and length of the room reflections. Set it to zero for a dry sound.

## How it works

WebGPU simulates a two-dimensional cross-section at 480 steps per simulated second. Sand and beads are discs. Rice kernels have rounded ends and rotate when a contact pushes them off-centre. The fillings differ in size, friction, damping and bounce. Turning the glass moves the same particles back through the neck.

**Opening** changes the width of the glass at the waist. The narrowest working gap leaves room for one grain of the selected material. A gate in the simulation varies the wait between crossings according to the opening and the grain. This keeps the trickle irregular while gravity and sound playback continue at their usual speed.

Each grain remembers the last bulb it landed in. Touching the opposite end plate or a grain already resting on that side produces one flash and one impact record. The GPU measures how fast the grain was moving along the contact surface. Bounces and contacts within the falling stream don't trigger extra voices.

An AudioWorklet uses the simulation timestamps to space impacts across audio samples, even when several arrive in one video frame. Impacts vary in attack, pitch, strength and decay. Some grains settle at once, others rock or skip. The sliding noise follows the speed along the surface, and the growing pile damps the ring of the glass.
