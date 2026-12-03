"use client";

import { t } from "@/lib/i18n";

import { MoveDiagonal2 } from "lucide-react";
import { useRef } from "react";

export interface Placement {
  pageNumber: number;
  /** Position und Breite als Anteil der Seitengröße (0–1) */
  fx: number;
  fy: number;
  fw: number;
  /** Seitenverhältnis Breite / Höhe des Bildes */
  aspect: number;
}

/** Verschiebbares und skalierbares Bild auf einer Seite (Unterschrift/Stempel). */
export default function PlacementOverlay({
  url,
  placement,
  pageW,
  pageH,
  onChange,
}: {
  url: string;
  placement: Placement;
  pageW: number;
  pageH: number;
  onChange: (p: Placement) => void;
}) {
  const start = useRef<{ mode: "move" | "resize"; x: number; y: number; p: Placement } | null>(null);
  const w = placement.fw * pageW;
  const h = w / placement.aspect;
  const maxFw = Math.min(1, (pageH * placement.aspect) / pageW);

  const begin = (mode: "move" | "resize") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    start.current = { mode, x: e.clientX, y: e.clientY, p: placement };
  };

  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    e.preventDefault();
    const dx = (e.clientX - s.x) / pageW;
    const dy = (e.clientY - s.y) / pageH;
    if (s.mode === "move") {
      const hFrac = (s.p.fw * pageW) / s.p.aspect / pageH;
      onChange({
        ...s.p,
        fx: Math.min(Math.max(s.p.fx + dx, 0), 1 - s.p.fw),
        fy: Math.min(Math.max(s.p.fy + dy, 0), 1 - hFrac),
      });
    } else {
      const fw = Math.min(Math.max(s.p.fw + dx, 0.05), Math.min(maxFw, 1 - s.p.fx));
      const hFrac = (fw * pageW) / s.p.aspect / pageH;
      onChange({ ...s.p, fw, fy: Math.min(s.p.fy, 1 - hFrac) });
    }
  };

  const end = () => {
    start.current = null;
  };

  return (
    <div
      className="absolute z-10 touch-none"
      style={{ left: placement.fx * pageW, top: placement.fy * pageH, width: w, height: h }}
      onPointerDown={begin("move")}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      role="application"
      aria-label={t("Unterschrift verschieben")}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" draggable={false} className="pointer-events-none size-full select-none" />
      <div className="pointer-events-none absolute -inset-1 rounded border-2 border-dashed border-accent-500" />
      <div
        className="absolute -right-5 -bottom-5 flex size-10 cursor-nwse-resize items-center justify-center rounded-full bg-accent-600 text-white shadow-lg"
        onPointerDown={begin("resize")}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        aria-label={t("Größe ändern")}
      >
        <MoveDiagonal2 className="size-4" />
      </div>
    </div>
  );
}
