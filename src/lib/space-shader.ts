import type { BackdropShader, ColorScheme } from "./ui-preferences";

export type SpaceShaderPreset = Exclude<BackdropShader, "none">;

const PRESET_TO_INDEX: Record<SpaceShaderPreset, number> = {
  nebula: 0,
  horizon: 1,
  aurora: 2,
};

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;
uniform int u_mode;
uniform float u_light;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += amp * noise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return v;
}

float starLayer(vec2 uv, float scale, float t, float density) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  float r = hash21(id);
  if (r < density) return 0.0;
  vec2 offs = vec2(hash21(id + 13.7), hash21(id + 71.3)) - 0.5;
  float d = length(gv - offs * 0.72);
  float size = mix(0.014, 0.042, fract(r * 37.1));
  float twinkle = 0.65 + 0.35 * sin(t * (1.1 + fract(r * 91.7) * 2.4) + r * 62.8);
  float core = smoothstep(size, 0.0, d);
  float halo = smoothstep(size * 3.8, 0.0, d) * 0.28;
  return (core + halo) * twinkle;
}

float glintLayer(vec2 uv, float scale, float t, float density) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  float r = hash21(id);
  if (r < density) return 0.0;
  vec2 offs = vec2(hash21(id + 13.7), hash21(id + 71.3)) - 0.5;
  float d = length(gv - offs * 0.7);
  float size = mix(0.018, 0.048, fract(r * 37.1));
  float twinkle = 0.55 + 0.45 * sin(t * (1.1 + fract(r * 91.7) * 2.2) + r * 62.8);
  return smoothstep(size, 0.0, d) * twinkle;
}

vec3 renderDarkNebula(vec2 p, vec2 uv, float t) {
  vec2 q = vec2(
    fbm(p * 1.4 + vec2(t * 0.032, -t * 0.024)),
    fbm(p * 1.4 + vec2(-t * 0.024, t * 0.040) + 4.1)
  );
  float n = fbm(p * 1.7 + 1.5 * q + vec2(t * 0.02, 0.0));
  float n2 = fbm(p * 2.9 - 1.2 * q - vec2(0.0, t * 0.024));

  vec3 deepVoid = vec3(0.024, 0.032, 0.068);
  vec3 indigo   = vec3(0.09, 0.14, 0.38);
  vec3 violet   = vec3(0.32, 0.14, 0.56);
  vec3 cyan     = vec3(0.08, 0.44, 0.68);
  vec3 magenta  = vec3(0.56, 0.18, 0.46);

  vec3 col = deepVoid;
  col = mix(col, indigo, smoothstep(0.28, 0.78, n));
  col = mix(col, violet, smoothstep(0.45, 0.88, n * n2 * 1.65) * 0.85);
  col += cyan * pow(smoothstep(0.52, 0.94, n2), 2.0) * 0.45;
  col += magenta * pow(smoothstep(0.62, 0.96, n * q.x * 1.5), 2.2) * 0.38;

  float lane = exp(-pow((uv.y - uv.x * 0.55 - 0.22 + (q.x - 0.5) * 0.25) * 4.5, 2.0));
  col += vec3(0.24, 0.34, 0.72) * lane * 0.26;

  float s1 = starLayer(p + vec2(t * 0.003, t * 0.0015), 16.0, t, 0.86);
  float s2 = starLayer(p * 1.3 - vec2(t * 0.0015, -t * 0.002), 30.0, t * 1.2, 0.91);
  float s3 = starLayer(p * 0.8 + vec2(0.0, t * 0.001), 9.0, t * 0.8, 0.93);
  col += vec3(0.90, 0.95, 1.0) * (s1 * 0.75 + s2 * 0.45);
  col += vec3(0.75, 0.85, 1.0) * s3 * 1.05;
  return col;
}

vec3 renderLightNebula(vec2 p, vec2 uv, float t) {
  vec2 q = vec2(
    fbm(p * 1.35 + vec2(t * 0.032, -t * 0.024)),
    fbm(p * 1.35 + vec2(-t * 0.024, t * 0.036) + 4.1)
  );
  float n = fbm(p * 1.6 + 1.45 * q + vec2(t * 0.018, 0.0));
  float n2 = fbm(p * 2.6 - 1.15 * q - vec2(0.0, t * 0.02));

  vec3 pearl      = vec3(0.968, 0.976, 0.996);
  vec3 periwinkle = vec3(0.76, 0.85, 0.995);
  vec3 orchid     = vec3(0.87, 0.79, 0.99);
  vec3 skyCyan    = vec3(0.75, 0.93, 0.99);
  vec3 warmBlush  = vec3(0.99, 0.86, 0.88);

  vec3 col = pearl;
  col = mix(col, periwinkle, smoothstep(0.26, 0.80, n) * 0.82);
  col = mix(col, orchid, smoothstep(0.42, 0.88, n * n2 * 1.7) * 0.78);
  col = mix(col, skyCyan, pow(smoothstep(0.46, 0.92, n2), 1.6) * 0.72);
  col = mix(col, warmBlush, pow(smoothstep(0.58, 0.96, n * q.x * 1.55), 1.8) * 0.55);

  float lane = exp(-pow((uv.y - uv.x * 0.52 - 0.24 + (q.x - 0.5) * 0.22) * 4.2, 2.0));
  col = mix(col, vec3(0.68, 0.80, 1.0), lane * 0.34);

  float g1 = glintLayer(p + vec2(t * 0.003, t * 0.0015), 14.0, t, 0.88);
  float g2 = glintLayer(p * 1.25 - vec2(t * 0.0015, -t * 0.0015), 24.0, t * 1.1, 0.92);
  col = mix(col, vec3(1.0), clamp(g1 * 0.85 + g2 * 0.55, 0.0, 1.0));
  return col;
}

vec3 renderDarkHorizon(vec2 p, vec2 uv, float t) {
  vec2 center = vec2(0.38, -0.98);
  float radius = 1.06;
  float d = length(p - center);
  float rimDist = d - radius;

  vec3 col = vec3(0.016, 0.022, 0.048);

  float mist = fbm(p * 1.5 + vec2(t * 0.016, -t * 0.012));
  col += vec3(0.07, 0.12, 0.30) * smoothstep(0.35, 0.85, mist) * 0.55;

  float outside = smoothstep(-0.01, 0.03, rimDist);
  float s1 = starLayer(p + vec2(t * 0.0025, 0.0), 18.0, t, 0.85);
  float s2 = starLayer(p * 1.4 - vec2(0.0, t * 0.0016), 32.0, t * 1.3, 0.90);
  float s3 = starLayer(p * 0.9, 10.0, t * 0.9, 0.94);
  col += vec3(0.88, 0.94, 1.0) * (s1 * 0.85 + s2 * 0.55 + s3 * 1.15) * outside;

  float angle = atan(p.y - center.y, p.x - center.x);
  float sunAngle = 1.78 + sin(t * 0.20) * 0.14;
  float sunArc = pow(max(0.0, cos(angle - sunAngle)), 3.2);

  float outerGlow = exp(-max(0.0, rimDist) * 9.0);
  float wideGlow  = exp(-max(0.0, rimDist) * 3.1);
  float rimLine   = exp(-abs(rimDist) * 65.0);

  vec3 atmoBlue = vec3(0.14, 0.44, 0.92);
  vec3 atmoCyan = vec3(0.24, 0.72, 0.95);
  vec3 atmoGold = vec3(0.95, 0.68, 0.38);

  vec3 glowCol = mix(atmoBlue, atmoCyan, 0.42) * (0.35 + 0.68 * sunArc)
               + atmoGold * pow(sunArc, 3.2) * 0.42;

  if (rimDist < 0.0) {
    float surfaceNoise = fbm(p * 3.8 + vec2(t * 0.024, 0.0));
    col = vec3(0.012, 0.018, 0.042)
        + vec3(0.04, 0.09, 0.22) * surfaceNoise * smoothstep(-0.26, 0.0, rimDist) * (0.28 + sunArc * 0.75);
  }

  col += glowCol * outerGlow * (0.42 + 0.45 * outside);
  col += vec3(0.12, 0.28, 0.70) * wideGlow * (0.24 + 0.30 * sunArc) * outside;
  col += mix(vec3(0.68, 0.88, 1.0), vec3(1.0, 0.90, 0.76), pow(sunArc, 2.5)) * rimLine * (0.42 + 0.62 * sunArc);

  vec2 rp = p - center;
  float ringD = abs(length(vec2(rp.x * 0.72, rp.y * 1.95 + 0.65)) - 0.95);
  float ring = exp(-ringD * 42.0) * smoothstep(-0.02, 0.08, rimDist) * 0.26;
  col += vec3(0.45, 0.68, 1.0) * ring;
  return col;
}

vec3 renderLightHorizon(vec2 p, vec2 uv, float t) {
  vec2 center = vec2(0.38, -0.98);
  float radius = 1.06;
  float d = length(p - center);
  float rimDist = d - radius;

  vec3 col = mix(vec3(0.965, 0.978, 0.998), vec3(0.84, 0.91, 0.995), clamp(uv.y * 0.9 + 0.1, 0.0, 1.0));

  float mist = fbm(p * 1.5 + vec2(t * 0.016, -t * 0.012));
  col = mix(col, vec3(0.89, 0.86, 0.99), smoothstep(0.40, 0.88, mist) * 0.38);

  float outside = smoothstep(-0.01, 0.03, rimDist);
  float angle = atan(p.y - center.y, p.x - center.x);
  float sunAngle = 1.78 + sin(t * 0.20) * 0.14;
  float sunArc = pow(max(0.0, cos(angle - sunAngle)), 2.8);

  float outerGlow = exp(-max(0.0, rimDist) * 7.5);
  float wideGlow  = exp(-max(0.0, rimDist) * 2.5);
  float rimLine   = exp(-abs(rimDist) * 58.0);

  if (rimDist < 0.0) {
    float clouds = fbm(p * 3.6 + vec2(t * 0.02, 0.0));
    vec3 planet = mix(vec3(0.80, 0.87, 0.98), vec3(0.93, 0.96, 1.0), smoothstep(-0.28, 0.0, rimDist));
    planet = mix(planet, vec3(1.0, 0.98, 0.96), smoothstep(0.45, 0.82, clouds) * 0.45);
    col = planet;
  }

  col = mix(col, vec3(0.56, 0.76, 1.0), wideGlow * (0.35 + 0.35 * sunArc) * outside);
  col = mix(col, vec3(0.32, 0.62, 0.99), outerGlow * (0.38 + 0.35 * sunArc));
  col = mix(col, vec3(1.0, 0.85, 0.66), outerGlow * pow(sunArc, 2.4) * 0.55);
  col = mix(col, vec3(1.0, 0.98, 0.94), rimLine * (0.65 + 0.35 * sunArc));

  vec2 rp = p - center;
  float ringD = abs(length(vec2(rp.x * 0.72, rp.y * 1.95 + 0.65)) - 0.95);
  float ring = exp(-ringD * 42.0) * smoothstep(-0.02, 0.08, rimDist);
  col = mix(col, vec3(0.46, 0.66, 0.98), ring * 0.36);

  float g1 = glintLayer(p, 16.0, t, 0.90) * outside;
  col = mix(col, vec3(1.0), g1 * 0.75);
  return col;
}

vec3 renderDarkAurora(vec2 p, vec2 uv, float t) {
  vec3 col = mix(vec3(0.018, 0.025, 0.058), vec3(0.032, 0.044, 0.105), 1.0 - uv.y);

  float s1 = starLayer(p + vec2(t * 0.002, 0.0), 18.0, t, 0.85);
  float s2 = starLayer(p * 1.35, 32.0, t * 1.15, 0.90);
  float s3 = starLayer(p * 0.85, 9.5, t * 0.75, 0.93);
  col += vec3(0.88, 0.95, 1.0) * (s1 * 0.75 + s2 * 0.45 + s3 * 1.05);

  vec3 aur = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float speed = 0.13 + fi * 0.04;
    float x = p.x * (1.2 + fi * 0.35) + t * speed * (i == 1 ? -1.0 : 1.0);
    float wave = sin(x * 1.6 + fi * 2.1) * 0.18
               + sin(x * 3.1 - t * 0.28 + fi) * 0.08
               + (fbm(vec2(x * 1.4, t * 0.10 + fi * 3.0)) - 0.5) * 0.32;
    float baseY = -0.12 + fi * 0.17 + wave;
    float dy = p.y - baseY;

    float curtain = exp(-max(0.0, dy) * (3.6 - fi * 0.4)) * smoothstep(-0.08, 0.04, dy);
    float rays = 0.65 + 0.35 * sin(p.x * (14.0 + fi * 6.0) + fbm(vec2(p.x * 4.0, t * 0.20)) * 6.0);
    float intensity = curtain * rays;

    vec3 c1 = (i == 0) ? vec3(0.10, 0.72, 0.78)
            : (i == 1) ? vec3(0.24, 0.44, 0.98)
                       : vec3(0.58, 0.24, 0.92);
    aur += c1 * intensity * (0.58 - fi * 0.1);
  }

  col += aur;
  return col;
}

vec3 renderLightAurora(vec2 p, vec2 uv, float t) {
  vec3 col = mix(vec3(0.975, 0.982, 0.998), vec3(0.92, 0.955, 0.998), 1.0 - uv.y);

  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float speed = 0.13 + fi * 0.04;
    float x = p.x * (1.2 + fi * 0.35) + t * speed * (i == 1 ? -1.0 : 1.0);
    float wave = sin(x * 1.6 + fi * 2.1) * 0.18
               + sin(x * 3.1 - t * 0.28 + fi) * 0.08
               + (fbm(vec2(x * 1.4, t * 0.10 + fi * 3.0)) - 0.5) * 0.30;
    float baseY = -0.14 + fi * 0.18 + wave;
    float dy = p.y - baseY;

    float curtain = exp(-max(0.0, dy) * (3.2 - fi * 0.35)) * smoothstep(-0.09, 0.05, dy);
    float rays = 0.68 + 0.32 * sin(p.x * (13.0 + fi * 5.0) + fbm(vec2(p.x * 3.8, t * 0.18)) * 5.5);
    float intensity = clamp(curtain * rays * (0.68 - fi * 0.1), 0.0, 0.75);

    vec3 ribbonCol = (i == 0) ? vec3(0.42, 0.84, 0.92)
                   : (i == 1) ? vec3(0.48, 0.66, 0.99)
                              : vec3(0.74, 0.58, 0.98);
    col = mix(col, ribbonCol, intensity);
  }

  float g1 = glintLayer(p + vec2(t * 0.002, 0.0), 15.0, t, 0.89);
  col = mix(col, vec3(1.0), g1 * 0.75);
  return col;
}

void main() {
  vec2 uv = v_uv;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / max(1.0, min(u_res.x, u_res.y));

  vec3 col;
  if (u_light > 0.5) {
    if (u_mode == 0) {
      col = renderLightNebula(p, uv, u_time);
    } else if (u_mode == 1) {
      col = renderLightHorizon(p, uv, u_time);
    } else {
      col = renderLightAurora(p, uv, u_time);
    }
  } else {
    if (u_mode == 0) {
      col = renderDarkNebula(p, uv, u_time);
    } else if (u_mode == 1) {
      col = renderDarkHorizon(p, uv, u_time);
    } else {
      col = renderDarkAurora(p, uv, u_time);
    }
    float vig = 1.0 - dot((uv - 0.5) * 1.12, (uv - 0.5) * 1.12) * 0.38;
    col *= vig;
  }

  float grain = (hash21(gl_FragCoord.xy + fract(u_time)) - 0.5) * (u_light > 0.5 ? 0.013 : 0.020);
  col += grain;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export interface SpaceShaderState {
  preset: SpaceShaderPreset;
  scheme: ColorScheme;
}

export interface SpaceShaderAttachOptions {
  /** Cap device pixel ratio for low GPU overhead (default 1.5). */
  maxDpr?: number;
  /** Target frame interval in ms (default ~33ms = 30fps, buttery smooth & gentle on laptops). */
  frameIntervalMs?: number;
  /** Seed time offset so thumbnails show distinct initial frames. */
  timeOffset?: number;
  /** Called whenever WebGL readiness changes so callers can fade canvas cleanly over CSS fallback. */
  onReadyChange?: (ready: boolean) => void;
}

export interface SpaceShaderController {
  redraw: () => void;
  dispose: () => void;
}

/**
 * Mounts a resilient WebGL1 space shader loop onto `canvas`.
 * Automatically handles resize, visibility pausing, reduced-motion, and WebView2
 * `webglcontextlost` / `webglcontextrestored` recovery without ever flashing white.
 */
export function attachSpaceShader(
  canvas: HTMLCanvasElement,
  getState: () => SpaceShaderState,
  options: SpaceShaderAttachOptions = {},
): SpaceShaderController {
  const maxDpr = options.maxDpr ?? 1.5;
  const frameIntervalMs = options.frameIntervalMs ?? 33;
  const timeOffset = options.timeOffset ?? 4.2;

  let gl: WebGLRenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let uRes: WebGLUniformLocation | null = null;
  let uTime: WebGLUniformLocation | null = null;
  let uMode: WebGLUniformLocation | null = null;
  let uLight: WebGLUniformLocation | null = null;

  let rafId = 0;
  let disposed = false;
  let contextLost = false;
  let startMs = performance.now();
  let lastDrawMs = 0;

  const reducedMotionQuery =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  function compileShader(ctx: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
    const shader = ctx.createShader(type);
    if (!shader) return null;
    ctx.shaderSource(shader, source);
    ctx.compileShader(shader);
    if (!ctx.getShaderParameter(shader, ctx.COMPILE_STATUS)) {
      ctx.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function initGl(): boolean {
    try {
      gl = canvas.getContext("webgl", {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: "low-power",
      });
    } catch {
      gl = null;
    }
    if (!gl) {
      options.onReadyChange?.(false);
      return false;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      options.onReadyChange?.(false);
      return false;
    }

    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      options.onReadyChange?.(false);
      return false;
    }

    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      options.onReadyChange?.(false);
      return false;
    }

    program = prog;
    gl.useProgram(program);

    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    uRes = gl.getUniformLocation(program, "u_res");
    uTime = gl.getUniformLocation(program, "u_time");
    uMode = gl.getUniformLocation(program, "u_mode");
    uLight = gl.getUniformLocation(program, "u_light");

    options.onReadyChange?.(true);
    return true;
  }

  function drawFrame(nowMs: number) {
    if (disposed || contextLost || !gl || !program) return;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const { preset, scheme } = getState();
    const elapsedSec = (nowMs - startMs) * 0.001 + timeOffset;

    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.uniform2f(uRes, width, height);
    gl.uniform1f(uTime, elapsedSec);
    gl.uniform1i(uMode, PRESET_TO_INDEX[preset] ?? 0);
    gl.uniform1f(uLight, scheme === "light" ? 1.0 : 0.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function tick(nowMs: number) {
    if (disposed) return;
    if (document.hidden || contextLost) {
      rafId = 0;
      return;
    }
    if (reducedMotionQuery?.matches) {
      drawFrame(startMs);
      rafId = 0;
      return;
    }
    if (nowMs - lastDrawMs >= frameIntervalMs) {
      lastDrawMs = nowMs;
      drawFrame(nowMs);
    }
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (disposed || contextLost || rafId) return;
    if (reducedMotionQuery?.matches) {
      drawFrame(startMs);
      return;
    }
    rafId = requestAnimationFrame(tick);
  }

  const onVisibilityChange = () => {
    if (!document.hidden && !contextLost) {
      lastDrawMs = 0;
      startLoop();
    }
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    // Fade canvas out so the pure-CSS `.almanac-backdrop` underneath stays seamless.
    options.onReadyChange?.(false);
  };

  const onContextRestored = () => {
    contextLost = false;
    startMs = performance.now();
    lastDrawMs = 0;
    if (initGl()) {
      drawFrame(performance.now());
      startLoop();
    }
  };

  const onReducedMotionChange = () => {
    lastDrawMs = 0;
    if (reducedMotionQuery?.matches) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      drawFrame(startMs);
    } else {
      startLoop();
    }
  };

  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          if (!disposed && !contextLost) {
            drawFrame(performance.now());
          }
        })
      : null;

  canvas.addEventListener("webglcontextlost", onContextLost, false);
  canvas.addEventListener("webglcontextrestored", onContextRestored, false);
  document.addEventListener("visibilitychange", onVisibilityChange);
  reducedMotionQuery?.addEventListener("change", onReducedMotionChange);
  resizeObserver?.observe(canvas);

  if (initGl()) {
    drawFrame(performance.now());
    startLoop();
  }

  return {
    redraw: () => {
      if (!disposed && !contextLost) {
        lastDrawMs = 0;
        drawFrame(reducedMotionQuery?.matches ? startMs : performance.now());
      }
    },
    dispose: () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery?.removeEventListener("change", onReducedMotionChange);
      resizeObserver?.disconnect();
      if (gl) {
        if (buffer) gl.deleteBuffer(buffer);
        if (program) gl.deleteProgram(program);
      }
    },
  };
}
