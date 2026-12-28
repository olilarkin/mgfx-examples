# One Ping Only

Run [One Ping Only](../javascript/one_ping_only.js) from the repository root.

```sh
mgfx run javascript/one_ping_only.js --watch
```

![Two returns on the green radar scope](../screenshots/one_ping_only.jpg)

Follow the sweep clockwise from north. At the default 16 RPM, each turn takes 3.75 seconds. Two moving contacts are in range at startup. Each ring marks a quarter of a nautical mile (NM) on the initial 1.5 NM scale.

Click just ahead of the beam to place a stationary reflector. Watch it light up when the beam reaches it. Drag on the glass to measure bearing and distance without adding a reflector.

Each contact flashes and sounds as the beam reaches it. Nearby dots ping slightly higher than distant ones. Each echo rings out over the next ping, even when two dots sit on the same bearing. Fading marks from earlier turns stay silent. Press **S** for short electronic bleeps instead.

## Shape the ping

Press **Tab** in the native player. The next sonar hit uses the new settings. Try **pingPitch** at −3 and **pingGlide** at −2 for a deeper, falling tone. Set **ambience** to zero to hear the ping alone.

| Parameter | What changes |
| --- | --- |
| **pingLevel** | Loudness of the ping relative to the hull ambience. |
| **pingPitch** | Playback pitch in semitones from −12 to +12. Higher pitches also play the recording faster. |
| **pingSpread** | Pitch difference in semitones from centre to rim. The default is 2, one semitone above the base pitch at the centre and one below at the rim. Set it to zero for a uniform pitch. |
| **pingGlide** | Extra pitch change over the first 0.85 seconds, from −5 to +5 semitones. Zero keeps the recorded pitch contour. |
| **pingEcho** | Level of the stereo tail after the initial strike. Zero leaves a short pulse. |
| **pingDecay** | Fade-out time in seconds, from 0.25 to 5.8. The sound ends earlier if the recording runs out. |

## Controls

| Control | Action |
| --- | --- |
| Left knob or ↑ / ↓ | Adjust receiver gain. High gain also brings up clutter. |
| Right knob or **1–4** | Select 1.5, 3, 6 or 12 NM. The next sweep paints the new picture. |
| **Z** | Move in for a close look or return to the full panel. |
| **Space** | Hold or resume the simulation. |
| **S** | Switch between submarine sonar and radar bleeps. |
| **M** | Mute or unmute all sound. |
| **C** | Clear added reflectors. Existing marks fade naturally. |
| **Tab** | Show the ping controls, receiver gain, antenna speed, phosphor persistence, master volume and ambience. |
| **R** | Restore the initial traffic, settings and view. |

Drag either knob up or down, scroll over it or click a scale marking. Try increasing persistence and watching several passes. The dimmer spots behind a moving contact show where it was on previous sweeps.

## How it works

The [plan position indicator](https://publications.gc.ca/collections/collection_2014/mpo-dfo/Fs23-392-2000-eng.pdf#page=221) shows bearing as angle and range as distance from the centre. The sketch steps the antenna at 1,200 pulses per second, independently of the frame rate. At each crossing it quantises round-trip travel time to an 80 ns pulse width and uses that delay to place the echo. Received power falls with the fourth power of distance, with near-range suppression and logarithmic compression for the display.

Two SkSL shaders add light to the blank glass. One computes the age of each point behind the rotating beam. The other draws the returns at their sampled positions, with a brief white flash and a slower green decay. The housing was generated with ImageGen. Sound generated the pings and hull ambience. The edited sonar sample falls gently in pitch and trails off in a 5.8-second stereo echo. The ambience loops with a crossfade. Traffic, clutter and receiver response are illustrative.

To package the example with its artwork and sounds, run

```sh
mgfx compile javascript/one_ping_only.js --include images/one_ping_only.jpg --include sounds/one_ping_only_sonar.wav --include sounds/one_ping_only_hull.wav --include sounds/one_ping_only_low.wav --include sounds/one_ping_only_high.wav -o one_ping_only
```
