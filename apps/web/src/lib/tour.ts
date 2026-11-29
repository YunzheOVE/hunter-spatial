import { STOREY_HEIGHT } from "./campusLevels";
import type { RoutingGraphData } from "./pathfinding";

export type TourStop = {
  /** Room key in routing-graph.json (or TOUR_ANCHORS); also the floor-plan room the map zooms to and highlights. */
  roomId: string;
  title: string;
  body: string;
  /** Detours are reached from the previous stop's card, and Next skips them. */
  optional?: boolean;
  source?: { label: string; href: string };
  /** Served from public/tour; credit links to the Commons file page, which carries the license. */
  photo?: { src: string; alt: string; credit: string; license: string; href: string };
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
    title: "West lobby & Visitors Center",
    photo: { src: "/tour/west-lobby.jpg", alt: "West Building entrance on Lexington Avenue with the Hunter College sign", credit: "Kenneth C. Zirkel", license: "CC BY-SA 4.0", href: "https://commons.wikimedia.org/wiki/File:Hunter_College_West,_NYC.jpg" },
    body: "Start at 68th Street and Lexington Avenue, right by the 6 train. Tap your Hunter OneCard at the turnstiles. If you still need campus access, check in at the Visitors Center.",
    source: { label: "Public Safety: campus access", href: "https://hunter.cuny.edu/public-safety/about/campus-access" },
  },
  {
    roomId: "W203",
    title: "OneCard Office",
    body: "Set up your mobile Hunter ID and submit your photo online. Come to West 203 if you need help or a physical card. Book an appointment first.",
    source: { label: "Hunter OneCard", href: "https://hunter.cuny.edu/information-technology/services/accounts-access/onecard" },
  },
  {
    roomId: "W304",
    title: "Main Cafeteria",
    body: "Grab lunch, heat up food you brought, or sit down between classes. The Purple Apron Food Pantry is on the lower level in West B103.",
  },
  {
    roomId: SKYBRIDGE,
    title: "Third-floor skybridge",
    photo: { src: "/tour/skybridge.jpg", alt: "Skybridges over Lexington Avenue linking the West and East Buildings", credit: "ajay_suresh", license: "CC BY 4.0", href: "https://commons.wikimedia.org/wiki/File:Hunter_College_(55505754641).jpg" },
    body: "The third-floor bridges link West, East and North over Lexington Avenue and 68th Street, so you rarely need to go outside between classes. This one takes you to the East Building and the library.",
  },
  {
    roomId: "Cooperman Library Welcome Desk",
    title: "Cooperman Library",
    body: "Enter the library from the third-floor walkway. Start at the Welcome Desk for help finding study space, course reserves or equipment loans. Writing, math and science tutoring are upstairs on 7.",
    source: { label: "Hunter College Libraries", href: "https://hunter-undergraduate.catalog.cuny.edu/student-life/academic-services/hunter-college-libraries" },
  },
  {
    roomId: "E730",
    title: "Writing Center",
    body: "One of the learning centers on the library's seventh floor, next to math and science tutoring. Worth a visit before your first paper is due.",
    optional: true,
  },
  {
    roomId: "N217",
    title: "One Stop / Registrar",
    photo: { src: "/tour/north-building.jpg", alt: "North Building entrance on 69th Street", credit: "Kenneth C. Zirkel", license: "CC BY 4.0", href: "https://commons.wikimedia.org/wiki/File:Hunter_College_North_Building.jpg" },
    body: "Come here for enrollment, academic records, transcripts and registration help.",
    source: { label: "Registrar's Office / One Stop", href: "https://hunter-undergraduate.catalog.cuny.edu/student-life/academic-services/registrars-office-one-stop" },
  },
  {
    roomId: "TH202", // The Student Union area has no floor-plan shape; Student Activities is its main room.
    title: "Student Union",
    photo: { src: "/tour/thomas-hunter-hall.jpg", alt: "Gothic facade of Thomas Hunter Hall", credit: "Beyond My Ken", license: "CC BY-SA 4.0", href: "https://commons.wikimedia.org/wiki/File:Thomas_Hunter_Hall_Hunter_College_CUNY_from_south.jpg" },
    body: "Find student clubs, campus events and a place to hang out between classes in Thomas Hunter Hall. Look for the game room and Undergraduate Student Government on this floor.",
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
