# Van de Graaff

Drag the small grounded ball closer to the dome. The sparks get shorter, quieter and more frequent. Move it far enough away and the sparks stop. Press **Tab** to watch the voltage climb and see what limits it.

![A violet spark jumps from the polished dome to a grounded ball](../screenshots/van_de_graaff.jpg)

Run [the sketch](../javascript/van_de_graaff.js) from the repository root or export a single HTML file for a WebGPU browser. Click or press a key in the browser to enable sound. The demo starts charged and features brief, repeated flashes and sharp sounds.

```sh
mgfx run javascript/van_de_graaff.js --width 1200 --height 800
mgfx compile javascript/van_de_graaff.js --web -o Van-de-Graaff.html
```

| Control | Action |
| --- | --- |
| Drag the small ball or press **←** / **→** | Adjust the air gap between 32 and 260 mm. |
| Drag the black knob vertically | Set belt speed from 0 to 8 m/s. |
| Click the knob or pilot lamp, or press **Space** | Switch the drive off or on. The belt coasts and stored charge leaks away. |
| Drag elsewhere / scroll | Orbit and tilt / zoom. |
| Click either sphere or press **F** | Focus on the spark gap or return to the full view. |
| **X** / **E** | Cut away the front of the dome / trace electric field lines in the plane of the two centres. |
| **P** / **M** | Pause the simulation / mute the audio. You can still orbit while paused. |
| **Tab** | Show readings and sliders, including leakage resistance and volume. Hide the panel to drag the apparatus. |
| **Esc** | Close the panel and reset the camera. |

## What to look for

Press **F** to see the reflections up close. Drag the small ball and watch its reflection move across the dome. Both spheres reflect the same blue backdrop, walnut bench, shadows and moving parts you see in the main view. WebGPU traces a second reflection when a ray hits the opposite sphere, then uses an approximation of the studio lighting for any further reflections.

Press **X** and rotate the machine to see the combs beside the rollers. The model uses a negatively charged dome. The rising belt carries charge from the lower comb to the collector inside the dome. The upper comb connects to the shell, and the lead on the base grounds the smaller ball. [UCLA’s physics lab manual](https://demoweb.physics.ucla.edu/sites/default/files/Physics6B_Manual_0.pdf#page=48) describes this charging mechanism.

At the default 154 mm gap, the model gives about 15.2 pF and a nominal spark threshold of 234 kV. Each spark releases about 0.42 J. Reduce the leakage resistance to 40 GΩ at the default speed. The terminal settles near 153 kV, below the threshold. Bringing the ball closer restores sparking.

## Physics and sound

The [method of images](https://www.iue.tuwien.ac.at/phd/wasshuber/node77.html) gives the capacitance and electric field of two ideal conducting spheres with radii of 128 and 53 mm. Moving the ball changes the capacitance while preserving the charge until current flows. The solver tracks the magnitude of charge using `dQ/dt = σwv − V/R`, with `V = Q/C`. It assumes a 52 mm belt carrying 16 µC/m². The [belt current and stored energy equations](https://www.coe.ufrj.br/~acmq/myvdg.html) give the charging rate and the energy available for each spark.

The model uses [about 3 MV/m for air breakdown](https://sprott.physics.wisc.edu/demobook/CHAPTER4.HTM) at the facing pole of the grounded ball, with 1.5% variation. It caps the dome field at the same value to approximate corona loss. The field calculation omits the bench, support and room. Humidity, detailed ionisation and plasma transport are outside the model. The cutaway changes visibility only.

Each discharge resets the stored charge. A jagged path follows a field line, with procedural branches and a short visual afterimage. Both spheres reflect the main spark channel. Web Audio synthesizes the motor, faint high-field hiss and a pressure pulse with filtered noise, smaller restrikes and room reflections. Spark energy controls the level and the gap controls playback speed. All visuals and sounds are generated in the sketch.
