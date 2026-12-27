"""Build the optional PolyMrithm demo from local, time-aligned source files."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from scipy import fft, ndimage as nd, signal
import soundfile as sf

import render_voice

HERE = Path(__file__).resolve().parent
RATE, HOP = 48000, 96  # Analyze every 2 ms, without quantizing hits to a tempo.
DURATION = 197.5
CUES = [0, 33.22, 74.37, 87.48, 115.66, 161.90]
BINS = [0, 160, 330, 610, 1400, 2900, 6800, 15000]


def features(x, n, step):
    """Measure positive spectral changes against a locally broadened spectrum."""
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, n // 2), n)[::HOP]
    win = np.hanning(n).astype("f") * 4 / n
    freq = fft.rfftfreq(n, 1 / RATE)[:int(n * 0.38)]
    bands = [(freq >= a) & (freq < b) for a, b in zip(BINS, BINS[1:])]
    pieces = []
    # Keep only summary features and carry the previous frames over block edges.
    for start in range(0, len(frames), 1024):
        batch = frames[max(0, start - step):start + 1024]
        spec = abs(fft.rfft(batch * win))[:, :len(freq)]
        if start == 0:
            spec = np.pad(spec, ((step, 0), (0, 0)), mode="edge")
        prev = nd.maximum_filter1d(spec[:-step], size=3, axis=1)
        spec = spec[step:]
        rise = np.maximum(0, spec - prev)
        changes = np.stack([np.linalg.norm(rise[:, band], axis=1) for band in bands], axis=1)
        log_rise = np.maximum(0, np.log1p(spec / 0.003) - np.log1p(prev / 0.003))
        weights = [0.25, 0.55, 1, 1.9, 4, 9, 11]
        flux = np.sqrt((changes ** 2 * weights).sum(axis=1)) + 2 * log_rise.sum(axis=1) / n
        result = {"flux": flux}
        if n == 1152:
            result["changes"] = changes
            result["air"] = np.stack([np.linalg.norm(spec[:, b], axis=1) for b in bands[-2:]], axis=1)
        if n == 2400:
            result["pitch"] = freq[spec.argmax(axis=1)]
            edges = [4, 7, 10, 14, 18, 24, 32, 44, 60, 80, 110]
            result["tones"] = np.stack([spec[:, a:b].max(axis=1)
                                        for a, b in zip(edges, edges[1:])], axis=1)
        pieces.append(result)
    return {key: np.concatenate([p[key] for p in pieces]) for key in pieces[0]}


def classify(section, time, peak, hz, changes):
    """Map attack color to a drum, articulation and possible shared stroke."""
    low, mid, high, _, edge, bright, air = changes
    bass = "b" if low > 0.28 else "d"
    if section == 0:
        right = time >= 7.29 and (hz >= 460 or hz == 220 or (high < 0.21 and low < 0.14))
        key = ("n" if hz < 550 else "k") if right else "d"
        both = time > 11.5 and low > 0.21 and mid > 0.36 and high > 0.3 and air > 0.098
    elif section == 1:
        right = low < 0.14 or (low < 0.27 and hz >= 150)
        key = ("k" if bright > 0.09 else "d") if right else ("b" if low > 0.3 else "t")
        both = low > 0.33 and edge > 0.085 and air > 0.035
    elif section == 2:
        if peak < 0.27 and air < 0.004:
            return []
        right = air > 0.005 and peak < 0.4 and low < 0.06
        key = ("k" if peak < 0.4 else "n") if right else ("b" if low > 0.24 else "t")
        both = low > 0.28 and air > 0.076
    elif section == 3:
        right = hz >= 160 and low < 0.26 and not (480 <= hz <= 520 and peak > 0.64)
        key = "v" if right else ("b" if low > 0.28 else "t")
        both = low > 0.2 and edge > 0.108 and bright > 0.044
    elif section == 4:
        right = ((mid < 0.047 and low < 0.04) or (bright > 0.06 and low < 0.08)
                 or (time > 125 and hz > 188 and low < 0.13))
        key = "x" if right else ("b" if low > 0.26 else "d")
        both = mid > 0.139 and (bright > 0.088 and air > 0.062 or time > 125 and edge > 0.11 and bright > 0.066)
    else:
        right = (hz > 250 and not 375 <= hz <= 420) or (edge > 0.14 and mid < 0.16)
        key = "v" if peak < 0.47 or hz > 570 else "d"
        both = mid > 0.128 and edge > 0.095 and bright > 0.047
    if both:
        reply = "x" if section == 4 else ("v" if section in (3, 5) else "n")
        return [(0, "b" if low > 0.21 else "d", 0.92), (1, reply, 0.89)]
    return [(int(right), key, 1)]


def score(x):
    fast = features(x, 384, 3)["flux"]
    med = features(x, 1152, 5)
    slow = features(x, 2400, 9)
    curve = nd.gaussian_filter1d(0.32 * fast + 0.53 * med["flux"] + 0.15 * slow["flux"], 1.1)
    peaks, info = signal.find_peaks(curve, distance=20, prominence=0.016)
    # Different noise floors in the hand, shaker, stick and spoken passages.
    boundaries = [33.21, 76.07, 87.47, 95.58, 106.39, 108.17, 110.07, 111.83, 113.71, 161.91, 169.11, 193.41]
    floors = [0.16, 0.108, 0.044, 0.154, 0.102, 0.225, 0.117, 0.186, 0.112, 0.179, 0.068, 0.098, 0.13]
    events = []
    for p, strength in zip(peaks, info["prominences"]):
        time = p * HOP / RATE
        if not 2.409 <= time <= 196.25 or strength < floors[np.searchsorted(boundaries, time, "right")]:
            continue
        # Step back from the spectral peak to the leading edge of the attack.
        f = fast[p - 9:p + 4]
        base = max(0.02, min(np.percentile(f, 15), f[:3].mean()))
        edge = np.flatnonzero(f > base + (f.max() - base) * 0.29)
        sample = int(p - 9 + min(8, edge[0] if len(edge) else 7)) * HOP
        part = np.searchsorted(CUES, time, "right") - 1
        changes = med["changes"][p - 4:p + 6].max(axis=0)
        gain = np.clip(0.26 + 0.82 * np.sqrt(strength / 1.05), 0.32, 1.10)
        for side, key, scale in classify(part, time, strength, slow["pitch"][p + 13], changes):
            events.append([sample, side, key, round(float(gain * scale), 3)])
    if len({e[1] for e in events}) != 2:
        raise ValueError("Expected attacks on both drums. Check the input performance.")
    # The simple vowel synth uses these bands when no separate vocal is available.
    bands = np.column_stack((slow["tones"], med["air"]))
    bands = nd.gaussian_filter1d(bands, 4, axis=0)[:len(x) // HOP:10]
    bands = bands / np.maximum(np.percentile(bands, 99.8, axis=0), 1e-8)
    values = np.rint(15 * np.sqrt(np.clip(bands, 0, 1)))
    return dict(title="PolyMrithm", video="picture.mp4", audio="PolyMrithm.wav",
                synth="PolyMrithm-synth.wav", length=len(x), cues=[round(t * RATE) for t in CUES],
                events=events, bands="".join(format(int(v), "x") for v in values.ravel()))


def prepare(movie, vocals, folder):
    ffmpeg = ["ffmpeg", "-v", "error", "-nostdin"]
    source = [*ffmpeg, "-i", movie, "-t", str(DURATION)]
    pcm = subprocess.check_output([*source, "-map", "0:a:0", "-ar", str(RATE), "-ac", "2", "-f", "f32le", "-"])
    stereo = np.frombuffer(pcm, dtype="<f4").reshape(-1, 2)
    if len(stereo) != round(DURATION * RATE):
        raise ValueError("Use the full performance including its opening title.")
    data = score(stereo.mean(axis=1))
    text = json.dumps(data, separators=(",", ":"))
    (folder / "score.js").write_text("globalThis.rimToRimTake = " + text + ";\n")
    subprocess.run([*source, "-map", "0:v:0", "-an", "-c:v", "copy", "-movflags", "+faststart",
                    folder / "picture.mp4"], check=True)
    wav = [*ffmpeg, "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-c:a", "pcm_s24le"]
    subprocess.run([*wav, "-af", "volume=0.88", folder / data["audio"]], input=pcm, check=True)
    if vocals:
        stem, rate = sf.read(vocals, frames=round(sf.info(vocals).samplerate * DURATION),
                             dtype="float32", always_2d=True)
        guide = signal.resample_poly(stem.mean(axis=1), render_voice.SR, rate)
        sf.write(folder / "voice-analysis.flac", guide, render_voice.SR, subtype="PCM_24")
        render_voice.render(folder)
    else:
        mix = subprocess.check_output(["node", "-r", folder / "score.js", render_voice.SKETCH, "--pcm"])
        subprocess.run([*wav, folder / data["synth"]], input=mix, check=True)
        (folder / "voice.js").write_text("// Using the sketch's built-in vowel synth.\n")
    print(f"Prepared {len(data['events'])} strikes over {DURATION} seconds.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("movie", type=Path, help="Full local PolyMrithm film with H.264 video")
    parser.add_argument("--vocals", type=Path, help="Optional isolated vocal WAV with the same start time")
    args = parser.parse_args()
    # Publish the generated files only after all decoding and synthesis succeed.
    inputs = {p.resolve(strict=True) for p in (args.movie, args.vocals) if p}
    with tempfile.TemporaryDirectory(dir=HERE, prefix=".prepare-") as tmp:
        prepare(args.movie.resolve(), args.vocals, Path(tmp))
        if any((HERE / p.name).resolve() in inputs for p in Path(tmp).iterdir()):
            parser.error("Keep the source files separate from the generated assets.")
        for path in Path(tmp).iterdir():
            path.replace(HERE / path.name)
