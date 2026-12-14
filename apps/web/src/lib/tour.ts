import { STOREY_HEIGHT } from "./campusLevels";
import type { RoutingGraphData } from "./pathfinding";

export type TourIcon = "door" | "cup" | "bridge" | "book" | "pencil" | "id" | "game";

export type TourStop = {
  /** Room key in routing-graph.json (or TOUR_ANCHORS); also the floor-plan room the map zooms to and highlights. */
  roomId: string;
  title: string;
  /** What a tour guide would say standing here. */
  body: string;
  /** Tap-to-reveal "Did you know?" line. */
  fact?: string;
  icon: TourIcon;
  /** Detours are reached from the previous stop's card, and Next skips them. */
  optional?: boolean;
  /** Served from public/tour; keep the original source and any required license with the photo. */
  photo?: { src: string; alt: string; credit: string; license?: string; href: string };
};

const SKYBRIDGE = "Skybridge (West–East, Level 3)";

// The skybridge has no room in the source map, so the tour pins its East landing node.
const TOUR_ANCHORS: RoutingGraphData["rooms"] = {
  [SKYBRIDGE]: { building: "E", level: 3, nodeId: "n_683fc4722b365c1a8114c057", name: SKYBRIDGE },
};

/** Routing graph with the tour's extra anchors; the shared graph is not changed. */
export function tourGraph(graph: RoutingGraphData): RoutingGraphData {
  return { ...graph, rooms: { ...graph.rooms, ...TOUR_ANCHORS } };
}

// First-week tour, in the order Hunter's student ambassadors walk it: West → East → North → Thomas Hunter Hall.
export const TOUR_STOPS: TourStop[] = [
  {
    roomId: "Main Entrance",
    title: "West Building lobby",
    icon: "door",
    photo: { src: "/tour/west-lobby.jpg", alt: "West Building entrance on Lexington Avenue with the Hunter College sign", credit: "Kenneth C. Zirkel", license: "CC BY-SA 4.0", href: "https://commons.wikimedia.org/wiki/File:Hunter_College_West,_NYC.jpg" },
    body: "Start at 68th and Lexington. Tap your OneCard at the turnstiles, then look for the escalators to the third floor. Need a card? The OneCard office is in West 203.",
    fact: "Hunter opened in 1870 as the Normal College, a school that trained women to teach. It took the name of its first president, Thomas Hunter, in 1914.",
  },
  {
    roomId: "W304",
    title: "Hungry Hawk Café",
    icon: "cup",
    photo: { src: "/tour/cafe.webp", alt: "Hungry Hawk Café counters and the yellow hawk mural", credit: "Hunter College", href: "https://www.hunter.cuny.edu/environment/hunter-green/initiatives/sustainable-nutrition/" },
    body: "Look for the yellow hawk mural on the third floor. Grab lunch, heat up food from home or take a seat between classes.",
  },
  {
    roomId: SKYBRIDGE,
    title: "Third-floor skybridge",
    icon: "bridge",
    photo: { src: "/tour/skybridge.jpg", alt: "Skybridges over Lexington Avenue linking the West and East Buildings", credit: "ajay_suresh", license: "CC BY 4.0", href: "https://commons.wikimedia.org/wiki/File:Hunter_College_(55505754641).jpg" },
    body: "Cross Lexington Avenue indoors to reach East. The third-floor bridges also connect to North, so you can stay inside on rainy days.",
    fact: "The 6 train has entrances on both sides of Lexington Avenue, including one by the West Building plaza.",
  },
  {
    roomId: "Cooperman Library Welcome Desk",
    title: "Cooperman Library",
    icon: "book",
    photo: { src: "/tour/library.webp", alt: "Hunter students studying together in the library", credit: "Hunter College", href: "https://www.hunter.cuny.edu/students/academic-planning/transfer-student-success-center/" },
    body: "Enter the library from the third-floor bridge. Ask at the Welcome Desk about study rooms, laptop loans and course reserves.",
    fact: "Floor 2 holds the Archives and Special Collections, where the college keeps its own history.",
  },
  {
    roomId: "E730",
    title: "Learning centers on 7",
    icon: "pencil",
    optional: true,
    photo: { src: "/tour/learning.webp", alt: "Students at the Dolciani Math Learning Center", credit: "Hunter College", href: "https://www.hunter.cuny.edu/dolciani-math-learning-center/" },
    body: "The seventh floor brings writing, math and science tutoring together. Bring a draft or a problem you want to work through.",
  },
  {
    roomId: "N217",
    title: "One Stop",
    icon: "id",
    photo: { src: "/tour/north-building.jpg", alt: "North Building entrance on 69th Street", credit: "Kenneth C. Zirkel", license: "CC BY 4.0", href: "https://commons.wikimedia.org/wiki/File:Hunter_College_North_Building.jpg" },
    body: "Bring your Hunter ID to North 217 for help with registration holds, transcripts or enrollment questions.",
  },
  {
    roomId: "TH205",
    title: "Student Union",
    icon: "game",
    photo: { src: "/tour/union.webp", alt: "Hunter students playing foosball in the game room", credit: "Hunter College", href: "https://www.hunter.cuny.edu/students/academic-planning/transfer-student-success-center/" },
    body: "Find club offices and lounges on the second floor of Thomas Hunter Hall. The game room has ping pong, foosball and gaming stations.",
    fact: "Students paid for half of this game room. Student Government and the Hunter College Foundation split its $1 million cost when the Union opened in 2019.",
  },
];

export const MAIN_TOUR_STOPS = TOUR_STOPS.filter((stop) => !stop.optional);

/** Returns a short stop badge such as "1" for main stops or "5a" for optional detours. */
export function tourStopNumber(index: number): string {
  const stop = TOUR_STOPS[index];
  if (!stop) return "";
  if (!stop.optional) {
    return String(MAIN_TOUR_STOPS.indexOf(stop) + 1);
  }
  let parentIndex = index - 1;
  while (parentIndex >= 0 && TOUR_STOPS[parentIndex].optional) parentIndex--;
  const parentNum = parentIndex >= 0 ? MAIN_TOUR_STOPS.indexOf(TOUR_STOPS[parentIndex]) + 1 : 0;
  const offset = index - parentIndex - 1;
  return `${parentNum}${String.fromCharCode(97 + offset)}`;
}

/** Navigation indices and progress metadata for a stop in TOUR_STOPS. */
export function tourStopMeta(index: number) {
  const stop = TOUR_STOPS[index];
  const nextMainIndex = TOUR_STOPS.findIndex((candidate, i) => i > index && !candidate.optional);
  const prevMainIndex = TOUR_STOPS.findLastIndex((candidate, i) => i < index && !candidate.optional);
  const parentIndex = stop?.optional ? prevMainIndex : index;
  const progress = MAIN_TOUR_STOPS.indexOf(TOUR_STOPS[parentIndex]) + 1;
  const detourIndex = TOUR_STOPS[index + 1]?.optional ? index + 1 : -1;
  return { prevMainIndex, nextMainIndex, parentIndex, progress, detourIndex };
}

export type TourPinFeature = {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: {
    index: number;
    number: string;
    title: string;
    roomId: string;
    building: string;
    level: number;
    base: number;
    optional: boolean;
    status: "current" | "done" | "upcoming";
  };
};

export type TourOverlayGeoJSON = {
  pins: { type: "FeatureCollection"; features: TourPinFeature[] };
  loop: {
    type: "FeatureCollection";
    features: { type: "Feature"; geometry: { type: "LineString"; coordinates: [number, number][] }; properties: Record<string, never> }[];
  };
};

/** GeoJSON pins for all tour stops plus the campus overview loop connecting main stops. */
export function tourOverlayGeoJSON(
  rawGraph: RoutingGraphData,
  currentIndex: number,
  overview: boolean,
): TourOverlayGeoJSON {
  const graph = tourGraph(rawGraph);
  const pins: TourPinFeature[] = [];
  const loopCoords: [number, number][] = [];

  TOUR_STOPS.forEach((stop, index) => {
    const room = graph.rooms[stop.roomId];
    const node = room ? graph.nodes[room.nodeId] : undefined;
    if (!room || !node) return;
    if (!stop.optional) loopCoords.push(node.coordinates);
    const status: "current" | "done" | "upcoming" = overview
      ? "upcoming"
      : index === currentIndex
        ? "current"
        : index < currentIndex && !stop.optional
          ? "done"
          : "upcoming";
    pins.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: node.coordinates },
      properties: {
        index,
        number: tourStopNumber(index),
        title: stop.title,
        roomId: stop.roomId,
        building: room.building,
        level: room.level,
        base: Math.max(0, (room.level - 1) * STOREY_HEIGHT),
        optional: Boolean(stop.optional),
        status,
      },
    });
  });

  return {
    pins: { type: "FeatureCollection", features: pins },
    loop: {
      type: "FeatureCollection",
      features: loopCoords.length >= 2
        ? [{ type: "Feature", geometry: { type: "LineString", coordinates: loopCoords }, properties: {} }]
        : [],
    },
  };
}

/** Main tour stops the student has reached, and when they finished all of them (ISO date). */
export type TourStamps = { stops: string[]; finishedAt: string | null };
const STAMPS_KEY = "hunter-spatial:tour-stamps";
const NO_STAMPS: TourStamps = { stops: [], finishedAt: null };

/** Stamp a main stop; detours earn no stamp. Returns the same object when nothing changed. */
export function withStamp(stamps: TourStamps, roomId: string, date: Date): TourStamps {
  if (stamps.stops.includes(roomId) || !MAIN_TOUR_STOPS.some((stop) => stop.roomId === roomId)) return stamps;
  const stops = [...stamps.stops, roomId];
  const finished = MAIN_TOUR_STOPS.every((stop) => stops.includes(stop.roomId));
  return { stops, finishedAt: stamps.finishedAt ?? (finished ? date.toISOString() : null) };
}

/** Stamps live on this device only, so a missing or blocked store just means none yet. */
export function readStamps(): TourStamps {
  try {
    const saved = JSON.parse(localStorage.getItem(STAMPS_KEY) ?? "null");
    return Array.isArray(saved?.stops) ? { stops: saved.stops.filter((id: unknown) => typeof id === "string"), finishedAt: typeof saved.finishedAt === "string" ? saved.finishedAt : null } : NO_STAMPS;
  } catch {
    return NO_STAMPS;
  }
}

export function saveStamps(stamps: TourStamps) {
  try {
    localStorage.setItem(STAMPS_KEY, JSON.stringify(stamps));
  } catch {}
}
