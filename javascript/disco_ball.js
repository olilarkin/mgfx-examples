// Disco ball - lamps, lasers and a strobe, mirrored in time with minimal techno
//
// Every spot of light in the room is a real reflection.
// The ball is covered in flat mirror tiles, each a little crooked. Nothing is a light
// map or a texture: for each point in the room the shader works out which tiles could
// mirror a lamp onto it, then follows the light back to the lamp to see if it fits.
// Every frame, on the GPU:
//
//   1. scene     the room, floor and ball are ray traced, with the mirrored lamps
//   2. beams     one strip of lit haze for each tile and lamp, and for each laser
//   3. bloom     a mip chain down and up, then tone mapping
//
//   drag      orbit                 scroll    zoom
//   Space     stop / start          1 - 4     lamps on / off
//   C         change the colors     L / S     lasers / strobe on / off
//   M         mute the music        Tab       show / hide the sliders
//
// The strobe flashes at most 2.1 times a second, but it is still a strobe. Press S, or
// turn its slider down, if flashing lights are a problem for you.
//
// mgfx run javascript/disco_ball.js

const BANDS = 32;           // rows of tiles, from pole to pole
const COLORED = 4, LAMPS = COLORED + 1;      // the last lamp is the strobe
const RAYS = 9, SHEET_RAYS = 40;             // beams in a laser's fan, and steps across a sheet of light
const BLOOM_LEVELS = 6;
const TAN_HALF_FOV = 0.5;
const ROOM_MIN = [-6.5, -3, -6.5], ROOM_MAX = [6.5, 2.5, 6.5];     // the ball is at 0, radius 1

const params = {
    speed:   mgfx.param("speed",   { default: 0.22, min: -1.5, max: 1.5 }),   // radians per second
    lamps:   mgfx.param("lamps",   { default: 1,    min: 0,    max: 3 }),
    spots:   mgfx.param("spots",   { default: 0.5,  min: 0,    max: 2 }),     // the dots that the ball throws
    haze:    mgfx.param("haze",    { default: 1,    min: 0,    max: 4 }),
    glow:    mgfx.param("glow",    { default: 1,    min: 0,    max: 3 }),
    lasers:  mgfx.param("lasers",  { default: 1,    min: 0,    max: 3 }),
    strobe:  mgfx.param("strobe",  { default: 1,    min: 0,    max: 2 }),
    volume:  mgfx.param("volume",  { default: 0.7,  min: 0,    max: 1 }),
    // Time from the audio clock to the loudspeaker, in ms. Adjust it if the lights lead or lag
    visualDelay: mgfx.param("visualDelay", { default: 30, min: 0, max: 250 }),
    quality: mgfx.param("quality", { default: 0.75, min: 0.3,  max: 1 }),     // scene resolution
};
mgfx.params.visible = false;

const PALETTES = [      // linear RGB, one color per lamp
    [[1.0, 0.88, 0.72], [0.06, 0.50, 1.0], [1.0, 0.50, 0.12], [0.42, 0.16, 1.0]],
    [[1.0, 0.80, 0.55], [0.75, 0.86, 1.0], [1.0, 0.72, 0.42], [0.9, 0.92, 1.0]],
    [[0.05, 0.9, 0.55], [0.1, 0.35, 1.0], [0.75, 0.95, 0.15], [0.0, 0.75, 0.9]],
    [[1.0, 0.06, 0.05], [1.0, 0.32, 0.04], [1.0, 0.08, 0.25], [1.0, 0.62, 0.2]],
];
const LAMP_POSITIONS = [[-5.4, 1.7, 4.6], [5.5, 1.9, 3.6], [4.4, 1.5, -5.5], [-5.0, 2.0, -4.8], [1.2, 2.2, 6.2]];
// The laser show: pairs that mirror each other, on the stage and on the truss above it
const HEADS = [4.9, 1.9].flatMap(x => [[-x, -2.7], [x, -2.7]]).concat([4.9, 1.9].flatMap(x => [[-x, 2.2], [x, 2.2]]))
    .map(([x, y]) => [x, y, -6.2]);
const LASER_COLORS = [      // two for each palette
    [[0.05, 1.0, 0.16], [0.08, 0.22, 1.0]],
    [[1.0, 0.05, 0.04], [0.05, 1.0, 0.16]],
    [[0.05, 1.0, 0.16], [0.0, 0.7, 1.0]],
    [[1.0, 0.03, 0.03], [1.0, 0.28, 0.02]],
];

// ---------------------------------------------------------------- Tiles

// Rows of near-square tiles. A tile is a center, a normal and half its width and height.
function makeTiles() {
    let state = 7;
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
    const bands = [], tiles = [];
    for (let b = 0; b < BANDS; b++) {
        const theta = (b + 0.5) * Math.PI / BANDS;
        const count = Math.max(4, Math.round(2 * BANDS * Math.sin(theta)));
        bands.push(tiles.length / 8, count);
        for (let i = 0; i < count; i++) {
            const phi = (i + 0.5) * 2 * Math.PI / count;
            const n = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
            // Glued on by hand. Less than a quarter of a tile's angle, or lampsAt() would miss some
            const wobble = 0.36 * Math.PI / BANDS;
            const tilted = normalize(n.map(x => x + (random() - 0.5) * wobble));
            tiles.push(...n, Math.sin(theta) * Math.PI / count * 0.93, ...tilted, Math.PI / BANDS / 2 * 0.93);
        }
    }
    return { bands: new Uint32Array(bands), tiles: new Float32Array(tiles), count: tiles.length / 8 };
}

// ---------------------------------------------------------------- Shaders

const common = /* wgsl */`
struct Uniforms {
    camera: vec4f,      // xyz, aspect
    right: vec4f,       // xyz, tan(fov / 2)
    up: vec4f,          // xyz, time
    forward: vec4f,     // xyz, haze
    ball: vec4f,        // cos and sin of its rotation, glow, number of laser dots
    lamps: array<vec4f, ${LAMPS}>,
    colors: array<vec4f, ${LAMPS}>,
    heads: array<vec4f, ${HEADS.length}>,        // the lasers; w = brightness of the ball's dots
    headColors: array<vec4f, ${HEADS.length}>,
}
struct Tile { center: vec3f, halfWidth: f32, normal: vec3f, halfHeight: f32 }
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> tiles: array<Tile>;

const PI = 3.14159265;
const LAMPS = ${LAMPS};
const STROBE = ${COLORED};
const LAMP_RADIUS = 0.07;
const ROOM_MIN = vec3f(${ROOM_MIN.join(", ")});
const ROOM_MAX = vec3f(${ROOM_MAX.join(", ")});

fn toBall(p: vec3f) -> vec3f { return vec3f(u.ball.x * p.x + u.ball.y * p.z, p.y, u.ball.x * p.z - u.ball.y * p.x); }
fn toWorld(p: vec3f) -> vec3f { return vec3f(u.ball.x * p.x - u.ball.y * p.z, p.y, u.ball.x * p.z + u.ball.y * p.x); }

// Distance to the room's walls from a point inside it
fn roomDistance(ro: vec3f, rd: vec3f) -> f32 {
    let safe = select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
    let t = max((ROOM_MIN - ro) / safe, (ROOM_MAX - ro) / safe);
    return min(t.x, min(t.y, t.z));
}
// Distance to the ball, or -1
fn ballDistance(ro: vec3f, rd: vec3f) -> f32 {
    let b = dot(ro, rd);
    let h = b * b - dot(ro, ro) + 1.0;
    if (h < 0.0) { return -1.0; }
    return -b - sqrt(h);
}
`;

const fullscreen = /* wgsl */`
struct Varying { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Varying {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Varying(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
`;

const sceneCode = common + fullscreen + /* wgsl */`
@group(0) @binding(2) var<storage, read> bands: array<vec2u, ${BANDS}>;
struct Dot { position: vec4f, color: vec4f }
@group(0) @binding(3) var<storage, read> dots: array<Dot>;

fn hash(p: vec2f) -> f32 {
    let q = fract(p * vec2f(0.1031, 0.1137));
    let r = q + dot(q, q.yx + 33.33);
    return fract((r.x + r.y) * r.x * 7.13);
}

// Row, and position along it, both in tiles
fn bandAt(n: vec3f) -> f32 { return acos(clamp(n.y, -1.0, 1.0)) / PI * ${BANDS}.0; }
fn columnAt(n: vec3f, count: u32) -> f32 { return fract(atan2(n.z, n.x) / (2.0 * PI) + 1.0) * f32(count); }

// Part of the lamp at l that a tile mirrors onto p, all in the ball's space
fn mirrored(tile: Tile, l: vec3f, p: vec3f) -> f32 {
    let hl = dot(l - tile.center, tile.normal);
    let hp = dot(p - tile.center, tile.normal);
    if (hl <= 0.0 || hp <= 0.0) { return 0.0; }
    // Light goes straight from the lamp to p's mirror image. Does it pass through the tile?
    let share = hl / (hl + hp);
    let q = mix(l, p - 2.0 * hp * tile.normal, share) - tile.center;
    let side = normalize(vec3f(tile.center.z, 0.0, -tile.center.x));
    let at = abs(vec2f(dot(q, side), dot(q, cross(tile.center, side))));
    // A lamp has a size, which softens the edges with distance
    let blur = LAMP_RADIUS * (1.0 - share) * 0.5 + 0.01;
    // The image of a round lamp, so the dots are round too
    let radius = min(tile.halfWidth, tile.halfHeight) * 0.85;
    return smoothstep(radius + blur, max(radius - blur, 0.0), length(at));
}

// Light from every lamp, by way of the ball, on a surface at p
fn lampsAt(p: vec3f, normal: vec3f) -> vec3f {
    var sum = vec3f(0.0);
    let pb = toBall(p);
    for (var i = 0; i < LAMPS; i++) {
        if (dot(u.colors[i].rgb, vec3f(1.0)) < 0.003) { continue; }
        let lamp = u.lamps[i].xyz;
        let l = toBall(lamp);
        // The normal a perfect sphere would need, found by going round a few times
        var n = normalize(normalize(pb) + normalize(l));
        for (var k = 0; k < 3; k++) { n = normalize(normalize(pb - n) + normalize(l - n)); }
        var lit = 0.0;
        if (dot(n, l) > 1.0) {
            // The tilt can hand the job to a neighbor, so try the nearest two by two
            let first = i32(floor(bandAt(n) - 0.5));
            for (var b = max(first, 0); b <= min(first + 1, ${BANDS - 1}); b++) {
                let band = bands[b];
                let column = i32(floor(columnAt(n, band.y) - 0.5)) + i32(band.y);
                for (var c = 0; c < 2; c++) {
                    lit += mirrored(tiles[band.x + u32(column + c) % band.y], l, pb);
                }
            }
            let path = length(l - n) + length(pb - n);
            // Tiles lit edge on make slivers too thin to draw, so fade them out
            lit *= smoothstep(0.1, 0.4, dot(n, normalize(l - n)));
            lit *= u.heads[0].w * select(480.0, 60.0, i == STROBE) / (path * path) * max(dot(normal, normalize(toWorld(n) - p)), 0.0);
        }
        // What misses the ball: a ring around its shadow
        let ray = normalize(p - lamp);
        let miss = length(cross(lamp, ray));
        let spill = smoothstep(1.22, 1.08, miss) * smoothstep(0.985, 1.03, miss) * step(0.0, -dot(ray, lamp));
        if (i == STROBE) {      // it lights the whole room, and the ball casts a shadow
            let shadow = max(smoothstep(0.97, 1.03, miss), step(0.0, dot(ray, lamp)));
            lit += shadow * 14.0 / (dot(p - lamp, p - lamp) + 12.0) * max(-dot(normal, ray), 0.0);
        } else { lit += spill * 0.05 * max(-dot(normal, ray), 0.0); }
        sum += u.colors[i].rgb * lit;
    }
    // Where the lasers end
    for (var i = 0; i < i32(u.ball.w); i++) {
        let q = p - dots[i].position.xyz;
        let d = dot(q, q);
        if (d < 1.5) { sum += dots[i].color.rgb * (45.0 * exp(-d * 700.0) + 0.35 * exp(-d * 9.0)); }
    }
    return sum;
}

struct Surface { color: vec3f, normal: vec3f, gloss: f32 }

fn room(p: vec3f) -> Surface {
    var s: Surface;
    let low = p - ROOM_MIN; let high = ROOM_MAX - p;
    let edge = min(low, high);
    var albedo = vec3f(0.5, 0.47, 0.5);
    s.gloss = 0.0;
    if (edge.y < edge.x && edge.y < edge.z) {
        s.normal = vec3f(0.0, select(-1.0, 1.0, low.y < high.y), 0.0);
        if (low.y < high.y) {       // polished dance floor
            let cell = floor(p.xz / 1.3 + 0.5);
            let inside = abs(fract(p.xz / 1.3 + 0.5) - 0.5);
            let dark = (i32(cell.x + cell.y) & 1) == 0;
            albedo = select(vec3f(0.42, 0.40, 0.44), vec3f(0.09, 0.085, 0.11), dark) * (0.85 + 0.3 * hash(cell + 40.0));
            albedo *= smoothstep(0.5, 0.49, max(inside.x, inside.y)) * 0.7 + 0.3;
            s.gloss = 1.0;
        } else { albedo = vec3f(0.24, 0.23, 0.26); }
    } else {                        // paneled walls
        let alongX = edge.z < edge.x;
        let sideways = select(p.z, p.x, alongX);
        s.normal = select(vec3f(select(-1.0, 1.0, low.x < high.x), 0.0, 0.0),
                          vec3f(0.0, 0.0, select(-1.0, 1.0, low.z < high.z)), alongX);
        let groove = abs(fract(sideways / 1.3 + 0.5) - 0.5) * 1.3;
        albedo *= 0.35 + 0.65 * smoothstep(0.65, 0.625, groove);
        albedo *= 0.4 + 0.6 * smoothstep(0.012, 0.03, abs(low.y - 0.9));
        albedo *= select(1.0, 0.6, low.y < 0.9);
    }
    // Light that has bounced around, less of it in the corners
    var bounce = vec3f(0.012, 0.012, 0.018);
    for (var i = 0; i < LAMPS; i++) { bounce += u.colors[i].rgb * 0.011; }
    let open = (1.0 - 0.55 * exp(-edge.x * 1.1)) * (1.0 - 0.55 * exp(-edge.z * 1.1)) * (1.0 - 0.45 * exp(-edge.y * 1.4));
    let corner = select(open, open / 0.55, s.gloss > 0.5);
    s.color = albedo * (lampsAt(p, s.normal) + bounce * corner);
    return s;
}

// The lamps themselves, with some glare so that they are worth catching in a mirror
fn glare(ro: vec3f, rd: vec3f, spread: f32) -> vec3f {
    var sum = vec3f(0.0);
    for (var i = 0; i < LAMPS; i++) {
        let to = u.lamps[i].xyz - ro;
        let d = length(to);
        let miss = length(cross(to, rd));
        if (dot(to, rd) < 0.0) { continue; }
        let angle = miss / d;
        let disk = smoothstep(LAMP_RADIUS * 1.5, LAMP_RADIUS * 1.2, miss);
        sum += u.colors[i].rgb * (disk * 26.0 + spread * (5.0 * exp(-angle * angle * 110.0) + 0.6 * exp(-angle * angle * 14.0)));
    }
    return sum;
}

// What a mirror tile shows
fn ballColor(hit: vec3f, ro: vec3f, rd: vec3f) -> vec3f {
    let h = toBall(hit);
    let b = min(u32(bandAt(h)), ${BANDS - 1}u);
    let band = bands[b];
    let index = band.x + u32(columnAt(h, band.y)) % band.y;
    let tile = tiles[index];
    let q = h - tile.center;
    let side = normalize(vec3f(tile.center.z, 0.0, -tile.center.x));
    let at = abs(vec2f(dot(q, side), dot(q, cross(tile.center, side))));
    let size = vec2f(tile.halfWidth, tile.halfHeight);
    let n = toWorld(tile.normal);
    if (any(at > size)) { return vec3f(0.006); }
    let dir = reflect(rd, n);
    let start = hit * 1.002;
    let far = room(start + dir * roomDistance(start, dir) * 0.9999);
    let tint = 0.84 + 0.12 * hash(vec2f(f32(index), 3.0));
    let bevel = 1.0 - 0.45 * smoothstep(0.82, 1.0, max(at.x / size.x, at.y / size.y));
    return (far.color + glare(start, dir, 1.0)) * tint * bevel;
}

// The rod it hangs from
fn rodDistance(ro: vec3f, rd: vec3f) -> f32 {
    let a = dot(rd.xz, rd.xz); let b = dot(ro.xz, rd.xz);
    let h = b * b - a * (dot(ro.xz, ro.xz) - 0.0009);
    if (h < 0.0) { return -1.0; }
    let t = (-b - sqrt(h)) / a;
    return select(-1.0, t, ro.y + rd.y * t > 0.98);
}

// The boxes that the lasers come out of: color, and distance or -1
fn housing(ro: vec3f, rd: vec3f) -> vec4f {
    var best = vec4f(0.0, 0.0, 0.0, -1.0);
    let size = vec3f(0.2, 0.15, 0.2);
    let inverse = 1.0 / select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
    for (var i = 0; i < ${HEADS.length}; i++) {
        let head = u.heads[i].xyz;
        let middle = (head - ro) * inverse; let half = abs(inverse) * size;
        let enter = middle - half; let leave = middle + half;
        let t = max(enter.x, max(enter.y, enter.z));
        if (t < 0.0 || t > min(leave.x, min(leave.y, leave.z)) || (best.w > 0.0 && t > best.w)) { continue; }
        let q = (ro + rd * t - head) / size;
        let top = step(max(abs(q.x), abs(q.z)), abs(q.y));
        // The window where the beams leave, on the way to the ball
        let lens = ro + rd * t - head - vec3f(0.0, 0.0, 0.2);
        let glow = exp(-dot(lens, lens) * 260.0);
        best = vec4f(vec3f(0.022 + 0.02 * top) + u.headColors[i].rgb * (glow * 14.0 + 0.12), t);
    }
    return best;
}

fn trace(ro: vec3f, rd: vec3f) -> vec3f {
    let ball = ballDistance(ro, rd);
    if (ball > 0.0) { return ballColor(ro + rd * ball, ro, rd); }
    let wall = roomDistance(ro, rd);
    let rod = rodDistance(ro, rd);
    if (rod > 0.0 && rod < wall) { return vec3f(0.02); }
    let box = housing(ro, rd);
    if (box.w > 0.0) { return box.rgb; }
    let p = ro + rd * wall * 0.9999;
    let s = room(p);
    var color = s.color + glare(ro, rd, 0.12);
    if (s.gloss > 0.0) {
        let fresnel = 0.06 + 0.7 * pow(1.0 - max(-rd.y, 0.0), 5.0);
        let up = vec3f(rd.x, -rd.y, rd.z);
        let start = p + vec3f(0.0, 0.001, 0.0);
        let again = ballDistance(start, up);
        var seen: vec3f;
        if (again > 0.0) { seen = ballColor(start + up * again, start, up); }
        else if (housing(start, up).w > 0.0) { seen = housing(start, up).rgb; }
        else { seen = room(start + up * roomDistance(start, up) * 0.9999).color + glare(start, up, 0.3); }
        color += seen * fresnel;
    }
    return color;
}

@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let pixel = vec2f(dpdx(in.uv.x), dpdy(in.uv.y));
    var sum = vec3f(0.0);
    var samples = 1;
    for (var i = 0; i < samples; i++) {
        // A rotated grid
        let o = select(vec2f(0.0), vec2f(f32((i * 2 + i / 2) % 4), f32(i)) * 0.25 - 0.375, samples > 1);
        let s = ((in.uv + o * pixel) * 2.0 - 1.0) * vec2f(u.camera.w, -1.0) * u.right.w;
        let rd = normalize(u.forward.xyz + u.right.xyz * s.x + u.up.xyz * s.y);
        // Tiles are small and bright, so the ball gets four samples
        if (i == 0 && length(cross(u.camera.xyz, rd)) < 1.02) { samples = 4; }
        sum += min(trace(u.camera.xyz, rd), vec3f(30.0));
    }
    return vec4f(sum / f32(samples), 1.0);
}
`;

const beamCode = common + /* wgsl */`
struct Beam {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) across: f32,
    @location(2) along: f32,
    @location(3) @interpolate(flat) color: vec3f,
    @location(4) @interpolate(flat) direction: vec3f,
    @location(5) @interpolate(flat) shape: vec3f,       // half width, its growth, length
}

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) id: u32) -> Beam {
    var out: Beam;
    out.position = vec4f(0.0, 0.0, -1.0, 1.0);      // clipped
    let count = arrayLength(&tiles);
    let lamp = id % ${LAMPS}u;
    let l = u.lamps[lamp].xyz;
    let index = id / ${LAMPS}u;
    var start = l;
    var strength = 1.0;
    if (index < count) {        // from a tile to the wall
        let tile = tiles[index];
        start = toWorld(tile.center);
        let n = toWorld(tile.normal);
        let facing = dot(n, normalize(l - start));
        if (facing < 0.04) { return out; }
        out.direction = reflect(normalize(start - l), n);
        let size = sqrt(tile.halfWidth * tile.halfHeight);
        out.shape = vec3f(size, size / length(l - start), roomDistance(start, out.direction));
        strength = 0.013 * sqrt(facing);
    } else {                    // from a lamp to the ball
        let d = length(l);
        out.direction = -l / d;
        out.shape = vec3f(0.09, 0.95 / d, d - 0.6);
        strength = 0.05;
    }
    out.color = u.colors[lamp].rgb * strength;
    let end = f32(v & 1u);
    out.across = f32((v >> 1u) & 1u) * 2.0 - 1.0;
    out.along = end * out.shape.z;
    let center = start + out.direction * out.along;
    let side = normalize(cross(out.direction, u.camera.xyz - center));
    out.world = center + side * out.across * (out.shape.x + out.shape.y * out.along);
    let r = out.world - u.camera.xyz;
    let w = dot(r, u.forward.xyz);
    out.position = vec4f(dot(r, u.right.xyz) / (u.camera.w * u.right.w), dot(r, u.up.xyz) / u.right.w, (w - 0.05) * 0.9, w);
    return out;
}

fn drift(p: vec3f) -> f32 {
    let q = p * 1.7 + vec3f(u.up.w * 0.11, -u.up.w * 0.07, u.up.w * 0.05);
    return 0.65 + 0.35 * sin(q.x + 1.7 * sin(q.y * 1.3 + q.z)) * sin(q.z * 1.4 + 1.3 * sin(q.x * 1.1 - q.y));
}

@fragment fn fs(in: Beam) -> @location(0) vec4f {
    let to = in.world - u.camera.xyz;
    let d = length(to);
    let rd = to / d;
    let ball = ballDistance(u.camera.xyz, rd);
    if (ball > 0.0 && ball < d) { discard; }
    // Haze scatters light mostly onwards, so beams that come towards you are brighter
    let c = -dot(rd, in.direction);
    let phase = 0.55 / pow(1.36 - 1.2 * c, 1.5) + 0.25;
    let edge = 1.0 - in.across * in.across;
    let width = in.shape.x + in.shape.y * in.along;
    let spread = in.shape.x / width;
    let near = smoothstep(0.2, 1.0, d / length(u.camera.xyz));
    let fade = exp(-in.along * 0.16);
    return vec4f(in.color * edge * edge * phase * spread * near * fade * drift(in.world) * u.forward.w, 0.0);
}
`;

const laserCode = common + /* wgsl */`
struct Segment { a: vec3f, spark: f32, b: vec3f, unused: f32, color: vec4f }
@group(0) @binding(2) var<storage, read> segments: array<Segment>;
struct Beam {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) across: f32,
    @location(2) toEnd: f32,
    @location(3) @interpolate(flat) id: u32,
    @location(4) @interpolate(flat) mirrored: u32,
}

// Each segment twice: as it is, and as the floor shows it
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) instance: u32) -> Beam {
    var out: Beam;
    out.id = instance / 2u;
    out.mirrored = instance & 1u;
    let s = segments[out.id];
    var a = s.a; var b = s.b;
    if (out.mirrored == 1u) { a.y = 2.0 * ROOM_MIN.y - a.y; b.y = 2.0 * ROOM_MIN.y - b.y; }
    let end = f32(v & 1u);
    out.across = f32((v >> 1u) & 1u) * 2.0 - 1.0;
    out.toEnd = (1.0 - end) * length(b - a);
    let center = mix(a, b, end);
    let side = normalize(cross(b - a, u.camera.xyz - center));
    out.world = center + side * out.across * max(0.03, length(center - u.camera.xyz) * 0.006);
    let r = out.world - u.camera.xyz;
    let w = dot(r, u.forward.xyz);
    out.position = vec4f(dot(r, u.right.xyz) / (u.camera.w * u.right.w), dot(r, u.up.xyz) / u.right.w, (w - 0.05) * 0.9, w);
    return out;
}

@fragment fn fs(in: Beam) -> @location(0) vec4f {
    let s = segments[in.id];
    let to = in.world - u.camera.xyz;
    let d = length(to);
    let rd = to / d;
    let ball = ballDistance(u.camera.xyz, rd);
    if (ball > 0.0 && ball < d - 0.03) { discard; }
    var strength = 1.0;
    if (in.mirrored == 1u) {
        let t = roomDistance(u.camera.xyz, rd);
        let p = u.camera.xyz + rd * t;
        if (p.y > ROOM_MIN.y + 0.001) { discard; }
        let again = ballDistance(p, vec3f(rd.x, -rd.y, rd.z));
        if (again > 0.0 && again < d - t - 0.03) { discard; }
        strength = 0.06 + 0.7 * pow(1.0 - max(-rd.y, 0.0), 5.0);
    }
    let x = in.across * in.across;
    // Brighter when it comes towards you
    let towards = 0.7 + 0.8 * pow(max(-dot(rd, normalize(s.b - s.a)), 0.0), 3.0);
    let core = exp(-x * 22.0) * 2.4 * towards * smoothstep(0.5, 3.5, d) + 0.22 * (1.0 - x) * (1.0 - x) * smoothstep(0.5, 3.5, d);
    let grain = 0.75 + 0.25 * sin(dot(in.world, vec3f(3.1, 4.3, 2.7)) - u.up.w * 0.8) * sin(dot(in.world, vec3f(-2.3, 1.9, 3.7)) + u.up.w * 0.5);
    let spark = 1.0 + s.spark * 5.0 * exp(-in.toEnd * 22.0);
    return vec4f(s.color.rgb * core * grain * spark * strength * (0.35 + 0.65 * min(u.forward.w, 2.0)), 0.0);
}
`;

// A beam swept so fast that it draws a sheet, with smoke drifting through it
const sheetCode = common + /* wgsl */`
struct Wedge { apex: vec4f, p: vec4f, q: vec4f, color: vec4f }
@group(0) @binding(2) var<storage, read> wedges: array<Wedge>;
struct Varying {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) @interpolate(flat) id: u32,
}
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) id: u32) -> Varying {
    let w = wedges[id];
    var corners = array<vec3f, 3>(w.apex.xyz, w.p.xyz, w.q.xyz);
    var out: Varying;
    out.id = id;
    out.world = corners[v];
    let r = out.world - u.camera.xyz;
    let z = dot(r, u.forward.xyz);
    out.position = vec4f(dot(r, u.right.xyz) / (u.camera.w * u.right.w), dot(r, u.up.xyz) / u.right.w, (z - 0.05) * 0.9, z);
    return out;
}
fn smoke(p: vec3f) -> f32 {
    var q = p * 0.9 + vec3f(u.up.w * 0.16, -u.up.w * 0.05, u.up.w * 0.1);
    var sum = 0.0; var size = 0.5;
    for (var i = 0; i < 4; i++) {
        q += 0.9 * sin(q.yzx * 1.3 + vec3f(1.7, 0.4, 2.9));
        sum += size * sin(q.x) * sin(q.y + 1.0) * sin(q.z + 2.0);
        q = q * 1.9; size *= 0.6;
    }
    return clamp(0.5 + sum * 1.1, 0.06, 1.3);
}
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let w = wedges[in.id];
    let to = in.world - u.camera.xyz;
    let d = length(to);
    let rd = to / d;
    let ball = ballDistance(u.camera.xyz, rd);
    if (ball > 0.0 && ball < d - 0.03) { discard; }
    let normal = normalize(cross(w.p.xyz - w.apex.xyz, w.q.xyz - w.apex.xyz));
    // The flatter you see it, the more haze you look through
    let depth = 1.0 / (abs(dot(normal, rd)) + 0.12);
    let away = length(in.world - w.apex.xyz);
    let near = smoothstep(0.1, 1.5, d);
    return vec4f(w.color.rgb * smoke(in.world) * depth * near * 0.34 / (away * 0.35 + 0.5) * (0.35 + 0.65 * min(u.forward.w, 2.0)), 0.0);
}
`;

const downCode = fullscreen + /* wgsl */`
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let px = 1.0 / vec2f(textureDimensions(source));
    var c = textureSampleLevel(source, smp, in.uv, 0.0).rgb * 4.0;
    for (var i = 0; i < 4; i++) {
        let o = vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0;
        c += textureSampleLevel(source, smp, in.uv + o * px, 0.0).rgb;
    }
    return vec4f(c / 8.0, 1.0);
}
`;

const upCode = fullscreen + /* wgsl */`
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let px = 1.0 / vec2f(textureDimensions(source));
    var c = vec3f(0.0);
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
        let w = f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
        c += textureSampleLevel(source, smp, in.uv + vec2f(f32(x), f32(y)) * px, 0.0).rgb * w;
    } }
    return vec4f(c * 0.8, 1.0);
}
`;

const finalCode = common + fullscreen + /* wgsl */`
@group(0) @binding(2) var scene: texture_2d<f32>;
@group(0) @binding(3) var bloom: texture_2d<f32>;
@group(0) @binding(4) var smp: sampler;
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    var c = textureSampleLevel(scene, smp, in.uv, 0.0).rgb;
    c += textureSampleLevel(bloom, smp, in.uv, 0.0).rgb * 0.07 * u.ball.z;
    let q = in.uv - 0.5;
    c *= 1.0 - dot(q, q) * 0.7;
    // Let very bright colors run to white, as film does
    let peak = max(c.r, max(c.g, c.b));
    c = mix(c, vec3f(peak), smoothstep(1.5, 14.0, peak) * 0.75);
    c = clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
    c = pow(c, vec3f(1.0 / 2.2));
    let grain = fract(sin(dot(in.position.xy, vec2f(12.9898, 78.233)) + u.up.w) * 43758.5453);
    return vec4f(c + (grain - 0.5) * 0.015, 1.0);
}
`;

// ---------------------------------------------------------------- Camera, input and state

const camera = { yaw: 0.12, pitch: -0.12, distance: 5.2, wanted: 5.2, drift: 1, sway: Math.PI / 0.12 };
const pointer = { down: false, x: 0, y: 0 };
const ball = { angle: 0, speed: params.speed.value, spinning: true };
const lampOn = [true, false, false, false], lampLevel = [1, 0, 0, 0];      // one pin spot, as in most clubs
let lasersOn = true, laserLevel = 1, strobeOn = true;
let palette = 0, basis = null;
const colors = PALETTES[0].map(c => [...c]), laserColors = LASER_COLORS[0].map(c => [...c]);

canvas.addEventListener("mousedown", e => { pointer.down = true; pointer.x = e.clientX; pointer.y = e.clientY; });
canvas.addEventListener("mouseup", () => { pointer.down = false; });
canvas.addEventListener("blur", () => { pointer.down = false; });
canvas.addEventListener("mousemove", e => {
    if (pointer.down) {
        camera.yaw -= (e.clientX - pointer.x) * 0.006;
        camera.pitch += (e.clientY - pointer.y) * 0.006;
        camera.drift = 0;
    }
    pointer.x = e.clientX; pointer.y = e.clientY;
});
canvas.addEventListener("wheel", e => {
    camera.wanted = Math.min(6.2, Math.max(1.8, camera.wanted * (1 - e.deltaY * 0.08)));
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key >= "1" && key <= String(COLORED)) lampOn[Number(key) - 1] = !lampOn[Number(key) - 1];
    else if (key === " ") ball.spinning = !ball.spinning;
    else if (key === "c") palette = (palette + 1) % PALETTES.length;
    else if (key === "l") lasersOn = !lasersOn;
    else if (key === "s") strobeOn = !strobeOn;
    else if (key === "m") music.muted = !music.muted;
    else if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
});

function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function normalize(v) { const l = Math.hypot(...v); return v.map(x => x / l); }

function update(dt) {
    // The motor takes a moment to stop and start
    ball.speed += ((ball.spinning ? params.speed.value : 0) - ball.speed) * Math.min(1, dt * 2);
    ball.angle = (ball.angle + ball.speed * dt) % (2 * Math.PI);

    camera.drift += ((pointer.down ? 0 : 1) - camera.drift) * Math.min(1, dt * 0.5);
    // Sway, but stay in front of the stage
    camera.sway += dt * camera.drift;
    camera.yaw += dt * 0.035 * Math.cos(camera.sway * 0.12) * camera.drift;
    camera.distance += (camera.wanted - camera.distance) * Math.min(1, dt * 7);
    // Stay between the floor and the ceiling
    const lowest = Math.asin(Math.max(-0.99, (ROOM_MIN[1] + 0.3) / camera.distance));
    const highest = Math.asin(Math.min(0.99, (ROOM_MAX[1] - 0.3) / camera.distance));
    camera.pitch = Math.min(highest, Math.max(lowest, camera.pitch));
    const cp = Math.cos(camera.pitch);
    const out = [Math.sin(camera.yaw) * cp, Math.sin(camera.pitch), Math.cos(camera.yaw) * cp];
    const forward = out.map(x => -x), right = normalize(cross(forward, [0, 1, 0]));
    basis = { position: out.map(x => x * camera.distance), forward, right, up: cross(right, forward) };

    const k = Math.min(1, dt * 3);
    colors.forEach((c, i) => {
        lampLevel[i] += ((lampOn[i] ? 1 : 0) - lampLevel[i]) * Math.min(1, dt * 8);
        c.forEach((x, j) => { c[j] = x + (PALETTES[palette][i][j] - x) * k; });
    });
    laserColors.forEach((c, i) => c.forEach((x, j) => { c[j] = x + (LASER_COLORS[palette][i][j] - x) * k; }));
    laserLevel += ((lasersOn ? 1 : 0) - laserLevel) * Math.min(1, dt * 8);
}

// ---------------------------------------------------------------- Music

// Minimal techno, made from scratch when the sketch starts. score() says what happens
// on each sixteenth. The sound schedules it ahead of time and the lights read it as it is
// heard, so they cannot drift apart.
const SR = 48000, STEP = 5714;      // samples in a sixteenth: 126 BPM
const BARS = 40;                    // groove 0, more 8, break 16, build 20, peak 24
const LOOKAHEAD = 0.35;             // seconds

let seed = 7;
const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
const make = (length, fn) => Float32Array.from({ length }, (_, i) => fn(i / SR) * Math.min(1, i / 24, (length - i) / 400));
const hz = note => 440 * 2 ** ((note - 69) / 12);
function lowpass(cutoff, resonance) {       // a state variable filter; the cutoff can move
    let low = 0, band = 0;
    return (x, t) => {
        const f = 2 * Math.sin(Math.PI * Math.min(7000, cutoff(t)) / SR);
        low += f * band;
        band += f * (x - low - resonance * band);
        return low;
    };
}
function highpass(amount) { let last = 0; return x => { last += (x - last) * amount; return x - last; }; }
const saw = (f, t) => 2 * ((f * t) % 1) - 1;

function makeStab(notes) {
    const filter = lowpass(t => 260 + 2300 * Math.exp(-t * 13), 0.45);
    const waves = notes.flatMap(n => [hz(n) * 0.996, hz(n) * 1.004]);
    return make(20000, t => filter(waves.reduce((sum, f) => sum + saw(f, t + 0.3), 0) / waves.length, t) * Math.exp(-t * 8) * 1.5);
}
function makeSounds() {
    const hat = highpass(0.6), open = highpass(0.55), clapHigh = highpass(0.12), riseHigh = highpass(0.2);
    const clapLow = lowpass(() => 3200, 0.7), rumble = lowpass(() => 130, 1), rise = lowpass(t => 300 + 5500 * (t / 3.8) ** 2, 0.4);
    const blip = f => make(9000, t => Math.sin(2 * Math.PI * f * t + 2.2 * Math.exp(-t * 40) * Math.sin(4 * Math.PI * f * t)) * Math.exp(-t * 26));
    return {
        kick: make(15000, t => Math.tanh(1.7 * Math.sin(2 * Math.PI * (46 * t + 4.6 * (1 - Math.exp(-36 * t)))) * Math.exp(-8.5 * t))),
        rumble: make(5600, t => rumble(Math.sin(2 * Math.PI * hz(31) * t) + 0.5 * noise(), t) * Math.min(1, t * 60) * Math.exp(-t * 9)),
        tick: make(2200, t => hat(noise()) * Math.exp(-t * 130)),
        open: make(9000, t => open(noise()) * Math.exp(-t * 24)),
        clap: make(11000, t => clapHigh(clapLow(noise(), t)) * (t < 0.03 ? 1 - (t % 0.01) * 75 : Math.exp(-(t - 0.03) * 20)) * 1.6),
        stabA: makeStab([55, 58, 62, 65]), stabB: makeStab([53, 56, 60, 63]),
        rise: make(STEP * 32, t => riseHigh(rise(noise(), t)) * (t / 3.8) ** 2),
        ...Object.fromEntries([67, 70, 72, 74, 79].map(n => ["blip" + n, blip(hz(n))])),
    };
}

const BLIPS = [67, 0, 0, 74, 0, 0, 70, 0, 0, 79, 0, 0, 72, 0, 67, 0];
const barOf = step => Math.floor(step / 16) % BARS;
const stabOn = step => step >= 0 && [3, 6, 11].includes(step % 16) && !(step % 16 === 11 && barOf(step) % 2 === 0);
const blipOn = step => step >= 0 && barOf(step) >= 8 && BLIPS[step % 16] > 0;

function score(step) {
    const bar = barOf(step), s = step % 16, onBeat = s % 4 === 0;
    const quiet = bar >= 16 && bar < 24, build = bar >= 20 && bar < 24, peak = bar >= 24;
    const sounds = [], lasers = [0, 0, 0, 0];
    const play = (name, gain, pan = 0, late = 0) => sounds.push({ name, gain, pan, late });
    const fire = (head, level) => { lasers[head % 4] = Math.max(lasers[head % 4], level); };
    const swing = s % 2 ? 420 : 0;
    const gap = bar === 23 && s >= 12;      // a breath before the drop
    let kick = 0, strobe = 0;

    if (onBeat && !gap && (!quiet || bar >= 22)) { kick = 1; play("kick", 0.85); }
    if (!onBeat && !quiet) play("rumble", [0, 0.55, 0.8, 0.65][s % 4]);
    if (!gap) play("tick", (s % 4 === 2 ? 0.1 : 0.055) + 0.03 * ((step * 7) % 5) / 5, 0.3, swing);
    if (s % 4 === 2 && !quiet && (bar >= 4)) play("open", 0.13, -0.15);
    if ((s === 4 || s === 12) && bar >= 8 && !quiet) play("clap", 0.34);
    if (build && !gap && (bar < 22 ? onBeat : s % 2 === 0)) play("clap", 0.06 + 0.05 * (bar - 20));
    if (bar === 22 && s === 0) play("rise", 0.3);

    // Stabs and blips, with their echoes three sixteenths apart
    for (let k = 0; k < 4; k++) {
        const from = step - 3 * k, side = k ? (k % 2 ? 0.7 : -0.7) : 0;
        if (gap) break;
        if (stabOn(from)) {
            play(barOf(from) % 8 >= 6 ? "stabB" : "stabA", 0.42 * 0.5 ** k, side, swing);
            fire(from + k, 0.5 ** (k * 0.6));
            fire(from + k + 2, 0.5 ** (k * 0.6));
        }
        if (blipOn(from)) {
            play("blip" + BLIPS[from % 16], 0.13 * 0.5 ** k, 0.4 - side, swing);
            fire(from * 3 + k, 0.7 * 0.5 ** k);
        }
    }
    // The floor lasers and the ceiling lasers take turns on the beat
    if (kick && peak) { fire(step / 4 % 2, 0.9); fire(step / 4 % 2 + 2, 0.9); }
    if (build && !gap && s % 2 === 0) fire(step / 2, 0.8);

    // Never more than once a beat. That is 2.1 flashes a second: over 3 can cause seizures
    if (onBeat && !gap) {
        if (peak || build) strobe = s === 4 || s === 12 ? 1 : 0.55;
        else if (quiet) strobe = s === 0 ? 0.7 : 0;
        else strobe = s === 4 || s === 12 ? 0.75 : 0;
    }
    return { sounds, lasers, kick, strobe };
}

const music = { audio: null, master: null, buffers: {}, muted: false, start: null, next: 0, position: 0, offset: 0, samples: 0 };

function startMusic() {
    if (typeof AudioContext === "undefined") return;
    const audio = music.audio = new AudioContext();
    music.master = audio.createGain();
    music.master.gain.value = params.volume.value;
    const limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    music.master.connect(limiter).connect(audio.destination);
    for (const [name, data] of Object.entries(makeSounds())) {
        const buffer = audio.createBuffer(1, data.length, SR);
        buffer.getChannelData(0).set(data);
        music.buffers[name] = buffer;
    }
    audio.resume().catch(e => console.warn("No sound: " + e.message));
}

function runMusic(ms, dt) {
    const { audio } = music;
    if (!audio || audio.state !== "running") {      // the lights still run without sound
        music.position += dt * SR;
        return;
    }
    // currentTime moves in blocks. Average its distance from the frame clock.
    const now = audio.currentTime, offset = now - ms / 1000;
    if (Math.abs(offset - music.offset) > 0.05) music.samples = 0;
    music.offset += (offset - music.offset) * Math.max(0.01, 1 / ++music.samples);
    if (music.start === null) {
        music.next = Math.ceil(music.position / STEP);
        music.start = now + 0.15 - music.next * STEP / SR;
    }
    music.master.gain.value = music.muted ? 0 : params.volume.value;
    music.position = Math.max(0, (ms / 1000 + music.offset - params.visualDelay.value / 1000 - music.start) * SR);
    for (; music.start + music.next * STEP / SR < now + LOOKAHEAD; music.next++) {
        const at = music.start + music.next * STEP / SR;
        if (at < now + 0.005) continue;             // after a stall, leave it out rather than play it late
        for (const { name, gain, pan, late } of score(music.next).sounds) {
            const source = audio.createBufferSource(), level = audio.createGain(), panner = audio.createStereoPanner();
            source.buffer = music.buffers[name];
            level.gain.value = gain;
            panner.pan.value = pan;
            source.connect(level).connect(panner).connect(music.master);
            source.onended = () => { source.disconnect(); level.disconnect(); panner.disconnect(); };
            source.start(at + late / SR);
        }
    }
}

// How bright everything is now: each event fades from the moment it is heard
const lights = { kick: 0, strobe: 0, lasers: [0, 0, 0, 0] };
function readLights() {
    lights.kick = lights.strobe = 0;
    lights.lasers.fill(0);
    const current = Math.floor(music.position / STEP);
    for (let step = Math.max(0, current - 7); step <= current; step++) {
        const age = (music.position - step * STEP) / SR, now = score(step);
        lights.kick = Math.max(lights.kick, now.kick * Math.exp(-age * 7));
        lights.strobe = Math.max(lights.strobe, now.strobe * Math.exp(-((age / 0.075) ** 2)));
        now.lasers.forEach((level, h) => { lights.lasers[h] = Math.max(lights.lasers[h], level * Math.exp(-age * 5)); });
    }
}

// ---------------------------------------------------------------- Lasers

// The show is a list of looks, a few bars each. Lasers work in pairs, left mirroring right.
// Every beam is followed until it ends. Where one meets the ball it bounces off the tiles it
// hits. It has a width, so at an edge it is shared between two, and one reflection fades
// into the next as the ball turns.
const beams = { segments: new Float32Array(HEADS.length * SHEET_RAYS * 5 * 12), count: 0,
    dots: new Float32Array(HEADS.length * SHEET_RAYS * 4 * 8), lit: 0,
    wedges: new Float32Array(HEADS.length * SHEET_RAYS * 16), sheets: 0,
    heads: new Float32Array(HEADS.length * 4),
};

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a, d, t) => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
const reflect = (d, n) => along(d, n, -2 * dot(d, n));
const wallDistance = (p, d) => Math.min(...d.map((x, i) => Math.abs(x) < 1e-6 ? 1e9 : ((x > 0 ? ROOM_MAX : ROOM_MIN)[i] - p[i]) / x));

const BEAM_RADIUS = 0.022;
function tilesHit(made, hit) {          // [normal, share of the beam] for each tile
    const c = Math.cos(ball.angle), s = Math.sin(ball.angle), found = [];
    const p = [c * hit[0] + s * hit[2], hit[1], c * hit[2] - s * hit[0]];
    const first = Math.floor(Math.acos(Math.max(-1, Math.min(1, p[1]))) / Math.PI * BANDS - 0.5);
    const turn = (Math.atan2(p[2], p[0]) / (2 * Math.PI) + 1) % 1;
    const overlap = (x, half) => Math.min(1, Math.max(0, (half + BEAM_RADIUS - Math.abs(x)) / (2 * BEAM_RADIUS)));
    for (let b = Math.max(0, first); b <= Math.min(BANDS - 1, first + 1); b++) {
        const start = made.bands[b * 2], count = made.bands[b * 2 + 1];
        const column = Math.floor(turn * count - 0.5) + count;
        for (let i = 0; i < 2; i++) {
            const t = made.tiles.subarray((start + (column + i) % count) * 8, (start + (column + i) % count) * 8 + 8);
            const q = [p[0] - t[0], p[1] - t[1], p[2] - t[2]], side = normalize([t[2], 0, -t[0]]);
            const share = overlap(dot(q, side), t[3]) * overlap(dot(q, cross(t, side)), t[7]);
            if (share > 0.03) found.push([[c * t[4] - s * t[6], t[5], c * t[6] + s * t[4]], share]);
        }
    }
    return found;
}

// Ten sections of four bars. hold: how much light stays on between the hits
const SHOW = ["fans", "chase", "cross", "tunnel", "sheet", "rise", "fans", "cross", "tunnel", "both"];
const HOLD = { fans: 0.25, chase: 0, cross: 0.2, tunnel: 0.35, sheet: 0.6, rise: 0.15, both: 0.35 };

// What one laser draws: directions as slopes, x and y for each unit towards the audience
function figure(look, pair, side, beat, busy) {
    const low = pair < 2, inner = pair % 2 === 1, sweep = Math.sin(beat * Math.PI / 8);
    const level = low ? 0.27 : -0.2, up = low ? 1 : -1;
    const spread = (count, fn) => Array.from({ length: count }, (_, i) => fn(i / (count - 1) * 2 - 1));
    const fan = (x, y, width, slant = 0, count = RAYS) => spread(count, k => [side * (x + k * width), y + k * slant]);
    const sheet = (y, width) => ({ sheet: true, rays: spread(SHEET_RAYS, k => [k * width - side * 0.15, y]) });
    switch (look) {
        case "fans":       // the stage alone at first; the truss joins in after the drop
            if (!low && !busy) return null;
            return { rays: fan(0.05, low ? 0.36 + 0.1 * sweep : -0.12, low ? 0.42 : 0.22, 0, low ? RAYS : 5) };
        case "chase": return { rays: fan(-0.15 + 0.15 * sweep, level, 0.05, 0.24) };
        case "cross": // narrow upright fans that swing through each other
            if (!low && !busy) return null;
            return { rays: fan(-0.42 * sweep, low ? 0.34 : -0.1, 0.015, low ? 0.2 : 0.1, 5) };
        case "tunnel":
            if (!inner) return low ? null : { rays: fan(0.1 + 0.15 * sweep, -0.05, 0.12, 0, 5) };
            if (!low) return null;
            return { sheet: true, rays: spread(SHEET_RAYS, k => [side * (0.3 + 0.08 * sweep) + 0.15 * Math.cos(k * Math.PI),
                0.3 + 0.15 * Math.sin(k * Math.PI)]) };
        case "sheet": return low !== inner ? sheet(level + 0.13 * sweep * up, 0.75) : null;
        case "rise": return { rays: fan(0, level + 0.1 * up, 0.55 - 0.032 * (beat % 16)) };     // closing in
        default: return low !== inner ? sheet(level + 0.13 * sweep * up, 0.75) : { rays: fan(-0.15 + 0.15 * sweep, level, 0.05, 0.24, 5) };
    }
}

function aimLasers(made) {
    beams.count = beams.lit = beams.sheets = 0;
    beams.heads.fill(0);
    const segment = (a, b, color, level, spark) => {
        beams.segments.set([...a, spark, ...b, 0, ...color.map(x => x * level), 0], beams.count++ * 12);
    };
    const beat = music.position / STEP / 4, section = Math.floor(beat / 16) % SHOW.length, look = SHOW[section];
    HEADS.forEach((head, h) => {
        const pair = h >> 1, drawn = figure(look, pair, h % 2 ? 1 : -1, beat, section >= 6);
        const level = Math.max(lights.lasers[pair], HOLD[look]) * params.lasers.value * laserLevel;
        if (!drawn || level < 0.02) return;
        // One color at a time, and both when it gets busy
        const color = laserColors[section >= 6 ? pair >> 1 : (section >> 1) % 2];
        beams.heads.set(color.map(x => x * level), h * 4);
        const window = [head[0], head[1], head[2] + 0.2];
        const land = (from, direction, power) => {
            const end = along(from, direction, wallDistance(from, direction) * 0.9999);
            segment(from, end, color, power, 0);
            beams.dots.set([...end, 0, ...color.map(c => c * power), 0], beams.lit++ * 8);
        };
        let last = null;
        for (const [x, y] of drawn.rays) {
            const d = normalize([x, y, 1]);
            const b = dot(window, d), inside = b * b - dot(window, window) + 1;
            let end;
            if (inside > 0) {
                end = along(window, d, -b - Math.sqrt(inside));
                if (!drawn.sheet) segment(window, end, color, level, 1);
                for (const [normal, share] of tilesHit(made, end)) {
                    const out = reflect(d, normal);
                    if (dot(out, end) > 0) land(along(end, end, 0.001), out, level * share * (drawn.sheet ? 0.35 : 0.6));
                }
            } else if (drawn.sheet) end = along(window, d, wallDistance(window, d) * 0.9999);
            else land(window, d, level);
            if (drawn.sheet && last) {
                beams.wedges.set([...window, 0, ...last.end, 0, ...end, 0, ...color.map(c => c * level), 0], beams.sheets++ * 16);
                // The line it draws, except where it jumps from the ball to the wall
                if (last.ball === inside > 0) segment(last.end, end, color, level * 0.7, 0);
            }
            last = { end, ball: inside > 0 };
        }
    });
}

// ---------------------------------------------------------------- Main

async function main() {
    if (!navigator.gpu) throw new Error("Disco ball needs WebGPU: use `mgfx run`, not `mgfx render`");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const HDR = "rgba16float";
    const add = { operation: "add", srcFactor: "one", dstFactor: "one" };
    const render = (code, targetFormat, blend, topology = "triangle-list") => {
        const module = device.createShaderModule({ code });
        const output = blend ? { format: targetFormat, blend } : { format: targetFormat };
        return device.createRenderPipeline({
            layout: "auto",
            vertex: { module, entryPoint: "vs" },
            fragment: { module, entryPoint: "fs", targets: [output] },
            primitive: { topology },
        });
    };
    // Resources by binding number; an automatic layout has only the bindings a shader uses
    const group = (pipeline, resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: Object.entries(resources).map(([binding, resource]) => ({ binding: Number(binding), resource })),
    });
    const storage = array => {
        const buffer = device.createBuffer({ size: array.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(buffer, 0, array);
        return { buffer };
    };

    const made = makeTiles();
    const tiles = storage(made.tiles), bands = storage(made.bands);
    const data = new Float32Array((5 + 2 * LAMPS + 2 * HEADS.length) * 4);
    const uniforms = { buffer: device.createBuffer({
        size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }) };
    const dynamic = array => ({ buffer: device.createBuffer({
        size: array.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    }) });
    const segments = dynamic(beams.segments), dots = dynamic(beams.dots), wedges = dynamic(beams.wedges);
    const smp = device.createSampler({
        magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge",
    });

    const both = { color: add, alpha: add };
    const scenePipeline = render(sceneCode, HDR), beamPipeline = render(beamCode, HDR, both, "triangle-strip");
    const laserPipeline = render(laserCode, HDR, both, "triangle-strip");
    const downPipeline = render(downCode, HDR), upPipeline = render(upCode, HDR, both);
    const finalPipeline = render(finalCode, format);
    const sceneGroup = group(scenePipeline, { 0: uniforms, 1: tiles, 2: bands, 3: dots });
    const beamGroup = group(beamPipeline, { 0: uniforms, 1: tiles });
    const sheetPipeline = render(sheetCode, HDR, both), sheetGroup = group(sheetPipeline, { 0: uniforms, 2: wedges });
    const laserGroup = group(laserPipeline, { 0: uniforms, 2: segments });

    // Everything that depends on the window's size
    let targets = null;
    function resize(width, height) {
        const w = Math.max(64, Math.round(width * params.quality.value));
        const h = Math.max(64, Math.round(height * params.quality.value));
        if (targets && targets.w === w && targets.h === h) return;
        if (targets) targets.textures.forEach(t => t.destroy());
        const textures = [];
        for (let i = 0; i <= BLOOM_LEVELS; i++) textures.push(device.createTexture({
            size: [Math.max(1, w >> i), Math.max(1, h >> i)], format: HDR,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        }));
        const views = textures.map(t => t.createView());
        targets = {
            w, h, textures, views,
            down: views.slice(0, -1).map(v => group(downPipeline, { 0: v, 1: smp })),
            up: views.map(v => group(upPipeline, { 0: v, 1: smp })),
            final: group(finalPipeline, { 0: uniforms, 2: views[0], 3: views[1], 4: smp }),
        };
    }

    function draw(encoder, view, loadOp, ...calls) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{
            view, loadOp, storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }] });
        for (const [pipeline, bindings, vertices = 3, instances = 1] of calls) {
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, bindings);
            pass.draw(vertices, instances);
        }
        pass.end();
    }

    let time = 0, last;
    function frame(ms) {
        const dt = last === undefined ? 1 / 60 : Math.min(0.05, Math.max(0, (ms - last) / 1000));
        last = ms;
        time += dt;
        update(dt);
        runMusic(ms, dt);
        readLights();
        aimLasers(made);

        const surface = context.getCurrentTexture();
        resize(surface.width || canvas.width, surface.height || canvas.height);

        const { position, forward, right, up } = basis;
        data.set([
            ...position, canvas.width / canvas.height, ...right, TAN_HALF_FOV, ...up, time,
            ...forward, params.haze.value,
            Math.cos(ball.angle), Math.sin(ball.angle), params.glow.value, beams.lit,
            ...LAMP_POSITIONS.flatMap(p => [...p, 0]),
            // The lamps breathe with the kick drum
            ...colors.flatMap((c, i) => [...c.map(x => x * lampLevel[i] * params.lamps.value * (0.3 + 0.35 * lights.kick)), 0]),
            ...[0.86, 0.93, 1].map(x => x * 3 * lights.strobe * params.strobe.value * (strobeOn ? 1 : 0)), 0,
            ...HEADS.flatMap(p => [...p, params.spots.value]), ...beams.heads,
        ]);
        device.queue.writeBuffer(segments.buffer, 0, beams.segments);
        device.queue.writeBuffer(dots.buffer, 0, beams.dots);
        device.queue.writeBuffer(wedges.buffer, 0, beams.wedges);
        device.queue.writeBuffer(uniforms.buffer, 0, data);

        const encoder = device.createCommandEncoder();
        const { views } = targets;
        draw(encoder, views[0], "clear",
            [scenePipeline, sceneGroup], [beamPipeline, beamGroup, 4, (made.count + 1) * LAMPS],
            [sheetPipeline, sheetGroup, 3, beams.sheets], [laserPipeline, laserGroup, 4, beams.count * 2]);
        for (let i = 0; i < BLOOM_LEVELS; i++) draw(encoder, views[i + 1], "clear", [downPipeline, targets.down[i]]);
        for (let i = BLOOM_LEVELS; i > 1; i--) draw(encoder, views[i - 1], "load", [upPipeline, targets.up[i]]);
        draw(encoder, surface.createView(), "clear", [finalPipeline, targets.final]);
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    startMusic();
    requestAnimationFrame(frame);
}

window.title = "Disco ball";
main().catch(e => console.error(e.message));
