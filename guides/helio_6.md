# Helio-6

[Helio-6](../javascript/helio_6.js) is a playable six-voice synth with a panel inspired by Roland instruments of the late 1970s and early 1980s.

![Helio-6 with a note held, the live scope and stereo output meters](helio_6.jpg)

Run it from the root of the repository:

```sh
mgfx run javascript/helio_6.js --watch
```

Press **I** and point at a control to inspect its native bounds, factory, tag, name and parameter value. Press **I** again to hide the inspector. In the source, start at `buildPanel()`. It uses all nine `mgfx.root` factories for vector and SVG knobs, sliders, switches, buttons, a scope, a spectrum, LED meters and a history display. Canvas 2D draws the panel, keycaps, keyboard and X-Y pad.

- **Play** with the mouse or `A W S E D F T G Y H U J K O L P ;`. Shift octaves with **Z/X**. **Esc** releases held notes.
- **Edit** by dragging knobs vertically or moving the faders. Hold **Shift** for fine knob adjustments. Drag the X-Y pad to move cutoff and resonance together.
- **Recall** a patch with **1–8** or click the patch number to browse by name. Click the name to edit it and press **Enter**. **Write** followed by a slot stores the sound for this session. **Init** loads a starting sound.
- **Sequence** a held chord with **Arp**. Drag the bars to set velocity and click the numbered steps to toggle their gates. **Hold** latches the notes.

The scope previews the oscillator mix at rest. In the window, playing a note starts the audio engine and feeds the monitor and meters. `mgfx render` runs the GUI silently.
