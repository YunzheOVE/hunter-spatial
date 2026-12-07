import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findRoute, type RoutingGraphData } from "./pathfinding";
import { MAIN_TOUR_STOPS, TOUR_STOPS, tourGraph, tourOverlayGeoJSON, tourStopMeta, tourStopNumber, withStamp } from "./tour";

const floorRooms = new Set(
  (JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../public/data/hunter-floors.geojson"), "utf-8")) as { features: { properties: { kind: string; roomId?: string } }[] })
    .features.filter((feature) => feature.properties.kind === "room").map((feature) => feature.properties.roomId),
);
const graph = tourGraph(JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../public/data/routing-graph.json"), "utf-8")) as RoutingGraphData);

describe("first-week tour", () => {
  it("every stop is a room in the routing graph", () => {
    for (const stop of TOUR_STOPS) expect(graph.rooms[stop.roomId], stop.roomId).toBeDefined();
  });

  it("every stop except the skybridge anchor has a floor-plan room to zoom to", () => {
    for (const stop of TOUR_STOPS) if (!stop.roomId.startsWith("Skybridge")) expect(floorRooms.has(stop.roomId), stop.roomId).toBe(true);
  });

  it("every stop photo exists in public/", () => {
    for (const stop of TOUR_STOPS) if (stop.photo) expect(fs.existsSync(path.resolve(__dirname, "../../public", `.${stop.photo.src}`)), stop.photo.src).toBe(true);
  });

  // Main path skips detours; each detour is reached from the stop before it and returns to the next main stop.
  it.each([false, true])("every leg has an indoor route (step-free: %s)", (accessibleOnly) => {
    const main = TOUR_STOPS.filter((stop) => !stop.optional);
    const legs = main.slice(1).map((stop, i) => [main[i].roomId, stop.roomId]);
    TOUR_STOPS.forEach((stop, i) => {
      if (stop.optional) legs.push([TOUR_STOPS[i - 1].roomId, stop.roomId], [stop.roomId, TOUR_STOPS[i + 1].roomId]);
    });
    for (const [from, to] of legs) expect(findRoute(graph, from, to, { accessibleOnly }), `${from} → ${to}`).not.toBeNull();
  });

  it("assigns readable stop numbers, detour links, and GeoJSON pins", () => {
    expect(tourStopNumber(0)).toBe("1");
    expect(tourStopNumber(4)).toBe("5");
    expect(tourStopNumber(5)).toBe("5a");
    expect(tourStopNumber(6)).toBe("6");

    const detourMeta = tourStopMeta(5);
    expect(detourMeta.parentIndex).toBe(4);
    expect(detourMeta.prevMainIndex).toBe(4);
    expect(detourMeta.nextMainIndex).toBe(6);

    const overlay = tourOverlayGeoJSON(graph, 3, false);
    expect(overlay.pins.features).toHaveLength(TOUR_STOPS.length);
    expect(overlay.pins.features[3].properties.status).toBe("current");
    expect(overlay.pins.features[0].properties.status).toBe("done");
    expect(overlay.pins.features[4].properties.status).toBe("upcoming");
    expect(overlay.loop.features[0].geometry.coordinates).toHaveLength(MAIN_TOUR_STOPS.length);
  });
});

describe("tour stamps", () => {
  const date = new Date("2026-11-29T15:00:00Z");
  it("stamps main stops once and finishes when all are stamped", () => {
    const first = withStamp({ stops: [], finishedAt: null }, MAIN_TOUR_STOPS[0].roomId, date);
    expect(first.stops).toEqual([MAIN_TOUR_STOPS[0].roomId]);
    expect(withStamp(first, MAIN_TOUR_STOPS[0].roomId, date)).toBe(first);
    const detour = TOUR_STOPS.find((stop) => stop.optional)!;
    expect(withStamp(first, detour.roomId, date)).toBe(first);
    const all = MAIN_TOUR_STOPS.reduce((stamps, stop) => withStamp(stamps, stop.roomId, date), first);
    expect(all.finishedAt).toBe(date.toISOString());
  });
});
