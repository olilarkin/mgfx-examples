export type RGB = readonly [r: number, g: number, b: number];

/** How the three species move, and how they feel about each other. */
export interface Behaviour {
    sensorAngle: number;
    sensorDistance: number;
    turn: number;
    speed: number;
    decay: number;
    diffuse: number;
    /** Attraction to the next species in the cycle, and to the previous one. Negative repels. */
    next: number;
    previous: number;
}

export interface Scene {
    name: string;
    behaviour: Behaviour;
    /** Linear light, one per species. */
    palette: readonly [RGB, RGB, RGB];
    background: RGB;
    /** Semitones above A1. */
    chord: readonly number[];
    word?: string;
}

export const scenes: readonly Scene[] = [
    {
        name: "Lace",
        behaviour: { sensorAngle: .42, sensorDistance: 15, turn: .42, speed: 1.15, decay: .94, diffuse: .55, next: -.45, previous: -.45 },
        palette: [[.02, .75, .62], [.95, .22, .06], [.28, .16, 1]],
        background: [.003, .006, .014], chord: [0, 7, 12, 14, 15, 19, 22],
    },
    {
        name: "Pursuit",
        behaviour: { sensorAngle: .6, sensorDistance: 22, turn: .5, speed: 1.9, decay: .93, diffuse: .6, next: .95, previous: -.9 },
        palette: [[1, .08, .16], [1, .5, .04], [.12, .2, 1]],
        background: [.010, .003, .010], chord: [-4, 3, 8, 12, 15, 19, 20],
    },
    {
        name: "Inscription", word: "MGFX",
        behaviour: { sensorAngle: .38, sensorDistance: 12, turn: .5, speed: 1.2, decay: .93, diffuse: .5, next: -.6, previous: -.6 },
        palette: [[.04, .55, 1], [1, .12, .42], [1, .62, .12]],
        background: [.003, .004, .014], chord: [3, 10, 15, 17, 19, 22, 27],
    },
    {
        name: "Islands",
        behaviour: { sensorAngle: 1.1, sensorDistance: 26, turn: .9, speed: 1.3, decay: .95, diffuse: .8, next: -.7, previous: -.7 },
        palette: [[.85, .75, .28], [.02, .5, .4], [.85, .14, .3]],
        background: [.004, .009, .010], chord: [-2, 5, 10, 14, 17, 19, 22],
    },
    {
        name: "Symbiosis",
        behaviour: { sensorAngle: .3, sensorDistance: 34, turn: .22, speed: 2.1, decay: .95, diffuse: .45, next: .5, previous: -.2 },
        palette: [[.02, .3, 1], [0, .7, .42], [1, .42, .04]],
        background: [.003, .008, .009], chord: [-5, 2, 7, 10, 14, 17, 22],
    },
];
