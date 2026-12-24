// A stroke font. Each pair of digits is a point on a 4 x 6 grid, "|" lifts the pen.
const strokes: Record<string, string> = {
    A: "06 20 46|14 34", B: "03 33 42 41 30 00 06 36 45 44 33", C: "41 30 10 01 05 16 36 45",
    D: "00 06 26 44 42 20 00", E: "40 00 06 46|03 33", F: "40 00 06|03 33",
    G: "41 30 10 01 05 16 36 45 43 23", H: "00 06|40 46|03 43", I: "20 26",
    J: "40 45 36 16 05", K: "00 06|40 03 46", L: "00 06 46", M: "06 00 23 40 46",
    N: "06 00 46 40", O: "10 30 41 45 36 16 05 01 10", P: "06 00 30 41 42 33 03",
    Q: "10 30 41 45 36 16 05 01 10|24 46", R: "06 00 30 41 42 33 03|23 46",
    S: "41 30 10 01 02 13 33 44 45 36 16 05", T: "00 40|20 26", U: "00 05 16 36 45 40",
    V: "00 26 40", W: "00 16 23 36 40", X: "00 46|40 06", Y: "00 23 40|23 26", Z: "00 40 06 46",
};

export const maxLetters = 12;
export const maxSegments = maxLetters * 12;

/** Lays a word out centred in the field. Returns x0, y0, x1, y1 for each stroke segment. */
export function layoutWord(word: string, field: MGFX.Size): Float32Array {
    const segments: number[] = [];
    let pen = 0;
    for (const letter of word.toUpperCase()) {
        const glyph = strokes[letter];
        if (!glyph) { pen += 3; continue; }
        const lines = glyph.split("|").map(line => line.split(" ").map(p => [Number(p[0]), Number(p[1])] as const));
        const xs = lines.flat().map(([x]) => x);
        const left = Math.min(...xs);
        for (const line of lines) {
            for (let i = 1; i < line.length; i++) {
                const [a, b] = [line[i - 1]!, line[i]!];
                segments.push(pen + a[0] - left, a[1], pen + b[0] - left, b[1]);
            }
        }
        pen += Math.max(...xs) - left + 1.7;
    }
    const width = Math.max(1, pen - 1.7);
    const scale = Math.min(field.width * 0.8 / width, field.height * 0.46 / 6);
    const origin = [(field.width - width * scale) / 2, (field.height - 6 * scale) / 2] as const;
    return Float32Array.from(segments, (v, i) => v * scale + origin[i % 2 === 0 ? 0 : 1]);
}
