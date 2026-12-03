"use client";

import { useEffect, useRef } from "react";

export type DrawTool = "pen" | "marker" | "hand";

export interface Stroke {
  id: string;
  pageNumber: number;
  tool: "pen" | "marker";
  /** #rrggbb */
  color: string;
  /** Strichstärke in PDF-Punkten (Seite bei 100 %) */
  width: number;
  /** Abwechselnd x, y als Anteil der angezeigten Seitengröße (0–1) */
  points: number[];
}

export const MARKER_OPACITY = 0.38;

/** Zeichnet einen Strich geglättet (Quadratkurven durch die Mittelpunkte). */
export function tracePath(ctx: CanvasRenderingContext2D, pts: number[], w: number, h: number) {
  const n = pts.length / 2;
  ctx.beginPath();
  ctx.moveTo(pts[0] * w, pts[1] * h);
  if (n === 1) {
    // Einzelner Tipp → kurzer Punkt
    ctx.lineTo(pts[0] * w + 0.01, pts[1] * h);
    return;
  }
  for (let i = 1; i < n - 1; i++) {
    const x = pts[i * 2] * w;
    const y = pts[i * 2 + 1] * h;
    const nx = pts[(i + 1) * 2] * w;
    const ny = pts[(i + 1) * 2 + 1] * h;
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  ctx.lineTo(pts[(n - 1) * 2] * w, pts[(n - 1) * 2 + 1] * h);
}

function paintStroke(ctx: CanvasRenderingContext2D, s: Pick<Stroke, "tool" | "color" | "width" | "points">, w: number, h: number, zoom: number) {
  if (!s.points.length) return;
  ctx.save();
  ctx.lineWidth = s.width * zoom;
  ctx.strokeStyle = s.color;
  ctx.lineJoin = "round";
  if (s.tool === "marker") {
    ctx.globalAlpha = MARKER_OPACITY;
    ctx.globalCompositeOperation = "multiply";
    ctx.lineCap = "square";
  } else {
    ctx.lineCap = "round";
  }
  tracePath(ctx, s.points, w, h);
  ctx.stroke();
  ctx.restore();
}

/** Liegt im Zeichnen-Modus über einer Seite: Stift und Textmarker. */
export default function DrawLayer({
  pageNumber,
  pageW,
  pageH,
  zoom,
  strokes,
  tool,
  color,
  width,
  onStroke,
}: {
  pageNumber: number;
  pageW: number;
  pageH: number;
  zoom: number;
  strokes: Stroke[];
  tool: DrawTool;
  color: string;
  width: number;
  onStroke: (s: Stroke) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ pointerId: number; points: number[] } | null>(null);
  const frame = useRef(0);

  const redraw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = c.width / Math.max(1, pageW);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const s of strokes) paintStroke(ctx, s, pageW, pageH, zoom);
    if (live.current && tool !== "hand") {
      paintStroke(ctx, { tool, color, width, points: live.current.points }, pageW, pageH, zoom);
    }
  };

  // Canvas-Auflösung an Zoom und Bildschirmdichte anpassen (begrenzt, damit der Speicher reicht)
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(pageW, pageH));
    c.width = Math.max(1, Math.round(pageW * dpr));
    c.height = Math.max(1, Math.round(pageH * dpr));
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageW, pageH]);

  useEffect(() => {
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes, zoom]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const pointFrom = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };

  const schedule = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(redraw);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (tool === "hand" || live.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    live.current = { pointerId: e.pointerId, points: pointFrom(e) };
    schedule();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l || l.pointerId !== e.pointerId) return;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
    const list = events.length ? events : [e.nativeEvent];
    const r = canvasRef.current!.getBoundingClientRect();
    for (const ev of list) {
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
      const lx = l.points[l.points.length - 2];
      const ly = l.points[l.points.length - 1];
      // Winzige Bewegungen überspringen (spart Punkte, glättet)
      if (Math.hypot((x - lx) * r.width, (y - ly) * r.height) < 1.5) continue;
      l.points.push(x, y);
    }
    schedule();
  };

  const finish = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l || l.pointerId !== e.pointerId) return;
    live.current = null;
    if (tool === "hand") return;
    onStroke({
      id: `s${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      pageNumber,
      tool,
      color,
      width,
      points: l.points.map((v) => Math.round(v * 1e5) / 1e5),
    });
  };

  return (
    <canvas
      ref={canvasRef}
      data-draw-page={pageNumber}
      className="absolute inset-0 z-20"
      style={{
        width: pageW,
        height: pageH,
        touchAction: tool === "hand" ? "pan-x pan-y" : "none",
        pointerEvents: tool === "hand" ? "none" : "auto",
        cursor: tool === "hand" ? "default" : "crosshair",
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={(e) => {
        if (live.current?.pointerId === e.pointerId) {
          live.current = null;
          schedule();
        }
      }}
    />
  );
}
