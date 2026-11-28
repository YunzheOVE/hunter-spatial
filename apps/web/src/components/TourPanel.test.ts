import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TourPanel } from "./TourPanel";
import type { RouteResult, RoutingGraphData } from "../lib/pathfinding";

const mockGraph: RoutingGraphData = {
  nodes: {
    n1: { coordinates: [-73.964, 40.768], building: "W", level: 1 },
    n2: { coordinates: [-73.964, 40.7685], building: "E", level: 3 },
    n3: { coordinates: [-73.9635, 40.7685], building: "E", level: 7 },
  },
  edges: [],
  rooms: {
    "Main Entrance": { building: "W", level: 1, nodeId: "n1", name: "Main Entrance" },
    "Cooperman Library Welcome Desk": { building: "E", level: 3, nodeId: "n2", name: "Library Desk" },
    E730: { building: "E", level: 7, nodeId: "n3", name: "Writing Center" },
  },
};

const baseProps = {
  tourIndex: 0,
  overview: true,
  cameraMode: "stop" as const,
  accessibleOnly: false,
  activeRoute: null,
  currentFloor: null,
  routingGraph: mockGraph,
  buildingName: (id: string) => `${id} Building`,
  onSelectStop: () => {},
  onOverview: () => {},
  onToggleCameraMode: () => {},
  onSelectFloor: () => {},
  onToggleAccessible: () => {},
  onDirectionsFrom: () => {},
  onPanorama: () => {},
  onClose: () => {},
};

describe("TourPanel", () => {
  it("renders campus overview itinerary and start button", () => {
    const html = renderToStaticMarkup(createElement(TourPanel, baseProps));
    expect(html).toContain("First-week tour");
    expect(html).toContain("Start tour at Stop 1");
    expect(html).toContain("· Detour");
  });

  it("renders interactive stepper, detour card, and route preview toggle on active stop", () => {
    const route: RouteResult = {
      fromRoom: "Skybridge (West–East, Level 3)",
      toRoom: "Cooperman Library Welcome Desk",
      totalDistanceMeters: 80,
      estimatedSeconds: 70,
      nodePath: [],
      legs: [
        { building: "E", level: 3, coordinates: [], distanceMeters: 40 },
        { building: "E", level: 7, coordinates: [], distanceMeters: 40 },
      ],
      transitions: [],
      summary: "",
    };
    const html = renderToStaticMarkup(
      createElement(TourPanel, {
        ...baseProps,
        tourIndex: 4,
        overview: false,
        activeRoute: route,
        currentFloor: 3,
      }),
    );
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("Preview route");
    expect(html).toContain("Optional detour");
    expect(html).toContain("Writing Center");
    expect(html).toContain("Directions from here");
    expect(html).toContain("Floors on leg:");
  });
});
