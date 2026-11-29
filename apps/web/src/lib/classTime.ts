export type ClassTiming = { status: "ok" | "tight" | "late" | "past"; spare: number; leaveBy: number };

/**
 * When to leave for a class, all in minutes after midnight: on time with 3+ minutes to spare, tight until the
 * leave-by time, then late. More than 30 minutes after the start, the class counts as over.
 */
export function classTiming(now: number, classStart: number, walk: number): ClassTiming {
  const leaveBy = classStart - walk;
  const spare = leaveBy - now;
  const status = now > classStart + 30 ? "past" : spare >= 3 ? "ok" : spare >= 0 ? "tight" : "late";
  return { status, spare, leaveBy };
}

/** "10:04 AM" for minutes after midnight. */
export function clockLabel(minutes: number): string {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(wrapped / 60);
  return `${((hours + 11) % 12) + 1}:${String(wrapped % 60).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}
