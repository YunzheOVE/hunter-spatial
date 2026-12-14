import { LngLatBounds, MercatorCoordinate } from "maplibre-gl";
import type { CustomLayerInterface, ExpressionSpecification, Map } from "maplibre-gl";
import type { TimeOfDay } from "./mapScene";

const DETAIL_LAYER = "hunter-exterior-detail";
export const EXTERIOR_PICK_LAYER = "hunter-exterior-pick";
const BUILDINGS = ["W", "E", "N", "TH", "BTB"];
// Include the five footprints and room for tall façades above the ground view at high pitch.
const CAMPUS_DETAIL_BOUNDS = new LngLatBounds([-73.9671, 40.7657], [-73.9615, 40.7701]);
const VERTEX_BYTES = 14;
// Roof and setback heights (m) that carry holiday string lights, per section in BUILDINGS order, then the skybridges.
// shortcut: measured from hunter-exteriors.bin.gz; re-measure if the exterior models change.
const ROOFLINES = [
  [70.2, -100, -100, -100],
  [71.5, 28, -100, -100],
  [71.1, 66.4, 52.4, 29.1],
  [31.3, -100, -100, -100],
  [25.5, -100, -100, -100],
  [28, -100, -100, -100],
];

type View = { outdoor: boolean; time: TimeOfDay; picked: string | null; holiday: boolean };
type Section = { vertices: Uint8Array; indices: Uint8Array; indexCount: number; wideIndices: boolean; height: number };
type Exterior = { origin: MercatorCoordinate; sections: Section[] };

async function loadExterior(signal: AbortSignal): Promise<Exterior> {
  const response = await fetch("/data/hunter-exteriors.bin.gz?v=4", { signal });
  if (!response.ok || !response.body) throw new Error("Campus exterior asset unavailable");
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  const bytes = await new Response(stream).arrayBuffer();
  const header = new DataView(bytes);
  const origin = MercatorCoordinate.fromLngLat([header.getFloat64(0, true), header.getFloat64(8, true)]);
  const sections = [];
  let offset = 16;
  // The exporter writes five building sections followed by the skybridges.
  for (let i = 0; i <= BUILDINGS.length; i++) {
    const vertexCount = header.getUint32(offset, true);
    const indexCount = header.getUint32(offset + 4, true);
    const height = header.getFloat32(offset + 8, true);
    offset += 12;
    const vertices = new Uint8Array(bytes, offset, vertexCount * VERTEX_BYTES);
    offset += vertices.byteLength;
    const wideIndices = vertexCount > 65536;
    const indices = new Uint8Array(bytes, offset, indexCount * (wideIndices ? 4 : 2));
    offset += indices.byteLength;
    sections.push({ vertices, indices, indexCount, wideIndices, height });
  }
  if (offset !== bytes.byteLength) throw new Error("Unexpected campus exterior asset format");
  return { origin, sections };
}

// Surface codes and the optional pane coordinate come from export-explore-mesh.py.
const VERTEX = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 material;
layout(location=3) in float pane;
uniform mat4 camera;
uniform bool ground;
out vec3 surfaceNormal;
out vec3 local;
out vec3 color;
out float paneU;
flat out int kind;
void main() {
  local = position * 0.01;
  if (ground) {
    // A transparent shadow receiver under the campus. No pavement or depth writes.
    local = vec3(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 320.0 - 160.0, 0.0);
  }
  surfaceNormal = normal;
  color = material.rgb;
  paneU = pane;
  kind = int(round(material.a * 255.0));
  gl_Position = camera * vec4(local, 1);
}`;

// Parallel light from the southwest. Project onto z=0 in campus metres.
// Store height as depth so the highest surface along each ray wins.
const LIGHT = `
const vec3 sun = vec3(-0.68, -0.34, 1.0);
vec3 lightCoord(vec3 p) {
  return vec3((p.xy - sun.xy * p.z) / 320.0 + 0.5, (80.0 - p.z) / 84.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 surfaceNormal;
in vec3 local;
in vec3 color;
in float paneU;
flat in int kind;
uniform float sceneTime;
uniform float selected;
uniform float holiday;
uniform vec4 roofs;
uniform float clock;
uniform bool ground;
uniform vec2 viewDir;
uniform sampler2DShadow shadowMap;
out vec4 pixel;
${LIGHT}

float sunlight(vec3 n) {
  vec3 coord = lightCoord(local + n * 0.17 + vec3(0, 0, 0.06));
  // Four bilinear shadow comparisons soften the edge at street level.
  vec2 d = vec2(0.55, 0.55) / vec2(textureSize(shadowMap, 0));
  return 0.25 * (texture(shadowMap, coord + vec3( d.x,  d.y, 0)) +
                 texture(shadowMap, coord + vec3(-d.x,  d.y, 0)) +
                 texture(shadowMap, coord + vec3( d.x, -d.y, 0)) +
                 texture(shadowMap, coord + vec3(-d.x, -d.y, 0)));
}

float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Fade subpixel lines as the camera pulls away to keep dense grids from shimmering.
float joint(float u, float width, float pixelWidth) {
  float aa = max(pixelWidth, 0.001);
  float dist = abs(fract(u + 0.5) - 0.5);
  return (1.0 - smoothstep(width * 0.5, width * 0.5 + aa, dist))
      * min(1.0, width / aa) * (1.0 - smoothstep(0.28, 0.85, aa));
}

vec3 masonry(vec2 wall, vec2 size, float contrast) {
  vec2 panel = wall / size;
  vec2 footprint = fwidth(panel);
  panel.x += mod(floor(panel.y), 2.0) * 0.5;
  float seam = max(joint(panel.x, 0.012 / size.x, footprint.x),
                   joint(panel.y, 0.012 / size.y, footprint.y));
  float variation = (hash(floor(panel)) - 0.5) * (1.0 - smoothstep(0.25, 0.85, footprint.y));
  return color * (1.0 + variation * 0.073 - contrast * seam);
}

vec3 windowColor(vec3 n, vec2 wall, bool night) {
  bool west = kind == 9;
  bool tower = west || kind == 10;
  bool bridge = kind == 12;
  // The towers stretch above the podium, North above its bridge landing.
  float datum = kind == 2 ? 10.5 : 28.0;
  float storey = wall.y < datum ? 3.5 : kind == 2 ? 4.658 : west ? 4.215 : 4.349;
  float level = (wall.y - datum) / storey;
  float u = wall.x / (tower ? 1.58 : 1.35);
  float pane = kind == 2 ? paneU * 4.0 : u;
  float bay = floor(u / 2.0);
  float room = hash(vec2(bay, floor(level)));
  float variation = hash(vec2(floor(u), floor(level)));
  float facing = abs(dot(n.xy, viewDir));
  float sky = smoothstep(2.0, 66.0, wall.y + 6.0 * sin(wall.x * 0.19 + facing * 3.0));
  vec3 glass = color * (0.72 + 0.27 * sky + 0.18 * variation);
  glass += vec3(0.09, 0.125, 0.16) * (1.0 - facing + sky * 0.4);
  // Recessed lintels and partly lowered shades, anchored to each storey.
  if (tower || kind == 2) {
    float h = fract(level);
    float top = kind == 2 ? 0.83 : 0.99;
    float shade = smoothstep(top - 0.43, top - 0.37, h + 0.16 * variation);
    glass = mix(glass, vec3(0.63, 0.66, 0.66), shade * smoothstep(0.82, 0.99, room) * 0.55);
    glass *= 1.0 - 0.29 * smoothstep(top - 0.12, top, h);
  }
  if (night) {
    float light = bridge ? 0.56 : smoothstep(0.68, 0.94, room) * 0.85;
    glass = mix(glass * vec3(0.33, 0.43, 0.62), vec3(1.0, 0.78, 0.49), light * (0.80 + 0.2 * variation));
  }
  if (kind == 2 || west || kind == 13) {
    float v = kind == 2 ? (fract(level) * 3.5 - 1.0) / (1.9 / 3.0) : wall.y / 0.64;
    float bars = joint(pane, kind == 13 ? 0.024 : 0.047, fwidth(pane));
    if (!west) bars = max(bars, joint(v, 0.07, kind == 2 ? fwidth(level) * 5.53 : fwidth(v)));
    glass = mix(glass, vec3(0.10, 0.13, 0.15), bars * 0.85);
  }
  return glass;
}
// String lights under each roofline: a bulb every 1.3 m on a garland that sags between hooks 6.5 m apart.
vec3 bulbs(vec3 n, out float glow) {
  glow = 0.0;
  if (holiday < 0.5 || abs(n.z) > 0.2) return vec3(0);
  float roof = -100.0;
  for (int i = 0; i < 4; i++) if (local.z < roofs[i] + 0.1 && local.z > roofs[i] - 2.0) roof = roofs[i];
  if (roof < 0.0) return vec3(0);
  float u = dot(local.xy, vec2(-n.y, n.x));
  float cell = floor(u / 1.3);
  float center = (cell + 0.5) * 1.3;
  float sag = roof - 0.35 - 0.6 * sin(fract(center / 6.5) * 3.14159);
  float d = length(vec2(u - center, local.z - sag));
  float radius = max(0.16, fwidth(u) * 1.1);
  float seed = fract(sin(cell * 12.9898 + roof) * 43758.5453);
  float twinkle = 0.6 + 0.4 * sin(clock * 2.2 + seed * 6.2832);
  glow = (1.0 - smoothstep(radius * 0.6, radius * 2.2, d)) * twinkle;
  int pick = int(seed * 5.0);
  return pick == 0 ? vec3(1.0, 0.24, 0.2) : pick == 1 ? vec3(0.2, 0.9, 0.45) : pick == 2 ? vec3(1.0, 0.8, 0.25) : pick == 3 ? vec3(0.35, 0.65, 1.0) : vec3(1.0, 0.93, 0.75);
}
void main() {
  bool night = sceneTime > 1.5;
  if (ground) {
    float alpha = (1.0 - sunlight(vec3(0, 0, 1))) * 0.18;
    pixel = vec4(vec3(0.12, 0.17, 0.24) * alpha, alpha);
    return;
  }
  if (kind == 5 && local.z < 0.0) discard;
  vec3 n = normalize(surfaceNormal);
  bool vertical = abs(n.z) < 0.2;
  bool window = vertical && (kind == 1 || kind == 2 || kind == 9 || kind == 10 || kind == 12 || kind == 13);
  vec2 wall = vec2(dot(local.xy, vec2(-n.y, n.x)), local.z);
  vec3 base = color;
  if (window) {
    base = windowColor(n, wall, night);
  } else if (kind == 6 && n.z > 0.9) {
    // Membrane seams follow the street grid even on irregular roof plates.
    vec2 deck = mat2(0.866, 0.5, -0.5, 0.866) * local.xy;
    vec2 strips = deck / vec2(1.55, 8.0);
    float seam = max(joint(strips.x, 0.024, fwidth(strips.x)), joint(strips.y, 0.009, fwidth(strips.y)));
    base *= 1.0 - 0.12 * seam + 0.028 * (hash(floor(strips)) - 0.5);
  } else if (kind == 11) {
    float slat = (vertical ? wall.y : dot(local.xy, vec2(0.485, 0.875))) / 0.24;
    base += vec3(0.16) * joint(slat, 0.28, fwidth(slat));
  } else if (vertical) {
    if (kind == 4) base = masonry(wall, vec2(1.8, 1.15), 0.19);
    if (kind == 7) base = masonry(wall, vec2(1.35, 0.72), 0.16);
    if (kind == 8) {
      base = masonry(wall, vec2(0.235, 0.085), 0.17);
      base *= 0.88 + 0.12 * smoothstep(4.2, 22.0, wall.y);
      if (wall.y > 24.75) base *= 0.63;
    }
    if (kind == 14) base = masonry(wall, vec2(3.6, 1.4), 0.11);
  }
  float incidence = max(0.0, dot(n, normalize(sun)));
  float light = !night && incidence > 0.0 ? sunlight(n) : 0.0;
  float sky = smoothstep(0.0, 45.0, local.z);
  vec3 ambient = mix(vec3(0.61, 0.65, 0.71), vec3(0.77, 0.80, 0.84), sky);
  ambient += 0.10 * n.z;
  vec3 shaded = base * (ambient + vec3(0.36, 0.32, 0.26) * incidence * light);
  if (night) {
    if (!window) shaded *= vec3(0.45, 0.54, 0.72);
    else shaded = base;
  } else if (sceneTime > 0.5) {
    shaded *= vec3(1.04, 0.98, 0.91);
  }
  float glow;
  vec3 bulb = bulbs(n, glow);
  shaded = mix(shaded, bulb * (night ? 1.25 : 1.0), glow);
  float opacity = kind == 3 ? 0.22 : kind == 12 ? 0.62 : 1.0;
  pixel = vec4(mix(shaded, vec3(0.62, 0.43, 0.84), selected * 0.30) * opacity, opacity);
}`;

function compile(gl: WebGL2RenderingContext, program: WebGLProgram, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not allocate campus exterior shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const error = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(error ?? "Could not compile campus exterior shader");
  }
  gl.attachShader(program, shader);
  gl.deleteShader(shader);
}

type Draw = { vao: WebGLVertexArrayObject; count: number; indexType: number };

function drawMesh(gl: WebGL2RenderingContext, draw: Draw) {
  gl.bindVertexArray(draw.vao);
  gl.drawElements(gl.TRIANGLES, draw.count, draw.indexType, 0);
}

// The buildings and the light are stationary. Render the depth map once per
// layer, outside the animation loop, and leave MapLibre's GL state intact.
function bakeShadows(gl: WebGL2RenderingContext, draws: Draw[]) {
  const size = 2048;
  const texture = gl.createTexture();
  const frame = gl.createFramebuffer();
  const pass = gl.createProgram();
  const previous = {
    frame: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),
    texture: gl.getParameter(gl.TEXTURE_BINDING_2D),
    viewport: gl.getParameter(gl.VIEWPORT),
    program: gl.getParameter(gl.CURRENT_PROGRAM),
    depth: gl.isEnabled(gl.DEPTH_TEST),
    depthMask: gl.getParameter(gl.DEPTH_WRITEMASK),
    depthFunc: gl.getParameter(gl.DEPTH_FUNC),
    depthRange: gl.getParameter(gl.DEPTH_RANGE),
    cull: gl.isEnabled(gl.CULL_FACE),
    scissor: gl.isEnabled(gl.SCISSOR_TEST),
    stencil: gl.isEnabled(gl.STENCIL_TEST),
  };
  try {
    if (!texture || !frame || !pass) throw new Error("Could not allocate campus shadows");
    compile(gl, pass, gl.VERTEX_SHADER, `#version 300 es
      layout(location=0) in vec3 position;
      ${LIGHT}
      void main() { gl_Position = vec4(lightCoord(position * 0.01) * 2.0 - 1.0, 1.0); }`);
    compile(gl, pass, gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      void main() {}`);
    gl.linkProgram(pass);
    if (!gl.getProgramParameter(pass, gl.LINK_STATUS)) throw new Error("Shadow shader link failed");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Incomplete shadow buffer");
    gl.viewport(0, 0, size, size);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthRange(0, 1);
    gl.depthMask(true);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.useProgram(pass);
    for (const draw of draws) drawMesh(gl, draw);
    return texture;
  } catch (error) {
    gl.deleteTexture(texture);
    throw error;
  } finally {
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, previous.frame);
    gl.bindTexture(gl.TEXTURE_2D, previous.texture);
    gl.viewport(...previous.viewport as [number, number, number, number]);
    gl.useProgram(previous.program);
    if (previous.cull) gl.enable(gl.CULL_FACE);
    if (previous.scissor) gl.enable(gl.SCISSOR_TEST);
    if (previous.stencil) gl.enable(gl.STENCIL_TEST);
    if (!previous.depth) gl.disable(gl.DEPTH_TEST);
    gl.depthMask(previous.depthMask);
    gl.depthFunc(previous.depthFunc);
    gl.depthRange(previous.depthRange[0], previous.depthRange[1]);
    gl.deleteFramebuffer(frame);
    gl.deleteProgram(pass);
  }
}

function campusLayer(exterior: Exterior, view: () => View, visible: () => boolean, loaded: (ok: boolean) => void): CustomLayerInterface {
  const { origin, sections } = exterior;
  const meter = origin.meterInMercatorCoordinateUnits();
  const matrix = new Float32Array(16);
  const draws: Draw[] = [];
  let shadowMap: WebGLTexture | null = null;
  let map: Map;
  const buffers: WebGLBuffer[] = [];
  let program: WebGLProgram | null = null;
  let uniforms: Record<"camera" | "sceneTime" | "selected" | "holiday" | "roofs" | "clock" | "viewDir" | "ground" | "shadowMap", WebGLUniformLocation | null>;

  return {
    id: DETAIL_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(owner, gl) {
      map = owner;
      try {
        program = gl.createProgram();
        if (!program) throw new Error("Could not allocate campus exterior program");
        compile(gl, program, gl.VERTEX_SHADER, VERTEX);
        compile(gl, program, gl.FRAGMENT_SHADER, FRAGMENT);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Campus exterior link failed");
        uniforms = {
          camera: gl.getUniformLocation(program, "camera"),
          sceneTime: gl.getUniformLocation(program, "sceneTime"),
          selected: gl.getUniformLocation(program, "selected"),
          holiday: gl.getUniformLocation(program, "holiday"),
          roofs: gl.getUniformLocation(program, "roofs"),
          clock: gl.getUniformLocation(program, "clock"),
          viewDir: gl.getUniformLocation(program, "viewDir"),
          ground: gl.getUniformLocation(program, "ground"),
          shadowMap: gl.getUniformLocation(program, "shadowMap"),
        };
        for (const { vertices, indices, indexCount, wideIndices } of sections) {
          const vao = gl.createVertexArray();
          if (!vao) throw new Error("Could not allocate campus exterior geometry");
          draws.push({ vao, count: indexCount, indexType: wideIndices ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT });
          gl.bindVertexArray(vao);
          const vertexBuffer = gl.createBuffer();
          const indexBuffer = gl.createBuffer();
          if (vertexBuffer) buffers.push(vertexBuffer);
          if (indexBuffer) buffers.push(indexBuffer);
          if (!vertexBuffer || !indexBuffer) throw new Error("Could not allocate campus exterior buffers");
          gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
          gl.vertexAttribPointer(0, 3, gl.SHORT, false, VERTEX_BYTES, 0);
          gl.vertexAttribPointer(1, 3, gl.BYTE, true, VERTEX_BYTES, 6);
          gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, VERTEX_BYTES, 9);
          gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, true, VERTEX_BYTES, 13);
          for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
        }
        shadowMap = bakeShadows(gl, draws);
        loaded(true);
      } catch (error) {
        console.warn("Campus exterior unavailable", error);
        loaded(false);
      } finally {
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
    },
    render(gl, { defaultProjectionData }) {
      if (!visible() || !program || !shadowMap) return;
      const { time, picked, holiday } = view();
      const projection = defaultProjectionData.mainMatrix;
      // Compose the local transform before converting to float32 to keep the
      // centimetre geometry from jittering at high zoom.
      for (let i = 0; i < 4; i++) {
        matrix[i] = projection[i] * meter;
        matrix[i + 4] = -projection[i + 4] * meter;
        matrix[i + 8] = projection[i + 8] * meter;
        matrix[i + 12] = projection[i] * origin.x + projection[i + 4] * origin.y + projection[i + 12];
      }
      gl.useProgram(program);
      gl.uniformMatrix4fv(uniforms.camera, false, matrix);
      gl.uniform1f(uniforms.sceneTime, time === "night" ? 2 : time === "golden" ? 1 : 0);
      gl.uniform1f(uniforms.holiday, holiday ? 1 : 0);
      gl.uniform1f(uniforms.clock, performance.now() / 1000);
      const angle = map.getBearing() * Math.PI / 180;
      gl.uniform2f(uniforms.viewDir, Math.sin(angle), Math.cos(angle));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadowMap);
      gl.uniform1i(uniforms.shadowMap, 0);
      if (time !== "night") {
        gl.bindVertexArray(null);
        gl.uniform1i(uniforms.ground, 1);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.depthMask(true);
      }
      gl.uniform1i(uniforms.ground, 0);
      for (const [i, draw] of draws.entries()) {
        const selected = BUILDINGS[i] === picked;
        gl.uniform1f(uniforms.selected, selected ? 1 : 0);
        gl.uniform4fv(uniforms.roofs, ROOFLINES[i]);
        drawMesh(gl, draw);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindVertexArray(null);
    },
    onRemove(_map, gl) {
      for (const { vao } of draws) gl.deleteVertexArray(vao);
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      gl.deleteTexture(shadowMap);
      gl.deleteProgram(program);
      draws.length = buffers.length = 0;
      program = null;
    },
  };
}

export function installExploreBuildings(map: Map, view: () => View) {
  const abort = new AbortController();
  let request: Promise<Exterior | null> | undefined;
  let asset: Exterior | null = null;
  let active = false;
  let failed = false;
  let disposed = false;

  const shouldDraw = () => view().outdoor && map.getBounds().intersects(CAMPUS_DETAIL_BOUNDS);
  function showDetail(show: boolean) {
    active = show;
    map.setLayoutProperty(EXTERIOR_PICK_LAYER, "visibility", show ? "visible" : "none");
    const sections = asset?.sections;
    const heights: ExpressionSpecification = show && sections
      ? ["coalesce", ["get", ["get", "building"], ["literal", Object.fromEntries(BUILDINGS.map((id, i) => [id, sections[i].height]))]], ["get", "height"]]
      : ["get", "height"];
    map.setPaintProperty(EXTERIOR_PICK_LAYER, "fill-extrusion-height", heights);
    if (map.getLayer("building-labels")) {
      map.setLayoutProperty("building-labels", "symbol-height-offset", ["+", heights, show ? 2 : 1]);
      map.setLayoutProperty("building-labels", "text-pitch-alignment", show ? "viewport" : "map");
      map.setLayoutProperty("building-labels", "text-rotation-alignment", show ? "viewport" : "map");
      map.setLayoutProperty("building-labels", "text-allow-overlap", !show);
    }
  }
  function refresh() {
    if (disposed || !map.getLayer(EXTERIOR_PICK_LAYER)) return;
    if (!shouldDraw()) {
      if (active) showDetail(false);
      return;
    }
    if (failed) return;
    if (map.getLayer(DETAIL_LAYER)) {
      if (!active) showDetail(true);
      return;
    }
    if (asset) {
      map.addLayer(campusLayer(asset, view, () => active, (ok) => {
        failed = !ok;
        if (ok) showDetail(true);
      // Composite Hunter over the translucent city blocks so they don't wash out the façades.
      }), EXTERIOR_PICK_LAYER);
      return;
    }
    request ??= loadExterior(abort.signal).catch(() => null).then((result) => {
      asset = result;
      failed = result === null;
      refresh();
      return result;
    });
  }
  function restore() {
    if (!map.getLayer(EXTERIOR_PICK_LAYER)) return;
    showDetail(false);
    refresh();
  }
  map.on("zoom", refresh);
  map.on("moveend", refresh);
  map.on("style.load", restore);
  refresh();
  return {
    refresh,
    dispose() {
      disposed = true;
      abort.abort();
      map.off("zoom", refresh);
      map.off("moveend", refresh);
      map.off("style.load", restore);
      if (map.getLayer(DETAIL_LAYER)) map.removeLayer(DETAIL_LAYER);
      if (active && map.getLayer(EXTERIOR_PICK_LAYER)) showDetail(false);
    },
  };
}
