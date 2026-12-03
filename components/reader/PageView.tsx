"use client";

import { t } from "@/lib/i18n";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { loadPdfJs } from "@/lib/pdf";
import { normalizeForSearch } from "@/lib/util";

interface Props {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  height: number;
  zoom: number;
  query: string;
  isCurrentHit: boolean;
  registerRef: (pageNumber: number, el: HTMLDivElement | null) => void;
  children?: ReactNode;
}

const MAX_CANVAS_PIXELS = 16_000_000;

/** Minimaler Link-Service: externe Links öffnen, interne Sprünge ignorieren. */
const LINK_SERVICE = {
  externalLinkEnabled: true,
  isInPresentationMode: false,
  eventBus: null,
  pagesCount: 0,
  page: 1,
  rotation: 0,
  addLinkAttributes(link: HTMLAnchorElement, url: string) {
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  },
  getDestinationHash: () => "#",
  getAnchorUrl: () => "#",
  goToDestination: async () => {},
  goToPage: () => {},
  executeNamedAction: () => {},
  executeSetOCGState: () => {},
  setHash: () => {},
};

function PageViewInner({ pdf, pageNumber, width, height, zoom, query, isCurrentHit, registerRef, children }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const annRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [renderedZoom, setRenderedZoom] = useState<number | null>(null);
  const [textReady, setTextReady] = useState(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    registerRef(pageNumber, el);
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "1000px 0px" });
    io.observe(el);
    return () => {
      io.disconnect();
      registerRef(pageNumber, null);
    };
  }, [pageNumber, registerRef]);

  // Beim Wechsel des Dokuments neu zeichnen
  useEffect(() => setRenderedZoom(null), [pdf]);

  // Weit entfernte Seiten freigeben, damit lange Dokumente den Speicher nicht füllen
  useEffect(() => {
    if (visible) return;
    const t = setTimeout(() => {
      if (canvasRef.current) canvasRef.current.width = canvasRef.current.height = 0;
      textRef.current?.replaceChildren();
      annRef.current?.replaceChildren();
      setRenderedZoom(null);
    }, 1500);
    return () => clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    if (!visible || renderedZoom === zoom) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    const timer = setTimeout(
      async () => {
        try {
          const pdfjs = await loadPdfJs();
          const page = await pdf.getPage(pageNumber);
          if (cancelled) return;
          const viewport = page.getViewport({ scale: zoom });
          // Mehr als 2× bringt auf dem Handy kaum sichtbare Schärfe, kostet aber fast die doppelte Rechenzeit
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          let outputScale = dpr;
          if (viewport.width * viewport.height * dpr * dpr > MAX_CANVAS_PIXELS) {
            outputScale = Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height));
          }
          const offscreen = document.createElement("canvas");
          offscreen.width = Math.floor(viewport.width * outputScale);
          offscreen.height = Math.floor(viewport.height * outputScale);
          task = page.render({
            canvas: offscreen,
            viewport,
            // Formularfelder werden als echte Eingabefelder darüber gelegt
            annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
            transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
            background: "#ffffff",
          });
          await task.promise;
          if (cancelled) return;
          const target = canvasRef.current;
          if (target) {
            target.width = offscreen.width;
            target.height = offscreen.height;
            target.getContext("2d")!.drawImage(offscreen, 0, 0);
          }
          offscreen.width = offscreen.height = 0;

          // Textebene (zum Markieren/Suchen) erst, wenn der Browser Luft hat – das Bild steht schon
          await new Promise<void>((r) =>
            typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(() => r(), { timeout: 600 }) : setTimeout(r, 30)
          );
          if (cancelled) return;

          const container = textRef.current;
          if (container) {
            container.replaceChildren();
            const textLayer = new pdfjs.TextLayer({
              textContentSource: page.streamTextContent(),
              container,
              viewport,
            });
            await textLayer.render();
            if (cancelled) return;
            setTextReady((n) => n + 1);
          }

          const annDiv = annRef.current;
          if (annDiv) {
            annDiv.replaceChildren();
            const annotations = await page.getAnnotations({ intent: "display" });
            if (!cancelled && annotations.length) {
              const annViewport = viewport.clone({ dontFlip: true });
              const layer = new pdfjs.AnnotationLayer({
                div: annDiv,
                page,
                viewport: annViewport,
                annotationStorage: pdf.annotationStorage,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                linkService: LINK_SERVICE as any,
                accessibilityManager: undefined,
                annotationCanvasMap: undefined,
                annotationEditorUIManager: undefined,
                structTreeLayer: undefined,
                commentManager: undefined,
              });
              await layer.render({
                annotations,
                viewport: annViewport,
                div: annDiv,
                page,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                linkService: LINK_SERVICE as any,
                renderForms: true,
                annotationStorage: pdf.annotationStorage,
                imageResourcesPath: "",
                enableScripting: false,
                hasJSActions: false,
                fieldObjects: null,
              } as Parameters<typeof layer.render>[0]);
            }
          }
          setRenderedZoom(zoom);
        } catch (e) {
          if ((e as Error)?.name !== "RenderingCancelledException") console.error(e);
        }
      },
      renderedZoom === null ? 0 : 180
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
    };
  }, [visible, zoom, renderedZoom, pdf, pageNumber]);

  // Suchtreffer in der Textebene hervorheben
  useEffect(() => {
    const container = textRef.current;
    if (!container) return;
    const q = normalizeForSearch(query.trim());
    const spans = container.querySelectorAll("span");
    let first: HTMLElement | null = null;
    spans.forEach((span) => {
      const t = normalizeForSearch(span.textContent ?? "").trim();
      const hit = q.length >= 2 && t.length > 0 && (t.includes(q) || (t.length >= 3 && q.includes(t)));
      span.classList.toggle("search-hit", hit);
      span.classList.toggle("current", hit && isCurrentHit);
      if (hit && !first) first = span;
    });
    if (isCurrentHit && first) (first as HTMLElement).scrollIntoView({ block: "center", behavior: "smooth" });
  }, [query, isCurrentHit, textReady]);

  const cssW = Math.floor(width * zoom);
  const cssH = Math.floor(height * zoom);

  return (
    <div
      ref={wrapRef}
      data-page={pageNumber}
      className="pdf-page relative shrink-0 bg-white shadow-md ring-1 ring-black/5"
      style={{ width: cssW, height: cssH, ["--scale-factor" as string]: zoom, ["--total-scale-factor" as string]: zoom }}
    >
      <canvas ref={canvasRef} className="pdf-canvas absolute inset-0 size-full" aria-label={t("Seite {n}", { n: pageNumber })} />
      <div ref={textRef} className="textLayer" />
      <div ref={annRef} className="annotationLayer" />
      {children}
    </div>
  );
}

const PageView = memo(PageViewInner);
export default PageView;
