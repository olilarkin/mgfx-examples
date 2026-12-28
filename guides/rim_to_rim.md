# Rim to Rim

An original percussion duet inspired by the exchanges between BC Manjunath and Prathap Ramachandra in [PolyMrithm](https://youtu.be/zqFnKn4y8Uw). The [sketch](../javascript/rim_to_rim.js) synthesizes the drums, voices, claps and sticks. Headphones make it easier to follow each player.

```sh
mgfx run javascript/rim_to_rim.js --width 1280 --height 800
```

The piece starts as soon as the stereo buffer is ready and loops every 98.4 seconds. In the web gallery, click to enable sound.

The optional [local performance version](../performances/polymrithm/README.md) takes a copy of the film you supply. It synchronizes the drum animations to the recording and adds a crossfader between the soundtrack and a resynthesized performance.

## Follow the rhythm

The two gold markers make one turn per bar in opposite directions. Pins mark the strokes ahead. Each pin lights up as the marker passes it. A star between the drums marks a shared attack.

| Key | Start | Listen for |
| --- | ---: | --- |
| 1 | 0:00.0 | A low call on the left and a higher reply on the right |
| 2 | 0:14.4 | Three against four, doubling in density twice |
| 3 | 0:33.6 | Synthetic syllables passed between the players over claps |
| 4 | 0:48.0 | Sticks on wood, then the pitched drums rejoining |
| 5 | 1:02.4 | Seven against five, with the players swapping parts |
| 6 | 1:21.6 | A 20-step phrase played three times, ending together at 1:36 |

**Space** pauses and resumes, **R** restarts, **M** mutes and **P** shows the controls. If you see strikes before you hear them, raise `visualDelay` in milliseconds. Lower it if you hear the strikes first.

## Edit the score

Each `duet` call gives the start bar and two patterns. Each pattern fills the same time span, so `duet(6, "Bkt", "DnkN")` puts three strokes on the left against four on the right. Capitals accent a stroke, dots leave space, and spaces separate groups for reading. The key to the sounds is above `phrase` in the script.

Both the stereo buffer and the animation use onset positions in samples at 48 kHz. The live picture follows the audio clock. During a silent render it follows the virtual frame clock.

## Export a movie with sound

Run these commands from the repository root with Node.js and FFmpeg installed. The second command mixes the same score and adds it to the silent render.

```sh
mgfx render javascript/rim_to_rim.js --width 1280 --height 800 --fps 60 --duration 98.4 -o picture.mp4
node javascript/rim_to_rim.js --pcm | ffmpeg -i picture.mp4 -f f32le -ar 48000 -ac 2 -i pipe:0 \
  -c:v copy -af volume=0.90 -c:a aac -b:a 256k -movflags +faststart rim_to_rim.mp4
```
