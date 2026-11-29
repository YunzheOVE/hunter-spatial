import { LngLatBounds } from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, expect, it, vi } from "vitest";
import { EXTERIOR_PICK_LAYER, installExploreBuildings } from "./exploreBuildings";

afterEach(() => vi.unstubAllGlobals());

it.each([
  { view: "East Building close-up", zoom: 20, bounds: [-73.9639, 40.7675, -73.9636, 40.7677], outdoor: true, load: true },
  { view: "nearby campus at low zoom", zoom: 15, bounds: [-73.98, 40.76, -73.95, 40.78], outdoor: true, load: true },
  { view: "an indoor floor", zoom: 20, bounds: [-73.9639, 40.7675, -73.9636, 40.7677], outdoor: false, load: false },
  { view: "another neighborhood", zoom: 20, bounds: [-73.99, 40.73, -73.98, 40.74], outdoor: true, load: false },
])("loads the detailed mesh as needed for $view", ({ zoom, bounds, outdoor, load }) => {
  const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })));
  vi.stubGlobal("fetch", fetch);
  const map = {
    getZoom: () => zoom,
    getBounds: () => LngLatBounds.convert(bounds as [number, number, number, number]),
    getLayer: (id: string) => id === EXTERIOR_PICK_LAYER ? {} : undefined,
    on: vi.fn(),
    off: vi.fn(),
  } as unknown as MapLibreMap;
  const exterior = installExploreBuildings(map, () => ({ outdoor, time: "day", picked: null, holiday: false }));
  expect(fetch).toHaveBeenCalledTimes(load ? 1 : 0);
  exterior.dispose();
});
