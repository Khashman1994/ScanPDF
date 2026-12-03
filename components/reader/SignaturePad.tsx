"use client";

import { t } from "@/lib/i18n";

import { Eraser } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { db } from "@/lib/db";
import { Button, cx, toast } from "../ui";

const COLORS = [
  { name: t("Schwarz"), value: "#111827" },
  { name: t("Blau"), value: "#1d3fb8" },
];

/** Zeichenfeld für Unterschriften (Finger, Stift oder Maus). */
export default function SignaturePad({ onSaved }: { onSaved: (id: number) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState(COLORS[0].value);
  const [hasInk, setHasInk] = useState(false);
  const [saving, setSaving] = useState(false);
  const state = useRef({
    drawing: false,
    last: { x: 0, y: 0, t: 0 },
    mid: { x: 0, y: 0 },
    width: 3,
    bounds: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  });

  useEffect(() => {
    const c = canvasRef.current!;
    const dpr = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    c.width = Math.round(rect.width * dpr);
    c.height = Math.round(rect.height * dpr);
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }, []);

  const point = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp };
  };

  const grow = (x: number, y: number, pad: number) => {
    const b = state.current.bounds;
    b.minX = Math.min(b.minX, x - pad);
    b.minY = Math.min(b.minY, y - pad);
    b.maxX = Math.max(b.maxX, x + pad);
    b.maxY = Math.max(b.maxY, y + pad);
  };

  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    canvasRef.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    const s = state.current;
    s.drawing = true;
    s.last = p;
    s.mid = { x: p.x, y: p.y };
    s.width = e.pointerType === "pen" && e.pressure > 0 ? 1.5 + e.pressure * 3 : 3;
    const ctx = canvasRef.current!.getContext("2d")!;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, s.width / 2, 0, Math.PI * 2);
    ctx.fill();
    grow(p.x, p.y, s.width);
    setHasInk(true);
  };

  const move = (e: React.PointerEvent) => {
    const s = state.current;
    if (!s.drawing) return;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    const ctx = canvasRef.current!.getContext("2d")!;
    const r = canvasRef.current!.getBoundingClientRect();
    for (const ev of events) {
      const p = { x: ev.clientX - r.left, y: ev.clientY - r.top, t: ev.timeStamp };
      const dist = Math.hypot(p.x - s.last.x, p.y - s.last.y);
      const dt = Math.max(1, p.t - s.last.t);
      const velocity = dist / dt;
      let target: number;
      if (e.pointerType === "pen" && ev.pressure > 0) target = 1.2 + ev.pressure * 3.5;
      else target = Math.max(1.4, Math.min(4.2, 4.2 - velocity * 1.6));
      s.width = s.width * 0.7 + target * 0.3;
      const mid = { x: (s.last.x + p.x) / 2, y: (s.last.y + p.y) / 2 };
      ctx.strokeStyle = color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(s.mid.x, s.mid.y);
      ctx.quadraticCurveTo(s.last.x, s.last.y, mid.x, mid.y);
      ctx.stroke();
      grow(p.x, p.y, s.width);
      s.mid = mid;
      s.last = p;
    }
  };

  const up = () => {
    state.current.drawing = false;
  };

  const clear = () => {
    const c = canvasRef.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    state.current.bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    setHasInk(false);
  };

  const save = async () => {
    const c = canvasRef.current!;
    const dpr = window.devicePixelRatio || 1;
    const b = state.current.bounds;
    const pad = 6;
    const x = Math.max(0, Math.floor((b.minX - pad) * dpr));
    const y = Math.max(0, Math.floor((b.minY - pad) * dpr));
    const w = Math.min(c.width - x, Math.ceil((b.maxX - b.minX + pad * 2) * dpr));
    const h = Math.min(c.height - y, Math.ceil((b.maxY - b.minY + pad * 2) * dpr));
    if (w < 4 || h < 4) return;
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    out.getContext("2d")!.drawImage(c, x, y, w, h, 0, 0, w, h);
    setSaving(true);
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/png"));
    if (!blob) {
      setSaving(false);
      toast(t("Unterschrift konnte nicht gespeichert werden."));
      return;
    }
    const id = await db.signatures.add({ createdAt: Date.now(), kind: "signature", image: blob, width: w, height: h });
    setSaving(false);
    onSaved(id);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <canvas
          ref={canvasRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="h-56 w-full touch-none rounded-xl bg-white ring-1 ring-zinc-300"
          aria-label={t("Unterschriftenfeld")}
        />
        <div className="pointer-events-none absolute right-6 bottom-12 left-6 border-b border-dashed border-zinc-300" />
        {!hasInk && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-zinc-400">{t("Hier unterschreiben")}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {COLORS.map((c) => (
          <button
            key={c.value}
            onClick={() => setColor(c.value)}
            aria-label={t("Farbe {name}", { name: c.name })}
            aria-pressed={color === c.value}
            className={cx("size-9 rounded-full ring-offset-2 dark:ring-offset-zinc-900", color === c.value && "ring-2 ring-accent-500")}
            style={{ background: c.value }}
          />
        ))}
        <span className="flex-1" />
        <Button variant="ghost" onClick={clear} disabled={!hasInk}>
          <Eraser className="size-4" />{" "}{t("Leeren")}
        </Button>
      </div>
      <Button variant="primary" onClick={save} disabled={!hasInk} loading={saving}>{t("Unterschrift speichern")}
      </Button>
    </div>
  );
}
