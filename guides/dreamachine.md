# Dreamachine

This WebGPU sketch models the rotating cylinder and fixed lamp that [Brion Gysin and Ian Sommerville devised in 1960](https://www.centrepompidou.fr/fr/ressources/oeuvre/crgBkGx). It opens with the turntable stopped. Press **Space** for slow motion, or step through the pattern with the **Left** and **Right** arrow keys.

**Flashing light warning.** At full speed the openings pass the lamp 10.4 times per second. [Flashing light can trigger seizures](https://www.epilepsy.com/what-is-epilepsy/seizure-triggers/photosensitivity). Avoid full speed if you are sensitive to flicker. Click anywhere in the sketch or press **Escape** to stop it.

![A lit Dreamachine on a wooden turntable casting light onto the wall](../screenshots/dreamachine.jpg)

## Controls

| Control | Action |
| --- | --- |
| **Slow motion** or **Space** | Play at 1/16 speed or pause. |
| **78 RPM** or **7** | Show the flashing light warning. Only **Start 78 RPM** or **Y** in that prompt starts full speed. Stopping it clears the confirmation. |
| Drag | Orbit the turntable and change the viewing angle. |
| Scroll, magnifier or **F** | Scroll for continuous zoom or toggle a close-up. |
| Sun or **L** | Switch the lamp on or off. |
| **Up** / **Down** | Move the bulb between halfway and one third of the way down the cylinder. |
| **Left** / **Right** | Stop and move the pattern by 1/64 of a turn. |
| Click the scene or press **H** | Hide or show the controls. |
| **I** / **R** | Show the guide or reset the machine and camera. |
| **Escape** | Stop motion or dismiss a prompt. |

## Construction and timing

The [Temple Press construction drawing and templates](https://www.rexresearch.com/gysin/dreamachineplans.pdf#page=10) give a 32-inch square sheet ruled in two-inch squares. Rolling it makes a 32-inch-high drum about 10.19 inches across. The shader repeats an eight-inch panel four times around the circumference. It uses the five templates A through E, including the mirrored curves on the lower half.

At the centre of each of the five bands, eight two-inch openings alternate with two-inch gaps. The motor turns clockwise at 78/60 revolutions per second, so a fixed ray at the band centre passes through 8 × 78/60 = 10.4 openings per second. Slow motion gives 0.65 passes per second. The curves and the size of the bulb change how long the light is visible from other positions.

WebGPU tests the near and far walls separately. The same cutouts shape the light on the wall and table. The turntable design, room, materials, penumbra and camera bloom are interpretations. The display samples the rotation at its own refresh rate. Screen brightness and any subjective visual effects of the physical artwork are outside the model.

## Run or export

From the repository root, run [the sketch](../javascript/dreamachine.js) with MGFX or build a self-contained page for a WebGPU browser. All geometry and shading are procedural.

```sh
mgfx run javascript/dreamachine.js --width 1200 --height 800
mgfx compile javascript/dreamachine.js --web -o Dreamachine.html
```
