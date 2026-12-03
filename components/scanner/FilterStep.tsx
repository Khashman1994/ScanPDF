"use client";

import { t } from "@/lib/i18n";

import { ArrowLeft, Check, RotateCcw, RotateCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { applyFilter, warpDocument, type Quad, type ScanFilter } from "@/lib/scanner";
import { Button, IconButton, cx } from "../ui";
import { downscale, rotateCanvas } from "./process";
import { FILTER_LABELS } from "./types";

interface Props {
  image: HTMLCanvasElement;
  quad: Quad;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cv: any;
  initialFilter: ScanFilter;
  initialRotation: 0 | 90 | 180 | 270;
  busy: boolean;
  onBack: () => void;
  onConfirm: (filter: ScanFilter, rotation: 0 | 90 | 180 | 270) => void;
}

const FILTERS: ScanFilter[] = ["original", "magic", "document", "grayscale"];

export default function FilterStep({ image, quad, cv, initialFilter, initialRotation, busy, onBack, onConfirm }: Props) {
  const [filter, setFilter] = useState<ScanFilter>(initialFilter);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(initialRotation);

  // Vorschau in reduzierter Auflösung berechnen – das Endergebnis entsteht beim Übernehmen
  const preview = useMemo(() => downscale(warpDocument(cv, image, quad, 1400), 1400), [cv, image, quad]);
  const [filtered, setFiltered] = useState<Partial<Record<ScanFilter, HTMLCanvasElement>>>({});
  const [thumbs, setThumbs] = useState<Partial<Record<ScanFilter, string>>>({});

  useEffect(() => {
    let cancelled = false;
    setFiltered({});
    setThumbs({});
    (async () => {
      // Gewählten Filter zuerst berechnen, damit die große Vorschau schnell erscheint
      const order = [initialFilter, ...FILTERS.filter((f) => f !== initialFilter)];
      for (const f of order) {
        await new Promise((r) => setTimeout(r, 0));
        if (cancelled) return;
        const c = applyFilter(cv, preview, f);
        const url = downscale(c, 240).toDataURL("image/jpeg", 0.7);
        if (cancelled) return;
        setFiltered((p) => ({ ...p, [f]: c }));
        setThumbs((p) => ({ ...p, [f]: url }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cv, preview, initialFilter]);

  const rotate = (dir: 1 | -1) => setRotation((r) => ((((r + dir * 90) % 360) + 360) % 360) as 0 | 90 | 180 | 270);
  const main = useMemo(() => {
    const c = filtered[filter];
    return c ? rotateCanvas(c, rotation).toDataURL("image/jpeg", 0.85) : undefined;
  }, [filtered, filter, rotation]);

  return (
    <div className="fixed inset-0 flex flex-col bg-zinc-950 text-white">
      <div className="safe-top flex items-center gap-2 px-2">
        <IconButton label={t("Zurück zu den Ecken")} onClick={onBack} className="text-white hover:bg-white/10">
          <ArrowLeft className="rtl:-scale-x-100 size-5" />
        </IconButton>
        <p className="flex-1 text-sm font-medium">{t("Filter wählen")}</p>
        <IconButton label={t("Nach links drehen")} onClick={() => rotate(-1)} className="text-white hover:bg-white/10">
          <RotateCcw className="size-5" />
        </IconButton>
        <IconButton label={t("Nach rechts drehen")} onClick={() => rotate(1)} className="text-white hover:bg-white/10">
          <RotateCw className="size-5" />
        </IconButton>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        {main ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={main} alt={t("Vorschau der Seite")} className="max-h-full max-w-full bg-white object-contain shadow-2xl" />
        ) : (
          <div className="aspect-[3/4] h-2/3 animate-pulse rounded bg-white/10" />
        )}
      </div>

      <div className="safe-bottom">
        <div className="flex justify-center gap-1.5 px-2 pb-3">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cx(
                "flex min-w-0 max-w-24 flex-1 flex-col items-center gap-1.5 rounded-xl p-1.5 text-center text-xs leading-tight font-medium transition-colors",
                filter === f ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/5"
              )}
              aria-pressed={filter === f}
            >
              <span
                className={cx(
                  "block h-20 w-16 overflow-hidden rounded-md bg-white/10 ring-2",
                  filter === f ? "ring-accent-500" : "ring-transparent"
                )}
              >
                {thumbs[f] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbs[f]} alt="" className="size-full object-cover object-top" />
                )}
              </span>
              {t(FILTER_LABELS[f])}
            </button>
          ))}
        </div>
        <div className="flex gap-2 px-3 pb-3">
          <Button variant="primary" className="h-12 flex-1" loading={busy} onClick={() => onConfirm(filter, rotation)}>
            <Check className="size-5" />{" "}{t("Seite übernehmen")}
          </Button>
        </div>
      </div>
    </div>
  );
}

