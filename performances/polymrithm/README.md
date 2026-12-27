# PolyMrithm • recorded performance

This optional version of [Rim to Rim](../../guides/rim_to_rim.md) shows BC Manjunath and Prathap Ramachandra's [PolyMrithm](https://youtu.be/zqFnKn4y8Uw) above the animated drums. The gallery sketch runs independently with its own score and synthesized sounds.

## Prepare a local recording

Use a local copy of the full film with its original opening title, H.264 video and stereo sound. The analysis is tuned to this edit and keeps the first 197.5 seconds. The repository contains no recording or extracted performance data.

Install MGFX with Web Audio and video playback, Node.js, FFmpeg, and Python 3 with NumPy, SciPy and SoundFile. From the repository root, run the following commands once to generate the local files and start playback.

```sh
python3 performances/polymrithm/prepare.py /path/to/PolyMrithm.mkv
mgfx run performances/polymrithm/play.js --width 1280 --height 800
```

The single-file setup uses four synthetic vowels. For the more articulate vocoder, supply a vocal stem isolated from the same recording. Keep the lead-in and all rests intact. The following commands rebuild the local files and start at the first vocal cue with the synth soloed.

```sh
python3 performances/polymrithm/prepare.py /path/to/PolyMrithm.mkv --vocals /path/to/vocals.wav
mgfx run performances/polymrithm/audition.js --width 1280 --height 800
```

## Mix the performance

Drag the gold fader at the bottom. **Synth** plays the sketch's instruments on the measured rhythm of the performance. **Video** plays the original recording and is the default. Click either label to isolate that track. The center is an equal-power blend with a loudness adjustment for the two tracks.

**Left** and **Right** move the fader by 5% per step. **F** hides or shows it. **V** toggles the picture independently of the mix. **Space** pauses, **R** restarts and **M** mutes both tracks. **1–6** jump to sections at 0, 33.22, 74.37, 87.48, 115.66 and 161.90 seconds. **P** opens the controls for crossfade, volume and picture delay.

Each light lands on its pendant at the next strike on that side. With the vocoder, the contours on the drumheads follow the isolated voice, including the phrases over the sticks starting at 125.7 seconds.

Both stereo WAVs start at the same sample in one audio context. The picture-only copy of the original 25 fps H.264 footage follows that clock. Pausing, jumping to a section and looping affect both tracks together. On MGFX builds without VideoPlayer support, the fader still controls the two audio tracks.

The 48 kHz WAV retains the original lead-in and ends at 197.5 seconds during the silent credits. Gain is 0.88 to leave headroom for the peaks in the decoded Opus stream.

The local score contains a sample index, drum number, articulation and strength for every strike. The timings come from spectral changes at three window lengths, with the attack edge refined every two milliseconds. Low and high attacks usually land on different drumheads. The mix has very little stereo separation, so the colors represent timbres and do not identify the individual musicians. Voice contours follow twelve frequency bands measured every 10 ms.

## Rebuild the synth track

The synth WAV is pre-rendered to keep startup quick. When you supply a vocal stem, the vocoder measures the isolated syllables every 2.5 ms. It shapes a pulse train for voiced sounds and filtered noise for consonants. The synthetic side contains no direct vocal playback. The performers overlap in the ending, where one carrier follows the combined voice.

`prepare.py --vocals` saves the analysis input as a 24 kHz mono file called `voice-analysis.flac`. The example was tested with a stem from Agentic AMT's `mel_band_roformer_kim` separator. To regenerate the synth track and voice.js after editing the vocoder, run this from the repository root.

```sh
python3 performances/polymrithm/render_voice.py
```

## Render the performance with video

The GPU can render faster or slower than real time. Capture the stage first, then place each source frame by its timestamp. Keep the 1440 × 900 resolution for this layout. This export uses the original soundtrack from PolyMrithm.wav and omits the interactive controls.

```sh
mgfx run performances/polymrithm/capture-film.js --headless --no-hidpi --no-vsync \
  --width 1440 --height 900 --frames 11850 --fps 60 --bitrate 20000 --video stage.mp4
sh performances/polymrithm/compose-film.sh stage.mp4 performance-film.mp4
```

## Render the drums alone

```sh
mgfx render performances/polymrithm/capture.js --duration 197.5 --fps 60 --width 1280 --height 800 -o picture.mp4
ffmpeg -i picture.mp4 -i performances/polymrithm/PolyMrithm.wav -c:v copy -c:a aac -b:a 256k -movflags +faststart performance.mp4
```

Git ignores the generated media, score.js and voice.js. Keep these local files with the recording.
