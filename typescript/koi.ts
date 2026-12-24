// Koi pond. Click or drag to call the fish. Space pauses the water.
const tau = 2 * Math.PI;
const cream = "#fff4d9", red = "#f64724", gold = "#ffb527", ink = "#162637";

interface Koi extends MGFX.Point {
    heading: number;
    size: number;
    body: string;
    spots: string;
}

// Positions are fractions of the viewport, so resizing keeps the fish in view.
const school: Koi[] = [
    { x: .30, y: .32, heading: -.62, size: 1.12, body: cream, spots: red },
    { x: .60, y: .26, heading: .38, size: .73, body: gold, spots: red },
    { x: .70, y: .59, heading: 2.12, size: 1.27, body: red, spots: cream },
    { x: .42, y: .73, heading: 3.45, size: .89, body: cream, spots: ink },
    { x: .40, y: .51, heading: -.27, size: .55, body: gold, spots: cream },
];

let seconds = 0;
let paused = false;
let dragging = false;
let ripple: (MGFX.Point & { start: number }) | undefined;

function disturb(e: MGFX.Mouse) {
    ripple = { x: e.clientX / canvas.width, y: e.clientY / canvas.height, start: seconds };
}

canvas.addEventListener("pointerdown", e => { dragging = true; disturb(e); });
canvas.addEventListener("pointermove", e => {
    if (dragging && ripple) {
        ripple.x = e.clientX / canvas.width;
        ripple.y = e.clientY / canvas.height;
    }
});
canvas.addEventListener("pointerup", () => { dragging = false; });
window.addEventListener("blur", () => { dragging = false; });
window.addEventListener("keydown", e => {
    if (e.key === " " && !e.repeat) paused = !paused;
});

function swim(fish: Koi, index: number, dt: number, width: number, height: number) {
    // Each fish aims just ahead on its own orbit. Smaller fish swim faster.
    const phase = seconds * .38 + index * tau / school.length - 1.5;
    const center = ripple ?? { x: .5, y: .5 };
    const radius = ripple ? 45 + index * 12 : 200;
    // Leave room to turn even when the pointer is at the water's edge.
    const aim = (position: number, extent: number) => Math.max(100, Math.min(extent - 100, position));
    let dx = aim(center.x * width + radius * Math.cos(phase), width) - fish.x * width;
    let dy = aim(center.y * height + radius * .85 * Math.sin(phase), height) - fish.y * height;
    for (const other of school) {
        if (other === fish) continue;
        const x = (fish.x - other.x) * width, y = (fish.y - other.y) * height;
        const distance = Math.hypot(x, y);
        const push = Math.max(0, 60 * (fish.size + other.size) - distance);
        dx += 4 * push * x / (distance || 1);
        dy += 4 * push * y / (distance || 1);
    }
    const turn = Math.atan2(dy, dx) - fish.heading;
    const shortest = Math.atan2(Math.sin(turn), Math.cos(turn));
    fish.heading += Math.max(-2.4 * dt, Math.min(2.4 * dt, shortest));
    const speed = Math.min(ripple ? 105 : 72, 22 + Math.hypot(dx, dy) * .65);
    const step = dt * speed / Math.sqrt(fish.size);
    fish.x += Math.cos(fish.heading) * step / width;
    fish.y += Math.sin(fish.heading) * step / height;
}

function oval(x: number, y: number, rx: number, ry: number, angle: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, tau);
    ctx.fill();
}

function drawKoi(fish: Koi, index: number, width: number, height: number) {
    ctx.save();
    ctx.translate(fish.x * width, fish.y * height);
    ctx.rotate(fish.heading);
    ctx.scale(fish.size, fish.size);

    // In local coordinates the nose points right. The tail lags behind the body.
    const phase = seconds * 4 / fish.size + index;
    const bend = 12 * Math.sin(phase), tail = 29 * Math.sin(phase - .85);
    oval(-9, 10, 78, 20, 0, "rgba(0,20,35,.30)");
    ctx.fillStyle = "rgba(255,244,215,.78)";
    ctx.beginPath();
    ctx.moveTo(-51, bend);
    ctx.quadraticCurveTo(-75, tail - 24, -98, tail - 19);
    ctx.quadraticCurveTo(-79, tail, -98, tail + 19);
    ctx.quadraticCurveTo(-75, tail + 24, -51, bend);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255,255,255,.55)";
    ctx.beginPath();
    for (let ray = -4; ray <= 4; ray++) {
        ctx.moveTo(-63, bend);
        ctx.lineTo(-86 - Math.abs(ray) * 2, tail + ray * 4);
    }
    ctx.stroke();
    for (const side of [-1, 1]) {
        oval(5, side * 23, 21, 8, side * (-.68 + .18 * Math.sin(phase)), "rgba(255,237,200,.79)");
        oval(-35, bend + side * 10, 14, 5, side * -.6, "rgba(255,237,200,.66)");
    }

    const body = new Path2D();
    body.moveTo(61, 0);
    body.bezierCurveTo(58, -35, -4, -26, -65, bend - 4);
    body.lineTo(-65, bend + 4);
    body.bezierCurveTo(-4, 26, 58, 35, 61, 0);
    body.closePath();
    ctx.fillStyle = fish.body;
    ctx.fill(body);
    ctx.save();
    ctx.clip(body);
    oval(36, -4, 15, 13, .2, fish.spots);
    oval(15, 16, 20, 13, -.48, fish.spots);
    oval(-11, -9, 19, 17, -.5, fish.spots);
    oval(-39, bend + 7, 11, 12, 0, fish.spots);
    if (index % 2 === 0) {
        oval(4, -15, 8, 7, 0, ink);
        oval(-26, 6, 8, 6, .3, ink);
    }
    const sheen = ctx.createLinearGradient(0, -23, 0, 23);
    sheen.addColorStop(0, "rgba(60,12,16,.22)");
    sheen.addColorStop(.42, "rgba(255,252,205,.20)");
    sheen.addColorStop(1, "rgba(40,5,0,.32)");
    ctx.fillStyle = sheen;
    ctx.fillRect(-70, -36, 140, 72);
    // Thin overlapping scales stay inside the silhouette as the tail flexes.
    ctx.strokeStyle = "rgba(255,249,221,.34)";
    ctx.lineWidth = .8;
    ctx.beginPath();
    for (let row = -3; row <= 3; row++) {
        for (let x = -51 + (row % 2) * 4; x < 20; x += 8) {
            const y = row * 6 + bend * Math.max(0, -x / 65);
            ctx.moveTo(x, y - 3);
            ctx.quadraticCurveTo(x - 5, y, x, y + 3);
        }
    }
    ctx.stroke();
    ctx.restore();
    for (const side of [-1, 1]) {
        oval(48, side * 12, 3.4, 2.6, 0, ink);
        oval(49, side * 12 - .5, .85, .85, 0, cream);
    }
    oval(-13, bend * .28, 22, 2.6, -bend / 60, "rgba(255,250,220,.54)");
    ctx.restore();
}

function lily(x: number, y: number, radius: number, angle: number, bloom = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(radius, radius);
    oval(.07, .14, 1.04, 1.04, 0, "rgba(1,26,38,.44)");
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 1, .2, tau - .2);
    ctx.closePath();
    ctx.fillStyle = bloom ? "#399379" : "#257265";
    ctx.fill();
    ctx.lineWidth = .018;
    ctx.strokeStyle = "rgba(181,226,137,.38)";
    ctx.stroke();
    for (let i = 1; i < 12; i++) {
        const a = i * tau / 12;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(.9 * Math.cos(a), .9 * Math.sin(a));
        ctx.stroke();
    }
    if (bloom) {
        for (let i = 0; i < 9; i++) {
            ctx.rotate(tau / 9);
            oval(.31, 0, .34, .135, 0, "#ffafbb");
            oval(.22, 0, .23, .102, .3, "#fff1ea");
        }
        oval(0, 0, .14, .14, 0, gold);
    }
    ctx.restore();
}

let previous: number | undefined;
function pond(ms: number) {
    const dt = paused ? 0 : Math.min(.05, (ms - (previous ?? ms)) / 1000);
    previous = ms;
    seconds += dt;
    if (ripple && !dragging && seconds - ripple.start > 5) ripple = undefined;
    // Keep the shorter side 600 drawing units across at every resolution.
    const scale = Math.min(canvas.width, canvas.height) / 600;
    const w = canvas.width / scale, h = canvas.height / scale;
    ctx.save();
    ctx.scale(scale, scale);
    const water = ctx.createLinearGradient(0, 0, w * .5, h);
    water.addColorStop(0, "#208e8a");
    water.addColorStop(.5, "#09536a");
    water.addColorStop(1, "#07263f");
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 170; i++) {
        const x = ((i * .618034) % 1) * w + 9 * Math.sin(seconds + i);
        const y = ((i * i * .1357) % 1) * h;
        oval(x, y, 1 + i % 4, .8, -.2, "rgba(177,246,224,.29)");
    }

    school.forEach((fish, i) => swim(fish, i, dt, w, h));
    school.forEach((fish, i) => drawKoi(fish, i, w, h));
    const source = ripple ?? { x: .55, y: .47, start: -1 };
    for (let i = 0; i < 3; i++) {
        const t = ((seconds - source.start + i) % 3) / 3;
        ctx.strokeStyle = `rgba(182,251,242,${(1 - t) * (ripple ? .72 : .27)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(source.x * w, source.y * h, 5 + t * 143, 0, tau);
        ctx.stroke();
    }

    lily(9, h - 126, 61, -.9);
    lily(131, h - 4, 68, 3.8);
    lily(52, h - 63, 61, -.2, true);
    lily(w - 147, 6, 53, 2);
    lily(w - 8, 118, 49, 2.6);
    lily(w - 60, 42, 69, 1.8, true);
    ctx.restore();
    requestAnimationFrame(pond);
}

requestAnimationFrame(pond);
