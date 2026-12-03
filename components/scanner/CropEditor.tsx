"use client";

import { t } from "@/lib/i18n";

import { ArrowLeft, Maximize, ScanSearch } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { defaultQuad, detectDocument, fullQuad, type Point, type Quad } from "@/lib/scanner";
import { Button, IconButton, toast } from "../ui";

interface Props {
  image: HTMLCanvasElement;
  initialQuad: Quad;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cv: any | null;
  onBack: () => void;
  onConfirm: (quad: Quad) => void;
}

const LOUPE = 110;
const LOUPE_ZOOM = 2.2;

/** Manuelle Eckpunkt-Korrektur per Drag-and-Drop mit Lupe. */
export default function CropEditor({ image, initialQuad, cv, onBack, onConfirm }: Props) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [quad, setQuad] = useState<Quad>(initialQuad);
  const [box, setBox] = useState({ scale: 1, ox: 0, oy: 0, w: 0, h: 0 });
  const [drag, setDrag] = useState<{ index: number; pointer: Point } | null>(null);
  const [src, setSrc] = useState<string>("");

  useEffect(() => {
    setSrc(image.toDataURL("image/jpeg", 0.85));
  }, [image]);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const pad = 24;
      const cw = el.clientWidth - pad * 2;
      const ch = el.clientHeight - pad * 2;
      const scale = Math.min(cw / image.width, ch / image.height);
      const w = image.width * scale;
      const h = image.height * scale;
      setBox({ scale, w, h, ox: (el.clientWidth - w) / 2, oy: (el.clientHeight - h) / 2 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [image]);

  const toImage = (clientX: number, clientY: number): Point => {
    const rect = areaRef.current!.getBoundingClientRect();
    const x = (clientX - rect.left - box.ox) / box.scale;
    const y = (clientY - rect.top - box.oy) / box.scale;
    return { x: Math.min(Math.max(x, 0), image.width), y: Math.min(Math.max(y, 0), image.height) };
  };

  const onPointerDown = (index: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag({ index, pointer: { x: e.clientX, y: e.clientY } });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = toImage(e.clientX, e.clientY);
    setQuad((q) => q.map((pt, i) => (i === drag.index ? p : pt)) as Quad);
    setDrag({ index: drag.index, pointer: { x: e.clientX, y: e.clientY } });
  };

  const autoDetect = () => {
    if (!cv) {
      toast(t("Scanner-Engine lädt noch …"));
      return;
    }
    const q = detectDocument(cv, image, 700);
    if (q) setQuad(q);
    else {
      setQuad(defaultQuad(image.width, image.height));
      toast(t("Kein Dokument erkannt – bitte Ecken manuell setzen."));
    }
  };

  const disp = quad.map((p) => ({ x: box.ox + p.x * box.scale, y: box.oy + p.y * box.scale }));
  const active = drag ? quad[drag.index] : null;
  const areaRect = areaRef.current?.getBoundingClientRect();

  return (
    <div className="fixed inset-0 flex flex-col bg-zinc-950 text-white">
      <div className="safe-top flex items-center gap-2 px-2">
        <IconButton label={t("Zurück")} onClick={onBack} className="text-white hover:bg-white/10">
          <ArrowLeft className="rtl:-scale-x-100 size-5" />
        </IconButton>
        <p className="flex-1 text-sm font-medium">{t("Ecken anpassen")}</p>
        <IconButton label={t("Automatisch erkennen")} onClick={autoDetect} className="text-white hover:bg-white/10">
          <ScanSearch className="size-5" />
        </IconButton>
        <IconButton label={t("Ganzes Bild verwenden")} onClick={() => setQuad(fullQuad(image.width, image.height))} className="text-white hover:bg-white/10">
          <Maximize className="size-5" />
        </IconButton>
      </div>

      <div
        ref={areaRef}
        dir="ltr"
        className="relative flex-1 touch-none overflow-hidden select-none"
        onPointerMove={onPointerMove}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={t("Aufnahme")}
            draggable={false}
            className="absolute"
            style={{ left: box.ox, top: box.oy, width: box.w, height: box.h }}
          />
        )}
        <svg className="pointer-events-none absolute inset-0 size-full">
          <defs>
            <mask id="crop-mask">
              <rect width="100%" height="100%" fill="white" />
              <polygon points={disp.map((p) => `${p.x},${p.y}`).join(" ")} fill="black" />
            </mask>
          </defs>
          <rect width="100%" height="100%" fill="rgba(0,0,0,0.5)" mask="url(#crop-mask)" />
          <polygon points={disp.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#3b82f6" strokeWidth={2} />
        </svg>
        {disp.map((p, i) => (
          <div
            key={i}
            role="slider"
            aria-label={[t("Ecke oben links"), t("Ecke oben rechts"), t("Ecke unten rechts"), t("Ecke unten links")][i]}
            aria-valuenow={Math.round(quad[i].x)}
            tabIndex={0}
            onPointerDown={onPointerDown(i)}
            className="absolute flex size-12 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center"
            style={{ left: p.x, top: p.y }}
          >
            <span className="size-6 rounded-full border-[3px] border-white bg-accent-600 shadow-md" />
          </div>
        ))}

        {drag && active && areaRect && src && (
          <div
            className="pointer-events-none absolute overflow-hidden rounded-full border-2 border-white shadow-xl"
            style={{
              width: LOUPE,
              height: LOUPE,
              left: Math.min(Math.max(drag.pointer.x - areaRect.left - LOUPE / 2, 4), areaRect.width - LOUPE - 4),
              top: Math.max(drag.pointer.y - areaRect.top - LOUPE - 60, 4),
              backgroundImage: `url(${src})`,
              backgroundRepeat: "no-repeat",
              backgroundSize: `${box.w * LOUPE_ZOOM}px ${box.h * LOUPE_ZOOM}px`,
              backgroundPosition: `${LOUPE / 2 - active.x * box.scale * LOUPE_ZOOM}px ${LOUPE / 2 - active.y * box.scale * LOUPE_ZOOM}px`,
              backgroundColor: "#000",
            }}
          >
            <span className="absolute top-1/2 left-1/2 h-4 w-px -translate-x-1/2 -translate-y-1/2 bg-accent-500" />
            <span className="absolute top-1/2 left-1/2 h-px w-4 -translate-x-1/2 -translate-y-1/2 bg-accent-500" />
          </div>
        )}
      </div>

      <div className="safe-bottom flex gap-2 p-3">
        <Button variant="primary" className="h-12 flex-1" onClick={() => onConfirm(quad)}>{t("Zuschneiden")}
        </Button>
      </div>
    </div>
  );
}
