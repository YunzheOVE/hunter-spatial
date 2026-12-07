"use client";

import { useEffect, useState } from "react";
import type { RouteResult, RoutingGraphData } from "@/lib/pathfinding";
import { ROOM_MEDIA } from "@/lib/roomMedia";
import type { ApprovedPanorama } from "@/lib/panorama";
import { MAIN_TOUR_STOPS, readStamps, saveStamps, TOUR_STOPS, tourGraph, tourStopMeta, tourStopNumber, withStamp, type TourStamps } from "@/lib/tour";
import { Glyph } from "./WayfindingIcon";

const iconButton = "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#4b4f58] transition hover:bg-black/8";
const pillButton = "border border-black/10 bg-white/85 hover:bg-white";

function levelLabel(level: number) {
  return level === 0 ? "Concourse" : `Level ${level}`;
}

function shortLevelLabel(level: number) {
  return level === 0 ? "C" : `L${level}`;
}

const STAMP_TILT = [-8, 5, -3, 9, -6, 4, -10];

/** The stamp card: one ring per main stop, inked once the student has reached it. */
function StampCard({ stamps, fresh }: { stamps: TourStamps; fresh: string | null }) {
  const count = MAIN_TOUR_STOPS.filter((stop) => stamps.stops.includes(stop.roomId)).length;
  return (
    <div className="space-y-2 rounded-xl border border-white/60 bg-white/55 px-3 py-2.5">
      <p className="flex items-center justify-between text-xs font-semibold text-[#3c4043]">
        <span>Tour stamps</span>
        <span className="tabular-nums text-[#5f6368]">{count} of {MAIN_TOUR_STOPS.length}</span>
      </p>
      <ol className="flex justify-between gap-1">
        {MAIN_TOUR_STOPS.map((stop, i) => {
          const done = stamps.stops.includes(stop.roomId);
          return (
            <li
              key={stop.roomId}
              title={`${stop.title}${done ? " · stamped" : ""}`}
              style={{ rotate: done ? `${STAMP_TILT[i]}deg` : undefined }}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold ${done ? "border-2 border-[#5b238a] bg-[#5b238a]/10 text-[#5b238a] shadow-[inset_0_0_0_2px_#fff,inset_0_0_0_3px_#5b238a]" : "border-2 border-dashed border-black/15 text-[#5f6368]"} ${fresh === stop.roomId ? "animate-[stamp_.45s_cubic-bezier(.2,.9,.3,1.3)] motion-reduce:animate-none" : ""}`}
            >
              <span className="sr-only">{stop.title}{done ? ", stamped" : ", not yet"}: </span>{i + 1}
            </li>
          );
        })}
      </ol>
      {stamps.finishedAt ? (
        <p className="flex items-center gap-2 rounded-lg bg-[#5b238a]/10 px-2.5 py-1.5 text-xs text-[#4a1c72]">
          <Glyph size={18}><circle cx="12" cy="9" r="6" /><path d="m8.5 14-1.5 8 5-3 5 3-1.5-8" /></Glyph>
          <span><b>Hunter explorer</b> · finished {new Date(stamps.finishedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
        </p>
      ) : null}
    </div>
  );
}

export function TourPanel({
  tourIndex,
  overview,
  cameraMode,
  accessibleOnly,
  activeRoute,
  currentFloor,
  routingGraph,
  buildingName,
  onSelectStop,
  onOverview,
  onToggleCameraMode,
  onSelectFloor,
  onToggleAccessible,
  onDirectionsFrom,
  onPanorama,
  onClose,
}: {
  tourIndex: number;
  overview: boolean;
  cameraMode: "stop" | "route";
  accessibleOnly: boolean;
  activeRoute: RouteResult | null;
  currentFloor: number | null;
  routingGraph: RoutingGraphData | null;
  buildingName: (id: string) => string;
  onSelectStop: (index: number) => void;
  onOverview: () => void;
  onToggleCameraMode: () => void;
  onSelectFloor: (level: number) => void;
  onToggleAccessible: () => void;
  onDirectionsFrom: (roomId: string) => void;
  onPanorama: (locationId: string, title: string) => void;
  onClose: () => void;
}) {
  const [allStopsOpen, setAllStopsOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [approvedPano, setApprovedPano] = useState<ApprovedPanorama | null>(null);
  const [stamps, setStamps] = useState(readStamps);
  const [freshStamp, setFreshStamp] = useState<string | null>(null);

  const stop = TOUR_STOPS[tourIndex];
  const graph = routingGraph ? tourGraph(routingGraph) : null;
  const tourRoom = graph ? graph.rooms[stop.roomId] : null;
  const { prevMainIndex, nextMainIndex, parentIndex, progress, detourIndex } = tourStopMeta(tourIndex);
  const detour = detourIndex >= 0 ? TOUR_STOPS[detourIndex] : null;
  const detourRoom = detour && graph ? graph.rooms[detour.roomId] : null;
  const routeFrom = activeRoute ? TOUR_STOPS.find((candidate) => candidate.roomId === activeRoute.fromRoom) : null;
  const routeMinutes = activeRoute ? Math.max(1, Math.ceil(activeRoute.estimatedSeconds / 60)) : 0;
  const routeLevels = activeRoute ? [...new Set(activeRoute.legs.map((leg) => leg.level))] : [];
  const hasHostedPano = Boolean(ROOM_MEDIA[stop.roomId]?.panorama);
  const hasPano = hasHostedPano || Boolean(approvedPano);

  // Opening a stop's card counts as reaching it.
  useEffect(() => {
    if (overview) return;
    const current = readStamps();
    const next = withStamp(current, stop.roomId, new Date());
    if (next !== current) {
      saveStamps(next);
      setFreshStamp(stop.roomId);
    }
    setStamps(next);
  }, [stop.roomId, overview]);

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

  if (overview) {
    return (
      <>
        <div className="flex items-center justify-between gap-2 border-b border-black/10 px-4 py-2.5">
          <div>
            <p className="text-[10px] font-bold tracking-wider text-[#5b238a] uppercase">Campus Tour</p>
            <h2 className="text-[15px] font-bold text-[#1f1f1f]">First-week tour</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="End tour" className={iconButton}>
            <Glyph size={16}><path d="M6 6l12 12M18 6 6 18" /></Glyph>
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/60 bg-[#5b238a]/10 px-3 py-2 text-xs text-[#4a1c72]">
            <span className="font-semibold">{MAIN_TOUR_STOPS.length} stops · ~15 min</span>
            <button
              type="button"
              aria-pressed={accessibleOnly}
              onClick={onToggleAccessible}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${accessibleOnly ? "bg-[#5b238a] text-white" : `${pillButton} text-[#5b238a]`}`}
            >
              Step-free
            </button>
          </div>
          <StampCard stamps={stamps} fresh={null} />
          <ol className="space-y-1">
            {TOUR_STOPS.map((item, idx) => {
              const room = graph?.rooms[item.roomId];
              return (
                <li key={item.roomId}>
                  <button
                    type="button"
                    onClick={() => onSelectStop(idx)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-white/50 ${item.optional ? "ml-3.5 w-[calc(100%-0.875rem)] border-l-2 border-[#5b238a]/25" : ""}`}
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${item.optional ? "bg-white/65 text-[#5b238a]" : "bg-[#5b238a] text-white"}`}>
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
          <button
            type="button"
            onClick={() => onSelectStop(0)}
            className="h-9 w-full rounded-full bg-[#5b238a] text-sm font-semibold text-white transition hover:bg-[#4b1d72]"
          >
            Start tour at Stop 1
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className={`shrink-0 px-3.5 pt-2.5 pb-2 ${minimized ? "" : "border-b border-black/10"}`}>
        <div className="flex items-center justify-between gap-1.5">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold text-[#1f1f1f]">First-week tour</h2>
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
          <button type="button" onClick={onClose} aria-label="End tour" className={iconButton}>
            <Glyph size={16}><path d="M6 6l12 12M18 6 6 18" /></Glyph>
          </button>
        </div>

        {minimized ? (
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[#1f1f1f]">
                {tourStopNumber(tourIndex)}. {stop.title}
              </p>
              {activeRoute ? (
                <p className="text-[11px] font-medium text-[#065f46]">{routeMinutes} min walk</p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => (prevMainIndex >= 0 ? onSelectStop(prevMainIndex) : onOverview())}
                className={`h-8 rounded-full px-2.5 text-xs font-semibold text-[#5b238a] ${pillButton}`}
              >
                Back
              </button>
              {nextMainIndex >= 0 ? (
                <button
                  type="button"
                  onClick={() => onSelectStop(nextMainIndex)}
                  className="h-8 rounded-full bg-[#5b238a] px-3 text-xs font-semibold text-white hover:bg-[#4b1d72]"
                >
                  Next
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div role="navigation" aria-label="Tour stops" className="mt-2 flex items-center gap-1">
            {MAIN_TOUR_STOPS.map((mainStop, mainIdx) => {
              const realIdx = TOUR_STOPS.indexOf(mainStop);
              const isCurrent = realIdx === tourIndex || (stop.optional && parentIndex === realIdx);
              const isDone = stamps.stops.includes(mainStop.roomId) && !isCurrent;
              return (
                <button
                  key={mainStop.roomId}
                  type="button"
                  onClick={() => { setAllStopsOpen(false); onSelectStop(realIdx); }}
                  aria-current={isCurrent ? "step" : undefined}
                  title={`Stop ${mainIdx + 1}: ${mainStop.title}`}
                  className={`h-6 flex-1 rounded-full text-xs font-bold transition ${
                    isCurrent
                      ? "bg-[#10b981] text-white ring-2 ring-[#10b981]/30"
                      : isDone
                        ? "bg-[#5b238a] text-white hover:bg-[#4b1d72]"
                        : "bg-black/10 text-[#3c4043] hover:bg-[#5b238a]/20"
                  }`}
                >
                  {mainIdx + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!minimized ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5">
            {allStopsOpen ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => { setAllStopsOpen(false); onOverview(); }}
                  className="w-full rounded-xl bg-[#5b238a]/12 px-3 py-2 text-left text-xs font-semibold text-[#5b238a] hover:bg-[#5b238a]/20"
                >
                  Back to 3D campus overview
                </button>
                <ol className="space-y-1">
                  {TOUR_STOPS.map((item, idx) => {
                    const room = graph?.rooms[item.roomId];
                    const current = idx === tourIndex;
                    return (
                      <li key={item.roomId}>
                        <button
                          type="button"
                          onClick={() => { setAllStopsOpen(false); onSelectStop(idx); }}
                          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition ${
                            current ? "border border-[#10b981]/40 bg-[#10b981]/15" : "hover:bg-white/50"
                          } ${item.optional ? "ml-3.5 w-[calc(100%-0.875rem)]" : ""}`}
                        >
                          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${current ? "bg-[#10b981] text-white" : "bg-[#5b238a] text-white"}`}>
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
                {stop.photo ? (
                  <figure className="mb-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={stop.photo.src} alt={stop.photo.alt} className="h-24 w-full rounded-xl bg-black/5 object-cover md:h-28" />
                    <figcaption className="mt-1 text-[10px] text-[#5f6368]">
                      Photo: <a href={stop.photo.href} target="_blank" rel="noreferrer" className="underline">{stop.photo.credit}</a> ({stop.photo.license})
                    </figcaption>
                  </figure>
                ) : null}

                {tourRoom ? (
                  <p className="text-[11px] font-bold tracking-wider text-[#5b238a] uppercase">
                    {buildingName(tourRoom.building)} · {levelLabel(tourRoom.level)} · {stop.optional ? `Detour off ${progress}` : `${progress}/${MAIN_TOUR_STOPS.length}`}
                  </p>
                ) : null}
                <h3 className="mt-0.5 text-lg leading-6 font-bold text-[#1f1f1f]">{stop.title}</h3>

                {activeRoute && routeFrom ? (
                  <div className="mt-2 space-y-1.5 rounded-xl border border-emerald-600/20 bg-emerald-500/10 px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 text-xs text-[#065f46]">
                        <p className="truncate font-bold">{routeMinutes} min from {routeFrom.title}</p>
                        <p className="truncate text-[11px] text-[#047857]">
                          {activeRoute.transitions.some((t) => t.type === "bridge") ? "Via skybridge · " : ""}
                          {activeRoute.transitions.some((t) => t.type === "stairs") ? "Includes stairs" : "Step-free"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onToggleCameraMode}
                        className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                          cameraMode === "route"
                            ? "bg-[#5b238a] text-white"
                            : `${pillButton} text-[#5b238a]`
                        }`}
                      >
                        {cameraMode === "route" ? "Focus stop" : "Preview route"}
                      </button>
                    </div>
                    {routeLevels.length > 1 ? (
                      <div className="flex flex-wrap items-center gap-1 border-t border-emerald-600/15 pt-1.5">
                        <span className="text-[11px] font-semibold text-[#047857]">Floors on leg:</span>
                        {routeLevels.map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => onSelectFloor(lvl)}
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold transition ${
                              currentFloor === lvl ? "bg-[#065f46] text-white" : `${pillButton} text-[#065f46]`
                            }`}
                          >
                            {shortLevelLabel(lvl)}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <p className="mt-2.5 text-[13.5px] leading-5 text-[#2f3337]">{stop.body}</p>

                {!stop.optional ? <div className="mt-2.5"><StampCard stamps={stamps} fresh={freshStamp} /></div> : null}

                {detour ? (
                  <button
                    type="button"
                    onClick={() => onSelectStop(detourIndex)}
                    className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl border border-white/65 bg-[#5b238a]/10 px-3 py-2 text-left transition hover:bg-[#5b238a]/15"
                  >
                    <span className="min-w-0">
                      <span className="block text-[10px] font-bold tracking-wider text-[#5b238a] uppercase">
                        Optional detour · {tourStopNumber(detourIndex)}
                      </span>
                      <span className="block truncate text-[13px] font-semibold text-[#1f1f1f]">{detour.title}</span>
                      {detourRoom ? <span className="block text-[11px] text-[#5f6368]">{levelLabel(detourRoom.level)}</span> : null}
                    </span>
                    <span className="text-xs font-semibold text-[#5b238a]">Visit →</span>
                  </button>
                ) : null}

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-pressed={accessibleOnly}
                    onClick={onToggleAccessible}
                    className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      accessibleOnly
                        ? "border border-[#5b238a] bg-[#5b238a] text-white"
                        : `${pillButton} text-[#3c4043]`
                    }`}
                  >
                    Step-free
                  </button>
                  {hasPano ? (
                    !approvedPano && ROOM_MEDIA[stop.roomId]?.panorama ? (
                      <a
                        href={ROOM_MEDIA[stop.roomId]!.panorama!.viewerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#5b238a] ${pillButton}`}
                      >
                        View 360°
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onPanorama(stop.roomId, stop.title)}
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#5b238a] ${pillButton}`}
                      >
                        View 360°
                      </button>
                    )
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onDirectionsFrom(stop.roomId)}
                    className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#3c4043] ${pillButton}`}
                  >
                    Directions from here
                  </button>
                </div>

                {stop.source ? (
                  <a href={stop.source.href} target="_blank" rel="noreferrer" className="mt-2.5 inline-block text-[11px] font-medium text-[#5b238a] underline">
                    {stop.source.label}
                  </a>
                ) : null}
              </>
            )}
          </div>

          <div className="flex shrink-0 gap-2 border-t border-black/10 px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => (prevMainIndex >= 0 ? onSelectStop(prevMainIndex) : onOverview())}
              className={`h-9 flex-1 rounded-full text-[13px] font-semibold text-[#5b238a] transition ${pillButton}`}
            >
              {prevMainIndex >= 0 ? "Back" : "Overview"}
            </button>
            {nextMainIndex >= 0 ? (
              <button
                type="button"
                onClick={() => onSelectStop(nextMainIndex)}
                className="h-9 min-w-0 flex-[2] truncate rounded-full bg-[#5b238a] px-3.5 text-[13px] font-semibold text-white transition hover:bg-[#4b1d72]"
              >
                Next: {TOUR_STOPS[nextMainIndex].title}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="h-9 flex-[2] rounded-full bg-[#10b981] text-[13px] font-semibold text-white transition hover:bg-[#059669]"
              >
                Finish tour
              </button>
            )}
          </div>
        </>
      ) : null}
    </>
  );
}
