"use client";

import { useEffect, useState } from "react";
import { classTiming, clockLabel } from "@/lib/classTime";
import { Glyph } from "./WayfindingIcon";

const STORAGE_KEY = "hunter-spatial:class-time";
const STYLES = { ok: "bg-[#e6f4ea] text-[#0d652d]", tight: "bg-[#fef3e0] text-[#8a4b00]", late: "bg-[#fce8e6] text-[#a50e0e]", past: "bg-black/5 text-[#5f6368]" };
const RING = 2 * Math.PI * 19;

const minutesNow = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
};

function readSaved() {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Class start time for the route: when to leave, counting down, colored by how tight it is. */
export function ClassCountdown({ walkMinutes }: { walkMinutes: number }) {
  const [classTime, setClassTime] = useState(readSaved);
  const [now, setNow] = useState(minutesNow);

  useEffect(() => {
    if (!classTime) return;
    const timer = setInterval(() => setNow(minutesNow()), 15_000);
    return () => clearInterval(timer);
  }, [classTime]);

  const save = (value: string) => {
    setClassTime(value);
    setNow(minutesNow());
    try {
      if (value) sessionStorage.setItem(STORAGE_KEY, value);
      else sessionStorage.removeItem(STORAGE_KEY);
    } catch {}
  };

  const [hours, minutes] = classTime.split(":").map(Number);
  const timing = classTime ? classTiming(now, hours * 60 + minutes, walkMinutes) : null;
  const spare = timing ? Math.floor(timing.spare) : 0;
  const title = !timing ? "" : timing.status === "ok" ? "You're on time" : timing.status === "tight" ? "Leave now" : timing.status === "late" ? `About ${Math.ceil(-timing.spare)} min late` : "This class has started";
  const detail = !timing ? "" : timing.status === "ok" ? `Leave by ${clockLabel(timing.leaveBy)}` : timing.status === "tight" ? `Arrive by ${clockLabel(timing.leaveBy + walkMinutes)}` : timing.status === "late" ? `Arrive around ${clockLabel(now + walkMinutes)}` : "Pick your next class time";

  return (
    <div className="space-y-2.5 px-6 pb-4">
      <label className="flex flex-wrap items-center gap-2 text-sm text-[#3c4043]">
        <Glyph size={18}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Glyph>
        Class starts at
        <input type="time" value={classTime} onChange={(event) => save(event.target.value)} className="rounded-full bg-[#f3ecfa] px-3 py-1.5 text-sm font-semibold text-[#5b238a] [color-scheme:light] tabular-nums" />
        {classTime ? <button type="button" onClick={() => save("")} className="text-xs font-semibold text-[#5f6368] underline">Clear</button> : null}
      </label>
      {timing ? (
        <div role="status" className={`grid grid-cols-[auto_1fr] items-center gap-x-3 rounded-xl px-3.5 py-2.5 transition-colors duration-500 ${STYLES[timing.status]}`}>
          <span className="relative row-span-2 h-11 w-11">
            <svg viewBox="0 0 46 46" className="h-11 w-11 -rotate-90" aria-hidden="true">
              <circle cx="23" cy="23" r="19" fill="none" stroke="currentColor" strokeOpacity=".18" strokeWidth="4" />
              <circle cx="23" cy="23" r="19" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - Math.max(0, Math.min(1, spare / 20)))} className="transition-[stroke-dashoffset] duration-500" />
            </svg>
            <b className="absolute inset-0 grid place-items-center text-[13px] tabular-nums" aria-hidden="true">{timing.status === "ok" || timing.status === "tight" ? spare : "!"}</b>
          </span>
          <strong className="text-[15px]">{title}</strong>
          <small className="text-[13px] tabular-nums opacity-85">{detail}{timing.status === "ok" ? ` · ${spare} min to spare` : ""}</small>
        </div>
      ) : null}
    </div>
  );
}
