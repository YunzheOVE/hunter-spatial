import type { Season, TimeOfDay } from "./mapScene";

const TIME_WORDS: Record<TimeOfDay, string> = { day: "", golden: "dusk", night: "night" };

/** "Hunter College, autumn dusk", "Hunter College, spring" and so on. */
export function postcardTitle(season: Season, time: TimeOfDay): string {
  return `Hunter College, ${[season, TIME_WORDS[time]].filter(Boolean).join(" ")}`;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** Draw `source` to fill the target box, cropping the overflow evenly (CSS object-fit: cover). */
function cover(context: CanvasRenderingContext2D, source: CanvasImageSource & { width: number; height: number }, width: number, height: number) {
  const scale = Math.max(width / source.width, height / source.height);
  const w = source.width * scale;
  const h = source.height * scale;
  context.drawImage(source, (width - w) / 2, (height - h) / 2, w, h);
}

/**
 * The map as it looks now, framed as a postcard: tall for phones, 3:2 otherwise.
 * Layers are the map canvas, then the particle canvas, then the time-of-day grade and the caption.
 */
export async function renderPostcard(layers: HTMLCanvasElement[], { season, time, date }: { season: Season; time: TimeOfDay; date: Date }) {
  const portrait = window.innerHeight > window.innerWidth;
  const [width, height] = portrait ? [1080, 1920] : [1800, 1200];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the postcard");
  for (const layer of layers) cover(context, layer, width, height);

  if (time === "golden") {
    const warm = context.createLinearGradient(0, 0, 0, height);
    warm.addColorStop(0, "rgba(255,140,60,.22)");
    warm.addColorStop(0.55, "rgba(255,190,120,.06)");
    warm.addColorStop(1, "rgba(255,190,120,0)");
    context.fillStyle = warm;
    context.fillRect(0, 0, width, height);
  } else if (time === "night") {
    const vignette = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.3, width / 2, height / 2, Math.max(width, height) * 0.7);
    vignette.addColorStop(0, "rgba(4,8,22,0)");
    vignette.addColorStop(1, "rgba(4,8,22,.45)");
    context.fillStyle = vignette;
    context.fillRect(0, 0, width, height);
  }

  const unit = width / 1080;
  const font = getComputedStyle(document.body).fontFamily;
  const white = (alpha: number) => `rgba(255,255,255,${alpha})`;
  // Inner frame and a round postmark in the corner.
  context.strokeStyle = white(0.55);
  context.lineWidth = 2 * unit;
  context.strokeRect(22 * unit, 22 * unit, width - 44 * unit, height - 44 * unit);
  context.save();
  context.translate(width - 120 * unit, 120 * unit);
  context.rotate(-0.14);
  context.beginPath();
  context.arc(0, 0, 66 * unit, 0, Math.PI * 2);
  context.lineWidth = 3 * unit;
  context.strokeStyle = white(0.85);
  context.stroke();
  context.fillStyle = white(0.95);
  context.textAlign = "center";
  context.font = `700 ${15 * unit}px ${font}`;
  ["EAST 68TH ST", "NEW YORK", String(date.getFullYear())].forEach((line, i) => context.fillText(line, 0, (i - 1) * 22 * unit + 5 * unit));
  context.restore();

  // Caption over a dark fade at the bottom.
  const fade = context.createLinearGradient(0, height - 330 * unit, 0, height);
  fade.addColorStop(0, "rgba(20,10,30,0)");
  fade.addColorStop(1, "rgba(20,10,30,.78)");
  context.fillStyle = fade;
  context.fillRect(0, height - 330 * unit, width, 330 * unit);
  const left = 64 * unit;
  const logo = await loadImage("/icon.png");
  if (logo) {
    // A white tile keeps the purple mark readable on the dark caption.
    context.fillStyle = white(0.95);
    context.beginPath();
    context.roundRect(left, height - 216 * unit, 36 * unit, 36 * unit, 8 * unit);
    context.fill();
    context.drawImage(logo, left + 4 * unit, height - 212 * unit, 28 * unit, 28 * unit);
  }
  context.textAlign = "left";
  context.fillStyle = white(0.9);
  context.font = `600 ${19 * unit}px ${font}`;
  context.fillText("HUNTER SPATIAL", left + (logo ? 46 * unit : 0), height - 190 * unit);
  context.fillStyle = white(1);
  context.font = `600 ${50 * unit}px ${font}`;
  context.fillText(postcardTitle(season, time), left, height - 122 * unit, width - left * 2);
  context.fillStyle = white(0.85);
  context.font = `400 ${24 * unit}px ${font}`;
  const when = date.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  context.fillText(when, left, height - 78 * unit, width - left * 2);

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not save the postcard"))), "image/png"));
}

/** Phones get the share sheet; elsewhere the PNG downloads. Resolves false if the user cancelled sharing. */
export async function savePostcard(blob: Blob, filename: string): Promise<boolean> {
  const file = new File([blob], filename, { type: "image/png" });
  if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Hunter Spatial postcard" });
      return true;
    } catch (error) {
      if ((error as Error).name === "AbortError") return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
