"use client";

import { LngLat, Map as MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from "maplibre-gl";
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, PaddingOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  campusBuildingsAtLevel,
  campusPodiumLevels,
  CAMPUS_TOP_FLOORS,
  type CampusBuildingId,
  STOREY_HEIGHT,
} from "@/lib/campusLevels";
import { edgeSeconds, type RouteResult } from "@/lib/pathfinding";
import { routeArrows, routeToGeoJSON } from "@/lib/routeGeometry";
import { EXTERIOR_PICK_LAYER, installExploreBuildings } from "@/lib/exploreBuildings";
import type { TourOverlayGeoJSON } from "@/lib/tour";
import {
  BASEMAP_COLOR_PROPERTIES,
  basemapPaint,
  HUNTER_LOCATION,
  INDOOR_GOLDEN_OVERLAY,
  newYorkMonth,
  parkAvenueLights,
  SEASON_TINT,
  sceneStyle,
  seasonForMonth,
  sunElevation,
  timeOfDayForSun,
  weatherForCode,
  type Season,
  type TimeOfDay,
  type Weather,
} from "@/lib/mapScene";
import { renderPostcard, savePostcard } from "@/lib/postcard";
import { SceneControl } from "./SceneControl";
import { WeatherLayer } from "./WeatherLayer";

setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

type Props = {
  buildingId: CampusBuildingId | null;
  floor: number | null;
  panelOpen: boolean;
  selectedRoom: string | null;
  selectedRoomPoint?: [number, number];
  onSelectRoom: (roomId: string) => void;
  activeRoute?: RouteResult | null;
  activeLegIndex?: number | null;
  directionMode?: boolean;
  tourMode?: boolean;
  tourOverview?: boolean;
  tourGeoJSON?: TourOverlayGeoJSON | null;
  onSelectTourStop?: (index: number) => void;
  /** Animate a walker along `activeRoute` with a camera that follows it. */
  tourWalking?: boolean;
  tourWalkPaused?: boolean;
  onTourWalkProgress?: (progress: { leg: number; legFraction: number; fraction: number }) => void;
  onTourWalkDone?: () => void;
  pickedBuilding?: CampusBuildingId | null;
  onPickBuilding?: (id: CampusBuildingId) => void;
};

type FloorProps = {
  id: string;
  roomId: string;
  kind: string;
  scope: string;
  building: string;
  level: number | null;
  base: number;
  height: number;
};
type FloorFeature = {
  type: "Feature";
  geometry: { type: string; coordinates: unknown };
  properties: FloorProps;
};

function bboxOfMany(features: FloorFeature[]): [number, number, number, number] | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (value: unknown) => {
    if (Array.isArray(value) && typeof value[0] === "number") {
      minX = Math.min(minX, value[0] as number);
      minY = Math.min(minY, value[1] as number);
      maxX = Math.max(maxX, value[0] as number);
      maxY = Math.max(maxY, value[1] as number);
      return;
    }
    if (Array.isArray(value)) value.forEach(walk);
  };
  for (const feature of features) walk(feature.geometry.coordinates);
  if (!Number.isFinite(minX)) return null;
  return [minX, minY, maxX, maxY];
}

function isCampusBuildingId(value: string): value is CampusBuildingId {
  return value in CAMPUS_TOP_FLOORS;
}

function indoorFilter(
  kind: string,
  floor: number | null,
  buildingId: CampusBuildingId | null,
): FilterSpecification {
  if (floor === null) return ["==", ["get", "kind"], "__hidden__"] as FilterSpecification;
  const buildingLevels = campusBuildingsAtLevel(buildingId, floor).map((building) => [
    "all",
    ["==", ["get", "building"], building],
    ["==", ["get", "level"], floor],
  ]);
  if (!buildingLevels.length) return ["==", ["get", "kind"], "__hidden__"] as FilterSpecification;
  return [
    "all",
    ["==", ["get", "kind"], kind],
    ["==", ["get", "scope"], "indoor"],
    ["any", ...buildingLevels],
  ] as unknown as FilterSpecification;
}

function stackedPodiumFilter(
  floor: number | null,
  buildingId: CampusBuildingId | null,
): FilterSpecification {
  if (floor === null) return ["==", ["get", "kind"], "__hidden__"] as FilterSpecification;
  const buildingLevels = campusPodiumLevels(buildingId, floor).map(([building, topLevel]) => [
    "all",
    ["==", ["get", "building"], building],
    ["<=", ["get", "level"], topLevel],
  ]);
  if (!buildingLevels.length) return ["==", ["get", "kind"], "__hidden__"] as FilterSpecification;
  return [
    "all",
    ["==", ["get", "kind"], "floor"],
    ["==", ["get", "scope"], "indoor"],
    [">=", ["get", "level"], 1],
    ["any", ...buildingLevels],
  ] as unknown as FilterSpecification;
}

function isVisibleFloor(
  feature: FloorFeature,
  floor: number,
  buildingId: CampusBuildingId | null,
): boolean {
  const { building, kind, level } = feature.properties;
  return kind === "floor"
    && isCampusBuildingId(building)
    && level === floor
    && campusBuildingsAtLevel(buildingId, floor).includes(building);
}

function hasWebGL2(): boolean {
  const canvas = document.createElement("canvas");
  return Boolean(canvas.getContext("webgl2"));
}

function bboxOfCoords(coords: [number, number][]): [number, number, number, number] | null {
  if (coords.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of coords) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

// Keep camera targets clear of the overlay: left panel on desktop, bottom sheet on phones, floor picker on the right.
function cameraPadding(map: MapLibreMap, panelOpen: boolean) {
  const { clientWidth, clientHeight } = map.getContainer();
  if (clientWidth < 768) {
    const sheet = typeof document !== "undefined" ? document.getElementById("map-controls") : null;
    const sheetHeight = sheet ? Math.round(sheet.getBoundingClientRect().height) : panelOpen ? Math.round(clientHeight * 0.44) : 74;
    return {
      top: 58,
      right: 16,
      bottom: Math.min(sheetHeight + 12, Math.round(clientHeight * 0.69)),
      left: 16,
    };
  }
  const panelWidth = document.getElementById("map-controls")?.offsetWidth ?? 336;
  return panelOpen
    ? { top: 80, right: 88, bottom: 72, left: Math.min(panelWidth + 28, clientWidth * 0.49) }
    : { top: 130, right: 88, bottom: 100, left: 72 };
}

const CAMERA_BEARING = -29;
/** Frame all five buildings inside the available map, including the tower tops. */
function centerCampus(map: MapLibreMap, panelOpen: boolean, duration = 550) {
  const { clientHeight, clientWidth } = map.getContainer();
  const padding = cameraPadding(map, panelOpen);
  const width = clientWidth - padding.left - padding.right;
  const height = clientHeight - padding.bottom - padding.top;
  const scale = Math.max(0.5, Math.min(width / 470, height / 535, 1.25));
  map.easeTo({
    center: [-73.96442, 40.76795],
    zoom: 17.25 + Math.log2(scale),
    bearing: CAMERA_BEARING,
    pitch: 46,
    offset: [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2 + 53 * scale],
    duration,
  });
}

const EARTH_CIRCUMFERENCE_M = 40075016.686;
const METERS_PER_DEGREE = 111320;

function levelHeight(level: number) {
  return Math.max(0, (level - 1) * STOREY_HEIGHT);
}

// fitBounds frames the ground, but upper floors sit up to ~65 m above it. For a camera tilted by `pitch`, a point
// h metres up lies on the view axis when the ground target moves h·tan(pitch) forward along the camera heading,
// and it is h/cos(pitch) closer to the camera, so zoom out by that ratio. Screen Y padding also foreshortens by
// cos(pitch) on the ground plane, so dividing vertical padding offset by cos(pitch) centers the room accurately.
function fitElevated(
  map: MapLibreMap,
  box: [number, number, number, number],
  heightMeters: number,
  pitch: number,
  padding: PaddingOptions,
  maxZoom: number,
) {
  const pad = {
    top: padding.top ?? 0,
    bottom: padding.bottom ?? 0,
    left: padding.left ?? 0,
    right: padding.right ?? 0,
  };
  const target = map.cameraForBounds(box, { padding: pad, pitch, bearing: CAMERA_BEARING, maxZoom });
  if (!target?.center || target.zoom === undefined) return;
  const rawLng = (box[0] + box[2]) / 2;
  const rawLat = (box[1] + box[3]) / 2;
  const tilt = (pitch * Math.PI) / 180;
  const heading = (CAMERA_BEARING * Math.PI) / 180;
  const latitude = (rawLat * Math.PI) / 180;
  const targetMetersPerPixel = (EARTH_CIRCUMFERENCE_M * Math.cos(latitude)) / (512 * 2 ** target.zoom);
  const cameraMeters = (0.5 / Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360)) * map.getCanvas().clientHeight * targetMetersPerPixel;
  const elevatedZoom = target.zoom - Math.log2(1 + heightMeters / (Math.cos(tilt) * cameraMeters));
  const forward = heightMeters * Math.tan(tilt);
  const gLng = rawLng + (forward * Math.sin(heading)) / (METERS_PER_DEGREE * Math.cos(latitude));
  const gLat = rawLat + (forward * Math.cos(heading)) / METERS_PER_DEGREE;

  const finalMetersPerPixel = (EARTH_CIRCUMFERENCE_M * Math.cos(latitude)) / (512 * 2 ** elevatedZoom);
  const screenDx = (pad.left - pad.right) / 2;
  const screenDy = ((pad.top - pad.bottom) / 2) / Math.cos(tilt);
  // Map screen offset (right=+x, down=+y) into rotated ground meters; subtract to place target at padded center.
  const cosB = Math.cos(heading);
  const sinB = Math.sin(heading);
  const eastMeters = -(screenDx * cosB - screenDy * sinB) * finalMetersPerPixel;
  const northMeters = (screenDx * sinB + screenDy * cosB) * finalMetersPerPixel;

  map.easeTo({
    center: [
      gLng + eastMeters / (METERS_PER_DEGREE * Math.cos(latitude)),
      gLat + northMeters / METERS_PER_DEGREE,
    ],
    zoom: elevatedZoom,
    pitch,
    bearing: CAMERA_BEARING,
    duration: 700,
  });
}

// Where a point `heightMeters` up appears on the ground plane for the current camera tilt and heading (see fitElevated).
function liftedOnGround(map: MapLibreMap, [lng, lat]: [number, number], heightMeters: number): [number, number] {
  const forward = heightMeters * Math.tan((map.getPitch() * Math.PI) / 180);
  const heading = (map.getBearing() * Math.PI) / 180;
  return [
    lng + (forward * Math.sin(heading)) / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)),
    lat + (forward * Math.cos(heading)) / METERS_PER_DEGREE,
  ];
}

function fitRoom(
  map: MapLibreMap,
  data: FloorFeature[],
  roomId: string,
  level: number | null,
  panelOpen: boolean,
  maxZoom = 19.2,
  { centerOnRoom = false, pitch = 52 }: { centerOnRoom?: boolean; pitch?: number } = {},
): boolean {
  const room = data.filter((item) => item.properties.kind === "room" && item.properties.roomId === roomId && item.properties.level === level);
  const box = bboxOfMany(room);
  if (!box) return false;
  const height = room[0].properties.base ?? 0;
  const padding = cameraPadding(map, panelOpen);
  const target = map.cameraForBounds(box, { padding, pitch, bearing: CAMERA_BEARING, maxZoom });
  // In Explore mode, stay put when already zoomed in; in Tour Mode, center smoothly on each stop.
  if (!centerOnRoom && target?.zoom !== undefined && map.getZoom() >= target.zoom - 0.5) {
    // If the room's middle is already in the area the panels leave clear, stay put; otherwise pan only until it is
    // just inside that area, so a big or edge room never drags the camera far away.
    const { clientWidth: width, clientHeight: viewHeight } = map.getContainer();
    const middle = map.project(liftedOnGround(map, [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], height));
    const inset = 60;
    const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
    const x = clamp(middle.x, padding.left + inset, width - padding.right - inset);
    const y = clamp(middle.y, padding.top + inset, viewHeight - padding.bottom - inset);
    if (x !== middle.x || y !== middle.y) map.panBy([middle.x - x, middle.y - y], { duration: 400 });
    return true;
  }
  fitElevated(map, box, height, pitch, padding, maxZoom);
  return true;
}

function fitFeatures(
  map: MapLibreMap,
  data: FloorFeature[],
  floor: number | null,
  buildingId: CampusBuildingId | null,
  panelOpen: boolean,
  activeRoute?: RouteResult | null,
  activeLegIndex?: number | null,
  directionMode: boolean = false,
) {
  const indoor = floor != null;
  const effectiveBuildingId = directionMode ? null : buildingId;

  let targetBox: [number, number, number, number] | null = null;
  let isStepFocus = false;

  if (activeRoute && activeRoute.legs.length > 0) {
    // 1. Prioritize the currently active leg if activeLegIndex is specified
    const currentLeg =
      activeLegIndex != null && activeRoute.legs[activeLegIndex]
        ? activeRoute.legs[activeLegIndex]
        : null;

    if (currentLeg && currentLeg.coordinates.length > 0) {
      isStepFocus = true;
      const legBbox = bboxOfCoords(currentLeg.coordinates);
      if (legBbox) {
        const [minX, minY, maxX, maxY] = legBbox;
        // Pad by ~25m so camera frames the route segment closely with clear corridor context
        const minSpanLon = 0.00017; // Keep a little corridor context on short legs.
        const minSpanLat = 0.00013; // ~25m
        const midX = (minX + maxX) / 2;
        const midY = (minY + maxY) / 2;
        const halfSpanX = Math.max((maxX - minX) / 2 + 0.0001, minSpanLon);
        const halfSpanY = Math.max((maxY - minY) / 2 + 0.00008, minSpanLat);
        targetBox = [midX - halfSpanX, midY - halfSpanY, midX + halfSpanX, midY + halfSpanY];
      }
    } else {
      const floorLegs = activeRoute.legs.filter((l) => l.level === floor);
      if (floorLegs.length > 0) {
        const floorCoords = floorLegs.flatMap((l) => l.coordinates);
        if (floorCoords.length > 0) {
          targetBox = bboxOfCoords(floorCoords);
        }
      }
    }
  }

  const features =
    !indoor
      ? data.filter((item) => item.properties.kind === "mass")
      : effectiveBuildingId == null
        ? data.filter((item) => item.properties.kind === "floor")
        : data.filter((item) => isVisibleFloor(item, floor, effectiveBuildingId));
  const box = targetBox ?? bboxOfMany(features.length ? features : data);
  if (!box) return;
  const padding = cameraPadding(map, panelOpen);
  const pitch = indoor ? 52 : 48;
  const legLevel = activeLegIndex != null ? activeRoute?.legs[activeLegIndex]?.level : undefined;
  const elevation = indoor ? levelHeight(legLevel ?? floor) : 0;

  const targetMaxZoom = isStepFocus
    ? 20.1 // Zoom closely on the active route corridor so users see turns and doors clearly
    : activeRoute
      ? 19.3 // Short routes (one corridor) still fill the view; padding keeps long ones from cropping.
      : indoor
        ? 18.2
        : 16.7;

  fitElevated(map, box, elevation, pitch, padding, targetMaxZoom);
}

// Icon paths on a 24px grid (Lucide-style strokes; restroom figures are filled pictograms).
const BADGE_ICONS: Record<string, [color: string, icon: string]> = {
  "badge-classroom": ["#1e293b", '<path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/>'],
  "badge-lecture": ["#7c3aed", '<path d="M2 3h20M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3M7 21l5-5 5 5"/>'],
  "badge-study": ["#d97706", '<path d="M22 10 12 5 2 10l10 5 10-5zM6 12v5c3 3 9 3 12 0v-5"/>'],
  "badge-office": ["#475569", '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>'],
  "badge-food": ["#ea580c", '<path d="M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2"/>'],
  "badge-lounge": ["#b45309", '<path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0zM4 18v2M20 18v2"/>'],
  "badge-entrance": ["#0f766e", '<path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9M10 12v.01M13 4.56v16.16a1 1 0 0 1-1.24.97L5 20V5.56a2 2 0 0 1 1.52-1.94l4-1A2 2 0 0 1 13 4.56z"/>'],
  "badge-entrance-accessible": ["#1d4ed8", '<circle cx="16" cy="4" r="1"/><path d="m18 19 1-7-6 1M5 8l3-3 5.5 3-2.36 3.5M4.24 14.5a5 5 0 0 0 6.88 6M13.76 17.5a5 5 0 0 0-6.88-6"/>'],
  "badge-subway": ["#1f2937", '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l-2-4M15 21l2-4M9 14h.01M15 14h.01"/>'],
  "badge-bus": ["#0e7490", '<path d="M6 17V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v12M6 11h12M8 21v-4M16 21v-4M6 17h12M9 14h.01M15 14h.01"/>'],
  "badge-stairs": ["#2563eb", '<path d="M3 21h5v-5h5v-5h5V6h3"/>'],
  "badge-escalator": ["#2563eb", '<path d="M3 19h4l10-12h4"/><circle cx="10" cy="7" r="1.5"/><path d="M9 11v3"/>'],
  "badge-elevator": ["#2563eb", '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="m9 9 3-3 3 3M9 15l3 3 3-3"/>'],
  "badge-restroom-men": ["#2563eb", '<g fill="#fff" stroke="none"><circle cx="12" cy="4.5" r="2.3"/><path d="M9.5 8.5h5a1.5 1.5 0 0 1 1.5 1.5v5.5h-2v6.5h-4v-6.5H8V10a1.5 1.5 0 0 1 1.5-1.5z"/></g>'],
  "badge-restroom-women": ["#ec4899", '<g fill="#fff" stroke="none"><circle cx="12" cy="4.5" r="2.3"/><path d="M10 8.5h4l3 8h-3v5.5h-4v-5.5H7z"/></g>'],
  "badge-restroom": ["#1d6fa8", '<g fill="#fff" stroke="none"><circle cx="7.5" cy="4.5" r="2"/><path d="M5.5 8h4a1 1 0 0 1 1 1v5h-1.5v7h-3v-7H4.5V9a1 1 0 0 1 1-1z"/><circle cx="16.5" cy="4.5" r="2"/><path d="M15 8h3l2.5 7H18v6h-3v-6h-2.5z"/></g>'],
};

// A soft continuous curve leaves space for the glyph without a hard white ring.
function badgeSvg(color: string, icon: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <defs>
      <filter id="s" x="-30%" y="-30%" width="160%" height="165%"><feDropShadow dy="3" stdDeviation="3" flood-color="#121029" flood-opacity=".35"/></filter>
      <linearGradient id="light" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".21"/><stop offset=".58" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#130d31" stop-opacity=".15"/></linearGradient>
      <path id="tile" d="M32 6C51 6 57 12 57 31S51 56 32 56 7 50 7 31 13 6 32 6Z"/>
    </defs>
    <use href="#tile" fill="${color}" filter="url(#s)"/>
    <use href="#tile" fill="url(#light)" stroke="white" stroke-opacity=".42" stroke-width="1.6"/>
    <g transform="translate(15.5 14.5) scale(1.375)" fill="none" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${icon}</g>
  </svg>`;
}

// Classrooms show as small dots until zoomed in, so amenities stand out.
const CLASSROOM_DOT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect x="24" y="24" width="16" height="16" rx="6" fill="#475569" stroke="#fff" stroke-opacity=".48" stroke-width="2"/></svg>';

async function addSvgImage(map: MapLibreMap, id: string, svg: string) {
  if (map.hasImage(id)) return;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
}

async function registerCustomBadges(map: MapLibreMap) {
  await Promise.all([
    ...Object.entries(BADGE_ICONS).map(([id, [color, icon]]) => addSvgImage(map, id, badgeSvg(color, icon))),
    addSvgImage(map, "dot-classroom", CLASSROOM_DOT_SVG),
  ]);
}

function tourPinSvg(label: string, status: "current" | "done" | "upcoming"): string {
  const fill = status === "current" ? "#067755" : status === "done" ? "#506072" : "#5b238a";
  return badgeSvg(fill, `<text x="12" y="12.5" text-anchor="middle" dominant-baseline="central" font-family="system-ui,sans-serif" font-size="${label.length > 1 ? 14 : 17}" font-weight="700" fill="white" stroke="none">${label}</text>`);
}

async function ensureTourPinImages(map: MapLibreMap, geojson: TourOverlayGeoJSON) {
  const tasks: Promise<void>[] = [];
  for (const feature of geojson.pins.features) {
    const { number, status } = feature.properties;
    const id = `tour-pin-${number}-${status}`;
    if (!map.hasImage(id)) tasks.push(addSvgImage(map, id, tourPinSvg(number, status)));
  }
  if (tasks.length) await Promise.all(tasks);
}

/** Badge per marker; classroom-category rooms named like lounges or cafés get the food & lounge icons. */
function markerIcon(classroomIcon: string): ExpressionSpecification {
  const name = ["downcase", ["coalesce", ["get", "name"], ""]] as ExpressionSpecification;
  return [
    "case",
    ["==", ["get", "category"], "classroom"],
    ["case", ["in", "lounge", name], "badge-lounge", ["any", ["in", "caf", name], ["in", "dining", name]], "badge-food", classroomIcon],
    ["coalesce", ["get", "iconBadge"], "badge-classroom"],
  ];
}

async function registerRouteMarkerIcons(map: MapLibreMap) {
  await Promise.all([
    addSvgImage(map, "route-start", badgeSvg("#04795d", '<circle cx="13" cy="4" r="1.5"/><path d="m6 21 4-5 2-7 4 4 3 1M5 12l4-4 3 1m0 5 4 3 1 4"/>')),
    addSvgImage(map, "route-destination", badgeSvg("#b45309", '<path d="M6 21V4m0 1c5-4 7 3 13 0v10c-6 3-8-4-13 0"/>')),
  ]);
}

/** Scales a color expression's RGB, so night floor plans keep each room's hue but read dark. */
function dim(color: ExpressionSpecification | string, factor: number): ExpressionSpecification {
  const rgba = ["to-rgba", color] as ExpressionSpecification;
  return ["rgba", ["*", ["at", 0, rgba], factor], ["*", ["at", 1, rgba], factor], ["*", ["at", 2, rgba], factor], ["at", 3, rgba]];
}

// Indoor layer colors by day, and how far each is darkened at night.
const INDOOR_COLORS: Record<string, [day: ExpressionSpecification | string, night: number]> = {
  "stacked-podiums": ["#d2d0ca", 0.35],
  "floor-plate": [["coalesce", ["get", "color"], "#e6e6e6"], 0.3],
  hallways: [["coalesce", ["get", "color"], "#cdd6e0"], 0.4],
  "room-outlines": [["coalesce", ["get", "color"], "#848994"], 0.55],
  walls: [["coalesce", ["get", "color"], "#74777d"], 0.6],
};

function roomColor(selectedRoom: string | null, night = false): ExpressionSpecification {
  // Source venue colors are saturated, and restroom green (#45a862) reads like the selected-room green; map them to pastels.
  const base: ExpressionSpecification = [
    "match",
    ["get", "color"],
    "#45a862", "#8fc1e6", // restrooms → sky blue
    "#ffc72a", "#fbe3a0",
    "#916db8", "#cdbbe0",
    "#ff9900", "#fcd09a",
    "#5f259f", "#b9a3d6",
    ["coalesce", ["get", "color"], "#ffffff"],
  ];
  return [
    "case",
    ["==", ["get", "roomId"], selectedRoom ?? ""],
    "#10b981",
    night ? dim(base, 0.45) : base,
  ];
}

// Basemap (OpenMapTiles) copies of Hunter's own buildings; excluded so they don't z-fight with the campus exterior models.
// shortcut: ids found by matching basemap footprints to hunter-floors.geojson masses; recheck if the basemap or campus data changes.
const BASEMAP_HUNTER_IDS = [1081114240, 2653453830, 2668640830, 2668865400, 36068380];

function selectedRoomFilter(roomId: string | null, level: number | null): FilterSpecification {
  return ["all", ["==", ["get", "kind"], "room"], ["==", ["get", "roomId"], roomId ?? "__none__"], ["==", ["get", "level"], level ?? 1]];
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const NO_FEATURE: FilterSpecification = ["==", ["get", "id"], ""];

type BasemapLayer = { id: string; type: string };

/** Recolors the basemap for the scene, remembering the original colors so clear daylight can restore them. */
function paintBasemap(map: MapLibreMap, layers: BasemapLayer[], time: TimeOfDay, weather: Weather, season: Season, originals: Map<string, unknown>) {
  for (const { id, type } of layers) {
    if (!map.getLayer(id)) continue;
    const colors = new Map(basemapPaint(id, type, time, weather, season));
    for (const property of BASEMAP_COLOR_PROPERTIES[type] ?? []) {
      const key = `${id}|${property}`;
      const color = colors.get(property);
      if (color && !originals.has(key)) originals.set(key, map.getPaintProperty(id, property));
      if (color) map.setPaintProperty(id, property, color);
      else if (originals.has(key)) map.setPaintProperty(id, property, originals.get(key) as string | ExpressionSpecification | undefined);
    }
  }
}

const INTRO_KEY = "hunter-map-intro-seen";

function hideBasemapExtrusions(map: MapLibreMap) {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type === "fill-extrusion") {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }
}

function setMode(
  map: MapLibreMap,
  floor: number | null,
  buildingId: CampusBuildingId | null,
  directionMode: boolean = false,
  tourMode: boolean = false,
) {
  const indoor = floor != null;
  for (const id of [
    "stacked-podiums",
    "floor-plate",
    "hallways",
    "rooms",
    "room-outlines",
    "walls",
    "campus-room-labels",
    "route-ribbons",
    "route-arrows",
    "route-markers-label",
    "room-hover",
    "room-selected-glow",
    "room-selected-beam",
    "room-selected-label",
  ]) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", indoor ? "visible" : "none");
    }
  }
  if (tourMode && map.getLayer("campus-room-labels")) map.setLayoutProperty("campus-room-labels", "visibility", "none");
  // Neighbors would hide floor plates indoors, so the city context is outdoor-only.
  for (const id of ["campus-flat", "building-labels", "campus-entrances", "context-buildings", "transit-stops", "transit-link"]) {
    const tourClutter = tourMode && ["building-labels", "campus-entrances", "transit-stops", "transit-link"].includes(id);
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", indoor || tourClutter ? "none" : "visible");
  }

  // Skybridges connect campus buildings at Level 3.
  // Outdoors uses the detailed 3D exterior mesh, so the flat walkway plate only renders on Level 3 indoors.
  if (map.getLayer("hunter-bridges")) {
    const showBridges = indoor && floor === 3;
    map.setLayoutProperty("hunter-bridges", "visibility", showBridges ? "visible" : "none");
    if (showBridges) {
      map.setPaintProperty("hunter-bridges", "fill-extrusion-base", 7.0);
      map.setPaintProperty("hunter-bridges", "fill-extrusion-height", 7.06);
      map.setPaintProperty("hunter-bridges", "fill-extrusion-color", "#d8dde4");
      map.setPaintProperty("hunter-bridges", "fill-extrusion-opacity", 1.0);
    }
  }

  if (!indoor) {
    if (map.getLayer("campus-room-labels")) map.setFilter("campus-room-labels", ["==", ["get", "id"], ""]);
    if (map.getLayer("route-ribbons")) map.setFilter("route-ribbons", ["==", ["get", "id"], ""]);
    if (map.getLayer("route-arrows")) map.setFilter("route-arrows", ["==", ["get", "id"], ""]);
    if (map.getLayer("route-markers-label")) map.setFilter("route-markers-label", ["==", ["get", "id"], ""]);
    return;
  }

  // In direction mode (or when a route is active), ALWAYS keep all buildings visible
  const effectiveBuildingId = directionMode ? null : buildingId;

  map.setFilter("stacked-podiums", stackedPodiumFilter(floor, effectiveBuildingId));
  map.setFilter("floor-plate", indoorFilter("floor", floor, effectiveBuildingId));
  map.setFilter("hallways", indoorFilter("hallway", floor, effectiveBuildingId));
  map.setFilter("rooms", indoorFilter("room", floor, effectiveBuildingId));
  if (map.getLayer("room-outlines")) {
    map.setFilter("room-outlines", indoorFilter("room-outline", floor, effectiveBuildingId));
  }
  map.setFilter("walls", indoorFilter("wall", floor, effectiveBuildingId));

  const markerFilter = [
    "all",
    ["==", ["get", "level"], floor],
    ["in", ["get", "building"], ["literal", campusBuildingsAtLevel(effectiveBuildingId, floor)]],
  ] as FilterSpecification;

  if (map.getLayer("campus-room-labels")) map.setFilter("campus-room-labels", markerFilter);

  const routeFilter: FilterSpecification = [
    "any",
    ["==", ["get", "level"], floor],
    ["==", ["get", "toLevel"], floor],
  ] as unknown as FilterSpecification;

  if (map.getLayer("route-ribbons")) map.setFilter("route-ribbons", routeFilter);
  if (map.getLayer("route-arrows")) map.setFilter("route-arrows", routeFilter);
  if (map.getLayer("route-markers-label")) {
    map.setFilter("route-markers-label", tourMode ? NO_FEATURE : routeFilter);
  }
}

export function MapView({
  buildingId,
  floor,
  panelOpen,
  selectedRoom,
  selectedRoomPoint,
  onSelectRoom,
  activeRoute,
  activeLegIndex,
  directionMode = false,
  tourMode = false,
  tourOverview = false,
  tourGeoJSON = null,
  onSelectTourStop,
  tourWalking = false,
  tourWalkPaused = false,
  onTourWalkProgress,
  onTourWalkDone,
  pickedBuilding = null,
  onPickBuilding,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onSelectRoomRef = useRef(onSelectRoom);
  const onSelectTourStopRef = useRef(onSelectTourStop);
  onSelectTourStopRef.current = onSelectTourStop;
  const floorRef = useRef(floor);
  const panelOpenRef = useRef(panelOpen);
  const buildingIdRef = useRef(buildingId);
  const activeRouteRef = useRef(activeRoute);
  const activeLegIndexRef = useRef(activeLegIndex);
  const directionModeRef = useRef(directionMode);
  const tourModeRef = useRef(tourMode);
  const tourGeoJSONRef = useRef(tourGeoJSON);
  tourModeRef.current = tourMode;
  tourGeoJSONRef.current = tourGeoJSON;
  const tourWalkPausedRef = useRef(tourWalkPaused);
  tourWalkPausedRef.current = tourWalkPaused;
  const onTourWalkProgressRef = useRef(onTourWalkProgress);
  onTourWalkProgressRef.current = onTourWalkProgress;
  const onTourWalkDoneRef = useRef(onTourWalkDone);
  onTourWalkDoneRef.current = onTourWalkDone;
  const dataRef = useRef<FloorFeature[]>([]);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const basemapLayersRef = useRef<BasemapLayer[]>([]);
  const basemapOriginalsRef = useRef(new Map<string, unknown>());
  // Live mode follows New York's sun, season and weather until the user picks a scene of their own.
  const [live, setLive] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [temperature, setTemperature] = useState<number | null>(null);
  const [time, setTime] = useState<TimeOfDay>(() => timeOfDayForSun(sunElevation(new Date())));
  const exteriorView = useRef({ outdoor: floor == null, time, picked: pickedBuilding, holiday: false });
  const exterior = useRef<ReturnType<typeof installExploreBuildings> | null>(null);
  const [weather, setWeather] = useState<Weather>("clear");
  const [season, setSeason] = useState<Season>(() => seasonForMonth(newYorkMonth(new Date())));
  const [toast, setToast] = useState<string | null>(null);
  const outdoor = floor == null;
  const night = time === "night";
  const sceneTime = time;
  const scene = useMemo(() => sceneStyle(sceneTime, outdoor ? weather : "clear"), [sceneTime, outdoor, weather]);
  const shownFloorRef = useRef(floor);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Loading campus map…");
  onSelectRoomRef.current = onSelectRoom;
  const onPickBuildingRef = useRef(onPickBuilding);
  onPickBuildingRef.current = onPickBuilding;
  floorRef.current = floor;
  panelOpenRef.current = panelOpen;
  buildingIdRef.current = buildingId;
  activeRouteRef.current = activeRoute;
  activeLegIndexRef.current = activeLegIndex;
  directionModeRef.current = directionMode;

  useEffect(() => {
    if (!rootRef.current || mapRef.current) return;
    if (!hasWebGL2()) {
      setStatus("This browser cannot draw the map. Open http://localhost:3000 in Chrome or Edge.");
      return;
    }

    const map = new MapLibreMap({
      container: rootRef.current,
      style: "https://tiles.openfreemap.org/styles/positron",
      center: [-73.9646, 40.7685],
      zoom: 16.6,
      pitch: 56,
      bearing: -29,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true, contextType: "webgl2" },
    });
    map.addControl(new NavigationControl({ visualizePitch: true }), "bottom-right");
    mapRef.current = map;

    let cancelled = false;
    const addFloors = async () => {
      if (cancelled || map.getSource("floors")) return;
      try {
        hideBasemapExtrusions(map);
        basemapLayersRef.current = (map.getStyle().layers ?? []).filter((layer) => layer.type !== "fill-extrusion").map(({ id, type }) => ({ id, type }));
        await Promise.all([registerCustomBadges(map), registerRouteMarkerIcons(map)]);
        if (cancelled) return;
        const response = await fetch("/data/hunter-floors.geojson?v=11");
        if (!response.ok) throw new Error(`Could not load floor data (${response.status})`);
        const data = await response.json();
        if (cancelled) return;
        dataRef.current = data.features;
        map.addSource("floors", { type: "geojson", data, promoteId: "id" });
        map.addLayer({
          id: "campus-flat",
          type: "fill",
          source: "floors",
          filter: ["==", ["get", "kind"], "context"],
          paint: {
            "fill-color": "#cbc8c2",
            "fill-opacity": 0.9,
          },
        });
        // Lit trees down the Park Avenue median, shown on winter evenings; buildings draw over them.
        map.addSource("park-avenue-lights", { type: "geojson", data: parkAvenueLights() });
        map.addLayer({
          id: "park-avenue-lights-glow",
          type: "circle",
          source: "park-avenue-lights",
          layout: { visibility: "none" },
          paint: { "circle-color": "#ffcf87", "circle-opacity": 0.45, "circle-blur": 1, "circle-pitch-alignment": "map", "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 15, 5, 18, 22] },
        });
        map.addLayer({
          id: "park-avenue-lights",
          type: "circle",
          source: "park-avenue-lights",
          layout: { visibility: "none" },
          paint: { "circle-color": "#fff4d6", "circle-opacity": 0.95, "circle-blur": 0.6, "circle-pitch-alignment": "map", "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 15, 1.5, 18, 6] },
        });
        if (map.getSource("openmaptiles")) {
          map.addLayer({
            id: "context-buildings",
            type: "fill-extrusion",
            source: "openmaptiles",
            "source-layer": "building",
            minzoom: 14,
            // When building parts exist, the basemap marks their enclosing footprint as 2D-only.
            filter: ["all", ["!=", ["get", "hide_3d"], true], ["!", ["in", ["id"], ["literal", BASEMAP_HUNTER_IDS]]]],
            paint: {
              "fill-extrusion-color": "#e6e3dd",
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-height": ["coalesce", ["get", "render_height"], 10],
              "fill-extrusion-opacity": 0.5,
              "fill-extrusion-vertical-gradient": true,
            },
          });
        }
        // Invisible 3D pick boxes match the exterior meshes so clicking a building opens its card.
        map.addLayer({
          id: EXTERIOR_PICK_LAYER,
          type: "fill-extrusion",
          source: "floors",
          filter: ["==", ["get", "kind"], "mass"],
          layout: { visibility: "none" },
          paint: { "fill-extrusion-height": ["get", "height"], "fill-extrusion-opacity": 0 },
        });
        map.addLayer({
          id: "hunter-bridges",
          type: "fill-extrusion",
          source: "floors",
          filter: ["==", ["get", "kind"], "bridge"],
          layout: { visibility: "none" },
          paint: {
            "fill-extrusion-color": "#d8dde4",
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        // See-through neighbors must draw after Hunter's buildings, or they hide them instead of letting them show through.
        if (map.getLayer("context-buildings")) map.moveLayer("context-buildings");
        map.addLayer({
          id: "stacked-podiums",
          type: "fill-extrusion",
          source: "floors",
          filter: stackedPodiumFilter(floorRef.current, buildingIdRef.current),
          paint: {
            "fill-extrusion-color": INDOOR_COLORS["stacked-podiums"][0],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["+", ["get", "base"], STOREY_HEIGHT],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": true,
          },
        });
        map.addLayer({
          id: "floor-plate",
          type: "fill-extrusion",
          source: "floors",
          filter: indoorFilter("floor", floorRef.current, buildingIdRef.current),
          paint: {
            "fill-extrusion-color": INDOOR_COLORS["floor-plate"][0],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        map.addLayer({
          id: "hallways",
          type: "fill-extrusion",
          source: "floors",
          filter: indoorFilter("hallway", floorRef.current, buildingIdRef.current),
          paint: {
            "fill-extrusion-color": INDOOR_COLORS.hallways[0],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        map.addLayer({
          id: "rooms",
          type: "fill-extrusion",
          source: "floors",
          filter: indoorFilter("room", floorRef.current, buildingIdRef.current),
          paint: {
            "fill-extrusion-color": roomColor(null),
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        map.addLayer({
          id: "room-outlines",
          type: "fill-extrusion",
          source: "floors",
          filter: indoorFilter("room-outline", floorRef.current, buildingIdRef.current),
          paint: {
            "fill-extrusion-color": INDOOR_COLORS["room-outlines"][0],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        map.addLayer({
          id: "walls",
          type: "fill-extrusion",
          source: "floors",
          filter: indoorFilter("wall", floorRef.current, buildingIdRef.current),
          paint: {
            "fill-extrusion-color": INDOOR_COLORS.walls[0],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        // Selected room: a pulsing glow slab on top of the room plus a short, faint halo above it.
        map.addLayer({
          id: "room-selected-glow",
          type: "fill-extrusion",
          source: "floors",
          filter: selectedRoomFilter(null, null),
          paint: {
            "fill-extrusion-color": "#34d399",
            "fill-extrusion-base": ["get", "height"],
            "fill-extrusion-height": ["+", ["get", "height"], 0.3],
            "fill-extrusion-opacity": 0.9,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        map.addLayer({
          id: "room-selected-beam",
          type: "fill-extrusion",
          source: "floors",
          filter: selectedRoomFilter(null, null),
          paint: {
            "fill-extrusion-color": "#6ee7b7",
            "fill-extrusion-base": ["+", ["get", "height"], 0.3],
            "fill-extrusion-height": ["+", ["get", "height"], 1.5],
            "fill-extrusion-opacity": 0.25,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        // Room under the mouse: a thin white wash on top brightens it.
        map.addLayer({
          id: "room-hover",
          type: "fill-extrusion",
          source: "floors",
          filter: NO_FEATURE,
          paint: {
            "fill-extrusion-color": "#ffffff",
            "fill-extrusion-base": ["get", "height"],
            "fill-extrusion-height": ["+", ["get", "height"], 0.12],
            "fill-extrusion-opacity": 0.5,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        map.addSource("campus-markers", {
          type: "geojson",
          data: "/data/campus-markers.geojson?v=14",
        });
        map.addLayer({
          id: "campus-room-labels",
          type: "symbol",
          source: "campus-markers",
          filter: ["==", ["get", "level"], floorRef.current ?? 1],
          layout: {
            "symbol-placement": "point",
            "icon-image": ["step", ["zoom"], markerIcon("dot-classroom"), 18.6, markerIcon("badge-classroom")],
            "icon-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              16, 0.48,
              17.5, 0.65,
              19, 0.85
            ],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "symbol-height-anchor": "absolute",
            "symbol-height-offset": ["+", ["get", "base"], 0.28],
            "text-field": ["get", "displayCode"],
            "text-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              16, 9.5,
              17.5, 11,
              19, 12.5
            ],
            "text-anchor": "left",
            "text-offset": [0.85, 0],
            "text-allow-overlap": false,
            "text-ignore-placement": false,
            "text-optional": true,
            "text-pitch-alignment": "viewport",
            "text-rotation-alignment": "viewport",
            "text-max-width": 12,
          },
          paint: {
            "text-color": "#1e293b",
            "text-halo-color": "#ffffff",
            "text-halo-width": 2,
          },
        });
        const initialRoute = routeToGeoJSON(activeRouteRef.current);
        map.addSource("route-ribbons", {
          type: "geojson",
          data: initialRoute.ribbons,
        });
        map.addSource("route-markers", {
          type: "geojson",
          data: initialRoute.markers,
        });
        map.addLayer({
          id: "route-ribbons",
          type: "fill-extrusion",
          source: "route-ribbons",
          paint: {
            "fill-extrusion-color": ["coalesce", ["get", "color"], "#8b5cf6"],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 0.94,
            "fill-extrusion-vertical-gradient": true,
          },
        });
        map.addSource("route-arrows", {
          type: "geojson",
          data: routeArrows(activeRouteRef.current)(0),
        });
        map.addLayer({
          id: "route-arrows",
          type: "fill-extrusion",
          source: "route-arrows",
          paint: {
            "fill-extrusion-color": "#ffffff",
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-opacity": 1,
            "fill-extrusion-vertical-gradient": false,
          },
        });
        map.addLayer({
          id: "route-markers-label",
          type: "symbol",
          source: "route-markers",
          layout: {
            "symbol-placement": "point",
            "icon-image": ["match", ["get", "kind"], "start", "route-start", "escalator", "badge-escalator", "stairs", "badge-stairs", "elevator", "badge-elevator", "route-destination"],
            "icon-size": 1.08,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "text-field": [
              "case",
              ["==", ["get", "kind"], "start"],
              ["concat", "Start: ", ["get", "label"]],
              ["==", ["get", "kind"], "destination"],
              ["concat", "End: ", ["get", "label"]],
              ["get", "label"]
            ],
            "text-size": 12,
            "text-anchor": ["case", ["==", ["get", "kind"], "destination"], "top", "bottom"],
            "text-offset": ["case", ["==", ["get", "kind"], "destination"], ["literal", [0, 1.6]], ["literal", [0, -1.6]]],
            "text-allow-overlap": true,
            "text-ignore-placement": true,
            "symbol-height-anchor": "absolute",
            "symbol-height-offset": ["+", ["get", "base"], 1.1],
            "text-pitch-alignment": "viewport",
            "text-rotation-alignment": "viewport",
          },
          paint: {
            "text-color": "#35214f",
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.8,
            "text-halo-blur": 0.8,
          },
        });
        map.addLayer({
          id: "room-selected-label",
          type: "symbol",
          source: "campus-markers",
          filter: selectedRoomFilter(null, null),
          layout: {
            "symbol-placement": "point",
            "text-field": ["get", "roomId"],
            "text-size": 16,
            "text-allow-overlap": true,
            "text-ignore-placement": true,
            "symbol-height-anchor": "absolute",
            "symbol-height-offset": ["+", ["get", "base"], 3],
            "text-pitch-alignment": "viewport",
            "text-rotation-alignment": "viewport",
          },
          paint: {
            "text-color": "#065f46",
            "text-halo-color": "#ffffff",
            "text-halo-width": 3,
          },
        });
        map.addLayer({
          id: "building-labels",
          type: "symbol",
          source: "floors",
          filter: ["==", ["get", "kind"], "mass"],
          layout: {
            "symbol-placement": "point",
            "text-field": ["get", "name"],
            "text-size": 12,
            "text-max-width": 9,
            "text-allow-overlap": true,
            "text-pitch-alignment": "map",
            "text-rotation-alignment": "map",
            "symbol-height-anchor": "absolute",
            "symbol-height-offset": ["+", ["get", "height"], 1],
          },
          paint: {
            "text-color": "#ffffff",
            "text-halo-color": "#4b1d72",
            "text-halo-width": 1.25,
          },
        });
        // Street entrances, outdoors only. Accessible ones use the wheelchair badge.
        const entrances = await fetch("/data/campus-entrances.geojson").then((res) => (res.ok ? res.json() : { type: "FeatureCollection", features: [] })).catch(() => ({ type: "FeatureCollection", features: [] }));
        if (cancelled) return;
        map.addSource("campus-entrances", { type: "geojson", data: entrances });
        map.addLayer({
          id: "campus-entrances",
          type: "symbol",
          source: "campus-entrances",
          layout: {
            "icon-image": ["case", ["get", "accessible"], "badge-entrance-accessible", "badge-entrance"],
            "icon-size": 0.94,
            "icon-allow-overlap": false,
            "text-field": ["get", "name"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 16.5, 0, 17.0, 11],
            "text-anchor": "top",
            "text-offset": [0, 1.3],
            "text-max-width": 10,
            "text-optional": true,
          },
          paint: {
            "text-color": "#1e293b",
            "text-halo-color": "#ffffff",
            "text-halo-width": 2,
          },
        });
        map.addSource("tour-loop", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({
          id: "tour-overview-line",
          type: "line",
          source: "tour-loop",
          layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
          paint: { "line-color": "#5b238a", "line-width": 3, "line-dasharray": [2, 2], "line-opacity": 0.75 },
        });
        map.addSource("tour-pins", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({
          id: "tour-pins",
          type: "symbol",
          source: "tour-pins",
          layout: {
            visibility: "none",
            "symbol-placement": "point",
            "icon-image": ["concat", "tour-pin-", ["get", "number"], "-", ["get", "status"]],
            "icon-size": ["case", ["==", ["get", "status"], "current"], 1.18, 0.97],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "symbol-height-anchor": "absolute",
            "symbol-height-offset": ["get", "heightOffset"],
            "text-field": ["case", ["==", ["get", "status"], "current"], ["concat", "Stop ", ["get", "number"], " · ", ["get", "title"]], ""],
            "text-size": 12,
            "text-optional": true,
            "text-anchor": "bottom",
            "text-offset": [0, -1.55],
            "text-allow-overlap": true,
            "text-ignore-placement": true,
            "text-pitch-alignment": "viewport",
            "text-rotation-alignment": "viewport",
          },
          paint: {
            "text-color": "#065f46",
            "text-halo-color": "#ffffff",
            "text-halo-width": 2.5,
          },
        });
        map.on("click", "tour-pins", (event) => {
          const idx = event.features?.[0]?.properties?.index;
          if (idx !== undefined && idx !== null) onSelectTourStopRef.current?.(Number(idx));
        });
        map.on("mouseenter", "tour-pins", () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", "tour-pins", () => { map.getCanvas().style.cursor = ""; });
        // Subway entrances, stations and bus stops from OpenStreetMap, outdoors only.
        if (map.getSource("openmaptiles")) {
          map.addSource("transit-link", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          map.addLayer({
            id: "transit-link",
            type: "line",
            source: "transit-link",
            layout: { "line-cap": "round" },
            paint: { "line-color": "#5b238a", "line-width": 3, "line-dasharray": [1, 1.5] },
          });
          map.addLayer({
            id: "transit-stops",
            type: "symbol",
            source: "openmaptiles",
            "source-layer": "poi",
            minzoom: 16,
            filter: ["any", ["==", ["get", "subclass"], "subway_entrance"], ["all", ["==", ["get", "class"], "railway"], ["==", ["get", "subclass"], "station"]], ["==", ["get", "subclass"], "bus_stop"]],
            layout: {
              "icon-image": ["case", ["==", ["get", "subclass"], "bus_stop"], "badge-bus", "badge-subway"],
              "icon-size": 0.75,
              "icon-allow-overlap": true,
              "text-field": ["case", ["==", ["get", "subclass"], "station"], ["coalesce", ["get", "name"], ""], ""],
              "text-size": 11,
              "text-anchor": "top",
              "text-offset": [0, 1.2],
              "text-optional": true,
            },
            paint: { "text-color": "#1f2937", "text-halo-color": "#ffffff", "text-halo-width": 2 },
          });
          // Tapping a stop links it to the nearest Hunter entrance with a dashed line and a walking time.
          let transitPopup: Popup | null = null;
          map.on("click", "transit-stops", (event) => {
            const stop = event.features?.[0];
            if (!stop || stop.geometry.type !== "Point") return;
            const from = new LngLat(...(stop.geometry.coordinates as [number, number]));
            const nearest = (entrances.features as { geometry: { coordinates: [number, number] }; properties: { name: string } }[])
              .map((entrance) => ({ entrance, meters: from.distanceTo(new LngLat(...entrance.geometry.coordinates)) }))
              .sort((a, b) => a.meters - b.meters)[0];
            const name = String(stop.properties?.name ?? (stop.properties?.subclass === "bus_stop" ? "Bus stop" : "Subway entrance"));
            transitPopup?.remove();
            if (!nearest) return;
            const minutes = Math.max(1, Math.round(edgeSeconds("walk", nearest.meters, 0, 0) / 60));
            (map.getSource("transit-link") as GeoJSONSource).setData({
              type: "Feature",
              geometry: { type: "LineString", coordinates: [from.toArray(), nearest.entrance.geometry.coordinates] },
              properties: {},
            });
            transitPopup = new Popup({ offset: 14, className: "transit-popup", maxWidth: "240px" })
              .setLngLat(from)
              .setText(`${name}: ${Math.round(nearest.meters)} m to ${nearest.entrance.properties.name}, about ${minutes} min walk`)
              .addTo(map);
            transitPopup.on("close", () => (map.getSource("transit-link") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [] }));
          });
          map.on("mouseenter", "transit-stops", () => { map.getCanvas().style.cursor = "pointer"; });
          map.on("mouseleave", "transit-stops", () => { map.getCanvas().style.cursor = ""; });
        }
        setMode(map, floorRef.current, buildingIdRef.current, directionModeRef.current, tourModeRef.current);
        // Outdoors, tapping one of Hunter's buildings opens its card (stops and entrances on top win).
        const buildingLayers = ["building-labels", EXTERIOR_PICK_LAYER];
        map.on("click", buildingLayers, (event) => {
          if (tourModeRef.current) return;
          const onTop = ["transit-stops", "campus-entrances"].filter((id) => map.getLayer(id));
          if (onTop.length && map.queryRenderedFeatures(event.point, { layers: onTop }).length) return;
          const building = String(event.features?.[0]?.properties?.building ?? "");
          if (isCampusBuildingId(building)) onPickBuildingRef.current?.(building);
        });
        map.on("mouseenter", buildingLayers, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", buildingLayers, () => { map.getCanvas().style.cursor = ""; });
        map.on("click", "rooms", (event) => {
          const roomId = event.features?.[0]?.properties?.roomId;
          if (roomId) onSelectRoomRef.current(String(roomId));
        });
        map.on("mouseenter", "rooms", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "rooms", () => {
          map.getCanvas().style.cursor = "";
        });
        // Hover highlight and name tooltip, only where there is a real mouse (taps would leave them stuck).
        if (window.matchMedia("(hover: hover)").matches) {
          let hoveredId = "";
          map.on("mousemove", "rooms", (event) => {
            if (tourModeRef.current) return;
            const props = event.features?.[0]?.properties;
            const tooltip = tooltipRef.current;
            if (String(props?.id ?? "") !== hoveredId) {
              hoveredId = String(props?.id ?? "");
              map.setFilter("room-hover", ["==", ["get", "id"], hoveredId]);
              if (tooltip) tooltip.textContent = String(props?.name || props?.roomId || "");
            }
            if (!tooltip) return;
            tooltip.hidden = !tooltip.textContent;
            tooltip.style.transform = `translate(${event.point.x + 14}px, ${event.point.y + 18}px)`;
          });
          map.on("mouseleave", "rooms", () => {
            hoveredId = "";
            map.setFilter("room-hover", NO_FEATURE);
            if (tooltipRef.current) tooltipRef.current.hidden = true;
          });
        }
        map.on("click", "campus-room-labels", (event) => {
          const roomId = event.features?.[0]?.properties?.roomId;
          if (roomId) onSelectRoomRef.current(String(roomId));
        });
        map.on("mouseenter", "campus-room-labels", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "campus-room-labels", () => {
          map.getCanvas().style.cursor = "";
        });
        map.resize();
        await new Promise<void>((resolve) => {
          const onData = (event: { sourceId?: string }) => {
            if (event.sourceId !== "floors" || !map.isSourceLoaded("floors")) return;
            map.off("sourcedata", onData);
            resolve();
          };
          map.on("sourcedata", onData);
        });
        if (cancelled) return;
        exterior.current = installExploreBuildings(map, () => exteriorView.current);
        setStatus("");
        setReady(true);
        if (rootRef.current) rootRef.current.dataset.ready = "1";
        if (floorRef.current == null && !tourModeRef.current) centerCampus(map, panelOpenRef.current, 0);
        // A slow sweep onto campus, only on a student's first visit; any drag or zoom stops it.
        let seen = true;
        try {
          seen = localStorage.getItem(INTRO_KEY) === "1";
          localStorage.setItem(INTRO_KEY, "1");
        } catch {
          // Without storage we can't tell a first visit, so skip the intro rather than replay it daily.
        }
        if (!seen && floorRef.current == null && !prefersReducedMotion()) {
          const end = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
          map.jumpTo({ zoom: end.zoom - 1.8, pitch: 30, bearing: end.bearing - 140 });
          map.easeTo({ ...end, duration: 2300, easing: (t) => 1 - (1 - t) ** 3 });
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "Could not load campus map");
      }
    };

    map.on("error", (event) => {
      const message = event.error?.message ?? "Map failed to render";
      if (!map.getSource("floors")) setStatus(message);
    });
    map.once("load", () => {
      void addFloors();
    });
    if (map.loaded()) void addFloors();

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(rootRef.current);

    return () => {
      cancelled = true;
      observer.disconnect();
      exterior.current?.dispose();
      exterior.current = null;
      map.remove();
      mapRef.current = null;
      // A remount (e.g. hot reload) builds a new map; effects must wait for it to load again.
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const view = exteriorView.current;
    view.outdoor = outdoor;
    view.time = sceneTime;
    view.picked = pickedBuilding;
    view.holiday = season === "winter";
    exterior.current?.refresh();
    mapRef.current?.triggerRepaint();
    if (!view.holiday || !outdoor || prefersReducedMotion()) return;
    // Twinkle the holiday string lights at about 12 fps instead of redrawing every frame.
    const timer = setInterval(() => mapRef.current?.triggerRepaint(), 80);
    return () => clearInterval(timer);
  }, [outdoor, sceneTime, pickedBuilding, season]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!live) return;
    setTime(timeOfDayForSun(sunElevation(now)));
    setSeason(seasonForMonth(newYorkMonth(now)));
  }, [live, now]);

  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    const load = () =>
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${HUNTER_LOCATION.lat}&longitude=${HUNTER_LOCATION.lon}&current=weather_code,temperature_2m&temperature_unit=fahrenheit`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data: { current?: { weather_code?: number; temperature_2m?: number } } | null) => {
          if (typeof data?.current?.weather_code === "number") setWeather(weatherForCode(data.current.weather_code));
          if (typeof data?.current?.temperature_2m === "number") setTemperature(Math.round(data.current.temperature_2m));
        })
        // Offline or blocked: keep the current weather.
        .catch(() => {});
    load();
    const timer = setInterval(load, 15 * 60_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [live]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const show = outdoor && season === "winter" && time !== "day";
    for (const id of ["park-avenue-lights-glow", "park-avenue-lights"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", show ? "visible" : "none");
    }
  }, [ready, outdoor, season, time]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map?.getLayer("rooms")) return;
    setMode(map, floor, buildingId, directionMode, tourMode);
    map.setFilter("room-hover", NO_FEATURE);
    if (tooltipRef.current) tooltipRef.current.hidden = true;
    // Keep the 3D structure legible through the route and nearby rooms.
    const opacities: [layer: string, property: "fill-extrusion-opacity" | "icon-opacity" | "text-opacity", value: number][] = [
      ["floor-plate", "fill-extrusion-opacity", 1],
      ["hallways", "fill-extrusion-opacity", 1],
      ["rooms", "fill-extrusion-opacity", directionMode ? 0.35 : 1],
      ["room-outlines", "fill-extrusion-opacity", 1],
      ["walls", "fill-extrusion-opacity", directionMode ? 0.5 : 1],
      ["campus-room-labels", "icon-opacity", directionMode ? 0.12 : 1],
      ["campus-room-labels", "text-opacity", directionMode ? 0.28 : 1],
    ];
    const present = opacities.filter(([layer]) => map.getLayer(layer));
    const floorChanged = shownFloorRef.current !== floor;
    shownFloorRef.current = floor;
    if (!floorChanged || floor == null || prefersReducedMotion()) {
      for (const [layer, property, value] of present) map.setPaintProperty(layer, property, value);
      return;
    }
    // New floor: start it invisible, then fade it in.
    for (const [layer, property] of present) {
      map.setPaintProperty(layer, `${property}-transition`, { duration: 0, delay: 0 });
      map.setPaintProperty(layer, property, 0);
    }
    const frame = requestAnimationFrame(() => {
      for (const [layer, property, value] of present) {
        map.setPaintProperty(layer, `${property}-transition`, { duration: 280, delay: 0 });
        map.setPaintProperty(layer, property, value);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, floor, buildingId, directionMode, tourMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setLight({ anchor: "map", ...scene.light });
    map.setSky(scene.sky);
    if (map.getLayer("context-buildings")) {
      map.setPaintProperty("context-buildings", "fill-extrusion-color", scene.neighbors);
      map.setPaintProperty("context-buildings", "fill-extrusion-opacity", scene.neighborOpacity);
    }
    paintBasemap(map, basemapLayersRef.current, sceneTime, outdoor ? weather : "clear", season, basemapOriginalsRef.current);
  }, [ready, scene, outdoor, sceneTime, weather, season]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    for (const [id, [day, nightDim]] of Object.entries(INDOOR_COLORS)) {
      if (map.getLayer(id)) map.setPaintProperty(id, "fill-extrusion-color", night ? dim(day, nightDim) : day);
    }
    map.setPaintProperty("route-markers-label", "text-color", night ? "#f9f6ff" : "#35214f");
    map.setPaintProperty("route-markers-label", "text-halo-color", night ? "#16152b" : "#ffffff");
    map.setPaintProperty("campus-room-labels", "text-color", night ? "#e5e7eb" : "#1e293b");
    map.setPaintProperty("campus-room-labels", "text-halo-color", night ? "#111827" : "#ffffff");
  }, [ready, night]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map?.getLayer("rooms")) return;
    map.setPaintProperty("rooms", "fill-extrusion-color", roomColor(selectedRoom, night));
    map.setFilter("room-selected-glow", selectedRoomFilter(selectedRoom, floorRef.current));
    map.setFilter("room-selected-beam", selectedRoomFilter(selectedRoom, floorRef.current));
    map.setFilter("room-selected-label", tourMode ? NO_FEATURE : selectedRoomFilter(selectedRoom, floorRef.current));
    if (!selectedRoom || prefersReducedMotion()) return;

    // Pulse only the two single-feature layers, about 30 times a second.
    let frame = 0;
    let last = 0;
    const pulse = (time: number) => {
      frame = requestAnimationFrame(pulse);
      if (time - last < 33) return;
      last = time;
      const wave = (Math.sin(time / 380) + 1) / 2;
      map.setPaintProperty("room-selected-glow", "fill-extrusion-opacity", 0.55 + wave * 0.45);
      map.setPaintProperty("room-selected-beam", "fill-extrusion-opacity", 0.1 + wave * 0.25);
    };
    frame = requestAnimationFrame(pulse);
    return () => cancelAnimationFrame(frame);
  }, [ready, selectedRoom, night, tourMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const geojson = routeToGeoJSON(activeRoute);
    const ribbonSource = map.getSource("route-ribbons") as GeoJSONSource | undefined;
    const markerSource = map.getSource("route-markers") as GeoJSONSource | undefined;
    if (ribbonSource) ribbonSource.setData(geojson.ribbons);
    if (markerSource) markerSource.setData(geojson.markers);
  }, [ready, activeRoute]);

  useEffect(() => {
    const source = mapRef.current?.getSource("route-arrows") as GeoJSONSource | undefined;
    if (!ready || !source) return;
    const arrows = routeArrows(activeRoute);
    source.setData(arrows(0));
    if (!activeRoute || prefersReducedMotion()) return;

    // Slide the arrows along the route at walking pace, about 20 updates a second.
    let frame = 0;
    let last = 0;
    const slide = (time: number) => {
      frame = requestAnimationFrame(slide);
      if (time - last < 50) return;
      last = time;
      source.setData(arrows((time / 1000) * 1.4));
    };
    frame = requestAnimationFrame(slide);
    return () => cancelAnimationFrame(frame);
  }, [ready, activeRoute]);

  useEffect(() => {
    const map = mapRef.current;
    // Use the routing point for places such as the subway entrance without a room polygon.
    if (!ready || !map || !selectedRoom || directionMode || tourMode) return;
    const roomInView = fitRoom(map, dataRef.current, selectedRoom, floorRef.current, panelOpenRef.current);
    if (!roomInView && selectedRoomPoint) {
      const [lng, lat] = selectedRoomPoint;
      const box: [number, number, number, number] = [lng, lat, lng, lat];
      fitElevated(map, box, levelHeight(floorRef.current ?? 1), 52, cameraPadding(map, panelOpenRef.current), 18.8);
    }
    return () => { map.stop(); };
  }, [ready, selectedRoom, selectedRoomPoint, directionMode, tourMode]);

  useEffect(() => {
    const map = mapRef.current;
    // Frame the route on this floor as soon as it is found, then each leg once guidance starts.
    if (!ready || !map || !directionMode || !activeRoute || tourMode) return;
    fitFeatures(
      map,
      dataRef.current,
      floorRef.current,
      buildingIdRef.current,
      panelOpenRef.current,
      activeRoute,
      activeLegIndex,
      directionMode
    );
    // Stop a route animation if the user leaves Directions mid-transition.
    return () => { map.stop(); };
  }, [ready, activeRoute, activeLegIndex, directionMode, tourMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const loopLayer = map.getLayer("tour-overview-line");
    const pinsLayer = map.getLayer("tour-pins");
    const loopSrc = map.getSource("tour-loop") as GeoJSONSource | undefined;
    const pinsSrc = map.getSource("tour-pins") as GeoJSONSource | undefined;
    if (!tourMode || !tourGeoJSON) {
      if (loopLayer) map.setLayoutProperty("tour-overview-line", "visibility", "none");
      if (pinsLayer) map.setLayoutProperty("tour-pins", "visibility", "none");
      return;
    }
    const massHeights = new Map<string, number>();
    for (const feature of dataRef.current) {
      if (feature.properties.kind === "mass") {
        const b = feature.properties.building;
        massHeights.set(b, Math.max(massHeights.get(b) ?? 0, feature.properties.height ?? 25));
      }
    }
    const pinsWithElevation = {
      ...tourGeoJSON.pins,
      features: tourGeoJSON.pins.features.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          heightOffset: outdoor ? (massHeights.get(f.properties.building) ?? 25) + 2 : f.properties.base + 1.4,
        },
      })),
    };
    let cancelled = false;
    void ensureTourPinImages(map, tourGeoJSON).then(() => {
      if (cancelled) return;
      loopSrc?.setData(tourGeoJSON.loop);
      pinsSrc?.setData(pinsWithElevation as unknown as GeoJSON.FeatureCollection);
      if (loopLayer) map.setLayoutProperty("tour-overview-line", "visibility", tourOverview ? "visible" : "none");
      if (pinsLayer) {
        map.setLayoutProperty("tour-pins", "visibility", "visible");
        map.setFilter("tour-pins", outdoor
          ? ["any", ["==", ["get", "optional"], false], ["==", ["get", "status"], "current"]]
          : ["all", ["==", ["get", "level"], floor ?? 1], ["==", ["get", "status"], "current"]]);
      }
    });
    return () => { cancelled = true; };
  }, [ready, tourMode, tourOverview, tourGeoJSON, outdoor, floor]);

  const wasTouring = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (wasTouring.current && !tourMode && floor == null) centerCampus(map, panelOpenRef.current);
    wasTouring.current = tourMode;
    if (!tourMode || tourWalking) return;
    if (tourOverview) {
      centerCampus(map, true);
      return () => { map.stop(); };
    }
    if (selectedRoom && fitRoom(map, dataRef.current, selectedRoom, floor, panelOpenRef.current, 18.9, { centerOnRoom: true, pitch: 45 })) {
      return () => { map.stop(); };
    }
    const currentPin = tourGeoJSONRef.current?.pins.features.find((f) => f.properties.status === "current");
    if (currentPin) {
      const [lng, lat] = currentPin.geometry.coordinates;
      const box: [number, number, number, number] = [lng - 0.00028, lat - 0.00022, lng + 0.00028, lat + 0.00022];
      fitElevated(map, box, currentPin.properties.base, 45, cameraPadding(map, panelOpenRef.current), 18.7);
      return () => { map.stop(); };
    }
    if (activeRoute) {
      fitFeatures(map, dataRef.current, floor, null, panelOpenRef.current, activeRoute, null, true);
    }
    return () => { map.stop(); };
  }, [ready, tourMode, tourOverview, tourWalking, selectedRoom, floor, activeRoute]);

  // Tour walk: a dot walks the route leg by leg at an easy pace while a low camera trails it, turning with the path.
  // Floor changes pause briefly so the next floor can fade in; the parent switches floors from the progress reports.
  useEffect(() => {
    const map = mapRef.current;
    const route = activeRoute;
    if (!ready || !map || !tourMode || !tourWalking || !route?.legs.length) return;
    const metres = ([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]) =>
      Math.hypot((lng2 - lng1) * METERS_PER_DEGREE * Math.cos((lat1 * Math.PI) / 180), (lat2 - lat1) * METERS_PER_DEGREE);
    const legs = route.legs.map((leg) => {
      const cum = [0];
      for (let i = 1; i < leg.coordinates.length; i++) cum.push(cum[i - 1] + metres(leg.coordinates[i - 1], leg.coordinates[i]));
      return { leg, cum, length: cum[cum.length - 1] };
    });
    const total = legs.reduce((sum, item) => sum + item.length, 0) || 1;
    const speed = Math.max(5, total / 22); // metres per second on screen; long walks stay under about 22 s
    const element = document.createElement("div");
    element.className = "tour-walker";
    const marker = new Marker({ element }).setLngLat(legs[0].leg.coordinates[0]).addTo(map);
    let legIndex = 0;
    let along = 0;
    let pause = 0;
    let walked = 0;
    let last = performance.now();
    let lastReport = 0;
    let bearing = map.getBearing();
    let frame = 0;
    const report = () => onTourWalkProgressRef.current?.({ leg: legIndex, legFraction: legs[legIndex].length ? along / legs[legIndex].length : 1, fraction: Math.min(1, walked / total) });
    report();

    const step = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (tourWalkPausedRef.current) {
        frame = requestAnimationFrame(step);
        return;
      }
      if (pause > 0) pause -= dt;
      else {
        const move = (speed * dt) / 1000;
        walked += Math.min(move, legs[legIndex].length - along);
        along += move;
        if (along >= legs[legIndex].length) {
          if (legIndex === legs.length - 1) {
            onTourWalkProgressRef.current?.({ leg: legIndex, legFraction: 1, fraction: 1 });
            onTourWalkDoneRef.current?.();
            return;
          }
          const changesFloor = legs[legIndex + 1].leg.level !== legs[legIndex].leg.level;
          legIndex++;
          along = 0;
          pause = changesFloor ? 1400 : 0;
          report();
        }
      }
      const { leg, cum, length } = legs[legIndex];
      const points = leg.coordinates;
      const d = Math.min(along, length);
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i)];
      const span = (cum[i] ?? 0) - (cum[i - 1] ?? 0);
      const t = span > 0 ? (d - cum[i - 1]) / span : 0;
      const position: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (span > 0) {
        const heading = (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
        bearing += ((((heading - bearing) % 360) + 540) % 360 - 180) * (1 - Math.exp(-dt / 320));
      }
      const height = levelHeight(leg.level);
      map.jumpTo({ center: liftedOnGround(map, position, height), zoom: 20.2, pitch: 60, bearing, padding: cameraPadding(map, panelOpenRef.current) });
      marker.setLngLat(liftedOnGround(map, position, height));
      if (now - lastReport > 150) { lastReport = now; report(); }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      marker.remove();
      // jumpTo keeps its padding; clear it so later fits keep their own framing.
      map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
    };
  }, [ready, tourMode, tourWalking, activeRoute]);

  async function savePostcardNow() {
    const root = rootRef.current?.parentElement;
    const layers = [...(root?.querySelectorAll<HTMLCanvasElement>("canvas.maplibregl-canvas, canvas[data-scene-particles]") ?? [])];
    try {
      const date = new Date();
      const blob = await renderPostcard(layers, { season, time, date });
      if (await savePostcard(blob, `hunter-${season}-${time}-${date.toISOString().slice(0, 10)}.png`)) setToast("Postcard saved");
    } catch {
      setToast("Couldn't save the postcard. Try again.");
    }
    setTimeout(() => setToast(null), 2200);
  }

  return (
    <div className="relative h-full min-h-0 w-full">
      <div ref={rootRef} className="h-full min-h-0 w-full" />
      {/* Season tint, then the time of day (indoors only golden hour gets a soft warm wash). */}
      {outdoor && ready ? <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: SEASON_TINT[season] }} /> : null}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 transition-opacity duration-700" style={{ background: outdoor ? scene.overlay.join(", ") || "none" : INDOOR_GOLDEN_OVERLAY, opacity: outdoor || time === "golden" ? 1 : 0 }} />
      {outdoor && ready ? <WeatherLayer weather={weather} season={season} time={time} /> : null}
      {ready && outdoor && !tourMode && (
        <button type="button" aria-label="Recenter campus" title="Recenter campus" onClick={() => { if (mapRef.current) centerCampus(mapRef.current, panelOpen); }}
          className="smoked-glass absolute top-3 left-3 z-10 flex size-11 items-center justify-center rounded-full text-[#522080] hover:bg-white active:scale-95 md:top-auto md:right-4 md:bottom-[148px] md:left-auto md:rounded-xl">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
          </svg>
        </button>
      )}
      {ready ? (
        <SceneControl
          time={time}
          weather={weather}
          season={season}
          live={live}
          liveLabel={`${now.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} · ${weather[0].toUpperCase()}${weather.slice(1)}${temperature == null ? "" : ` ${temperature}°F`}`}
          onTime={(next) => { setLive(false); setTime(next); }}
          onWeather={(next) => { setLive(false); setWeather(next); }}
          onSeason={(next) => { setLive(false); setSeason(next); }}
          onLive={() => { setNow(new Date()); setLive(true); }}
          onPostcard={savePostcardNow}
          indoor={!outdoor}
          // Step-by-step guidance hides the sheet and shows the trip summary at the bottom instead.
          className={`scene-position absolute left-3 z-20 md:left-1/2 md:-translate-x-1/2 ${tourMode ? "hidden md:flex md:bottom-4" : activeLegIndex != null ? "bottom-[190px] md:bottom-36" : "bottom-[min(calc(var(--sheet-h,46dvh)+12px),calc(100dvh-126px))] md:bottom-4"}`}
        />
      ) : null}
      {toast ? <p role="status" className="smoked-glass pointer-events-none absolute top-20 left-1/2 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold text-[#3c4043]">{toast}</p> : null}
      <div
        ref={tooltipRef}
        hidden
        aria-hidden="true"
        className="smoked-glass pointer-events-none absolute top-0 left-0 z-10 max-w-56 truncate rounded-lg px-2.5 py-1 text-xs font-medium text-slate-800"
      />
      {status ? (
        <p className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6 text-center text-sm text-[#3f3b36]">
          {status}
        </p>
      ) : null}
    </div>
  );
}
