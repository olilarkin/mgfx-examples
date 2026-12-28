# Nixie

Click a tube to put it on its own stand. Press **8**, drag sideways, then press **X** to remove the glass and anode cage. Switch between **1** and **8** to see the glow jump from the front of the stack to the back.

![Four glowing Nixie tubes displaying 2026](../screenshots/nixie.jpg)

Run [nixie.js](../javascript/nixie.js) from the repository root. The sketch uses WebGPU and needs no external assets.

```sh
mgfx run javascript/nixie.js --width 1280 --height 720
mgfx compile javascript/nixie.js --web -o Nixie.html
```

| Control | Action |
| --- | --- |
| Click a tube | Inspect it on its own. Click again to return to the case. |
| **←** or **→** | Inspect the previous or next tube. |
| Drag / scroll | Orbit and tilt / zoom. **Esc** restores the full front view. |
| **0–9** | Light that digit on the selected tube, or on all four in the assembly. |
| **Space** | Switch power. During the year sequence this also holds the current number. |
| **X** | Remove or replace the glass and anode cage. |
| **S** / **C** | Cycle through the ten cathodes / display local time in 24-hour HHMM format. |
| **P** / **R** | Pause the sequence or clock / replay the camera move from power-off. |
| **Tab** | Show or hide the controls. Choose Manual to set a four-digit number. Close the controls to orbit again. |

## Try the discharge model

Select one tube, press **8** and open the controls. At the default 170 V supply and 6.8 kΩ ballast, the model draws about 4.41 mA. Lower the supply to 140 V. The digit still glows in patches. Switch power off and back on at the same setting and it stays dark. Raise the voltage to 150 V to strike the discharge again.

The [RFT data sheet](https://www.jogis-roehrenbude.de/Roehren-Geschichtliches/Nixie/Z560M.pdf) gives the Z5660M a 29.2 mm diameter, 62 mm height, 30 mm characters, typical ignition at 150 V, a 140 V sustaining drop and extinction at 120 V. The sketch uses a separate ballast for each tube, with the [SwissNixie example operating point](https://www.swissnixie.com/tubes/ZM5660MRFT/). Above 3 mA the model subtracts the sustaining drop from the supply and divides by the ballast resistance. Below 3 mA it interpolates the tube voltage down to the extinction point. Partial coverage illustrates the low-current behaviour discussed in the [Burroughs Nixie catalogue](https://www.tube-tester.com/sites/nixie/dat_arch/Burroughs-Cat-918A.pdf#page=7).

## Rendering and limits

Each tube contains ten separate wire meshes and a bowed hexagonal anode. The shader integrates a luminous shell around the selected wire along the viewing direction. Samples along the wire illuminate nearby metal. A second pass refracts the scene through the glass and adds reflections before the lens bloom.

The case and year sequence follow the reference video. The digit shapes, stacking order, wire routing and glass profile are approximations. The discharge and optics are simplified for real-time rendering. This model does not predict plasma dynamics, component tolerances or the behaviour of a specific physical specimen.
