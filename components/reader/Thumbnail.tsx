"use client";

import { t } from "@/lib/i18n";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";

/** Kleine, verzögert gerenderte Seitenvorschau. rotation = zusätzliche Drehung (nur Anzeige). */
export default function Thumbnail({
  pdf,
  pageNumber,
  width = 110,
  extraRotation = 0,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  width?: number;
  extraRotation?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string>();
  const [aspect, setAspect] = useState(1 / 1.414);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    const io = new IntersectionObserver(
      async ([entry]) => {
        if (!entry.isIntersecting || objectUrl) return;
        io.disconnect();
        try {
          const page = await pdf.getPage(pageNumber);
          const base = page.getViewport({ scale: 1 });
          const scale = (width * 2) / base.width;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          await page.render({ canvas, viewport, background: "#ffffff" }).promise;
          const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.7));
          canvas.width = canvas.height = 0;
          if (cancelled || !blob) return;
          objectUrl = URL.createObjectURL(blob);
          setAspect(base.width / base.height);
          setUrl(objectUrl);
        } catch {
          // Vorschau ist optional
        }
      },
      { rootMargin: "400px" }
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pdf, pageNumber, width]);

  const rotated = extraRotation % 180 !== 0;
  const boxAspect = rotated ? 1 / aspect : aspect;

  return (
    <div
      ref={ref}
      className="relative flex items-center justify-center overflow-hidden bg-white"
      style={{ width, aspectRatio: boxAspect }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={t("Vorschau Seite {n}", { n: pageNumber })}
          draggable={false}
          className="absolute top-1/2 left-1/2 max-w-none transition-transform"
          style={{
            width: rotated ? `${width * aspect}px` : "100%",
            height: rotated ? `${width}px` : "100%",
            transform: `translate(-50%, -50%) rotate(${extraRotation}deg)`,
          }}
        />
      ) : (
        <div className="size-full animate-pulse bg-zinc-100" />
      )}
    </div>
  );
}
