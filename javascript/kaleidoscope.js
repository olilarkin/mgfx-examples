// Psychedelic Kaleidoscope Shader - MGFX JavaScript RuntimeShader Demo
// Features: kaleidoscope transformation, FBM noise, color palettes, vignette, film grain

const KALEIDOSCOPE_SHADER = `
    uniform float2 iResolution;
    uniform float iTime;
    uniform float uSegments;
    uniform float uMirror;
    uniform float uKaleidoRotation;
    uniform float uTextureScale;
    uniform float uSourceZoom;
    uniform float2 uSourcePan;
    uniform float uGrainAmount;
    uniform float uVignetteStrength;
    uniform float uColormap;

    const float PI = 3.14159265359;

    // Hash function for noise
    float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    // Value noise
    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    // Fractal Brownian Motion (4 octaves for performance)
    float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        vec2 shift = vec2(100.0);
        mat2 rot = mat2(cos(0.5), sin(0.5), -sin(0.5), cos(0.5));
        for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = rot * p * 2.0 + shift;
            a *= 0.5;
        }
        return v;
    }

    // Color palettes - optimized with smooth interpolation (no branching)
    vec3 viridis(float t) {
        // Attempt branchless polynomial approximation
        t = clamp(t, 0.0, 1.0);
        vec3 c0 = vec3(0.267, 0.004, 0.329);
        vec3 c1 = vec3(0.128, 0.566, 0.550);
        vec3 c2 = vec3(0.741, 0.873, 0.150);
        float t2 = t * t;
        return c0 + (c1 - c0) * t * 2.0 * (1.0 - t) + (c2 - c0) * t2;
    }

    vec3 plasma(float t) {
        t = clamp(t, 0.0, 1.0);
        return vec3(
            0.5 + 0.5 * sin(PI * (4.0 * t - 0.5)),
            0.5 + 0.5 * sin(PI * (4.0 * t - 1.5)),
            0.5 + 0.5 * sin(PI * (4.0 * t + 0.5))
        );
    }

    vec3 magma(float t) {
        t = clamp(t, 0.0, 1.0);
        vec3 c0 = vec3(0.001, 0.0, 0.014);
        vec3 c1 = vec3(0.716, 0.215, 0.475);
        vec3 c2 = vec3(0.988, 0.992, 0.749);
        float t2 = t * t;
        return c0 + (c1 - c0) * t * 2.0 * (1.0 - t) + (c2 - c0) * t2;
    }

    vec3 inferno(float t) {
        t = clamp(t, 0.0, 1.0);
        vec3 c0 = vec3(0.001, 0.0, 0.014);
        vec3 c1 = vec3(0.735, 0.216, 0.329);
        vec3 c2 = vec3(0.988, 1.0, 0.643);
        float t2 = t * t;
        return c0 + (c1 - c0) * t * 2.0 * (1.0 - t) + (c2 - c0) * t2;
    }

    vec3 turbo(float t) {
        t = clamp(t, 0.0, 1.0);
        // Attempt simplified turbo approximation
        vec3 c0 = vec3(0.19, 0.07, 0.23);
        vec3 c1 = vec3(0.19, 0.72, 0.78);
        vec3 c2 = vec3(0.93, 0.32, 0.16);
        float t2 = t * t;
        return c0 + (c1 - c0) * t * 2.0 * (1.0 - t) + (c2 - c0) * t2;
    }

    vec3 rainbow(float t) {
        t = clamp(t, 0.0, 1.0);
        return 0.5 + 0.5 * cos(2.0 * PI * (t + vec3(0.0, 0.33, 0.67)));
    }

    vec3 jet(float t) {
        t = clamp(t, 0.0, 1.0);
        return clamp(vec3(
            1.5 - abs(4.0 * t - 3.0),
            1.5 - abs(4.0 * t - 2.0),
            1.5 - abs(4.0 * t - 1.0)
        ), 0.0, 1.0);
    }

    // Select colormap - use smooth blending to avoid branching
    vec3 applyColormap(float t, float mapIndex) {
        // Simple approach: just use mapIndex to select
        float idx = floor(mapIndex);
        if (idx < 0.5) return rainbow(t);
        if (idx < 1.5) return viridis(t);
        if (idx < 2.5) return plasma(t);
        if (idx < 3.5) return magma(t);
        if (idx < 4.5) return inferno(t);
        if (idx < 5.5) return turbo(t);
        return jet(t);
    }

    // Kaleidoscope transformation
    vec2 kaleidoscope(vec2 uv, float segments, float rotation, float mirror) {
        // Convert to polar coordinates
        float angle = atan(uv.y, uv.x) + rotation;
        float radius = length(uv);

        // Fold angle into segment
        float segmentAngle = 2.0 * PI / segments;
        angle = mod(angle, segmentAngle);

        // Mirror alternating segments
        if (mirror > 0.5 && mod(floor(angle / segmentAngle), 2.0) == 1.0) {
            angle = segmentAngle - angle;
        }

        // Mirror within segment
        if (mirror > 0.5) {
            angle = abs(angle - segmentAngle * 0.5);
        }

        // Convert back to Cartesian
        return vec2(cos(angle), sin(angle)) * radius;
    }

    // Film grain
    float grain(vec2 uv, float time) {
        return hash(uv * 1000.0 + time * 100.0) - 0.5;
    }

    // Vignette
    float vignette(vec2 uv, float strength) {
        float dist = length(uv);
        return 1.0 - dist * dist * strength;
    }

    vec4 main(vec2 fragCoord) {
        vec2 uv = fragCoord / iResolution;
        vec2 centeredUV = (uv - 0.5) * 2.0;
        centeredUV.x *= iResolution.x / iResolution.y;

        // Apply kaleidoscope transformation
        vec2 kaleidoUV = kaleidoscope(centeredUV, uSegments, uKaleidoRotation, uMirror);

        // Apply source zoom and pan
        vec2 sourceUV = kaleidoUV * uSourceZoom + uSourcePan;

        // Generate FBM texture
        float n = fbm(sourceUV * uTextureScale + iTime * 0.3);
        n += fbm(sourceUV * uTextureScale * 2.0 - iTime * 0.2) * 0.5;
        n = n / 1.5;

        // Add some swirling motion
        float swirl = sin(length(sourceUV) * 3.0 - iTime * 2.0) * 0.2;
        n += swirl;
        n = clamp(n, 0.0, 1.0);

        // Apply colormap
        vec3 col = applyColormap(n, uColormap);

        // Add brightness variation based on radius
        float brightness = 1.0 + 0.3 * sin(length(centeredUV) * 4.0 - iTime * 3.0);
        col *= brightness;

        // Apply vignette
        col *= vignette(centeredUV * 0.5, uVignetteStrength);

        // Apply film grain
        col += grain(uv, iTime) * uGrainAmount;

        // Clamp and return
        col = clamp(col, 0.0, 1.0);
        return vec4(col, 1.0);
    }
`;

// Color palette names
const PALETTE_NAMES = ['Rainbow', 'Viridis', 'Plasma', 'Magma', 'Inferno', 'Turbo', 'Jet'];

// State
let shader = null;
let startTime = 0;
let errorMessage = null;

// Parameters
let params = {
    segments: 8,
    mirror: 1,
    rotation: 0,
    rotationSpeed: 0.3,
    textureScale: 3.0,
    sourceZoom: 1.0,
    sourcePanX: 0,
    sourcePanY: 0,
    panSpeed: 0.2,
    grainAmount: 0.05,
    vignetteStrength: 0.5,
    colormap: 0
};

// Compile shader
function compileShader() {
    console.log('Compiling kaleidoscope shader...');
    try {
        shader = new RuntimeShader(KALEIDOSCOPE_SHADER);
        console.log('Shader compiled successfully');
    } catch (e) {
        console.error('Failed to compile shader:', e.message);
        errorMessage = 'Shader compile error: ' + e.message;
    }
}

// Draw function
function draw(timestamp) {
    if (startTime === 0) {
        startTime = timestamp;
    }

    const width = canvas.width;
    const height = canvas.height;
    const time = (timestamp - startTime) / 1000.0;

    // Clear background
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    if (shader && shader.isValid) {
        // Update animated parameters
        params.rotation += params.rotationSpeed * 0.016; // Approx 60fps
        params.sourcePanX = Math.sin(time * params.panSpeed) * 0.5;
        params.sourcePanY = Math.cos(time * params.panSpeed * 0.7) * 0.5;

        // Set uniforms
        shader.setUniform('iResolution', width, height);
        shader.setUniform('iTime', time);
        shader.setUniform('uSegments', params.segments);
        shader.setUniform('uMirror', params.mirror);
        shader.setUniform('uKaleidoRotation', params.rotation);
        shader.setUniform('uTextureScale', params.textureScale);
        shader.setUniform('uSourceZoom', params.sourceZoom);
        shader.setUniform('uSourcePan', params.sourcePanX, params.sourcePanY);
        shader.setUniform('uGrainAmount', params.grainAmount);
        shader.setUniform('uVignetteStrength', params.vignetteStrength);
        shader.setUniform('uColormap', params.colormap);

        // Draw fullscreen
        shader.drawFullscreen();
    } else if (errorMessage) {
        ctx.font = '16px monospace';
        ctx.fillStyle = '#FF6B6B';
        ctx.textAlign = 'center';
        ctx.fillText(errorMessage, width / 2, height / 2);
    }

    // Draw UI overlay
    drawUI(width, height);

    requestAnimationFrame(draw);
}

function drawUI(width, height) {
    // Semi-transparent overlay for text readability
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(0, 0, width, 45);
    ctx.fillRect(0, height - 80, width, 80);

    // Title
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Psychedelic Kaleidoscope', 15, 28);

    // Current palette
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FF69B4';
    ctx.fillText(PALETTE_NAMES[params.colormap], width / 2, 28);

    // Controls help
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    const y1 = height - 60;
    const y2 = height - 42;
    const y3 = height - 24;
    const y4 = height - 6;

    ctx.fillText('[1-9] Segments: ' + params.segments, 15, y1);
    ctx.fillText('[Q/A] Rotation speed: ' + params.rotationSpeed.toFixed(2), 15, y2);
    ctx.fillText('[W/S] Texture scale: ' + params.textureScale.toFixed(1), 15, y3);
    ctx.fillText('[Scroll] Zoom: ' + params.sourceZoom.toFixed(2), 15, y4);

    const col2 = width / 2 + 30;
    ctx.fillText('[R/F] Grain: ' + params.grainAmount.toFixed(2), col2, y1);
    ctx.fillText('[T/G] Vignette: ' + params.vignetteStrength.toFixed(2), col2, y2);
    ctx.fillText('[M] Mirror: ' + (params.mirror ? 'ON' : 'OFF'), col2, y3);
    ctx.fillText('[Click/Space] Change palette', col2, y4);
}

// Event handlers
canvas.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();

    // Segments (1-9)
    if (key >= '1' && key <= '9') {
        params.segments = parseInt(key);
    }

    // Rotation speed (Q/A)
    if (key === 'q') params.rotationSpeed = Math.min(2.0, params.rotationSpeed + 0.1);
    if (key === 'a') params.rotationSpeed = Math.max(-2.0, params.rotationSpeed - 0.1);

    // Texture scale (W/S)
    if (key === 'w') params.textureScale = Math.min(10.0, params.textureScale + 0.5);
    if (key === 's') params.textureScale = Math.max(0.5, params.textureScale - 0.5);

    // Zoom (E/D)
    if (key === 'e') params.sourceZoom = Math.min(3.0, params.sourceZoom + 0.1);
    if (key === 'd') params.sourceZoom = Math.max(0.1, params.sourceZoom - 0.1);

    // Grain (R/F)
    if (key === 'r') params.grainAmount = Math.min(0.3, params.grainAmount + 0.02);
    if (key === 'f') params.grainAmount = Math.max(0.0, params.grainAmount - 0.02);

    // Vignette (T/G)
    if (key === 't') params.vignetteStrength = Math.min(2.0, params.vignetteStrength + 0.1);
    if (key === 'g') params.vignetteStrength = Math.max(0.0, params.vignetteStrength - 0.1);

    // Mirror toggle (M)
    if (key === 'm') params.mirror = params.mirror ? 0 : 1;

    // Palette cycle (Space, arrow keys)
    if (key === ' ' || key === 'arrowright') {
        params.colormap = (params.colormap + 1) % PALETTE_NAMES.length;
    }
    if (key === 'arrowleft') {
        params.colormap = (params.colormap - 1 + PALETTE_NAMES.length) % PALETTE_NAMES.length;
    }
});

canvas.addEventListener('click', () => {
    // Cycle palette on click
    params.colormap = (params.colormap + 1) % PALETTE_NAMES.length;
});

canvas.addEventListener('wheel', (event) => {
    // Zoom with scroll wheel/trackpad
    const zoomSpeed = 0.05;
    const delta = event.deltaY > 0 ? -zoomSpeed : zoomSpeed;
    params.sourceZoom = Math.max(0.1, Math.min(3.0, params.sourceZoom + delta));
});

// Initialize
console.log('Psychedelic Kaleidoscope starting...');
console.log('RuntimeShader available:', typeof RuntimeShader !== 'undefined');

compileShader();
startTime = 0;
requestAnimationFrame(draw);
