import type { Scene } from "./scenes";

/** A note that has sounded. The sketch turns each into a shock wave. */
export interface Strike { time: number; pan: number; height: number; strength: number }

interface Note { frequency: number; level: number; pan: number }
interface Voice { busyUntil: number; play(note: Note, at: number): number }
type Instrument = "bell" | "bass" | "pad";

const stepSeconds = 60 / 84 / 4;
const lookahead = 0.12;
const hertz = (semitones: number) => 55 * 2 ** (semitones / 12);

/** Drops a parameter's old automation, which the host would otherwise keep for good. */
function restart(param: AudioParam): AudioParam {
    return param.cancelScheduledValues(0);
}

/** The instruments. All nodes are made once and reused, as the host never frees a node. */
class Band {
    private readonly audio = new AudioContext();
    private readonly master = this.audio.createGain();
    private volume = 0;
    private readonly voices: Record<Instrument, Voice[]>;

    constructor() {
        this.master.gain.value = 0;
        this.master.connect(this.audio.destination);
        const many = (count: number, make: () => Voice) => Array.from({ length: count }, make);
        this.voices = {
            bell: many(14, () => this.bell()),
            bass: many(2, () => this.bass()),
            pad: many(8, () => this.pad()),
        };
        void this.audio.resume();
    }

    get now() { return this.audio.currentTime; }

    setVolume(volume: number) {
        if (volume === this.volume) return;
        this.volume = volume;
        restart(this.master.gain).setTargetAtTime(volume * 1.3, this.now, .05);
    }

    /** A note with no free voice is left out, which is kinder than cutting one off. */
    play(instrument: Instrument, note: Note, at: number) {
        const voice = this.voices[instrument].find(v => v.busyUntil < this.now);
        if (voice) voice.busyUntil = at + voice.play(note, at) + .05;
    }

    private oscillator(type: OscillatorNode["type"]) {
        const osc = this.audio.createOscillator();
        osc.type = type;
        osc.start();
        return osc;
    }

    /** A silent gain followed by a panner, on the way to the master. */
    private output() {
        const gain = this.audio.createGain(), panner = this.audio.createStereoPanner();
        gain.gain.value = 0;
        gain.connect(panner).connect(this.master);
        return { gain, panner };
    }

    private strike(param: AudioParam, at: number, attack: number, peak: number, length: number) {
        restart(param).setValueAtTime(.0001, at).linearRampToValueAtTime(peak, at + attack)
            .exponentialRampToValueAtTime(.0001, at + length).setValueAtTime(0, at + length + .01);
    }

    private bell(): Voice {
        const carrier = this.oscillator("sine"), modulator = this.oscillator("sine");
        const depth = this.audio.createGain();
        depth.gain.value = 0;
        modulator.connect(depth);
        depth.connect(carrier.frequency);
        const { gain, panner } = this.output();
        carrier.connect(gain);
        return { busyUntil: 0, play: ({ frequency, level, pan }, at) => {
            carrier.frequency.value = frequency;
            modulator.frequency.value = frequency * 3.01;
            panner.pan.value = pan;
            this.strike(depth.gain, at, .002, frequency * 2.2 * level, .35);
            this.strike(gain.gain, at, .003, level * .26, 1.4);
            return 1.4;
        } };
    }

    private bass(): Voice {
        const tone = this.oscillator("sine");
        const { gain } = this.output();
        tone.connect(gain);
        return { busyUntil: 0, play: ({ frequency, level }, at) => {
            restart(tone.frequency).setValueAtTime(frequency * 2, at)
                .exponentialRampToValueAtTime(frequency, at + .06);
            this.strike(gain.gain, at, .006, level, 1.3);
            return 1.3;
        } };
    }

    private pad(): Voice {
        const saws = [this.oscillator("sawtooth"), this.oscillator("sawtooth")] as const;
        const filter = this.audio.createBiquadFilter();
        const { gain, panner } = this.output();
        for (const saw of saws) saw.connect(filter);
        filter.connect(gain);
        return { busyUntil: 0, play: ({ frequency, level, pan }, at) => {
            const length = stepSeconds * 36;
            saws[0].frequency.value = frequency * .9955;
            saws[1].frequency.value = frequency * 1.004;
            panner.pan.value = pan;
            restart(filter.frequency).setValueAtTime(260, at)
                .linearRampToValueAtTime(1300, at + length * .45).linearRampToValueAtTime(240, at + length);
            restart(gain.gain).setValueAtTime(0, at)
                .linearRampToValueAtTime(level, at + length * .3).linearRampToValueAtTime(0, at + length);
            return length;
        } };
    }
}

/**
 * A generative score. Notes are scheduled slightly ahead on the audio clock,
 * and returned as strikes stamped with the sketch's own clock.
 */
export class Score {
    private band: Band | undefined;
    private queue: { time: number; instrument: Instrument; note: Note }[] = [];
    private step = 0;
    private melody = 3;

    advance(now: number, scene: Scene, volume: number): Strike[] {
        // No audio device is opened until there is something to hear.
        if (volume > 0) this.band ??= new Band();
        this.band?.setVolume(volume);
        const strikes: Strike[] = [];
        for (; this.step * stepSeconds < now + lookahead; this.step++) {
            strikes.push(...this.compose(this.step, this.step * stepSeconds, scene));
        }
        // Echoes wait here, so every voice gets its notes in order.
        const due = this.queue.filter(n => n.time < now + lookahead);
        this.queue = this.queue.filter(n => n.time >= now + lookahead);
        if (this.band) {
            const clock = this.band.now;
            for (const { time, instrument, note } of due) {
                this.band.play(instrument, note, clock + Math.max(.005, time - now));
            }
        }
        return strikes;
    }

    private compose(step: number, time: number, { chord }: Scene): Strike[] {
        const strikes: Strike[] = [];
        const beat = step % 32;
        if (beat === 0) {
            for (const [i, semitones] of chord.slice(1, 5).entries()) {
                this.queue.push({ time, instrument: "pad", note: { frequency: hertz(semitones + 12), level: .05, pan: i * .4 - .6 } });
            }
        }
        if (beat === 0 || beat === 14 || beat === 20) {
            this.queue.push({ time, instrument: "bass", note: { frequency: hertz(chord[0]!), level: .5, pan: 0 } });
            strikes.push({ time, pan: Math.random() * 1.6 - .8, height: Math.random(), strength: beat === 0 ? 1 : .6 });
        }
        // A euclidean rhythm, 5 in 16, over a melody that wanders through the chord.
        if ((step * 5) % 16 < 5 && Math.random() < .85) {
            const top = chord.length * 2 - 1;
            this.melody = Math.max(2, Math.min(top, this.melody + Math.floor(Math.random() * 5) - 2));
            const semitones = chord[this.melody % chord.length]! + 12 * Math.floor(this.melody / chord.length);
            const pan = Math.random() * 1.6 - .8;
            const strength = .35 + Math.random() * .35;
            // There is no delay node, so the echoes are notes of their own.
            for (let echo = 0; echo < 4; echo++) {
                this.queue.push({ time: time + echo * stepSeconds * 3, instrument: "bell",
                    note: { frequency: hertz(semitones + 24), level: strength * .42 ** echo, pan: echo % 2 ? -pan : pan } });
            }
            strikes.push({ time, pan, height: 1 - this.melody / top, strength });
        }
        return strikes;
    }
}
