# Jelly

[Jelly](../javascript/jelly.js) is a 25-voice synth with a stretchable WebGPU panel and a stereo Web Audio engine. Press **Space** to turn on Hold, play a chord, then drag the pink case sideways to bend the pitch or vertically to change the brightness. Let go to hear the chord spring back into tune.

![Jelly panel](jelly.jpg)

Run it from the root of the repository:

```sh
mgfx run javascript/jelly.js --watch
```

- Play with the mouse or `A W S E D F T G Y H U J K O L P ; '`. **Z/X** shift octaves and **Esc** silences notes and echoes.
- Use **Left/Right** to browse eight patches. Drag or scroll a knob to adjust it, hold **Shift** for fine control, or double-click to restore the patch value.
