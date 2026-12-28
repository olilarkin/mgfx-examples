// Image Cube - WebGPU JS Demo (Phase 5)
// Demonstrates: Loading textures from image files using loadImageData() and createTextureFromImage()
//
// This demo shows two approaches:
// 1. device.createTextureFromImage(path) - convenience helper that creates texture in one call
// 2. loadImageData(path) + device.createTexture() + queue.writeTexture() - low-level approach
//
// Run with: mgfx run javascript/image_cube.js

(async function() {

const adapter = await navigator.gpu.requestAdapter();
const device = await adapter.requestDevice();
const context = canvas.getContext('webgpu');
const format = navigator.gpu.getPreferredCanvasFormat();
context.configure({ device, format });

// Try loading a texture from file using the convenience helper
// Falls back to procedural texture if image loading fails
let texture = device.createTextureFromImage('res://../images/logo.png');
let textureSize = 256;

if (!texture) {
    console.log('Image not found, using procedural checkerboard texture');

    // Create a 256x256 checkerboard texture (fallback)
    const checkerSize = 32;
    const textureData = new Uint8Array(textureSize * textureSize * 4);

    for (let y = 0; y < textureSize; y++) {
        for (let x = 0; x < textureSize; x++) {
            const i = (y * textureSize + x) * 4;
            const isWhite = ((Math.floor(x / checkerSize) + Math.floor(y / checkerSize)) % 2) === 0;
            // Use orange/blue colors for visual distinction
            if (isWhite) {
                textureData[i + 0] = 255;  // R
                textureData[i + 1] = 140;  // G
                textureData[i + 2] = 0;    // B
            } else {
                textureData[i + 0] = 30;   // R
                textureData[i + 1] = 60;   // G
                textureData[i + 2] = 180;  // B
            }
            textureData[i + 3] = 255;      // A
        }
    }

    texture = device.createTexture({
        size: { width: textureSize, height: textureSize },
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });

    device.queue.writeTexture(
        { texture },
        textureData,
        { bytesPerRow: textureSize * 4 },
        { width: textureSize, height: textureSize }
    );
} else {
    console.log('Successfully loaded texture from image file');
    textureSize = texture.width;
}

// Create sampler with linear filtering
const sampler = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
});

// Cube vertices with UV coordinates
// Each vertex: position (x,y,z) + uv (u,v)
const cubeVertices = new Float32Array([
    // Front face
    -1, -1,  1,  0, 1,
     1, -1,  1,  1, 1,
     1,  1,  1,  1, 0,
    -1, -1,  1,  0, 1,
     1,  1,  1,  1, 0,
    -1,  1,  1,  0, 0,

    // Back face
     1, -1, -1,  0, 1,
    -1, -1, -1,  1, 1,
    -1,  1, -1,  1, 0,
     1, -1, -1,  0, 1,
    -1,  1, -1,  1, 0,
     1,  1, -1,  0, 0,

    // Top face
    -1,  1,  1,  0, 1,
     1,  1,  1,  1, 1,
     1,  1, -1,  1, 0,
    -1,  1,  1,  0, 1,
     1,  1, -1,  1, 0,
    -1,  1, -1,  0, 0,

    // Bottom face
    -1, -1, -1,  0, 1,
     1, -1, -1,  1, 1,
     1, -1,  1,  1, 0,
    -1, -1, -1,  0, 1,
     1, -1,  1,  1, 0,
    -1, -1,  1,  0, 0,

    // Right face
     1, -1,  1,  0, 1,
     1, -1, -1,  1, 1,
     1,  1, -1,  1, 0,
     1, -1,  1,  0, 1,
     1,  1, -1,  1, 0,
     1,  1,  1,  0, 0,

    // Left face
    -1, -1, -1,  0, 1,
    -1, -1,  1,  1, 1,
    -1,  1,  1,  1, 0,
    -1, -1, -1,  0, 1,
    -1,  1,  1,  1, 0,
    -1,  1, -1,  0, 0,
]);

const vertexBuffer = device.createBuffer({
    size: cubeVertices.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
});
device.queue.writeBuffer(vertexBuffer, 0, cubeVertices);

// Uniform buffer for MVP matrix (4x4 = 64 bytes)
const uniformBuffer = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});

const shader = device.createShaderModule({ code: `
    struct Uniforms {
        mvp: mat4x4f,
    }
    @group(0) @binding(0) var<uniform> uniforms: Uniforms;
    @group(0) @binding(1) var texSampler: sampler;
    @group(0) @binding(2) var tex: texture_2d<f32>;

    struct VertexInput {
        @location(0) position: vec3f,
        @location(1) uv: vec2f,
    }

    struct VertexOutput {
        @builtin(position) position: vec4f,
        @location(0) uv: vec2f,
    }

    @vertex fn vs(in: VertexInput) -> VertexOutput {
        var out: VertexOutput;
        out.position = uniforms.mvp * vec4f(in.position, 1.0);
        out.uv = in.uv;
        return out;
    }

    @fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
        return textureSample(tex, texSampler, uv);
    }
`});

const bindGroupLayout = device.createBindGroupLayout({
    entries: [
        {
            binding: 0,
            visibility: GPUShaderStage.VERTEX,
            buffer: { type: 'uniform' }
        },
        {
            binding: 1,
            visibility: GPUShaderStage.FRAGMENT,
            sampler: { type: 'filtering' }
        },
        {
            binding: 2,
            visibility: GPUShaderStage.FRAGMENT,
            texture: { sampleType: 'float', viewDimension: '2d' }
        }
    ]
});

const pipelineLayout = device.createPipelineLayout({
    bindGroupLayouts: [bindGroupLayout]
});

// Create depth texture
const pixelWidth = _gpu_getCanvasWidth();
const pixelHeight = _gpu_getCanvasHeight();
const depthTexture = device.createTexture({
    size: { width: pixelWidth, height: pixelHeight },
    format: 'depth24plus',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
});
const depthView = depthTexture.createView();

const pipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: {
        module: shader,
        entryPoint: 'vs',
        buffers: [{
            arrayStride: 20,  // 5 floats * 4 bytes
            attributes: [
                { format: 'float32x3', offset: 0, shaderLocation: 0 },   // position
                { format: 'float32x2', offset: 12, shaderLocation: 1 }, // uv
            ]
        }]
    },
    fragment: {
        module: shader,
        entryPoint: 'fs',
        targets: [{ format }]
    },
    primitive: {
        cullMode: 'back',
    },
    depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less',
    },
});

const textureView = texture.createView();

const bindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: sampler },
        { binding: 2, resource: textureView }
    ]
});

// Matrix math helpers
function multiplyMatrices(a, b) {
    const result = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
            result[j * 4 + i] =
                a[0 * 4 + i] * b[j * 4 + 0] +
                a[1 * 4 + i] * b[j * 4 + 1] +
                a[2 * 4 + i] * b[j * 4 + 2] +
                a[3 * 4 + i] * b[j * 4 + 3];
        }
    }
    return result;
}

function rotationY(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return new Float32Array([
        c, 0, -s, 0,
        0, 1,  0, 0,
        s, 0,  c, 0,
        0, 0,  0, 1,
    ]);
}

function rotationX(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return new Float32Array([
        1,  0, 0, 0,
        0,  c, s, 0,
        0, -s, c, 0,
        0,  0, 0, 1,
    ]);
}

function perspective(fov, aspect, near, far) {
    const f = 1.0 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0,
    ]);
}

function translation(x, y, z) {
    return new Float32Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        x, y, z, 1,
    ]);
}

let angle = 0;
const aspect = pixelWidth / pixelHeight;

function frame() {
    angle += 0.01;

    // Model: rotate around Y and X
    const modelY = rotationY(angle);
    const modelX = rotationX(angle * 0.7);
    const model = multiplyMatrices(modelY, modelX);

    // View: move camera back
    const view = translation(0, 0, -5);

    // Projection
    const proj = perspective(Math.PI / 4, aspect, 0.1, 100);

    // MVP = Projection * View * Model
    const mv = multiplyMatrices(view, model);
    const mvp = multiplyMatrices(proj, mv);

    device.queue.writeBuffer(uniformBuffer, 0, mvp);

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
        colorAttachments: [{
            view: context.getCurrentTexture().createView(),
            clearValue: { r: 0.05, g: 0.05, b: 0.1, a: 1.0 },
            loadOp: 'clear', storeOp: 'store'
        }],
        depthStencilAttachment: {
            view: depthView,
            depthClearValue: 1.0,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
        }
    });

    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.setVertexBuffer(0, vertexBuffer);
    pass.draw(36);  // 36 vertices for cube
    pass.end();

    device.queue.submit([encoder.finish()]);
    requestAnimationFrame(frame);
}

frame();

})();
