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
  const response = await fetch("/data/hunter-exteriors.bin.gz?v=3", { signal });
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

const VERTEX = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 material;
uniform mat4 camera;
out vec3 surfaceNormal;
out vec3 local;
out vec3 color;
flat out float surfaceKind;
void main() {
  local = position * 0.01;
  surfaceNormal = normal;
  color = material.rgb;
  surfaceKind = material.a * 255.0;
  gl_Position = camera * vec4(local, 1);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 surfaceNormal;
in vec3 local;
in vec3 color;
flat in float surfaceKind;
uniform float sceneTime;
uniform float selected;
uniform float holiday;
uniform vec4 roofs;
uniform float clock;
out vec4 pixel;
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
  if (surfaceKind > 4.5 && local.z < 0.0) discard;
  vec3 n = normalize(surfaceNormal);
  float sun = max(0.0, dot(n, normalize(vec3(-0.5, -0.75, 0.95))));
  float baseShade = 0.74 + sun * 0.28;
  vec3 shaded = color * baseShade;
  bool glazing = surfaceKind > 0.5 && surfaceKind < 3.5;
  if (glazing) {
    float reflection = smoothstep(-0.35, 0.8, sin(dot(local.xy, vec2(0.048, 0.035)) + local.z * 0.12));
    shaded += vec3(0.08, 0.10, 0.12) * reflection;
  }
  if (surfaceKind > 1.5 && surfaceKind < 2.5) {
    vec2 facade = vec2(dot(local.xy, vec2(-n.y, n.x)) / 1.35, local.z / 0.77);
    vec2 line = abs(fract(facade + 0.5) - 0.5);
    vec2 frame = 1.0 - smoothstep(vec2(0.025), vec2(0.025) + min(fwidth(facade), vec2(0.22)), line);
    shaded = mix(shaded, vec3(0.23, 0.25, 0.25), max(frame.x, frame.y) * 0.58);
  }
  if (surfaceKind > 3.5 && surfaceKind < 4.5 && abs(n.z) < 0.2) {
    vec2 panel = vec2(dot(local.xy, vec2(-n.y, n.x)) / 1.8, local.z / 1.15);
    panel.x += mod(floor(panel.y), 2.0) * 0.5;
    vec2 seam = abs(fract(panel + 0.5) - 0.5);
    vec2 edge = 1.0 - smoothstep(vec2(0.005), vec2(0.005) + min(fwidth(panel), vec2(0.1)), seam);
    shaded *= 1.0 - max(edge.x, edge.y) * 0.10;
  }
  if (sceneTime > 1.5) {
    shaded *= vec3(0.50, 0.56, 0.71);
    if (glazing && local.z > 3.0 && abs(n.z) < 0.2) {
      float bay = floor((local.x + local.y * 0.73) / 3.1);
      float floor = floor(local.z / 3.5);
      float glow = fract(sin(dot(vec2(bay, floor), vec2(42.138, 29.61))) * 12345.17);
      shaded = mix(shaded, vec3(0.99, 0.76, 0.43), smoothstep(0.73, 0.98, glow) * 0.7);
    }
  } else if (sceneTime > 0.5) {
    shaded *= vec3(1.04, 0.98, 0.91);
  }
  float glow;
  vec3 bulb = bulbs(n, glow);
  shaded = mix(shaded, bulb * (sceneTime > 1.5 ? 1.25 : 1.0), glow);
  float opacity = surfaceKind > 2.5 && surfaceKind < 3.5 ? 0.22 : 1.0;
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

function campusLayer(exterior: Exterior, view: () => View, visible: () => boolean, loaded: (ok: boolean) => void): CustomLayerInterface {
  const { origin, sections } = exterior;
  const meter = origin.meterInMercatorCoordinateUnits();
  const matrix = new Float32Array(16);
  const draws: { vao: WebGLVertexArrayObject; count: number; indexType: number }[] = [];
  const buffers: WebGLBuffer[] = [];
  let program: WebGLProgram | null = null;
  let uniforms: Record<"camera" | "sceneTime" | "selected" | "holiday" | "roofs" | "clock", WebGLUniformLocation | null>;

  return {
    id: DETAIL_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(_map, gl) {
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
          for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
        }
        loaded(true);
      } catch {
        loaded(false);
      } finally {
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
    },
    render(gl, { defaultProjectionData }) {
      if (!visible() || !program) return;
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
      for (const [i, draw] of draws.entries()) {
        const selected = BUILDINGS[i] === picked;
        gl.uniform1f(uniforms.selected, selected ? 1 : 0);
        gl.uniform4fv(uniforms.roofs, ROOFLINES[i]);
        gl.bindVertexArray(draw.vao);
        gl.drawElements(gl.TRIANGLES, draw.count, draw.indexType, 0);
      }
      gl.bindVertexArray(null);
    },
    onRemove(_map, gl) {
      for (const { vao } of draws) gl.deleteVertexArray(vao);
      for (const buffer of buffers) gl.deleteBuffer(buffer);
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
      }), map.getLayer("context-buildings") ? "context-buildings" : "building-labels");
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
