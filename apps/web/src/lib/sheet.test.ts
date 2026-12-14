import { expect, it } from "vitest";
import { SHEET_MIN, sheetSize } from "./sheet";

it("tracks the finger in bounds and applies diminishing resistance at both limits", () => {
  expect(sheetSize(338, 844, true)).toBe(338);
  for (const [edge, direction] of [[SHEET_MIN, -1], [780, 1]]) {
    const pull = (distance: number) => (sheetSize(edge + direction * distance, 844, true) - edge) * direction;
    expect(pull(40)).toBeGreaterThan(0);
    expect(pull(80)).toBeLessThan(2 * pull(40));
    expect(pull(10000)).toBeLessThan(28);
    expect(sheetSize(edge + direction * 100, 844)).toBe(edge);
  }
});
