"""Rebuild the PolyMrithm synth and graphic envelopes from the local vocal analysis.

The 24 kHz modulator is centered on the original timeline. Only its energy,
periodicity and spectral envelopes reach the oscillators and noise generators.
"""
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy import fft, ndimage as nd, signal
import soundfile as sf

HERE = Path(__file__).resolve().parent
SKETCH = HERE.parents[1] / "javascript" / "rim_to_rim.js"
SR = 24000
HOP = 60  # 2.5 ms, exactly 120 samples at the playback rate
RANGES = [(87, 116), (125, 197)]


def windows(x, n, hop=HOP):
    padded = np.pad(x, n // 2)
    return np.lib.stride_tricks.sliding_window_view(padded, n)[::hop]


def rms(x, n):
    return np.sqrt(np.maximum(0, nd.uniform_filter1d(x * x, n)))


def excitation(x, rng):
    """Estimate periodicity every 2.5 ms and excite a synthetic glottal pulse."""
    # A 40 ms correlation window at half rate. Correct for the window's own
    # autocorrelation so that longer periods are not systematically penalized.
    w = signal.windows.hann(480, sym=False).astype("f")
    low = signal.resample_poly(x, 1, 2)
    band = signal.butter(3, [85, 2300], "bandpass", fs=SR // 2, output="sos")
    low = signal.sosfiltfilt(band, low).astype("f")
    block = windows(low, len(w), HOP // 2) * w
    ac = fft.irfft(abs(fft.rfft(block, n=960)) ** 2, n=960)[:, :168]
    wc = fft.irfft(abs(fft.rfft(w, n=960)) ** 2)[:168]
    ac *= (wc[0] / wc) ** 0.78 / (ac[:, 0, None] + 1e-6)
    lag = np.arange(ac.shape[1])
    peaks = (ac == nd.maximum_filter1d(ac, 11, axis=1)) & (lag >= 39) & (lag < 165)
    best = np.argmax(np.where(peaks, ac - 0.00095 * lag, -1), axis=1)
    strength = ac[np.arange(len(ac)), best]
    strength[best == 0] = 0
    voiced = np.clip((nd.gaussian_filter1d(strength, 1.6) - 0.20) / 0.56, 0, 1)

    # Compress the pitch range a little to make the synthesized part distinct.
    hz = (SR / 2) / np.maximum(39, best)
    hz = nd.median_filter(np.where(voiced > 0.3, hz, 152), size=5)
    hz = 150 * (nd.gaussian_filter1d(hz, 2.25) / 154) ** 0.62
    samples = np.arange(len(x))
    centers = np.arange(len(hz)) * HOP
    phase = np.cumsum(np.interp(samples, centers, hz)) * (2 * np.pi / SR)

    # Disperse the harmonics in phase to soften the glottal clicks.
    q = np.linspace(0, 2 * np.pi, 4097)
    h = np.arange(1, 47)
    table = np.sin(h * q[:, None] + 0.16 * h * h).sum(axis=1)
    buzz = np.interp(phase % (2 * np.pi), q, table) / table.std()
    air = rng.standard_normal(len(x))
    v = 0.95 * np.interp(samples, centers, voiced)
    exc = buzz * np.sqrt(v) + air * np.sqrt(1 - v)
    return exc.astype("f"), air.astype("f")


def imprint(x, carrier, n, blur):
    """Transfer smoothed spectral power onto the new carrier, discarding source phase."""
    w = signal.windows.hann(n, sym=False).astype("f")
    out = np.zeros(len(x) + n, dtype="f")
    mod, exc = windows(x, n), windows(carrier, n)
    for start in range(0, len(mod), 1024):
        sl = slice(start, start + 1024)
        y = fft.rfft(exc[sl] * w)
        target = nd.gaussian_filter1d(abs(fft.rfft(mod[sl] * w)) ** 2, blur, axis=1)
        source = nd.gaussian_filter1d(abs(y) ** 2, blur, axis=1)
        frames = fft.irfft(y * np.sqrt(target / (source + 1e-5))) * w
        for i, row in enumerate(frames):
            j = (start + i) * HOP
            out[j:j + n] += row
    # Compensate the two Hann windows and undo the half-window padding.
    return out[n // 2:n // 2 + len(x)] * (HOP / (0.375 * n))


def synth(x, rng):
    exc, air = excitation(x, rng)
    body = imprint(x, exc, 720, 2.8)   # 30 ms for voiced resonances
    edges = imprint(x, air, 240, 1.45)  # 10 ms for consonants
    crossover = signal.butter(3, 3250, fs=SR, output="sos")
    y = edges + signal.sosfiltfilt(crossover, body - edges)
    # Centered envelopes keep the percussive syllables on their original attacks.
    level = rms(x, 216)
    gain = nd.gaussian_filter1d(np.clip(level / (rms(y, 216) + 0.0001), 0.48, 2.1), 48)
    y *= gain * np.clip((level - 0.0006) / 0.004, 0, 1)
    presence = signal.butter(2, [2000, 6100], "bandpass", fs=SR, output="sos")
    return y + 0.20 * signal.sosfiltfilt(presence, y)


def visual_bands(x):
    """Twelve energy contours at 100 Hz, anchored to absolute playback samples."""
    start = RANGES[0][0] * SR
    win = signal.windows.hann(600, sym=False).astype("f")
    # Keep FFT rounding from crossing a four-bit level boundary.
    frames = windows(x[start:].astype("float64"), len(win), hop=240)
    power = abs(fft.rfft(frames * win)) ** 2
    bins = [2, 4, 6, 8, 11, 15, 21, 29, 42, 61, 91, 142, 250]
    bands = np.stack([power[:, a:b].sum(axis=1) for a, b in zip(bins, bins[1:])], axis=1)
    norm = np.percentile(bands, 99.7, axis=0)
    values = np.rint(15 * np.clip(bands / np.maximum(norm, 1e-8), 0, 1) ** 0.27)
    data = "".join(format(int(v), "x") for v in values.ravel())
    return dict(start=start * 2, hop=480, data=data)


def render_vocal(guide):
    rng = np.random.default_rng(55)
    voice = np.zeros_like(guide)
    for a, b in RANGES:
        section = slice(a * SR, b * SR)
        voice[section] = synth(guide[section], rng)
    # Give the vocal answers room to cut through the stick accents.
    voice *= np.interp(np.arange(len(voice)) / SR,
                       [87, 105, 106, 116, 125, 161.6, 162.2, 197],
                       [1.10, 1.13, 0.98, 0.98, 1.25, 1.25, 1.00, 1.00])
    return signal.resample_poly(voice, 2, 1)


def render(folder):
    guide, rate = sf.read(folder / "voice-analysis.flac", dtype="float32")
    source = sf.info(folder / "PolyMrithm.wav")
    if rate != SR or guide.ndim != 1 or 2 * len(guide) != source.frames or source.samplerate != 2 * SR:
        raise ValueError("Expected a full-length mono analysis at 24 kHz.")
    voice = render_vocal(guide)
    drum_pcm = subprocess.check_output([
        "node", "-r", folder / "score.js", SKETCH, "--pcm", "--percussion"
    ])
    drums = np.frombuffer(drum_pcm, dtype="<f4").reshape(-1, 2)
    mix = drums + voice[:, None]
    # Leave every non-vocal sample alone. Soften only overlapping peaks.
    knee = (np.abs(mix) > 0.74) & (voice[:, None] != 0)
    peak = mix[knee]
    mix[knee] = np.sign(peak) * (0.74 + 0.21 * np.tanh((abs(peak) - 0.74) / 0.21))
    if not np.isfinite(mix).all() or abs(mix).max() >= 1:
        raise ValueError("Invalid mix or clipped output")
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", "48000", "-ac", "2",
        "-i", "pipe:0", "-c:a", "pcm_s24le", folder / "PolyMrithm-synth.wav"
    ], input=mix.astype("<f4", copy=False).tobytes(), check=True)
    bands = json.dumps(visual_bands(guide), separators=(",", ":"))
    (folder / "voice.js").write_text("globalThis.rimToRimTake.vocalBands = " + bands + ";\n")


if __name__ == "__main__":
    render(HERE)
