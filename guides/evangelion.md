# Evangelion

Run [Evangelion](../javascript/evangelion.js) from the repository root.

```sh
mgfx run javascript/evangelion.js --watch
```

The sketch cycles through nine monitors, five seconds each. Press **1–9** to loop a single monitor or **0** to restart the full sequence. Click or use **←** and **→** to step between monitors. **Space** pauses sound and picture, including the grain. Drag horizontally to scrub in silence. **R** restarts the selected loop.

Press **M** to mute or unmute. **Tab** opens the monitor, speed, analog and volume controls. Speed changes pitch like a tape machine. In the web gallery, click or press a key to enable audio.

![Nine MGFX monitors in number-key order](evangelion.jpg)

## Shot guide

The times refer to the supplied compilation *Interfaces of Neon Genesis Evangelion (upscaled)*. The sketch preserves the 4:3 framing, including cropped legends at the edges of close-ups. It combines related shots and changes their timing to fit the loop.

| Key | Monitor | Reference |
| --- | --- | --- |
| **1** | MAGI votes on code 132, then the display cuts to a close-up of code 239. | 1:43, 1:59 |
| **2** | The EVA-01 synchronization traces converge from separate colored bundles to a single white mesh. | 0:02, 2:09 |
| **3** | Neural activity scrolls past a red reference line. The second exposure highlights two channels in green. | 0:55, 2:26 |
| **4** | The relay sequence stalls at D24 before the border line opens. | 0:30, 0:49 |
| **5** | The Fifth Angel’s A.T. Field gauge warms from blue to gold as the two scales turn. | 0:50 |
| **6** | A red front rises through the 271 cells of the J.A. fuel bundle. | 1:09, 1:16 |
| **7** | Blue connections pulse between the MAGI stations around Tokyo-3. | 2:38 |
| **8** | The No. 666 defense screen counts down as the rings of digits turn. | 2:43 |
| **9** | The energy histogram cuts to a genetic comparison and the blood-type identification. | 2:45–2:49 |

Set **analog** to zero to inspect the linework. The Japanese headings and stamps are vector paths. The Latin type uses system fonts and can vary by platform. The changing readings and waveforms are procedural.

## Sound

The MAGI relays click when a vote changes. The two scanner sweeps converge on a lock tone, D24 chatters until the interlock releases, and each group of reactor cells pans the discharge toward the side that changed. The final screen gives each flash of **BLUE** its own tone.

[The sample bank](../sounds/evangelion.wav) holds a machine-room loop and 18 short effects. Sound generated the room tone, switches, motors and terminal noises. The sketch pairs those edited samples with synthesized sweeps, pulses and alarms. All cues run from the display clock. The compilation’s music is omitted.

To package the sketch with sound, run

```sh
mgfx compile javascript/evangelion.js --include sounds/evangelion.wav -o evangelion
```

## Record one cycle

MGFX records the picture only. With FFmpeg and Node.js installed, capture the 45-second loop with live sound muted, then run the [export helper](../performances/evangelion/compose.cjs). It runs the same audio mixer offline at the default volume and adds the stereo track without re-encoding the picture. Use a new output filename for each export.

```sh
mgfx run javascript/evangelion.js --headless --no-hidpi --width 1440 --height 1080 \
  --params performances/evangelion/capture.json \
  --frames 1080 --fps 24 --bitrate 14000 --video picture.mp4
node performances/evangelion/compose.cjs picture.mp4 evangelion.mp4
```
