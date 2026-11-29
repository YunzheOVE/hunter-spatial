"use client";

import { useEffect, useRef } from "react";
import type { Season, TimeOfDay, Weather } from "@/lib/mapScene";

type Kind = "rain" | "snow" | "petals" | "leaves" | "seeds" | "fireflies" | "flurries";
type Particle = { x: number; y: number; vx: number; vy: number; size: number; phase: number; spin: number; color: string };

/** Weather wins; otherwise each season has its own particles (fireflies only once the light goes). */
export function particleKind(weather: Weather, season: Season, time: TimeOfDay): Kind {
  if (weather !== "clear") return weather;
  if (season === "spring") return "petals";
  if (season === "summer") return time === "day" ? "seeds" : "fireflies";
  if (season === "autumn") return "leaves";
  return "flurries";
}

// Square pixels of screen per particle.
const DENSITY: Record<Kind, number> = { rain: 4500, snow: 6500, petals: 15000, leaves: 17000, seeds: 26000, fireflies: 22000, flurries: 30000 };
const PETALS = ["#f9c9d9", "#f5aec6", "#fde3ec", "#f3b7cf"];
const LEAVES = ["#e0782b", "#c8452a", "#f0a13a", "#b5612a", "#e9b949"];
const between = (min: number, max: number) => min + Math.random() * (max - min);
const pick = (colors: string[]) => colors[Math.floor(Math.random() * colors.length)];

function spawn(kind: Kind, width: number, height: number, anywhere: boolean): Particle {
  const y = anywhere ? between(0, height) : -20;
  const base = { x: between(0, width), y, vx: 0, vy: 0, size: 1, phase: between(0, Math.PI * 2), spin: 0, color: "" };
  switch (kind) {
    case "rain": return { ...base, vy: between(700, 1200), size: between(10, 22) };
    case "snow": return { ...base, vy: between(30, 80), size: between(1.2, 3.2) };
    case "petals": return { ...base, x: between(-40, width), vx: between(10, 26), vy: between(22, 42), size: between(3, 5.5), spin: between(-2, 2), color: pick(PETALS) };
    case "leaves": return { ...base, x: between(-60, width), vx: between(25, 55), vy: between(30, 55), size: between(5, 8.5), spin: between(-3, 3), color: pick(LEAVES) };
    // Seeds float up from the bottom; fireflies wander low over the streets.
    case "seeds": return { ...base, y: anywhere ? y : height + 10, vx: between(8, 18), vy: -between(6, 14), size: between(1.2, 2.2) };
    case "fireflies": return { ...base, y: between(height * 0.35, height), size: between(1.6, 2.6), spin: between(0, Math.PI * 2) };
    case "flurries": return { ...base, vx: between(-4, 6), vy: between(14, 26), size: between(0.9, 1.8) };
  }
}

/** Rain, snow or the season's particles (petals, seeds, fireflies, leaves, flurries) drawn on a canvas over the map. */
export function WeatherLayer({ weather, season, time }: { weather: Weather; season: Season; time: TimeOfDay }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const kind = particleKind(weather, season, time);
  const night = time === "night";

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    let particles: Particle[] = [];
    let width = 0;
    let height = 0;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      particles = Array.from({ length: Math.round((width * height) / DENSITY[kind]) }, () => spawn(kind, width, height, true));
    };

    const flake = night ? "rgba(235,240,255,.85)" : "rgba(255,255,255,.92)";
    const draw = (seconds: number, elapsed: number) => {
      context.clearRect(0, 0, width, height);
      if (kind === "rain") {
        context.strokeStyle = night ? "rgba(170,190,230,.45)" : "rgba(110,130,155,.45)";
        context.lineWidth = 1;
        context.beginPath();
      }
      for (const p of particles) {
        if (kind === "fireflies") {
          p.spin += between(-1.5, 1.5) * elapsed;
          p.x += Math.cos(p.spin) * 14 * elapsed;
          p.y += Math.sin(p.spin) * 9 * elapsed;
          if (p.x < -10 || p.x > width + 10 || p.y < height * 0.25 || p.y > height + 10) Object.assign(p, spawn(kind, width, height, true));
          const glow = Math.max(0, Math.sin(seconds * 1.6 + p.phase)) ** 3;
          const radius = p.size * 7;
          const gradient = context.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
          gradient.addColorStop(0, `rgba(240,255,150,${0.9 * glow})`);
          gradient.addColorStop(0.25, `rgba(210,255,110,${0.35 * glow})`);
          gradient.addColorStop(1, "rgba(200,255,100,0)");
          context.fillStyle = gradient;
          context.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
          continue;
        }
        const sway = Math.sin(seconds * 1.2 + p.phase) * (kind === "leaves" ? 22 : kind === "petals" ? 14 : kind === "rain" ? 0 : 8);
        p.y += p.vy * elapsed;
        p.x += (kind === "rain" ? p.vy * 0.12 : p.vx + sway) * elapsed;
        if (p.y > height + 24 || p.y < -30 || p.x > width + 60) Object.assign(p, spawn(kind, width, height, false));
        if (kind === "rain") {
          context.moveTo(p.x, p.y);
          context.lineTo(p.x - p.size * 0.12, p.y - p.size);
        } else if (kind === "petals" || kind === "leaves") {
          // Tumbling: squash one axis with the flip so the shape turns over as it falls.
          p.phase += elapsed * 0.6;
          context.save();
          context.translate(p.x, p.y);
          context.rotate(seconds * p.spin + p.phase);
          context.scale(1, Math.max(0.18, Math.abs(Math.cos(seconds * 2.2 + p.phase))));
          context.fillStyle = p.color;
          context.beginPath();
          if (kind === "petals") context.ellipse(0, 0, p.size, p.size * 0.62, 0, 0, Math.PI * 2);
          else {
            context.moveTo(0, -p.size);
            context.quadraticCurveTo(p.size * 0.9, 0, 0, p.size);
            context.quadraticCurveTo(-p.size * 0.9, 0, 0, -p.size);
          }
          context.fill();
          context.restore();
        } else {
          context.fillStyle = kind === "seeds" ? "rgba(255,252,235,.75)" : flake;
          context.beginPath();
          context.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          context.fill();
          if (kind === "seeds") {
            context.strokeStyle = "rgba(255,252,235,.45)";
            context.lineWidth = 0.6;
            context.beginPath();
            for (let k = 0; k < 5; k++) {
              const angle = k * 1.256 + p.phase;
              context.moveTo(p.x, p.y);
              context.lineTo(p.x + Math.cos(angle) * p.size * 2.6, p.y + Math.sin(angle) * p.size * 2.6);
            }
            context.stroke();
          }
        }
      }
      if (kind === "rain") context.stroke();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    // With reduced motion, show a still frame instead of animating.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      draw(0, 0);
      return () => observer.disconnect();
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      draw(now / 1000, Math.min(0.05, (now - last) / 1000));
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      context.clearRect(0, 0, width, height);
    };
  }, [kind, night]);

  return <canvas ref={canvasRef} data-scene-particles aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />;
}
