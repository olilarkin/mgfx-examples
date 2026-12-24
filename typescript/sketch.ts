// Move the pointer to bend the spiral. Space reverses it.
const pointer: MGFX.Point = { x: canvas.width / 2, y: canvas.height / 2 };
const speed = mgfx.param("speed", { default: 1, min: 0, max: 5 });
let direction = 1;
canvas.addEventListener("pointermove", event => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
});
window.addEventListener("keydown", event => {
    if (event.key === " " && !event.repeat) direction *= -1;
});

function draw(time: number) {
    const { width, height } = canvas;
    const radius = Math.min(width, height) * 0.45;
    ctx.fillStyle = "#10132a";
    ctx.fillRect(0, 0, width, height);
    const ink = ctx.createLinearGradient(0, 0, width, height);
    ink.addColorStop(0, "#00eed5");
    ink.addColorStop(0.55, "#a9afff");
    ink.addColorStop(1, "#ff8046");
    ctx.fillStyle = ink;
    for (let i = 1; i <= 360; i++) {
        const t = Math.sqrt(i / 360);
        const angle = i * 2.399963 + direction * speed.value * time * 0.001 * (1 - t);
        const x = pointer.x * (1 - t) + width * t / 2;
        const y = pointer.y * (1 - t) + height * t / 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * radius * t, y + Math.sin(angle) * radius * t,
                radius * (0.008 + t * 0.025), 0, 2 * Math.PI);
        ctx.fill();
    }
    requestAnimationFrame(draw);
}

requestAnimationFrame(draw);
