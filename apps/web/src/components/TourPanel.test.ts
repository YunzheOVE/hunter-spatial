import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TourPanel } from "./TourPanel";
import type { RouteResult, RoutingGraphData } from "../lib/pathfinding";

// The overview totals real walking times, so the panel needs the real campus graph.
const mockGraph = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../public/data/routing-graph.json"), "utf-8")) as RoutingGraphData;

const baseProps = {
  tourIndex: 0,
  overview: true,
  accessibleOnly: false,
  activeRoute: null,
  routingGraph: mockGraph,
  buildingName: (id: string) => `${id} Building`,
  walking: false,
  walkPaused: false,
  walkProgress: { leg: 0, legFraction: 0, fraction: 0 },
  onSelectStop: () => {},
  onWalkTo: () => {},
  onTogglePause: () => {},
  onSkipWalk: () => {},
  onOverview: () => {},
  onToggleAccessible: () => {},
  onPanorama: () => {},
  onClose: () => {},
};

const route: RouteResult = {
  fromRoom: "Cooperman Library Welcome Desk",
  toRoom: "E730",
  totalDistanceMeters: 80,
  estimatedSeconds: 140,
  nodePath: [],
  legs: [
    { building: "E", level: 3, coordinates: [], distanceMeters: 40 },
    { building: "E", level: 7, coordinates: [], distanceMeters: 40 },
  ],
  transitions: [],
  summary: "",
};

describe("TourPanel", () => {
  it("renders the overview with the passport, itinerary and start button", () => {
    const html = renderToStaticMarkup(createElement(TourPanel, baseProps));
    expect(html).toContain("Your first week at Hunter");
    expect(html).toContain("Tour passport: 0 of 6 stamps");
    expect(html).toContain("Start the tour");
    expect(html).toContain("· Detour");
  });

  it("renders a stop as a guide card with a fact, the detour and a walk to the next stop", () => {
    const html = renderToStaticMarkup(createElement(TourPanel, { ...baseProps, tourIndex: 3, overview: false }));
    expect(html).toContain("Stop 4 of 6");
    expect(html).toContain("Cooperman Library");
    expect(html).toContain("Did you know?");
    expect(html).toContain("Optional detour");
    expect(html).toContain("Learning centers on 7");
    expect(html).toContain("Walk to One Stop");
  });

  it("renders the walking bar with the current instruction, floors and skip", () => {
    const html = renderToStaticMarkup(
      createElement(TourPanel, { ...baseProps, tourIndex: 4, overview: false, walking: true, activeRoute: route, walkProgress: { leg: 0, legFraction: 0.2, fraction: 0.1 } }),
    );
    expect(html).toContain("Walking to detour 4a");
    expect(html).toContain("Walk through Level 3 of E Building");
    expect(html).toContain("L3 → L7");
    expect(html).toContain("Skip to stop");
  });
});
