"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { findRoute, type RouteResult, type RoutingGraphData } from "@/lib/pathfinding";
import { ROOM_MEDIA } from "@/lib/roomMedia";
import type { ApprovedPanorama } from "@/lib/panorama";
import { MAIN_TOUR_STOPS, readStamps, saveStamps, TOUR_STOPS, tourGraph, tourStopMeta, tourStopNumber, withStamp, type TourIcon, type TourStamps } from "@/lib/tour";
import { Glyph, WayfindingIcon, type WayfindingIconName } from "./WayfindingIcon";

export type TourWalkProgress = { leg: number; legFraction: number; fraction: number };

const iconButton = "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#4b4f58] transition hover:bg-black/8";
const pillButton = "border border-black/10 bg-white/85 hover:bg-white";
const primaryButton = "h-10 min-w-0 flex-[2] truncate rounded-full bg-[#5b238a] px-4 text-sm font-semibold text-white transition hover:bg-[#4b1d72]";
const ghostButton = `h-10 flex-1 rounded-full text-sm font-semibold text-[#5b238a] transition ${pillButton}`;

const STOP_ICONS: Record<TourIcon, ReactNode> = {
  door: <path d="M6 21V4h12v17M3 21h18M14 12h1" />,
  cup: <path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3" />,
  bridge: <path d="M3 16h18M5 16V10M19 16V10M3 10h18M9 10v6M15 10v6" />,
  book: <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M9 7h6" />,
  pencil: <path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3" />,
  id: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2" /><path d="M6 16c.5-1.5 5.5-1.5 6 0M14 10h4M14 13h3" /></>,
  game: <path d="M7 9h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14 14h-4l-1.6 1.8A3 3 0 0 1 3 14v-1a4 4 0 0 1 4-4zM8 11v3M6.5 12.5h3M16 12h.01M18 13.5h.01" />,
};
const STAMP_TILT = [-8, 5, -3, 9, -6, 4, -10];

function levelLabel(level: number) {
  return level === 0 ? "Concourse" : `Level ${level}`;
}

/** The passport: one stamp per main stop, inked once the student has reached it. */
function Passport({ stamps, fresh, current }: { stamps: TourStamps; fresh: string | null; current: string | null }) {
  const count = MAIN_TOUR_STOPS.filter((stop) => stamps.stops.includes(stop.roomId)).length;
  return (
    <ol aria-label={`Tour passport: ${count} of ${MAIN_TOUR_STOPS.length} stamps`} className="flex justify-between gap-1.5">
      {MAIN_TOUR_STOPS.map((stop, i) => {
        const done = stamps.stops.includes(stop.roomId);
        const now = !done && stop.roomId === current;
        return (
          <li
            key={stop.roomId}
            title={`${stop.title}${done ? " · stamped" : ""}`}
            style={{ rotate: done ? `${STAMP_TILT[i]}deg` : undefined }}
            className={`flex aspect-square min-w-0 flex-1 items-center justify-center rounded-full ${done ? "bg-[#5b238a] text-white shadow-[inset_0_0_0_2px_#5b238a,inset_0_0_0_4px_#fff]" : now ? "border-2 border-[#10b981] text-[#10b981]" : "border-2 border-dashed border-[#5b238a]/25 text-[#5b238a]/30"} ${fresh === stop.roomId ? "animate-[stamp_.45s_cubic-bezier(.2,.9,.3,1.3)] motion-reduce:animate-none" : ""}`}
          >
            <span className="sr-only">{stop.title}{done ? ", stamped" : ", not yet"}</span>
            <Glyph size={18}>{STOP_ICONS[stop.icon]}</Glyph>
          </li>
        );
      })}
    </ol>
  );
}

function routeFor(graph: RoutingGraphData, from: string, to: string, accessibleOnly: boolean) {
  return findRoute(graph, from, to, { accessibleOnly });
}

/** What to say during each part of a walk: the leg's transition as it comes up, otherwise where you are. */
function walkInstruction(route: RouteResult, progress: TourWalkProgress, title: string, buildingName: (id: string) => string): { icon: WayfindingIconName; text: string } {
  const leg = route.legs[progress.leg];
  const transition = route.transitions[progress.leg];
  if (!leg) return { icon: "walk", text: `Walking to ${title}` };
  if (progress.leg === route.legs.length - 1) return progress.legFraction > 0.6 ? { icon: "destination", text: `${title} is just ahead` } : { icon: "walk", text: `Walk through ${levelLabel(leg.level)} of ${buildingName(leg.building)}` };
  if (transition && progress.legFraction > 0.55) return { icon: transition.type === "connector" ? "forward" : transition.type, text: transition.description };
  return { icon: "walk", text: `Walk through ${levelLabel(leg.level)} of ${buildingName(leg.building)}` };
}

export function TourPanel({
  tourIndex,
  overview,
  accessibleOnly,
  activeRoute,
  routingGraph,
  buildingName,
  walking,
  walkPaused,
  walkProgress,
  onSelectStop,
  onWalkTo,
  onTogglePause,
  onSkipWalk,
  onOverview,
  onToggleAccessible,
  onPanorama,
  onClose,
}: {
  tourIndex: number;
  overview: boolean;
  accessibleOnly: boolean;
  activeRoute: RouteResult | null;
  routingGraph: RoutingGraphData | null;
  buildingName: (id: string) => string;
  walking: boolean;
  walkPaused: boolean;
  walkProgress: TourWalkProgress;
  /** Jump straight to a stop. */
  onSelectStop: (index: number) => void;
  /** Walk the route to a stop with the animated walk. */
  onWalkTo: (index: number) => void;
  onTogglePause: () => void;
  onSkipWalk: () => void;
  onOverview: () => void;
  onToggleAccessible: () => void;
  onPanorama: (locationId: string, title: string) => void;
  onClose: () => void;
}) {
  const [allStopsOpen, setAllStopsOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [finished, setFinished] = useState(false);
  const [factOpen, setFactOpen] = useState(false);
  const [approvedPano, setApprovedPano] = useState<ApprovedPanorama | null>(null);
  const [stamps, setStamps] = useState(readStamps);
  const [freshStamp, setFreshStamp] = useState<string | null>(null);

  const stop = TOUR_STOPS[tourIndex];
  const graph = useMemo(() => (routingGraph ? tourGraph(routingGraph) : null), [routingGraph]);
  const tourRoom = graph ? graph.rooms[stop.roomId] : null;
  const { prevMainIndex, nextMainIndex, parentIndex, progress, detourIndex } = tourStopMeta(tourIndex);
  const detour = detourIndex >= 0 ? TOUR_STOPS[detourIndex] : null;
  const routeMinutes = activeRoute ? Math.max(1, Math.ceil(activeRoute.estimatedSeconds / 60)) : 0;
  const pano = ROOM_MEDIA[stop.roomId]?.panorama;

  // Walking time for the whole main loop, from the same estimates the routes use.
  const loopMinutes = useMemo(() => {
    if (!graph) return null;
    let seconds = 0;
    for (let i = 1; i < MAIN_TOUR_STOPS.length; i++) {
      seconds += routeFor(graph, MAIN_TOUR_STOPS[i - 1].roomId, MAIN_TOUR_STOPS[i].roomId, accessibleOnly)?.estimatedSeconds ?? 0;
    }
    return Math.round(seconds / 60);
  }, [graph, accessibleOnly]);

  // Arriving at a stop (not walking toward it) earns its stamp.
  useEffect(() => {
    if (overview || walking) return;
    const current = readStamps();
    const next = withStamp(current, stop.roomId, new Date());
    if (next !== current) {
      saveStamps(next);
      setFreshStamp(stop.roomId);
    }
    setStamps(next);
  }, [stop.roomId, overview, walking]);

  useEffect(() => { setFactOpen(false); }, [stop.roomId]);

  useEffect(() => {
    if (overview) return;
    const controller = new AbortController();
    setApprovedPano(null);
    fetch(`/api/panoramas?locationId=${encodeURIComponent(stop.roomId)}`, { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<ApprovedPanorama | null>) : null))
      .then((data) => { if (!controller.signal.aborted) setApprovedPano(data); })
      .catch(() => {});
    return () => controller.abort();
  }, [stop.roomId, overview]);

  const closeButton = (
    <button type="button" onClick={onClose} aria-label="End tour" className={iconButton}>
      <Glyph size={16}><path d="M6 6l12 12M18 6 6 18" /></Glyph>
    </button>
  );
  const stepFreeChip = (
    <button
      type="button"
      aria-pressed={accessibleOnly}
      onClick={onToggleAccessible}
      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${accessibleOnly ? "bg-[#5b238a] text-white" : `${pillButton} text-[#5b238a]`}`}
    >
      Step-free
    </button>
  );

  if (finished) {
    const buildings = new Set(MAIN_TOUR_STOPS.map((item) => graph?.rooms[item.roomId]?.building).filter(Boolean)).size;
    return (
      <>
        <div className="flex items-start justify-between gap-2 border-b border-black/10 px-4 pt-3 pb-2.5">
          <div>
            <p className="text-[10px] font-bold tracking-wider text-[#5b238a] uppercase">Tour complete</p>
            <h2 className="text-lg leading-6 font-bold text-[#1f1f1f]">You know your way around Hunter</h2>
          </div>
          {closeButton}
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <Passport stamps={stamps} fresh={null} current={null} />
          <dl className="grid grid-cols-3 gap-2">
            {[["Stops", MAIN_TOUR_STOPS.length], ["Minutes walked", loopMinutes ?? "–"], ["Buildings", buildings]].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-white/60 px-2.5 py-2">
                <dt className="text-[11px] font-semibold text-[#5f6368]">{label}</dt>
                <dd className="text-2xl font-bold text-[#5b238a] tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-[13.5px] leading-5 text-[#2f3337]">Search any room to get walking directions from wherever you are. Your stamps stay saved on this device.</p>
        </div>
        <div className="flex shrink-0 gap-2 border-t border-black/10 px-4 py-2.5">
          <button type="button" onClick={() => { setFinished(false); onOverview(); }} className={ghostButton}>Take it again</button>
          <button type="button" onClick={onClose} className={primaryButton}>Explore on my own</button>
        </div>
      </>
    );
  }

  if (overview) {
    return (
      <>
        <div className="flex items-start justify-between gap-2 border-b border-black/10 px-4 pt-3 pb-3">
          <div className="min-w-0 flex-1 space-y-2.5">
            <div>
              <p className="text-[10px] font-bold tracking-wider text-[#5b238a] uppercase">Campus tour</p>
              <h2 className="text-lg leading-6 font-bold text-[#1f1f1f]">Your first week at Hunter</h2>
            </div>
            <Passport stamps={stamps} fresh={null} current={null} />
          </div>
          {closeButton}
        </div>
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
          <p className="px-0.5 text-[13.5px] leading-5 text-[#2f3337]">Walk the campus the way the student ambassadors do: where to eat, study, fix registration and hang out. Collect a stamp at every stop.</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[#10b981]/15 px-2.5 py-1 text-[11px] font-semibold text-[#065f46]">{MAIN_TOUR_STOPS.length} stops</span>
            {loopMinutes ? <span className="rounded-full bg-[#10b981]/15 px-2.5 py-1 text-[11px] font-semibold text-[#065f46] tabular-nums">{loopMinutes} min walking</span> : null}
            {stepFreeChip}
          </div>
          <ol className="space-y-0.5">
            {TOUR_STOPS.map((item, idx) => {
              const room = graph?.rooms[item.roomId];
              return (
                <li key={item.roomId}>
                  <button
                    type="button"
                    onClick={() => onSelectStop(idx)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-white/50 ${item.optional ? "ml-3.5 w-[calc(100%-0.875rem)] border-l-2 border-[#5b238a]/25" : ""}`}
                  >
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${item.optional ? "bg-white/65 text-[#5b238a]" : "bg-[#5b238a] text-white"}`}>
                      {tourStopNumber(idx)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-[#1f1f1f]">{item.title}</span>
                      <span className="block truncate text-[11px] text-[#5f6368]">
                        {room ? `${buildingName(room.building)} · ${levelLabel(room.level)}` : ""}
                        {item.optional ? " · Detour" : ""}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="shrink-0 border-t border-black/10 px-3.5 py-2.5">
          <button type="button" onClick={() => onSelectStop(0)} className="h-10 w-full rounded-full bg-[#5b238a] text-sm font-semibold text-white transition hover:bg-[#4b1d72]">
            Start the tour
          </button>
        </div>
      </>
    );
  }

  const stopLabel = stop.optional ? `Detour ${tourStopNumber(tourIndex)}` : `Stop ${progress} of ${MAIN_TOUR_STOPS.length}`;

  if (walking && activeRoute) {
    const step = walkInstruction(activeRoute, walkProgress, stop.title, buildingName);
    const levels = [...new Set(activeRoute.legs.map((leg) => leg.level))];
    return (
      <>
        <div className="shrink-0 space-y-2.5 border-b border-black/10 px-4 pt-3 pb-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-bold tracking-wider text-[#5b238a] uppercase">Walking to {stopLabel.toLowerCase()}</p>
            <span className="rounded-full bg-[#10b981]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#065f46] tabular-nums">{routeMinutes} min walk</span>
          </div>
          <Passport stamps={stamps} fresh={null} current={stop.optional ? null : stop.roomId} />
        </div>
        <div aria-live="polite" className="space-y-3 px-4 py-3.5">
          <p className="truncate text-[13px] text-[#5f6368]">To <b className="text-[#1f1f1f]">{stop.title}</b></p>
          <p className="flex min-h-12 items-center gap-3 text-[17px] leading-6 font-bold text-[#1f1f1f]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#5b238a]/10 text-[#5b238a]"><WayfindingIcon name={step.icon} size={22} /></span>
            {step.text}
          </p>
          <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[#5b238a]/12">
            <div className="h-full rounded-full bg-[#10b981] transition-[width] duration-200 ease-linear" style={{ width: `${Math.round(walkProgress.fraction * 100)}%` }} />
          </div>
          {levels.length > 1 ? (
            <p className="text-[11px] font-semibold text-[#5b238a]">{levels.map((level) => (level === 0 ? "C" : `L${level}`)).join(" → ")}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-2 border-t border-black/10 px-4 py-2.5">
          <button type="button" onClick={onTogglePause} className={ghostButton}>{walkPaused ? "Resume" : "Pause"}</button>
          <button type="button" onClick={onSkipWalk} className={primaryButton}>Skip to stop</button>
        </div>
      </>
    );
  }

  const photo = stop.photo;
  const nextStop = nextMainIndex >= 0 ? TOUR_STOPS[nextMainIndex] : null;

  return (
    <>
      <div className={`shrink-0 space-y-2.5 px-4 pt-3 pb-3 ${minimized ? "" : "border-b border-black/10"}`}>
        <div className="flex items-center justify-between gap-1.5">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold text-[#1f1f1f]">{minimized ? `${tourStopNumber(tourIndex)}. ${stop.title}` : "First-week tour"}</h2>
          <button
            type="button"
            aria-expanded={allStopsOpen}
            onClick={() => { setMinimized(false); setAllStopsOpen(!allStopsOpen); }}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${allStopsOpen ? "bg-[#5b238a] text-white" : `${pillButton} text-[#3c4043]`}`}
          >
            All stops
          </button>
          <button
            type="button"
            aria-expanded={!minimized}
            aria-label={minimized ? "Expand tour card" : "Minimize tour card"}
            title={minimized ? "Expand tour card" : "Minimize tour card"}
            onClick={() => setMinimized(!minimized)}
            className={iconButton}
          >
            <Glyph size={15}>{minimized ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}</Glyph>
          </button>
          {closeButton}
        </div>
        {minimized ? null : <Passport stamps={stamps} fresh={freshStamp} current={stop.optional ? null : stop.roomId} />}
      </div>

      {minimized ? null : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {allStopsOpen ? (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => { setAllStopsOpen(false); onOverview(); }}
                className="w-full rounded-xl bg-[#5b238a]/12 px-3 py-2 text-left text-xs font-semibold text-[#5b238a] hover:bg-[#5b238a]/20"
              >
                Back to the tour overview
              </button>
              <ol className="space-y-0.5">
                {TOUR_STOPS.map((item, idx) => {
                  const room = graph?.rooms[item.roomId];
                  const current = idx === tourIndex;
                  return (
                    <li key={item.roomId}>
                      <button
                        type="button"
                        onClick={() => { setAllStopsOpen(false); onSelectStop(idx); }}
                        className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition ${current ? "border border-[#10b981]/40 bg-[#10b981]/15" : "hover:bg-white/50"} ${item.optional ? "ml-3.5 w-[calc(100%-0.875rem)]" : ""}`}
                      >
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${current ? "bg-[#10b981] text-white" : "bg-[#5b238a] text-white"}`}>
                          {tourStopNumber(idx)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-[#1f1f1f]">{item.title}</span>
                          {room ? <span className="block truncate text-[11px] text-[#5f6368]">{buildingName(room.building)} · {levelLabel(room.level)}</span> : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : (
            <>
              {photo ? (
                <figure className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.src} alt={photo.alt} className="h-32 w-full rounded-xl bg-black/5 object-cover md:h-36" />
                  {/* The license needs the credit; it sits behind a small info button instead of a caption. */}
                  <a
                    href={photo.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Photo by ${photo.credit}, ${photo.license}`}
                    title={`Photo: ${photo.credit} (${photo.license})`}
                    className="absolute right-1.5 bottom-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-[11px] font-bold text-white backdrop-blur-sm hover:bg-black/60"
                  >
                    i
                  </a>
                </figure>
              ) : null}

              <div>
                <p className="text-[11px] font-bold tracking-wider text-[#5b238a] uppercase">{stopLabel}</p>
                <h3 className="text-xl leading-6 font-bold text-[#1f1f1f]">{stop.title}</h3>
                {tourRoom ? <p className="mt-0.5 text-xs font-medium text-[#5f6368]">{buildingName(tourRoom.building)} · {levelLabel(tourRoom.level)}</p> : null}
              </div>

              <p className="text-[14px] leading-[1.55] text-[#2f3337]">{stop.body}</p>

              {stop.fact ? (
                <button type="button" aria-expanded={factOpen} onClick={() => setFactOpen(!factOpen)} className="block w-full rounded-xl bg-[#5b238a]/10 px-3.5 py-2.5 text-left transition hover:bg-[#5b238a]/15">
                  <span className="block text-[10px] font-bold tracking-wider text-[#5b238a] uppercase">Did you know?</span>
                  <span className={`mt-0.5 block text-[13px] leading-5 ${factOpen ? "text-[#1f1f1f]" : "font-semibold text-[#4b1d72]"}`}>{factOpen ? stop.fact : "Tap to find out"}</span>
                </button>
              ) : null}

              {detour ? (
                <button
                  type="button"
                  onClick={() => onWalkTo(detourIndex)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#5b238a]/20 px-3.5 py-2.5 text-left transition hover:bg-[#5b238a]/8"
                >
                  <span className="min-w-0">
                    <span className="block text-[10px] font-bold tracking-wider text-[#5b238a] uppercase">Optional detour</span>
                    <span className="block truncate text-[13px] font-semibold text-[#1f1f1f]">{detour.title}</span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-[#5b238a]">Walk there →</span>
                </button>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                {stepFreeChip}
                {approvedPano ? (
                  <button type="button" onClick={() => onPanorama(stop.roomId, stop.title)} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#5b238a] ${pillButton}`}>View 360°</button>
                ) : pano ? (
                  <a href={pano.viewerUrl} target="_blank" rel="noreferrer" className={`rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#5b238a] ${pillButton}`}>View 360°</a>
                ) : null}
              </div>
            </>
          )}
        </div>
      )}

      <div className={`flex shrink-0 gap-2 px-4 py-2.5 ${minimized ? "" : "border-t border-black/10"}`}>
        <button
          type="button"
          onClick={() => (stop.optional ? onSelectStop(parentIndex) : prevMainIndex >= 0 ? onSelectStop(prevMainIndex) : onOverview())}
          className={ghostButton}
        >
          {stop.optional || prevMainIndex >= 0 ? "Back" : "Overview"}
        </button>
        {nextStop ? (
          <button type="button" onClick={() => onWalkTo(nextMainIndex)} className={primaryButton}>
            Walk to {nextStop.title}
          </button>
        ) : (
          <button type="button" onClick={() => setFinished(true)} className="h-10 flex-[2] rounded-full bg-[#10b981] text-sm font-semibold text-white transition hover:bg-[#059669]">
            Finish the tour
          </button>
        )}
      </div>
    </>
  );
}
