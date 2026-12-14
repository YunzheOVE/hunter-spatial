export const CAMPUS_TOP_FLOORS = {
  N: 16,
  E: 18,
  W: 18,
  TH: 7,
  BTB: 6,
} as const;

export const STOREY_HEIGHT = 3.5;

export type CampusBuildingId = keyof typeof CAMPUS_TOP_FLOORS;

const CAMPUS_BUILDINGS = Object.keys(CAMPUS_TOP_FLOORS) as CampusBuildingId[];
const CAMPUS_BOTTOM_FLOORS: Record<CampusBuildingId, number> = { N: 0, E: 1, W: -4, TH: 0, BTB: 0 };
const CAMPUS_LEVELS = [
  -4, -3, -2, -1,
  0,
  ...Array.from({ length: Math.max(...Object.values(CAMPUS_TOP_FLOORS)) }, (_, index) => index + 1),
];

function hasCampusLevel(building: CampusBuildingId, level: number): boolean {
  // West goes directly from B1 to Level 1.
  return level >= CAMPUS_BOTTOM_FLOORS[building] && level <= CAMPUS_TOP_FLOORS[building]
    && (building !== "W" || level !== 0);
}

export function campusLevelName(level: number): string {
  if (level < 0) return `Basement ${-level}`;
  return level === 0 ? "Concourse" : `Level ${level}`;
}

export function campusLevelCode(level: number): string {
  if (level < 0) return `B${-level}`;
  return level === 0 ? "C" : `L${level}`;
}

export function campusBuildingsAtLevel(
  building: CampusBuildingId | null,
  level: number,
): readonly CampusBuildingId[] {
  return (building ? [building] : CAMPUS_BUILDINGS).filter((id) => hasCampusLevel(id, level));
}

export function campusLevelsForSelection(building: CampusBuildingId | null): readonly number[] {
  return building ? CAMPUS_LEVELS.filter((level) => hasCampusLevel(building, level)) : CAMPUS_LEVELS;
}

export function campusPodiumLevels(
  building: CampusBuildingId | null,
  level: number,
): ReadonlyArray<readonly [CampusBuildingId, number]> {
  const buildings = building ? [building] : CAMPUS_BUILDINGS;
  return buildings
    .map((id) => [id, Math.min(level - 1, CAMPUS_TOP_FLOORS[id])] as const)
    .filter(([, topLevel]) => topLevel >= 1);
}

export function closestCampusLevel(building: CampusBuildingId, level: number): number {
  if (building === "W" && level === 0) return 1;
  return Math.min(Math.max(level, CAMPUS_BOTTOM_FLOORS[building]), CAMPUS_TOP_FLOORS[building]);
}
