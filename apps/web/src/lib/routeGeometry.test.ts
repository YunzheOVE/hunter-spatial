import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findRoute, type RoutingGraphData } from "./pathfinding";
import { routeArrows, routeToGeoJSON, smoothRoutePolyline } from "./routeGeometry";
import { TOUR_STOPS, tourGraph } from "./tour";

const graphPath = path.resolve(__dirname, "../../public/data/routing-graph.json");
const rawJson = fs.readFileSync(graphPath, "utf-8");
const testGraphData = JSON.parse(rawJson) as RoutingGraphData;

describe("Route Geometry Converter", () => {
  it("converts intra-floor route into 3D MultiPolygon ribbons and start/dest markers", () => {
    const route = findRoute(testGraphData, "N304", "N302");
    expect(route).not.toBeNull();
    const geojson = routeToGeoJSON(route);

    expect(geojson.ribbons.features.length).toBeGreaterThan(0);
    const ribbon = geojson.ribbons.features[0];
    expect(ribbon.geometry.type).toBe("MultiPolygon");
    expect(ribbon.properties.building).toBe("N");
    expect(ribbon.properties.level).toBe(3);
    expect(ribbon.properties.base).toBeCloseTo(7.24, 1);
    expect(ribbon.properties.height).toBeCloseTo(7.38, 1);

    expect(geojson.markers.features.length).toBe(2); // start and destination
    expect(geojson.markers.features[0].properties.kind).toBe("start");
    expect(geojson.markers.features[0].properties.label).toBe("N304");
    expect(geojson.markers.features[1].properties.kind).toBe("destination");
    expect(geojson.markers.features[1].properties.label).toBe("N302");
  });

  it("smooths polylines with rounded corners", () => {
    const coords: [number, number][] = [
      [-73.9648, 40.7677],
      [-73.9648, 40.7678],
      [-73.9647, 40.7678],
    ];
    const smoothed = smoothRoutePolyline(coords, 1.2, 4);
    expect(smoothed.length).toBeGreaterThan(coords.length);
    expect(smoothed[0]).toEqual(coords[0]);
    expect(smoothed[smoothed.length - 1]).toEqual(coords[coords.length - 1]);
  });

  it("converts multi-floor route with transitions and correct elevations", () => {
    const route = findRoute(testGraphData, "N304", "N510");
    expect(route).not.toBeNull();
    const geojson = routeToGeoJSON(route);

    expect(geojson.ribbons.features.length).toBeGreaterThanOrEqual(2);
    const levels = new Set(geojson.ribbons.features.map((f) => f.properties.level));
    expect(levels.has(3)).toBe(true);
    expect(levels.has(5)).toBe(true);

    const transitionMarker = geojson.markers.features.find(
      (m) => m.properties.kind === "stairs" || m.properties.kind === "elevator"
    );
    expect(transitionMarker).toBeDefined();
  });

  it("handles null route cleanly", () => {
    const geojson = routeToGeoJSON(null);
    expect(geojson.ribbons.features.length).toBe(0);
    expect(geojson.markers.features.length).toBe(0);
  });

  it("places arrows along the route that point the way and slide with the phase", () => {
    const route = findRoute(testGraphData, "N304", "N302");
    const arrows = routeArrows(route, 5);
    const [first] = arrows(0).features;
    expect(first.properties.level).toBe(3);
    expect(first.geometry.coordinates.length).toBeGreaterThan(1);

    // The first arrow's tip points toward the second arrow.
    const [[tip, left, right]] = first.geometry.coordinates[0];
    const back = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
    const [[nextTip]] = first.geometry.coordinates[1];
    const along = (tip[0] - back[0]) * (nextTip[0] - back[0]) + (tip[1] - back[1]) * (nextTip[1] - back[1]);
    expect(along).toBeGreaterThan(0);

    expect(arrows(2.5).features[0].geometry.coordinates[0]).not.toEqual(first.geometry.coordinates[0]);
    expect(arrows(5).features[0].geometry.coordinates[0]).toEqual(first.geometry.coordinates[0]);
  });

  it("drops a transition label that sits on the end pin (tour skybridge stop)", () => {
    const skybridge = TOUR_STOPS.find((stop) => stop.roomId.startsWith("Skybridge"))!;
    const route = findRoute(tourGraph(testGraphData), "W304", skybridge.roomId);
    expect(route?.transitions.some((t) => t.type === "bridge")).toBe(true);
    const kinds = routeToGeoJSON(route).markers.features.map((f) => f.properties.kind);
    expect(kinds).toEqual(["start", "destination"]);
  });
});
