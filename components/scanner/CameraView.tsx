"use client";

import { t } from "@/lib/i18n";

import { ImagePlus, Loader2, X, Zap, ZapOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { detectDocument, type Quad } from "@/lib/scanner";
import { IconButton, cx } from "../ui";

interface Props {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cv: any | null;
  pageCount: number;
  lastPreview?: string;
  onCapture: (canvas: HTMLCanvasElement, quad: Quad | null) => void;
  onFiles: (files: File[]) => void;
  onClose: () => void;
  onReview: () => void;
  mode: "document" | "idcard";
  onModeChange: (m: "document" | "idcard") => void;
  /** Überschreibt den Hinweis oben (z. B. „Rückseite des Ausweises“) */
  hint?: string;
}

export default function CameraView({ cv, pageCount, lastPreview, onCapture, onFiles, onClose, onReview, mode, onModeChange, hint }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"starting" | "ready" | "denied" | "unavailable">("starting");
  const [quad, setQuad] = useState<Quad | null>(null);
  const [videoSize, setVideoSize] = useState({ w: 0, h: 0 });
  const [torchSupported, setTorchSupported] = useState(false);
  const [torch, setTorch] = useState(false);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("unavailable");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
        setTorchSupported(!!caps.torch);
        if (caps.focusMode?.includes("continuous")) {
          track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
        }
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        setVideoSize({ w: video.videoWidth, h: video.videoHeight });
        setStatus("ready");
      } catch (e) {
        if (cancelled) return;
        const name = (e as DOMException)?.name;
        setStatus(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  // Live-Kantenerkennung in der Vorschau
  useEffect(() => {
    if (status !== "ready" || !cv) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      if (stop) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        try {
          setQuad(detectDocument(cv, video, 360));
        } catch {
          setQuad(null);
        }
      }
      timer = setTimeout(loop, 300);
    };
    loop();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [status, cv]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorchSupported(false);
    }
  };

  const capture = () => {
    const video = videoRef.current;
    if (!video || status !== "ready") return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")!.drawImage(video, 0, 0);
    setFlash(true);
    setTimeout(() => setFlash(false), 150);
    let detected: Quad | null = null;
    if (cv) {
      try {
        detected = detectDocument(cv, canvas, 700);
      } catch {
        detected = null;
      }
    }
    onCapture(canvas, detected);
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-black text-white">
      <div className="safe-top absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent px-2 pb-6">
        <IconButton label={t("Scanner schließen")} onClick={onClose} className="text-white hover:bg-white/10">
          <X className="size-6" />
        </IconButton>
        <p className="text-sm font-medium">
          {!cv ? t("Scanner-Engine lädt …") : hint ? hint : quad ? t("Dokument erkannt") : t("Dokument ins Bild halten")}
        </p>
        {torchSupported ? (
          <IconButton label={torch ? t("Licht aus") : t("Licht an")} onClick={toggleTorch} className="text-white hover:bg-white/10">
            {torch ? <Zap className="size-5" /> : <ZapOff className="size-5" />}
          </IconButton>
        ) : (
          <span className="size-11" />
        )}
      </div>

      <div dir="ltr" className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted className="absolute inset-0 size-full object-cover" />
        {status === "ready" && quad && videoSize.w > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 size-full"
            viewBox={`0 0 ${videoSize.w} ${videoSize.h}`}
            preserveAspectRatio="xMidYMid slice"
          >
            <polygon
              points={quad.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="rgba(59,130,246,0.18)"
              stroke="#3b82f6"
              strokeWidth={Math.max(videoSize.w, videoSize.h) / 250}
              strokeLinejoin="round"
            />
          </svg>
        )}
        {status === "starting" && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-8 animate-spin text-white/70" />
          </div>
        )}
        {(status === "denied" || status === "unavailable") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
            <p className="text-base font-semibold">
              {status === "denied" ? t("Kein Zugriff auf die Kamera") : t("Keine Kamera verfügbar")}
            </p>
            <p className="text-sm text-white/70">
              {status === "denied"
                ? t("Erlaube den Kamerazugriff in den Website-Einstellungen von Chrome oder wähle ein Foto aus der Galerie.")
                : t("Wähle stattdessen ein Foto aus der Galerie.")}
            </p>
            <button
              onClick={() => fileRef.current?.click()}
              className="mt-2 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-zinc-900"
            >
              <ImagePlus className="size-4" />{" "}{t("Foto auswählen")}
            </button>
          </div>
        )}
        <div className={cx("pointer-events-none absolute inset-0 bg-white transition-opacity", flash ? "opacity-70" : "opacity-0")} />
      </div>

      <div className="safe-bottom z-20 bg-black">
        <div className="flex justify-center gap-1 pt-3" role="radiogroup" aria-label={t("Scan-Modus")}>
          {(
            [
              ["document", t("Dokument")],
              ["idcard", t("Ausweis")],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              role="radio"
              aria-checked={mode === m}
              onClick={() => onModeChange(m)}
              className={cx(
                "h-8 rounded-full px-4 text-xs font-semibold transition-colors",
                mode === m ? "bg-white text-zinc-900" : "text-white/70 hover:bg-white/10"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex h-28 items-center justify-between px-6">
          <button
            onClick={() => fileRef.current?.click()}
            className="flex size-14 items-center justify-center rounded-2xl bg-white/10 hover:bg-white/20"
            aria-label={t("Bilder aus der Galerie importieren")}
            title={t("Bilder aus der Galerie")}
          >
            <ImagePlus className="size-6" />
          </button>
          <button
            onClick={capture}
            disabled={status !== "ready"}
            aria-label={t("Foto aufnehmen")}
            className="flex size-20 items-center justify-center rounded-full border-4 border-white disabled:opacity-40"
          >
            <span className="size-16 rounded-full bg-white transition-transform active:scale-90" />
          </button>
          <button
            onClick={onReview}
            disabled={pageCount === 0}
            aria-label={t("{n} Seiten prüfen", { n: pageCount })}
            className="relative flex size-14 items-center justify-center overflow-hidden rounded-2xl bg-white/10 disabled:opacity-30"
          >
            {lastPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lastPreview} alt="" className="size-full object-cover" />
            ) : null}
            {pageCount > 0 && (
              <span className="tabular absolute -top-0 -end-0 flex size-6 items-center justify-center rounded-es-xl bg-accent-600 text-xs font-semibold">
                {pageCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
