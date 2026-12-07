import { describe, expect, it } from "vitest";
import { classTiming, clockLabel } from "./classTime";

describe("class timing", () => {
  const tenTen = 10 * 60 + 10;
  it("says when to leave and how tight it is", () => {
    expect(classTiming(9 * 60 + 56, tenTen, 6)).toEqual({ status: "ok", spare: 8, leaveBy: 10 * 60 + 4 });
    expect(classTiming(10 * 60 + 2, tenTen, 6).status).toBe("tight");
    expect(classTiming(10 * 60 + 4, tenTen, 6).status).toBe("tight");
    expect(classTiming(10 * 60 + 7, tenTen, 6)).toMatchObject({ status: "late", spare: -3 });
    expect(classTiming(10 * 60 + 41, tenTen, 6).status).toBe("past");
  });

  it("formats clock times", () => {
    expect(clockLabel(0)).toBe("12:00 AM");
    expect(clockLabel(10 * 60 + 4)).toBe("10:04 AM");
    expect(clockLabel(12 * 60)).toBe("12:00 PM");
    expect(clockLabel(23 * 60 + 59)).toBe("11:59 PM");
  });
});
