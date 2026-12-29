# Flyby

Put on stereo headphones. Follow the blue light by ear as it moves past you. The first few seconds belong to Glass alone. Wood joins in gold, then Silk in pink.

Run with MGFX 0.0.6 or newer and WebGPU. In the browser, click inside the scene to enable sound.

```sh
mgfx run javascript/flyby.js --width 1200 --height 800
```

![Three trails of blue, gold and pink light orbit a pair of headphones against a star field](../screenshots/flyby.jpg)

## Try it by ear

Press **3** to isolate Silk. When it reaches one side, press **Space** to hold it there. Drag sideways to turn the headphones through half a turn. Listen for the flutter crossing from one ear to the other. Drag up or down to change the tilt.

Press **B** to hear the same signal in mono. Turn again. The sound should now stay in the middle. Press **B** again to restore binaural sound, then **P** to compare profiles without moving the source.

## Controls

Move the pointer to show the controls. Each coloured dot marks one sound. Click its name to listen to it alone, then click again to bring the others back.

| Control | Action |
| --- | --- |
| Drag or use the arrow keys | Turn and tilt the listener. The letters **L** and **R** identify the ears as you turn. |
| **1**, **2**, **3** | Solo Glass, Wood or Silk. Press the same key again to hear all three. |
| **Space** | Hold or release the flight paths. The sounds continue. |
| **B** | Switch between binaural and mono playback. |
| **P** | Cycle through Ambient, Direct, SADIE and Reverberant. Selecting a profile restores binaural playback. |
| **M** | Mute or unmute. |
| **Tab** | Pin the controls or let them fade. |
| **R** | Restore the opening view and Ambient profile with all three sources moving and audible. |

## How it works

[The sketch](../javascript/flyby.js) synthesises three mono loops from damped resonances and filtered noise. A glass rim rings at two nearby frequencies, a low wooden knock has a short, bright attack, and a cluster of tiny impacts makes the rustling sound. The loops have different lengths and share an audio clock. Each light pulses on its own attacks.

Each loop feeds a `ResonanceAudio` source. The renderer uses third-order ambisonics to produce the headphone signal. Direct and SADIE use anechoic head-related transfer functions. Ambient and Reverberant include room reflections. Flyby loads each profile on first use and crossfades the running loops into the new renderer.

The first point on each trail gives `setPosition` its coordinates in metres. The remaining points trace the same flight path back in time. WebGPU draws fine threads and particles along those curves, hiding them where the headphones block the view. The rotation of the 3D model also sets the listener’s forward and up vectors through `setListenerOrientation`.

To make a self-contained web page, run the following command from the repository root.

```sh
mgfx compile javascript/flyby.js --web -o flyby.html
```
