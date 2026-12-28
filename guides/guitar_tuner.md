# Guitar tuner

[The tuner](../javascript/guitar_tuner.js) listens to the default microphone and works out which string you are playing. The LED stripes drift right when the string is sharp, left when it is flat, and stop when it is in tune.

![The guitar tuner reading a flat D string](../screenshots/guitar_tuner.jpg)

Run it from the root of the repository:

```sh
mgfx run javascript/guitar_tuner.js
```

Each of the five bands shows the phase of one harmonic of the string against a reference at the target pitch, like a mechanical strobe tuner. The fundamental is at the bottom. A slow drift is visible long before the number changes. The scale below the bands shows the error from −50 to +50 cents. Within 3 cents counts as in tune, and each string that has been held there turns green.

The VU bar reads the average input level and takes about 300 ms to settle. One segment holds the recent maximum. The PEAK lamp lights when the input is close to clipping.

| Control | Action |
| --- | --- |
| **1–6**, or click a string | Hold one string. Repeat to release it |
| **A** | Pick the string automatically |
| **T** | Next tuning: Standard, Drop D, Half step down, DADGAD, Open G, Open D |
| **Up**, **Down** | Reference pitch, A = 415 to 466 Hz |
| **I** | Next audio input |
| **−**, **=** | VU meter gain |
| **D** | A silent demonstration that needs no microphone |

Automatic detection chooses the nearest string in the current tuning. If a string is more than about two semitones out, hold it first.
