import { Vector2 } from 'three';

export const VHSVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const VHSFragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform float time;
  uniform vec2 resolution;
  uniform float intensity;
  uniform float noiseAmount;
  uniform float scanlineAmount;
  uniform float aberrationAmount;
  uniform float distortionAmount;
  uniform float trackingAmount;
  uniform float chaseAmount;

  varying vec2 vUv;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float band(vec2 uv, float center, float width) {
    return smoothstep(width, 0.0, abs(uv.y - center));
  }

  void main() {
    float amount = clamp(intensity, 0.0, 1.0);
    float danger = clamp(chaseAmount, 0.0, 1.0);
    vec2 uv = vUv;

    float curve = (uv.y - 0.5) * (uv.y - 0.5);
    uv.x += (uv.x - 0.5) * curve * distortionAmount * amount * 0.055;

    float slowWave = sin(uv.y * 31.0 + time * 1.7);
    float fineWave = sin(uv.y * 173.0 - time * 7.3);
    uv.x += (slowWave * 0.0014 + fineWave * 0.00035) * distortionAmount * amount;

    float trackingCenter = fract(time * 0.071 + 0.17);
    float trackingBand = band(uv, trackingCenter, 0.018 + danger * 0.018);
    float trackingNoise = hash(vec2(floor(time * 13.0), floor(uv.y * 220.0))) - 0.5;
    uv.x += trackingBand * trackingNoise * trackingAmount * amount * (0.018 + danger * 0.028);

    float glitchGate = step(0.965 - danger * 0.07, hash(vec2(floor(time * 8.0), floor(uv.y * 28.0))));
    uv.x += glitchGate * trackingNoise * amount * (0.004 + danger * 0.018);

    uv = clamp(uv, vec2(0.001), vec2(0.999));
    float pixel = max(resolution.x, 1.0);
    float chroma = aberrationAmount * amount * (1.0 + danger * 1.8) * (1.2 / pixel + 0.00135);
    vec2 chromaOffset = vec2(chroma * (0.7 + curve * 2.0), 0.0);

    float red = texture2D(tDiffuse, clamp(uv + chromaOffset, 0.0, 1.0)).r;
    float green = texture2D(tDiffuse, uv).g;
    float blue = texture2D(tDiffuse, clamp(uv - chromaOffset, 0.0, 1.0)).b;
    vec3 color = vec3(red, green, blue);

    float grain = hash(uv * resolution + vec2(time * 59.7, time * -37.1)) - 0.5;
    color += grain * noiseAmount * amount * (0.12 + danger * 0.08);

    float scanline = sin(uv.y * max(resolution.y, 360.0) * 1.65 + time * 4.0);
    color *= 1.0 - (0.026 + danger * 0.015) * scanlineAmount * amount * (0.5 + 0.5 * scanline);

    float flutter = sin(time * 2.1) * 0.006 + sin(time * 11.7) * 0.002;
    color *= 1.0 + flutter * amount + trackingBand * trackingAmount * amount * 0.08;

    float vignette = uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y);
    vignette = clamp(pow(vignette * 15.5, 0.22), 0.0, 1.0);
    color *= mix(0.78, 1.0, vignette);

    float edgeLoss = step(0.002, uv.x) * step(uv.x, 0.998);
    color *= edgeLoss;
    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

export const VHSUniformDefaults = Object.freeze({
  intensity: 0.65,
  noiseAmount: 0.72,
  scanlineAmount: 0.72,
  aberrationAmount: 0.72,
  distortionAmount: 0.62,
  trackingAmount: 0.58,
  chaseAmount: 0,
});

export function createVHSUniforms(options = {}) {
  const resolution = options.resolution;
  const width = resolution?.x ?? options.width ?? 1;
  const height = resolution?.y ?? options.height ?? 1;

  return {
    tDiffuse: { value: options.texture ?? null },
    time: { value: options.time ?? 0 },
    resolution: { value: new Vector2(width, height) },
    intensity: { value: options.intensity ?? VHSUniformDefaults.intensity },
    noiseAmount: { value: options.noiseAmount ?? VHSUniformDefaults.noiseAmount },
    scanlineAmount: { value: options.scanlineAmount ?? VHSUniformDefaults.scanlineAmount },
    aberrationAmount: { value: options.aberrationAmount ?? VHSUniformDefaults.aberrationAmount },
    distortionAmount: { value: options.distortionAmount ?? VHSUniformDefaults.distortionAmount },
    trackingAmount: { value: options.trackingAmount ?? VHSUniformDefaults.trackingAmount },
    chaseAmount: { value: options.chaseAmount ?? VHSUniformDefaults.chaseAmount },
  };
}

export const VHSUniforms = createVHSUniforms();

export const VHSShader = Object.freeze({
  name: 'NightHouseVHSShader',
  uniforms: VHSUniforms,
  vertexShader: VHSVertexShader,
  fragmentShader: VHSFragmentShader,
  createUniforms: createVHSUniforms,
  defaults: VHSUniformDefaults,
});

export default VHSShader;
