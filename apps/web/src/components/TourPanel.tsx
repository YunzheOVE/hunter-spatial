"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { findRoute, type RouteResult, type RoutingGraphData } from "@/lib/pathfinding";
import { ROOM_MEDIA } from "@/lib/roomMedia";
import type { ApprovedPanorama } from "@/lib/panorama";
import { MAIN_TOUR_STOPS, readStamps, saveStamps, TOUR_STOPS, tourGraph, tourStopMeta, tourStopNumber, withStamp, type TourIcon, type TourStamps } from "@/lib/tour";
import { Glyph, WayfindingIcon, type WayfindingIconName } from "./WayfindingIcon";

export type TourWalkProgress = { leg: number; legFraction: number; fraction: number };

const iconButton = "flex size-10 shrink-0 items-center justify-center rounded-full text-[#453851] hover:bg-black/5";
const primaryButton = "flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-[#5b238a] px-3 text-sm leading-tight font-semibold text-white hover:bg-[#4b1d72]";
const ghostButton = "flex min-h-11 items-center justify-center rounded-full bg-[#efe8f6] px-4 text-sm font-semibold text-[#512078] hover:bg-[#e7daf2]";
const footer = "tour-footer flex shrink-0 gap-2 border-t border-[#37214e]/10 px-4 py-3";
const overline = "text-[11px] leading-4 font-bold tracking-[0.08em] text-[#65288e] uppercase";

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
    <ol aria-label={`Tour passport: ${count} of ${MAIN_TOUR_STOPS.length} stamps`} className="flex justify-between gap-2">
      {MAIN_TOUR_STOPS.map((stop, i) => {
        const done = stamps.stops.includes(stop.roomId);
        const now = !done && stop.roomId === current;
        return (
          <li
            key={stop.roomId}
            title={`${stop.title}${done ? " · stamped" : ""}`}
            style={{ rotate: done ? `${STAMP_TILT[i]}deg` : undefined }}
            className={`flex aspect-square max-w-10 min-w-0 flex-1 items-center justify-center rounded-full ${done ? "bg-[#5b238a] text-white shadow-[inset_0_0_0_2px_#5b238a,inset_0_0_0_4px_#fff]" : now ? "border-2 border-[#10b981] text-[#10b981]" : "border-2 border-dashed border-[#5b238a]/25 text-[#795a93]"} ${fresh === stop.roomId ? "animate-[stamp_.45s_cubic-bezier(.2,.9,.3,1.3)] motion-reduce:animate-none" : ""}`}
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
  const photoDialog = useRef<HTMLDialogElement>(null);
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

  useEffect(() => { setFactOpen(false); setMinimized(false); setFinished(false); }, [stop.roomId, overview]);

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

  const count = MAIN_TOUR_STOPS.filter(item => stamps.stops.includes(item.roomId)).length;
  const remaining = TOUR_STOPS.findIndex(item => !item.optional && !stamps.stops.includes(item.roomId));
  const resume = remaining > 0 && count > 0;
  const closeButton = (
    <button type="button" onClick={onClose} aria-label="End tour" title="End tour" className={iconButton}>
      <Glyph size={18}><path d="M6 6l12 12M18 6 6 18" /></Glyph>
    </button>
  );
  const stepFreeChip = (
    <button type="button" aria-pressed={accessibleOnly} onClick={onToggleAccessible}
      className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold ${accessibleOnly ? "bg-[#5b238a] text-white" : "bg-[#f0e9f6] text-[#512078]"}`}>
      {accessibleOnly ? <Glyph size={15}><path d="m4 12 5 5 11-11" /></Glyph> : <WayfindingIcon name="elevator" size={16} />}
      Step-free
    </button>
  );
  const stopLabel = stop.optional ? `Detour ${tourStopNumber(tourIndex)}` : `Stop ${progress} of ${MAIN_TOUR_STOPS.length}`;
  const arrow = <WayfindingIcon name="forward" size={17} className="shrink-0" />;

  if (finished) {
    const complete = remaining === -1;
    return (
      <>
        <header className="flex shrink-0 items-center justify-between px-5 py-2 md:pt-4">
          <p className={overline}>Tour passport</p>{closeButton}
        </header>
        <div className="tour-enter min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          <h2 className="mb-4 text-xl font-bold">{complete ? "You’ve explored Hunter!" : `${count} of ${MAIN_TOUR_STOPS.length} stops visited`}</h2>
          <Passport stamps={stamps} fresh={freshStamp} current={null} />
          <p className="mt-4 text-sm leading-5 text-[#554e5d]">{complete ? "All six stamps are yours. Search for a room to plan your next walk." : "You can visit the stops you skipped or come back later."} Your stamps stay on this device.</p>
        </div>
        <div className={footer}>
          <button type="button" onClick={onOverview} className={ghostButton}>All stops</button>
          {complete
            ? <button type="button" onClick={onClose} className={primaryButton}>Explore on my own</button>
            : <button type="button" onClick={() => onSelectStop(remaining)} className={primaryButton}>Visit stop {tourStopNumber(remaining)} {arrow}</button>}
        </div>
      </>
    );
  }

  if (overview) {
    return (
      <>
        <header className="shrink-0 border-b border-black/10 px-4 pb-3 md:px-5 md:pt-4">
          <div className="flex items-center justify-between">
            <p className={overline}>Campus tour</p>{closeButton}
          </div>
          <h2 className="text-[21px] leading-7 font-bold tracking-tight">Your first week at Hunter</h2>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-[13px] font-medium text-[#514858]">{MAIN_TOUR_STOPS.length} stops{loopMinutes ? ` · ${loopMinutes} min walk` : ""}</p>
            {stepFreeChip}
          </div>
        </header>
        <div key="itinerary" className="tour-enter min-h-0 flex-1 overflow-y-auto px-2 py-1.5 md:px-3">
          <ol aria-label={`Tour passport: ${count} of ${MAIN_TOUR_STOPS.length} stamps`}>
            {TOUR_STOPS.map((item, idx) => {
              const room = graph?.rooms[item.roomId];
              const visited = stamps.stops.includes(item.roomId);
              return (
                <li key={item.roomId}>
                  <button type="button" onClick={() => onSelectStop(idx)}
                    className={`group flex w-full items-center gap-3 rounded-xl py-2 pr-2 text-left hover:bg-[#5b238a]/6 ${item.optional ? "pl-6" : "pl-2"}`}>
                    <span className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${visited ? "bg-[#dcf5ea] text-[#076048]" : item.optional ? "bg-[#eee6f5] text-[#5b238a]" : "bg-[#5b238a] text-white"}`}>
                      {visited ? <><span className="sr-only">{tourStopNumber(idx)} visited</span><Glyph size={16}><path d="m4 12 5 5 11-11" /></Glyph></> : tourStopNumber(idx)}
                    </span>
                    {item.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.photo.src} alt="" className="size-11 shrink-0 rounded-[10px] object-cover md:h-12 md:w-[62px]" />
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-[18px] font-semibold">{item.title}</span>
                      <span className="mt-0.5 block text-xs leading-4 text-[#5b5362]">
                        {room ? `${buildingName(room.building)} · ${levelLabel(room.level)}` : ""}{item.optional ? " · Detour" : ""}
                      </span>
                    </span>
                    <span className="text-[#84798d] group-hover:text-[#5b238a]"><Glyph size={16}><path d="m9 5 7 7-7 7" /></Glyph></span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <div className={footer}>
          {resume ? <button type="button" onClick={() => onSelectStop(0)} className={ghostButton}>Restart</button> : null}
          <button type="button" onClick={() => onSelectStop(resume ? remaining : 0)} className={primaryButton}>
            {resume ? `Resume at stop ${tourStopNumber(remaining)}` : "Start the tour"} {arrow}
          </button>
        </div>
      </>
    );
  }

  if (walking && activeRoute) {
    const step = walkInstruction(activeRoute, walkProgress, stop.title, buildingName);
    const levels = [...new Set(activeRoute.legs.map((leg) => leg.level))];
    return (
      <>
        <header className="flex shrink-0 items-center justify-between px-4 md:pt-3">
          <p className={overline}>Walking to {stopLabel.toLowerCase()}</p>{closeButton}
        </header>
        <div key="walk" className="tour-enter min-h-0 flex-1 overflow-y-auto px-4 pb-3">
          <h2 className="text-lg font-bold">{stop.title}</h2>
          <p className="text-xs text-[#595060]">{routeMinutes} min walk{levels.length > 1 ? ` · ${levels.map(level => level === 0 ? "C" : `L${level}`).join(" → ")}` : ""}</p>
          <p aria-live="polite" className="my-3 flex items-center gap-3 text-sm leading-5 font-semibold">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#f0e9f6] text-[#5b238a]"><WayfindingIcon name={step.icon} size={22} /></span>
            {step.text}
          </p>
          <div role="progressbar" aria-label="Walk progress" aria-valuenow={Math.round(walkProgress.fraction * 100)} className="h-1.5 overflow-hidden rounded-full bg-[#eae4ef]">
            <div className="h-full origin-left rounded-full bg-[#0b946b] transition-transform duration-150 ease-linear" style={{ transform: `scaleX(${walkProgress.fraction})` }} />
          </div>
        </div>
        <div className={footer}>
          <button type="button" onClick={onTogglePause} className={ghostButton}>{walkPaused ? "Resume" : "Pause"}</button>
          <button type="button" onClick={onSkipWalk} className={primaryButton}>Skip to stop {arrow}</button>
        </div>
      </>
    );
  }

  const photo = stop.photo;
  const nextStop = nextMainIndex >= 0 ? TOUR_STOPS[nextMainIndex] : null;
  const location = tourRoom ? `${buildingName(tourRoom.building)} · ${levelLabel(tourRoom.level)}` : "";
  const code = /^(W|E|N|TH)\d+$/.test(stop.roomId) ? ` · ${stop.roomId}` : "";

  return (
    <>
      <header className="flex shrink-0 items-center gap-1 px-3 pb-1 md:pt-3">
        <button type="button" onClick={onOverview} className="flex h-10 shrink-0 items-center gap-1 rounded-full pr-2 text-sm font-semibold text-[#5b238a] hover:bg-[#5b238a]/5">
          <Glyph size={17}><path d="m15 5-7 7 7 7" /></Glyph>All stops
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-xs font-semibold text-[#595060]">{minimized ? stop.title : stopLabel}</span>
        <button type="button" aria-expanded={!minimized} aria-label={minimized ? "Expand tour card" : "Minimize tour card"}
          onClick={() => setMinimized(!minimized)} className={`${iconButton} hidden md:flex`}>
          <Glyph size={16}><path d={minimized ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} /></Glyph>
        </button>
        {closeButton}
      </header>
      <div key={stop.roomId} className={`tour-enter min-h-0 flex-1 overflow-y-auto px-4 pb-4 md:px-5 ${minimized ? "md:hidden" : ""}`}>
        <div aria-live="polite" className="mb-3">
          <h2 className="text-[22px] leading-7 font-bold tracking-tight">{stop.title}</h2>
          <p className="mt-0.5 text-[13px] font-medium text-[#5b5262]">{location}{code}</p>
        </div>
        {photo ? (
          <figure className="relative mb-3">
            <button type="button" className="group relative block w-full overflow-hidden rounded-[14px]" aria-label={`Enlarge photo of ${stop.title}`} onClick={() => photoDialog.current?.showModal()}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.src} alt={photo.alt} className="h-[clamp(100px,15dvh,160px)] w-full bg-black/5 object-cover md:h-[clamp(140px,21dvh,210px)]" />
              <span className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-black/55 text-white group-hover:bg-black/70"><Glyph size={16}><path d="M4 10V4h6M14 4h6v6m0 4v6h-6M10 20H4v-6" /></Glyph></span>
            </button>
            <a href={photo.href} target="_blank" rel="noreferrer" className="absolute bottom-1.5 left-2 rounded-md bg-black/65 px-2 py-1 text-[10px] font-medium text-white hover:underline">
              {photo.credit}{photo.license && ` · ${photo.license}`}
            </a>
            <dialog ref={photoDialog} aria-label={stop.title} className="photo-dialog m-auto max-h-[92dvh] max-w-[94vw] overflow-hidden rounded-2xl bg-[#17131a] text-white" onClick={event => { if (event.target === event.currentTarget) photoDialog.current?.close(); }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.src} alt={photo.alt} className="max-h-[76dvh] max-w-[94vw] object-contain" />
              <button type="button" aria-label="Close photo" onClick={() => photoDialog.current?.close()} className="absolute top-2 right-2 flex size-11 items-center justify-center rounded-full bg-black/70"><Glyph><path d="m6 6 12 12M6 18 18 6" /></Glyph></button>
              <p className="px-4 py-3 text-sm">{photo.alt} · <a href={photo.href} target="_blank" rel="noreferrer" className="underline">{photo.credit}{photo.license && ` · ${photo.license}`}</a></p>
            </dialog>
          </figure>
        ) : null}
        <p className="text-sm leading-[1.55] text-[#382f40]">{stop.body}</p>
        {detour ? (
          <button type="button" onClick={() => onWalkTo(detourIndex)} className="mt-3 flex w-full items-center justify-between rounded-xl bg-[#f0e9f6] px-3 py-2 text-left text-sm font-semibold text-[#512078] hover:bg-[#e7daf2]">
            <span><span className="block text-xs font-medium">Optional detour</span>{detour.title}</span>{arrow}
          </button>
        ) : null}
        {stop.fact ? (
          <div className="mt-2">
            <button type="button" aria-expanded={factOpen} onClick={() => setFactOpen(!factOpen)} className="flex min-h-10 w-full items-center justify-between text-left text-sm font-semibold text-[#5b238a]">
              Did you know?<Glyph size={17}><path d={factOpen ? "M5 12h14" : "M5 12h14M12 5v14"} /></Glyph>
            </button>
            {factOpen ? <p className="tour-enter mb-3 text-[13px] leading-5 text-[#524859]">{stop.fact}</p> : null}
          </div>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {stepFreeChip}
          {approvedPano ? (
            <button type="button" onClick={() => onPanorama(stop.roomId, stop.title)} className={ghostButton}>View 360°</button>
          ) : pano ? (
            <a href={pano.viewerUrl} target="_blank" rel="noreferrer" className={ghostButton}>View 360°</a>
          ) : null}
        </div>
        <div className="mt-4 border-t border-black/10 pt-3">
          <p className="mb-2 text-xs font-semibold text-[#5b5262]">Your passport · {count} of {MAIN_TOUR_STOPS.length} stamps</p>
          <Passport stamps={stamps} fresh={freshStamp} current={stop.optional ? null : stop.roomId} />
        </div>
      </div>
      <div className={footer}>
        {prevMainIndex >= 0 ? (
          <button type="button" aria-label="Previous stop" title="Previous stop" onClick={() => onSelectStop(stop.optional ? parentIndex : prevMainIndex)} className={`${iconButton} min-h-11 min-w-11 bg-[#efe8f6]`}>
            <Glyph size={18}><path d="m11 5-7 7 7 7M4 12h16" /></Glyph>
          </button>
        ) : null}
        {nextStop ? (
          <button type="button" onClick={() => onWalkTo(nextMainIndex)} className={primaryButton}>
            Walk to {nextStop.title} {arrow}
          </button>
        ) : (
          <button type="button" onClick={() => setFinished(true)} className={primaryButton}>Finish the tour {arrow}</button>
        )}
      </div>
    </>
  );
}
