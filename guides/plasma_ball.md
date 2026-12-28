# Plasma ball

Hold the glass and drag to draw a bright filament to your finger. Listen for a snap on contact and a faster crackle as you move. Release the glass to hear the sound settle back to a low hum. Press **H** for the instruments and **S** to follow one pulse from the electrode to the glass.

![Blue-violet filaments branching into pink patches on a glass globe](../screenshots/plasma_ball.jpg)

Run [the sketch](../javascript/plasma_ball.js) from the repository root, or export a self-contained HTML file for a WebGPU browser. Click or press a key in the browser to enable audio.

```sh
mgfx run javascript/plasma_ball.js --width 1200 --height 800
mgfx compile javascript/plasma_ball.js --web --include images/plasma_workshop.jpg --include images/plasma_wood.jpg -o Plasma-Ball.html
```

| Control | Action |
| --- | --- |
| Hold and drag on the globe | Move the contact across the near hemisphere. This resumes real time. |
| Drag outside the globe | Orbit and tilt the camera, including while paused. |
| Scroll / **F** | Zoom / switch between the full lamp and a close-up. |
| **H** or **Tab** | Show or hide the instruments, drive controls, exposure, zoom and volume. |
| **M** | Mute or restore the sound without changing the volume setting. |
| **←** / **→** | Change the drive by 0.25 kV peak to peak, between 0 and 12 kV. |
| **↓** / **↑** | Change the frequency by 1 kHz, between 5 and 32 kHz. |
| **Space** / **P** | Switch the power / pause and resume. |
| **S** | Switch between real time and a repeating half-cycle at 5 µs per second. |
| **,** / **.** | Pause and step backward or forward by 0.25 µs. You can also drag the pulse slider. |
| **Esc** | Hide the instruments and reset the camera. |

## Things to try

Follow a pink patch on the lower half of the glass for a few seconds. As the gas heats up, the patch drifts upwards and the stem bows. A fork can lose its lower tip and grow a new one above it. Hold the glass to pin a bright path, then release it to see the other channels return. Switch the power off for a second and back on to watch a fresh set form.

With the default 9.5 kV peak-to-peak drive at 25 kHz, a half-cycle lasts 20 µs. In slow motion, pause near 3 µs to see the leading edges partway across the gap. At 12 km/s a straight 80 mm path takes 6.67 µs. The electrode sits 8 mm below the centre of the globe. The shader adds up the lengths of 63 segments per path, so the arrival time depends on direction and curvature. The rest of the half-cycle shows the discharge fading before the next pulse.

Return to real time and lower the voltage. Fewer channels conduct until the discharge goes out near 4.5 kV peak to peak. Increasing the frequency narrows the filaments. Touch the globe while the instruments are visible to see how local coupling changes the current distribution. The channel count includes primary paths above 10% activation and excludes their branches.

## Light and materials

Pause and orbit to see the reflections move across the glass. The renderer traces rays through the outer and inner surfaces of the shell with a refractive index of 1.51. It projects each luminous channel through the same glass and solves for two possible images in the curved rear wall. The bright areas where the filaments reach the glass also light the base and worktop. The camera combines the discharge and reflected highlights in linear light before applying bloom, exposure and display gamma.

The globe, discharges and stand are generated in WebGPU. Two [CC0](https://polyhaven.com/license) assets from Poly Haven supply the surroundings. [Machine Shop 01](https://polyhaven.com/a/machine_shop_01) by Sergej Majboroda provides the room and window reflections. Its HDR radiance is stored in `images/plasma_workshop.jpg` using a fifth-root encoding to preserve the bright windows. [Fine Grained Wood](https://polyhaven.com/a/fine_grained_wood) by Rob Tuytel supplies the tabletop grain in `images/plasma_wood.jpg`.

## Sound

A Web Audio worklet synthesizes a 50 Hz power supply hum and its harmonics. The simulated discharge power controls the hiss. The share of power in the filament under your finger changes the buzz and the rate of short, irregular bursts. Faster motion adds more bursts, and their stereo position follows the contact across the glass. Pause and power-off fade the sound to silence.

The audio is a sound design interpretation of the model. It stays at normal speed when you slow down the pulses.

## Model and limits

The sketch models a 200 mm diameter, neon-rich globe with a glass wall 2 mm thick and an electrode radius of 18 mm. [Burin et al. (2015)](https://doi.org/10.1063/1.4919939) measured front speeds near 10–15 km/s and reported the dependence of filament structure on voltage and frequency. [Campanell et al. (2010)](https://doi.org/10.1063/1.3406546) observed a much slower upward drift around 1 cm/s. The sketch uses those scales for the ionisation front and heated gas.

The circuit approximates the electrode and shell as concentric spheres. It uses a sinusoidal source, a 14 pF effective series capacitance and a gas-gap capacitance of 2.45 pF. A touch adds about 3.30 pF, using a 7 mm radius contact through glass with relative permittivity 5 and a 100 pF body capacitance. The conducting paths share the gap voltage and act as parallel resistors.

For each new channel configuration, the solver integrates `(Cd + Cg) dVg/dt = Cd dVs/dt − G(t) Vg` across 192 intervals. It chooses the source phase that makes the gap voltage reverse sign over one half-cycle. The instruments report mean discharge power, peak conduction current and the ideal spherical field at the electrode. Slow motion also shows the instantaneous gap voltage and conduction current. In real time the renderer averages over repeated discharges to avoid flicker at the display rate.

Each channel carries a relative temperature excess that rises with its share of the discharge power and decays with a 0.57 s time constant. The gas speed relaxes towards a value proportional to the square root of that excess. The model projects the drift onto the glass and allows the electrode attachment to lag. WebGPU moves the hot path between those endpoints and divides its current among the active branches.

[Campanell et al. describe branches forming and disappearing over a filament’s lifetime](https://bp-pub.pppl.gov/pub_report/2010/PPPL-4485.pdf). The sketch favours new channels below the equator and biases new branches upward after a lower branch dies. The visible fade and retraction are stretched over a fraction of a second so you can follow the change. The pulse view uses a separate microsecond clock.

The 1.9 kV gap threshold, heat and drag coefficients, lifetimes, branching and touch response are empirical approximations. The two polarities are treated symmetrically. The colour shift from blue to pink uses field strength as a visual proxy. The model omits detailed gas chemistry, space charge and a full fluid simulation. Its readings illustrate trends and have no calibration to a specific lamp.
