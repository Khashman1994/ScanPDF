"use client";

import { t, intlLocale } from "@/lib/i18n";

import { useLiveQuery } from "dexie-react-hooks";
import {
  ArrowLeft,
  Droplets,
  SquareDashedMousePointer,
  Hand,
  Highlighter,
  Pencil,
  Undo2,
  Check,
  ChevronDown,
  ChevronUp,
  CameraIcon,
  Download,
  FileStack,
  FileText,
  FileType2,
  Images,
  Lock,
  Minimize2,
  Printer,
  Loader2,
  Minus,
  Moon,
  MoreVertical,
  PanelLeft,
  PenLine,
  Plus,
  Search,
  Share2,
  Sun,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import Link from "next/link";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { db, getPdfBlob } from "@/lib/db";
import { replacePdf, saveDerivedCopy } from "@/lib/documents";
import { closePdf, embedImages, extractPageText, openPdf } from "@/lib/pdf";
import { downloadBlob, normalizeForSearch, safeFileName } from "@/lib/util";
import { Button, FullScreenLoader, IconButton, MenuItem, Sheet, cx, toast } from "../ui";
import PageEditor from "./PageEditor";
import PageView from "./PageView";
import PlacementOverlay, { type Placement } from "./PlacementOverlay";
import SignatureSheet, { type StampImage } from "./SignatureSheet";
import Thumbnail from "./Thumbnail";
import { CompressSheet, PasswordSheet, ShareSheet, TextSheet, WatermarkSheet } from "./ToolSheets";
import RedactLayer, { type RedactBoxItem } from "./RedactLayer";
import { embedDrawings, embedFillText, redactDocument, exportDocx, printDocument, renderPagesAsImages, shareOrDownloadFiles } from "@/lib/tools";
import FillLayer, { GLYPH, type FillItem, type FillTool } from "./FillLayer";
import DrawLayer, { type DrawTool, type Stroke } from "./DrawLayer";
import type { ReaderTool } from "@/lib/handoff";

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const PAGE_GAP = 12;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

interface PageSize {
  w: number;
  h: number;
}

const PEN_COLORS = ["#111111", "#1d4ed8", "#dc2626", "#16a34a"];
const MARKER_COLORS = ["#facc15", "#4ade80", "#f472b6", "#38bdf8"];
const PEN_WIDTHS = [1, 2, 4];
const MARKER_WIDTHS = [8, 14, 22];
const COLOR_NAMES: Record<string, string> = {
  "#111111": "Schwarz",
  "#1d4ed8": "Blau",
  "#dc2626": "Rot",
  "#16a34a": "Grün",
  "#facc15": "Gelb",
  "#4ade80": "Grün",
  "#f472b6": "Pink",
  "#38bdf8": "Hellblau",
};

export default function Reader() {
  const [docId, setDocId] = useState<number | null>(null);
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get("id"));
    setDocId(Number.isFinite(id) && id > 0 ? id : -1);
  }, []);

  const doc = useLiveQuery(async () => (docId && docId > 0 ? (await db.documents.get(docId)) ?? null : null), [docId]);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [loadError, setLoadError] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [night, setNight] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [menu, setMenu] = useState(false);
  const [editor, setEditor] = useState(false);
  const [sigSheet, setSigSheet] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [textSheet, setTextSheet] = useState(false);
  const [compressSheet, setCompressSheet] = useState(false);
  const [passwordSheet, setPasswordSheet] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [fillMode, setFillMode] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [drawTool, setDrawTool] = useState<DrawTool>("pen");
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [markerColor, setMarkerColor] = useState(MARKER_COLORS[0]);
  const [penWidth, setPenWidth] = useState(2);
  const [markerWidth, setMarkerWidth] = useState(14);
  const [confirmDiscardDraw, setConfirmDiscardDraw] = useState(false);
  const [redactMode, setRedactMode] = useState(false);
  const [redactBoxes, setRedactBoxes] = useState<RedactBoxItem[]>([]);
  const [redactScroll, setRedactScroll] = useState(false);
  const [shareSheet, setShareSheet] = useState(false);
  const [watermarkSheet, setWatermarkSheet] = useState(false);
  const [fillItems, setFillItems] = useState<FillItem[]>([]);
  const [fillSel, setFillSel] = useState<string | null>(null);
  const [fillTool, setFillTool] = useState<FillTool>("text");
  const [fillSize, setFillSize] = useState(11);
  const [hasForm, setHasForm] = useState(false);
  const [formDirty, setFormDirty] = useState(false);
  const router = useRouter();

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [hits, setHits] = useState<number[]>([]);
  const [hitIndex, setHitIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const textCache = useRef(new Map<number, string>());

  const [stamp, setStamp] = useState<{ url: string; image: StampImage } | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [embedding, setEmbedding] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pageEls = useRef(new Map<number, HTMLDivElement>());
  const pendingScroll = useRef<{ x: number; y: number } | null>(null);
  const fittedFor = useRef<PDFDocumentProxy | null>(null);

  useEffect(() => {
    const saved = localStorageGet("scanpdf-night");
    if (saved === "1") setNight(true);
  }, []);

  // PDF laden – und neu laden, wenn sich das Dokument ändert (z. B. nach OCR oder Bearbeitung)
  const version = doc?.updatedAt;
  useEffect(() => {
    if (!docId || docId < 0 || version === undefined) return;
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    (async () => {
      try {
        const blob = await getPdfBlob(docId);
        loaded = await openPdf(await blob.arrayBuffer());
        const s: PageSize[] = [];
        for (let i = 1; i <= loaded.numPages; i++) {
          const vp = (await loaded.getPage(i)).getViewport({ scale: 1 });
          s.push({ w: vp.width, h: vp.height });
        }
        if (cancelled) {
          closePdf(loaded);
          return;
        }
        textCache.current.clear();
        setSizes(s);
        setPdf((old) => {
          closePdf(old);
          return loaded;
        });
        setLoadError(false);
      } catch (e) {
        console.error(e);
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [docId, version]);

  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  pdfRef.current = pdf;
  useEffect(() => () => void closePdf(pdfRef.current), []);

  // Beim ersten Öffnen auf Bildschirmbreite einpassen
  const fitWidth = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !sizes.length) return;
    const maxW = Math.max(...sizes.map((s) => s.w));
    setZoom(clampZoom((el.clientWidth - PAGE_GAP * 2) / maxW));
  }, [sizes]);

  useLayoutEffect(() => {
    if (pdf && sizes.length && fittedFor.current === null) {
      fittedFor.current = pdf;
      fitWidth();
    }
  }, [pdf, sizes, fitWidth]);

  // Echte PDF-Formularfelder erkennen und Änderungen verfolgen
  useEffect(() => {
    if (!pdf) return;
    setFormDirty(false);
    let cancelled = false;
    (async () => {
      let found = false;
      for (let i = 1; i <= Math.min(pdf.numPages, 60) && !found; i++) {
        const annotations = await (await pdf.getPage(i)).getAnnotations({ intent: "display" });
        found = annotations.some((a) => a.fieldType && !a.readOnly);
      }
      if (!cancelled) setHasForm(found);
    })().catch(() => {});
    const storage = pdf.annotationStorage as unknown as { onSetModified: () => void; onResetModified: () => void };
    storage.onSetModified = () => setFormDirty(true);
    storage.onResetModified = () => setFormDirty(false);
    return () => {
      cancelled = true;
    };
  }, [pdf]);

  const registerRef = useCallback((n: number, el: HTMLDivElement | null) => {
    if (el) pageEls.current.set(n, el);
    else pageEls.current.delete(n);
  }, []);

  const scrollToPage = (n: number) => {
    const el = pageEls.current.get(n);
    const sc = scrollRef.current;
    if (el && sc) sc.scrollTo({ top: el.offsetTop - PAGE_GAP, behavior: "smooth" });
  };

  const onScroll = () => {
    const sc = scrollRef.current;
    if (!sc) return;
    const top = sc.scrollTop;
    const bottom = top + sc.clientHeight;
    let page = 1;
    let best = -1;
    pageEls.current.forEach((el, n) => {
      const visible = Math.min(bottom, el.offsetTop + el.offsetHeight) - Math.max(top, el.offsetTop);
      if (visible > best || (visible === best && n < page)) {
        best = visible;
        page = n;
      }
    });
    setCurrentPage(page);
  };

  /** Zoom ändern und dabei den Punkt (cx, cy) im sichtbaren Bereich stabil halten */
  const applyZoom = (next: number, cx?: number, cy?: number) => {
    const sc = scrollRef.current;
    const z = clampZoom(next);
    if (!sc || z === zoom) return;
    const ratio = z / zoom;
    const ox = cx ?? sc.clientWidth / 2;
    const oy = cy ?? sc.clientHeight / 2;
    pendingScroll.current = { x: (sc.scrollLeft + ox) * ratio - ox, y: (sc.scrollTop + oy) * ratio - oy };
    setZoom(z);
  };

  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (sc && pendingScroll.current) {
      sc.scrollLeft = pendingScroll.current.x;
      sc.scrollTop = pendingScroll.current.y;
      pendingScroll.current = null;
    }
  }, [zoom]);

  // Pinch-to-Zoom mit zwei Fingern (Touch-Events, da Pointer-Events beim Scrollen abgebrochen werden)
  const contentRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const applyZoomRef = useRef(applyZoom);
  applyZoomRef.current = applyZoom;

  useEffect(() => {
    const sc = scrollRef.current;
    const content = contentRef.current;
    if (!sc || !content) return;
    let startDist = 0;
    let scale = 1;
    let center = { x: 0, y: 0 };
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      startDist = dist(e.touches);
      scale = 1;
      const r = sc.getBoundingClientRect();
      center = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top,
      };
      content.style.transformOrigin = `${sc.scrollLeft + center.x}px ${sc.scrollTop + center.y}px`;
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || startDist === 0) return;
      e.preventDefault();
      const z = zoomRef.current;
      scale = clampZoom((z * dist(e.touches)) / startDist) / z;
      content.style.transform = `scale(${scale})`;
    };
    const onEnd = (e: TouchEvent) => {
      if (startDist === 0 || e.touches.length >= 2) return;
      startDist = 0;
      content.style.transform = "";
      if (Math.abs(scale - 1) > 0.01) applyZoomRef.current(zoomRef.current * scale, center.x, center.y);
      scale = 1;
    };
    sc.addEventListener("touchstart", onStart, { passive: true });
    sc.addEventListener("touchmove", onMove, { passive: false });
    sc.addEventListener("touchend", onEnd);
    sc.addEventListener("touchcancel", onEnd);
    return () => {
      sc.removeEventListener("touchstart", onStart);
      sc.removeEventListener("touchmove", onMove);
      sc.removeEventListener("touchend", onEnd);
      sc.removeEventListener("touchcancel", onEnd);
    };
  }, [pdf]);

  // Volltextsuche im Dokument
  const runSearch = async () => {
    const q = normalizeForSearch(query.trim());
    if (!pdf || q.length < 2) {
      setActiveQuery("");
      setHits([]);
      return;
    }
    setSearching(true);
    const found: number[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      let text = textCache.current.get(i);
      if (text === undefined) {
        text = normalizeForSearch(await extractPageText(pdf, i));
        textCache.current.set(i, text);
      }
      if (text.includes(q)) found.push(i);
    }
    setSearching(false);
    setActiveQuery(query.trim());
    setHits(found);
    setHitIndex(0);
    if (found.length) scrollToPage(found[0]);
    else toast(t("Keine Treffer im Dokument."));
  };

  const gotoHit = (dir: 1 | -1) => {
    if (!hits.length) return;
    const next = (hitIndex + dir + hits.length) % hits.length;
    setHitIndex(next);
    scrollToPage(hits[next]);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
    setActiveQuery("");
    setHits([]);
  };

  const ocrBusy = doc?.ocrStatus === "pending" || doc?.ocrStatus === "running";
  const guardEdit = (fn: () => void) => () => {
    setMenu(false);
    if (ocrBusy) {
      toast(t("Bitte warten, bis die Texterkennung fertig ist."));
      return;
    }
    fn();
  };

  const pickStamp = (image: StampImage) => {
    setSigSheet(false);
    const size = sizes[currentPage - 1];
    if (!size) return;
    const aspect = image.width / image.height;
    const fw = Math.min(0.4, (size.h * aspect * 0.15) / size.w);
    const hFrac = (fw * size.w) / aspect / size.h;
    if (stamp) URL.revokeObjectURL(stamp.url);
    setStamp({ url: URL.createObjectURL(image.blob), image });
    setPlacement({ pageNumber: currentPage, fx: (1 - fw) / 2, fy: Math.min(0.7, 1 - hFrac - 0.05), fw, aspect });
  };

  const cancelPlacement = () => {
    if (stamp) URL.revokeObjectURL(stamp.url);
    setStamp(null);
    setPlacement(null);
  };

  const confirmPlacement = async () => {
    if (!pdf || !placement || !stamp || !docId) return;
    setEmbedding(true);
    try {
      const page = await pdf.getPage(placement.pageNumber);
      const vp = page.getViewport({ scale: 1 });
      const left = placement.fx * vp.width;
      const top = placement.fy * vp.height;
      const w = placement.fw * vp.width;
      const h = w / placement.aspect;
      const [x, y] = vp.convertToPdfPoint(left, top + h);
      const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
      const bytes = await embedImages(original, [
        {
          pageIndex: placement.pageNumber - 1,
          x,
          y,
          width: w,
          height: h,
          rotation: page.rotate,
          png: new Uint8Array(await stamp.image.blob.arrayBuffer()),
        },
      ]);
      await replacePdf(docId, bytes);
      toast(t("Dauerhaft in das PDF eingefügt"));
      cancelPlacement();
    } catch (e) {
      console.error(e);
      toast(t("Einfügen fehlgeschlagen."));
    } finally {
      setEmbedding(false);
    }
  };

  const share = () => {
    setMenu(false);
    if (!docId || !doc) return;
    setShareSheet(true);
  };

  const exitRedact = () => {
    setRedactMode(false);
    setRedactBoxes([]);
    setRedactScroll(false);
  };

  const commitRedact = async () => {
    if (!pdf || !docId || !doc) return;
    if (!redactBoxes.length) {
      exitRedact();
      return;
    }
    setWorking(t("Wird geschwärzt …"));
    try {
      const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
      const title = t("{title} (geschwärzt)", { title: doc.title });
      const { bytes, ocrPages } = await redactDocument(pdf, original, redactBoxes, title);
      const newId = await saveDerivedCopy(bytes, title, ocrPages, doc.tags);
      exitRedact();
      toast(t("Geschwärzte Kopie gespeichert – das Original bleibt unverändert."));
      window.location.href = `/reader/?id=${newId}`;
    } catch (e) {
      console.error(e);
      toast(t("Schwärzen fehlgeschlagen."));
      setWorking(null);
    }
  };

  const download = async () => {
    setMenu(false);
    if (!docId || !doc) return;
    downloadBlob(await getPdfBlob(docId), safeFileName(doc.title));
  };

  const runTask = async (label: string, fn: () => Promise<void>) => {
    setMenu(false);
    setWorking(label);
    try {
      await fn();
    } catch (e) {
      console.error(e);
      toast(t("Aktion fehlgeschlagen."));
    } finally {
      setWorking(null);
    }
  };

  const saveImages = () =>
    runTask(t("Bilder werden erstellt …"), async () => {
      if (!pdf || !doc) return;
      const files = await renderPagesAsImages(pdf, doc.title);
      const r = await shareOrDownloadFiles(files, doc.title);
      if (r === "downloaded") toast(files.length === 1 ? t("Bild im Download-Ordner gespeichert") : t("{n} Bilder im Download-Ordner gespeichert", { n: files.length }));
    });

  const print = () =>
    runTask(t("Druck wird vorbereitet …"), async () => {
      if (pdf) await printDocument(pdf);
    });

  const toWord = () =>
    runTask(t("Word-Datei wird erstellt …"), async () => {
      if (!pdf || !doc) return;
      const file = await exportDocx(pdf, doc.title);
      await shareOrDownloadFiles([file], doc.title);
    });

  const addPages = guardEdit(() => router.push(`/scan/?append=${docId}`));

  const saveForm = async () => {
    if (!pdf || !docId) return;
    setWorking(t("Formular wird gespeichert …"));
    try {
      const bytes = await pdf.saveDocument();
      await replacePdf(docId, bytes);
      setFormDirty(false);
      toast(t("Formular gespeichert"));
    } catch (e) {
      console.error(e);
      toast(t("Speichern fehlgeschlagen."));
    } finally {
      setWorking(null);
    }
  };

  const today = () => new Date().toLocaleDateString(intlLocale());

  const addFillItem = (pageNumber: number, fx: number, fy: number) => {
    const size = sizes[pageNumber - 1];
    if (!size) return;
    const id = `f${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    const half = fillSize / size.h / 2;
    const item: FillItem = {
      id,
      pageNumber,
      fx: Math.max(0, fx - (fillTool === "text" || fillTool === "date" ? 0 : fillSize / size.w / 2)),
      fy: Math.max(0, fy - half),
      kind: fillTool === "check" ? "check" : fillTool === "cross" ? "cross" : "text",
      text: fillTool === "date" ? today() : fillTool === "check" ? GLYPH.check : fillTool === "cross" ? GLYPH.cross : "",
      size: fillSize,
    };
    setFillItems((s) => [...s, item]);
    setFillSel(id);
    if (fillTool === "date") setFillTool("text");
  };

  const exitFill = () => {
    setFillMode(false);
    setFillItems([]);
    setFillSel(null);
  };

  const commitFill = async () => {
    if (!pdf || !docId) return;
    const items = fillItems.filter((i) => i.text.trim());
    if (!items.length) {
      exitFill();
      return;
    }
    setWorking(t("Wird eingefügt …"));
    try {
      const placements = [];
      for (const it of items) {
        const page = await pdf.getPage(it.pageNumber);
        const vp = page.getViewport({ scale: 1 });
        const [x, y] = vp.convertToPdfPoint(it.fx * vp.width, it.fy * vp.height + it.size * 0.85);
        placements.push({
          pageIndex: it.pageNumber - 1,
          x,
          y,
          size: it.size,
          rotation: page.rotate,
          text: it.kind === "text" ? it.text : it.kind === "check" ? "✔" : "✘",
          dingbat: it.kind !== "text",
        });
      }
      const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
      await replacePdf(docId, await embedFillText(original, placements));
      toast(t("Ausgefüllt und gespeichert"));
      exitFill();
    } catch (e) {
      console.error(e);
      toast(t("Speichern fehlgeschlagen."));
    } finally {
      setWorking(null);
    }
  };

  const exitDraw = () => {
    setDrawMode(false);
    setStrokes([]);
    setConfirmDiscardDraw(false);
    setDrawTool("pen");
  };

  const commitDraw = async () => {
    if (!pdf || !docId) return;
    if (!strokes.length) {
      exitDraw();
      return;
    }
    setWorking(t("Zeichnungen werden gespeichert …"));
    try {
      const placements = [];
      for (const st of strokes) {
        const page = await pdf.getPage(st.pageNumber);
        const vp = page.getViewport({ scale: 1 });
        const pts: [number, number][] = [];
        for (let i = 0; i < st.points.length; i += 2) {
          const [x, y] = vp.convertToPdfPoint(st.points[i] * vp.width, st.points[i + 1] * vp.height);
          pts.push([x, y]);
        }
        placements.push({ pageIndex: st.pageNumber - 1, points: pts, width: st.width, color: st.color, marker: st.tool === "marker" });
      }
      const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
      await replacePdf(docId, await embedDrawings(original, placements));
      toast(t("Zeichnungen gespeichert"));
      exitDraw();
    } catch (e) {
      console.error(e);
      toast(t("Speichern fehlgeschlagen."));
    } finally {
      setWorking(null);
    }
  };

  const changeFillSize = (delta: number) => {
    const next = Math.min(36, Math.max(6, fillSize + delta));
    setFillSize(next);
    if (fillSel) setFillItems((s) => s.map((i) => (i.id === fillSel ? { ...i, size: next } : i)));
  };

  const pages = useMemo(() => sizes.map((s, i) => ({ ...s, n: i + 1 })), [sizes]);

  // Direkt mit einem Werkzeug öffnen (?tool=…), z. B. von der Startseite
  const toolHandled = useRef(false);
  useEffect(() => {
    if (toolHandled.current || !pdf || !doc) return;
    toolHandled.current = true;
    const url = new URL(window.location.href);
    const tool = url.searchParams.get("tool") as ReaderTool | null;
    if (!tool) return;
    url.searchParams.delete("tool");
    window.history.replaceState(null, "", url.pathname + url.search);
    const edit = (fn: () => void) => {
      if (ocrBusy) {
        toast(t("Bitte warten, bis die Texterkennung fertig ist."));
        return;
      }
      fn();
    };
    const actions: Record<ReaderTool, () => void> = {
      fill: () => edit(() => setFillMode(true)),
      draw: () => edit(() => setDrawMode(true)),
      sign: () => edit(() => setSigSheet(true)),
      redact: () => edit(() => setRedactMode(true)),
      pages: () => edit(() => setEditor(true)),
      compress: () => edit(() => setCompressSheet(true)),
      watermark: () => setWatermarkSheet(true),
      password: () => setPasswordSheet(true),
      text: () => setTextSheet(true),
      share: () => setShareSheet(true),
      word: () => toWord(),
      images: () => saveImages(),
      print: () => print(),
    };
    actions[tool]?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, doc]);

  if (docId === -1 || doc === null) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="font-semibold">{t("Dokument nicht gefunden")}</p>
        <Link href="/" className="text-sm font-medium text-accent-600">{t("Zur Bibliothek")}
        </Link>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="font-semibold">{t("Die PDF konnte nicht geöffnet werden.")}</p>
        <Link href="/" className="text-sm font-medium text-accent-600">{t("Zur Bibliothek")}
        </Link>
      </div>
    );
  }
  if (!doc || !pdf) return <FullScreenLoader label={t("Dokument wird geöffnet …")} />;

  return (
    <div className={cx("flex h-dvh flex-col", night ? "night bg-zinc-950 text-zinc-100" : "bg-zinc-200 dark:bg-zinc-950")}>
      {/* Kopfzeile */}
      <header className={cx("safe-top z-30 border-b", night ? "border-zinc-800 bg-zinc-900 text-zinc-100" : "border-zinc-200 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100")}>
        {redactMode ? (
          <>
            <div className="flex h-14 items-center gap-1 px-2">
              <IconButton label={t("Schwärzen abbrechen")} onClick={exitRedact}>
                <X className="size-5" />
              </IconButton>
              <p className="min-w-0 flex-1 truncate text-sm font-medium">{redactScroll ? t("Seiten verschieben") : t("Rechteck über sensible Daten ziehen")}</p>
              <IconButton label={t("Rückgängig")} disabled={!redactBoxes.length} onClick={() => setRedactBoxes((b) => b.slice(0, -1))}>
                <Undo2 className="size-5" />
              </IconButton>
              <Button variant="primary" onClick={commitRedact} disabled={!redactBoxes.length}>
                <Check className="size-4" />{" "}{t("Fertig")}
              </Button>
            </div>
            <div className="flex items-center gap-2 px-2 pb-2">
              <button
                onClick={() => setRedactScroll(false)}
                aria-pressed={!redactScroll}
                className={cx("flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ring-1", !redactScroll ? "bg-accent-600 text-white ring-accent-600" : "ring-zinc-300 dark:ring-zinc-700")}
              >
                <SquareDashedMousePointer className="size-4" />{" "}{t("Schwärzen")}
              </button>
              <button
                onClick={() => setRedactScroll(true)}
                aria-pressed={redactScroll}
                className={cx("flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ring-1", redactScroll ? "bg-accent-600 text-white ring-accent-600" : "ring-zinc-300 dark:ring-zinc-700")}
              >
                <Hand className="size-4" />{" "}{t("Scrollen")}
              </button>
              <p className="min-w-0 flex-1 text-end text-[11px] leading-tight text-zinc-500">{t("Wird als Kopie gespeichert, Text darunter ist danach weg")}</p>
            </div>
          </>
        ) : drawMode ? (
          <>
            <div className="flex h-14 items-center gap-1 px-2">
              <IconButton label={t("Zeichnen abbrechen")} onClick={() => (strokes.length ? setConfirmDiscardDraw(true) : exitDraw())}>
                <X className="size-5" />
              </IconButton>
              <p className="min-w-0 flex-1 truncate text-sm font-medium">
                {drawTool === "hand" ? t("Seiten verschieben") : drawTool === "marker" ? t("Text markieren") : t("Mit dem Finger zeichnen")}
              </p>
              <IconButton label={t("Rückgängig")} disabled={!strokes.length} onClick={() => setStrokes((s) => s.slice(0, -1))}>
                <Undo2 className="size-5" />
              </IconButton>
              <Button variant="primary" onClick={commitDraw}>
                <Check className="size-4" />{" "}{t("Fertig")}
              </Button>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto px-2 pb-2" role="toolbar" aria-label={t("Zeichenwerkzeuge")}>
              {(
                [
                  ["pen", t("Stift"), <Pencil key="p" className="size-4" />],
                  ["marker", t("Marker"), <Highlighter key="m" className="size-4" />],
                  ["hand", t("Scrollen"), <Hand key="h" className="size-4" />],
                ] as const
              ).map(([t, label, icon]) => (
                <button
                  key={t}
                  onClick={() => setDrawTool(t)}
                  aria-pressed={drawTool === t}
                  className={cx(
                    "flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ring-1",
                    drawTool === t ? "bg-accent-600 text-white ring-accent-600" : "ring-zinc-300 dark:ring-zinc-700"
                  )}
                >
                  {icon}
                  {label}
                </button>
              ))}
              {drawTool !== "hand" && (
                <>
                  <span className="mx-1 h-6 w-px shrink-0 bg-zinc-200 dark:bg-zinc-700" />
                  {(drawTool === "marker" ? MARKER_COLORS : PEN_COLORS).map((c) => {
                    const active = (drawTool === "marker" ? markerColor : penColor) === c;
                    return (
                      <button
                        key={c}
                        onClick={() => (drawTool === "marker" ? setMarkerColor(c) : setPenColor(c))}
                        aria-label={t("Farbe {name}", { name: t(COLOR_NAMES[c]) })}
                        aria-pressed={active}
                        className={cx("grid size-9 shrink-0 place-items-center rounded-full", active && "ring-2 ring-accent-600")}
                      >
                        <span className="block size-6 rounded-full ring-1 ring-black/10" style={{ background: c }} />
                      </button>
                    );
                  })}
                  <span className="mx-1 h-6 w-px shrink-0 bg-zinc-200 dark:bg-zinc-700" />
                  {(drawTool === "marker" ? MARKER_WIDTHS : PEN_WIDTHS).map((w, i) => {
                    const active = (drawTool === "marker" ? markerWidth : penWidth) === w;
                    return (
                      <button
                        key={w}
                        onClick={() => (drawTool === "marker" ? setMarkerWidth(w) : setPenWidth(w))}
                        aria-label={t("Strichstärke {name}", { name: t(["dünn", "mittel", "dick"][i]) })}
                        aria-pressed={active}
                        className={cx("grid size-9 shrink-0 place-items-center rounded-full", active ? "bg-zinc-200 dark:bg-zinc-700" : "hover:bg-zinc-100 dark:hover:bg-zinc-800")}
                      >
                        <span
                          className="block rounded-full bg-zinc-800 dark:bg-zinc-200"
                          style={{ width: 4 + i * 5, height: 4 + i * 5 }}
                        />
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          </>
        ) : fillMode ? (
          <>
            <div className="flex h-14 items-center gap-2 px-2">
              <IconButton label={t("Ausfüllen abbrechen")} onClick={exitFill}>
                <X className="size-5" />
              </IconButton>
              <p className="min-w-0 flex-1 truncate text-sm font-medium">{t("Auf die Seite tippen zum Einfügen")}</p>
              <Button variant="primary" onClick={commitFill}>
                <Check className="size-4" />{" "}{t("Fertig")}
              </Button>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto px-2 pb-2" role="toolbar" aria-label={t("Ausfüllen-Werkzeuge")}>
              {(
                [
                  ["text", t("Text")],
                  ["check", "✓"],
                  ["cross", "✗"],
                  ["date", t("Datum")],
                ] as const
              ).map(([ft, label]) => (
                <button
                  key={ft}
                  onClick={() => setFillTool(ft)}
                  aria-pressed={fillTool === ft}
                  aria-label={ft === "check" ? t("Häkchen") : ft === "cross" ? t("Kreuz") : label}
                  className={cx(
                    "h-9 shrink-0 rounded-full px-3.5 text-sm font-semibold ring-1",
                    fillTool === ft ? "bg-accent-600 text-white ring-accent-600" : "ring-zinc-300 dark:ring-zinc-700"
                  )}
                >
                  {label}
                </button>
              ))}
              <span className="mx-1 h-6 w-px shrink-0 bg-zinc-200 dark:bg-zinc-700" />
              <IconButton label={t("Schrift kleiner")} className="size-9" onClick={() => changeFillSize(-1)}>
                <span className="text-xs font-bold">A−</span>
              </IconButton>
              <span className="tabular w-8 shrink-0 text-center text-xs text-zinc-500">{fillSize} pt</span>
              <IconButton label={t("Schrift größer")} className="size-9" onClick={() => changeFillSize(1)}>
                <span className="text-base font-bold">A+</span>
              </IconButton>
            </div>
          </>
        ) : placement ? (
          <div className="flex h-14 items-center gap-2 px-2">
            <IconButton label={t("Abbrechen")} onClick={cancelPlacement}>
              <X className="size-5" />
            </IconButton>
            <p className="flex-1 text-sm font-medium">{t("Verschieben und Größe anpassen")}</p>
            <Button variant="primary" onClick={confirmPlacement} loading={embedding}>
              <Check className="size-4" />{" "}{t("Einfügen")}
            </Button>
          </div>
        ) : searchOpen ? (
          <form
            className="flex h-14 items-center gap-1 px-2"
            onSubmit={(e) => {
              e.preventDefault();
              runSearch();
            }}
          >
            <IconButton label={t("Suche schließen")} type="button" onClick={closeSearch}>
              <X className="size-5" />
            </IconButton>
            <input
              autoFocus
              type="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Im Dokument suchen")}
              aria-label={t("Im Dokument suchen")}
              className="h-10 min-w-0 flex-1 rounded-xl bg-zinc-100 px-3 text-[16px] outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-800"
            />
            {searching ? (
              <Loader2 className="mx-2 size-5 animate-spin text-zinc-500" />
            ) : hits.length > 0 ? (
              <>
                <span className="tabular px-1 text-xs whitespace-nowrap text-zinc-500">
                  {hitIndex + 1}/{hits.length}
                </span>
                <IconButton label={t("Vorheriger Treffer")} type="button" onClick={() => gotoHit(-1)}>
                  <ChevronUp className="size-5" />
                </IconButton>
                <IconButton label={t("Nächster Treffer")} type="button" onClick={() => gotoHit(1)}>
                  <ChevronDown className="size-5" />
                </IconButton>
              </>
            ) : null}
          </form>
        ) : (
          <div className="flex h-14 items-center gap-1 px-2">
            <Link
              href="/"
              onClick={async (e) => {
                if (!formDirty) return;
                e.preventDefault();
                await saveForm();
                router.push("/");
              }}
              aria-label={t("Zur Bibliothek")}
              className="inline-flex size-11 items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800">
              <ArrowLeft className="rtl:-scale-x-100 size-5" />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{doc.title}</p>
              {ocrBusy && (
                <p className="flex items-center gap-1 text-xs text-accent-600">
                  <Loader2 className="size-3 animate-spin" />{t("Texterkennung")}{" "}{Math.round((doc.ocrProgress ?? 0) * 100)} %
                </p>
              )}
            </div>
            <IconButton label={t("Seitenübersicht")} onClick={() => setSidebar((s) => !s)} active={sidebar}>
              <PanelLeft className="size-5" />
            </IconButton>
            <IconButton label={t("Im Dokument suchen")} onClick={() => setSearchOpen(true)}>
              <Search className="size-5" />
            </IconButton>
            <IconButton
              label={night ? t("Nachtmodus aus") : t("Nachtmodus an")}
              active={night}
              onClick={() => {
                setNight((n) => {
                  localStorageSet("scanpdf-night", n ? "0" : "1");
                  return !n;
                });
              }}
            >
              {night ? <Sun className="size-5" /> : <Moon className="size-5" />}
            </IconButton>
            <IconButton label={t("Weitere Aktionen")} onClick={() => setMenu(true)}>
              <MoreVertical className="size-5" />
            </IconButton>
          </div>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* Seitenleiste mit Vorschaubildern */}
        {sidebar && (
          <>
            <button aria-label={t("Seitenübersicht schließen")} className="absolute inset-0 z-20 bg-black/30 md:hidden" onClick={() => setSidebar(false)} />
            <aside className={cx("absolute inset-y-0 start-0 z-20 w-40 overflow-y-auto border-e p-3 md:static", night ? "border-zinc-800 bg-zinc-900" : "border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900")}>
              <ul className="flex flex-col items-center gap-3">
                {pages.map((p) => (
                  <li key={p.n}>
                    <button
                      onClick={() => {
                        scrollToPage(p.n);
                        if (window.innerWidth < 768) setSidebar(false);
                      }}
                      className="flex flex-col items-center gap-1"
                      aria-label={t("Zu Seite {n}", { n: p.n })}
                      aria-current={currentPage === p.n ? "page" : undefined}
                    >
                      <span className={cx("block ring-2", currentPage === p.n ? "ring-accent-500" : "ring-transparent", night && "invert-[.92] hue-rotate-180")}>
                        <Thumbnail pdf={pdf} pageNumber={p.n} width={110} />
                      </span>
                      <span className="tabular text-xs text-zinc-500">{p.n}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
          </>
        )}

        {/* Seiten */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          // PDF-Seiten, Text- und Zeichenebenen arbeiten mit festen Koordinaten – immer links-nach-rechts
          dir="ltr"
          className="relative min-w-0 flex-1 overflow-auto"
          style={{ touchAction: "pan-x pan-y" }}
        >
          <div ref={contentRef} className="inline-flex min-w-full flex-col items-center" style={{ padding: PAGE_GAP, gap: PAGE_GAP }}>
            {pages.map((p) => (
              <PageView
                key={p.n}
                pdf={pdf}
                pageNumber={p.n}
                width={p.w}
                height={p.h}
                zoom={zoom}
                query={activeQuery}
                isCurrentHit={hits[hitIndex] === p.n}
                registerRef={registerRef}
              >
                {redactMode && (
                  <RedactLayer
                    pageNumber={p.n}
                    pageW={p.w * zoom}
                    pageH={p.h * zoom}
                    boxes={redactBoxes.filter((b) => b.pageNumber === p.n)}
                    scrollMode={redactScroll}
                    onAdd={(b) => setRedactBoxes((all) => [...all, b])}
                    onRemove={(id) => setRedactBoxes((all) => all.filter((b) => b.id !== id))}
                  />
                )}
                {drawMode && (
                  <DrawLayer
                    pageNumber={p.n}
                    pageW={p.w * zoom}
                    pageH={p.h * zoom}
                    zoom={zoom}
                    strokes={strokes.filter((st) => st.pageNumber === p.n)}
                    tool={drawTool}
                    color={drawTool === "marker" ? markerColor : penColor}
                    width={drawTool === "marker" ? markerWidth : penWidth}
                    onStroke={(st) => setStrokes((all) => [...all, st])}
                  />
                )}
                {fillMode && (
                  <FillLayer
                    pageNumber={p.n}
                    pageW={p.w * zoom}
                    pageH={p.h * zoom}
                    zoom={zoom}
                    items={fillItems.filter((i) => i.pageNumber === p.n)}
                    selectedId={fillSel}
                    onAdd={addFillItem}
                    onSelect={setFillSel}
                    onChange={(it) => setFillItems((s) => s.map((x) => (x.id === it.id ? it : x)))}
                    onRemove={(id) => {
                      setFillItems((s) => s.filter((x) => x.id !== id));
                      setFillSel(null);
                    }}
                  />
                )}
                {placement && stamp && placement.pageNumber === p.n && (
                  <PlacementOverlay
                    url={stamp.url}
                    placement={placement}
                    pageW={p.w * zoom}
                    pageH={p.h * zoom}
                    onChange={setPlacement}
                  />
                )}
              </PageView>
            ))}
          </div>
        </div>
      </div>

      {/* Fußzeile mit Zoom */}
      <footer className={cx("safe-bottom z-30 border-t", night ? "border-zinc-800 bg-zinc-900 text-zinc-100" : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900")}>
        {hasForm && !placement && !fillMode && !drawMode && !redactMode && (
          <div className="flex items-center gap-2 border-b border-zinc-200/70 px-3 py-2 dark:border-zinc-800">
            <p className="min-w-0 flex-1 text-xs text-zinc-600 dark:text-zinc-400">
              <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{t("Formular")}</strong>{" "}{t("– blaue Felder antippen und ausfüllen")}
            </p>
            <Button variant={formDirty ? "primary" : "secondary"} className="h-9" disabled={!formDirty} onClick={saveForm}>{t("Speichern")}
            </Button>
          </div>
        )}
        {doc.suggestedTitle && doc.suggestedTitle !== doc.title && !hasForm && !placement && !fillMode && !drawMode && !redactMode && (
          <div className="flex items-center gap-2 border-b border-zinc-200/70 px-3 py-2 dark:border-zinc-800">
            <Sparkles className="size-4 shrink-0 text-accent-600" />
            <p className="min-w-0 flex-1 text-xs text-zinc-600 dark:text-zinc-400">{t("Namensvorschlag:")}{" "}<strong className="font-semibold break-all text-zinc-900 dark:text-zinc-100">{doc.suggestedTitle}</strong>
            </p>
            <Button
              variant="primary"
              className="h-9"
              onClick={async () => {
                await db.documents.update(doc.id!, { title: doc.suggestedTitle!, suggestedTitle: undefined, updatedAt: Date.now() });
                toast(t("Umbenannt"));
              }}
            >{t("Übernehmen")}
            </Button>
            <IconButton label={t("Vorschlag verwerfen")} className="size-9" onClick={() => db.documents.update(doc.id!, { suggestedTitle: undefined })}>
              <X className="size-4" />
            </IconButton>
          </div>
        )}
        {!placement && !fillMode && !drawMode && !redactMode && (
          <div className="grid grid-cols-6 border-b border-zinc-200/70 px-1 pt-1 dark:border-zinc-800">
            {[

              { label: t("Bearbeiten"), icon: <FileStack className="size-5" />, onClick: guardEdit(() => setEditor(true)) },
              { label: t("Ausfüllen"), icon: <Type className="size-5" />, onClick: guardEdit(() => setFillMode(true)) },
              { label: t("Zeichnen"), icon: <Highlighter className="size-5" />, onClick: guardEdit(() => setDrawMode(true)) },
              { label: t("Unterschrift"), icon: <PenLine className="size-5" />, onClick: guardEdit(() => setSigSheet(true)) },
              { label: t("Teilen"), icon: <Share2 className="size-5" />, onClick: share },
              { label: t("Mehr"), icon: <MoreVertical className="size-5" />, onClick: () => setMenu(true) },
            ].map((a) => (
              <button
                key={a.label}
                onClick={a.onClick}
                className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {a.icon}
                {a.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex h-12 items-center gap-1 px-2">
          <span className="tabular w-16 shrink-0 text-center text-xs text-zinc-500">
            {currentPage} / {pdf.numPages}
          </span>
          <IconButton label={t("Herauszoomen")} onClick={() => applyZoom(zoom / 1.2)}>
            <Minus className="size-5" />
          </IconButton>
          <input
            type="range"
            min={Math.log(MIN_ZOOM)}
            max={Math.log(MAX_ZOOM)}
            step={0.01}
            value={Math.log(zoom)}
            onChange={(e) => applyZoom(Math.exp(Number(e.target.value)))}
            aria-label={t("Zoom")}
            className="min-w-0 flex-1 accent-accent-600"
          />
          <IconButton label={t("Vergrößern")} onClick={() => applyZoom(zoom * 1.2)}>
            <Plus className="size-5" />
          </IconButton>
          <button onClick={fitWidth} className="tabular h-9 w-14 shrink-0 rounded-lg text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label={t("An Breite anpassen")}>
            {Math.round(zoom * 100)} %
          </button>
        </div>
      </footer>

      <Sheet open={menu} onClose={() => setMenu(false)} title={doc.title}>
        <p className="px-3 pt-1 pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{t("Bearbeiten")}</p>
        <MenuItem icon={<CameraIcon className="size-5" />} onClick={addPages}>{t("Seiten hinzufügen (scannen)")}
        </MenuItem>
        <MenuItem icon={<FileStack className="size-5" />} onClick={guardEdit(() => setEditor(true))}>{t("Seiten verwalten (drehen, löschen, sortieren)")}
        </MenuItem>
        <MenuItem icon={<Type className="size-5" />} onClick={guardEdit(() => setFillMode(true))}>{t("Ausfüllen (Text, ✓, ✗, Datum)")}
        </MenuItem>
        <MenuItem icon={<Highlighter className="size-5" />} onClick={guardEdit(() => setDrawMode(true))}>{t("Zeichnen und markieren (Stift, Textmarker)")}
        </MenuItem>
        <MenuItem icon={<PenLine className="size-5" />} onClick={guardEdit(() => setSigSheet(true))}>{t("Unterschreiben oder stempeln")}
        </MenuItem>
        <MenuItem icon={<SquareDashedMousePointer className="size-5" />} onClick={guardEdit(() => setRedactMode(true))}>{t("Schwärzen (IBAN, Ausweisnummer …)")}
        </MenuItem>
        <MenuItem icon={<Droplets className="size-5" />} onClick={() => { setMenu(false); setWatermarkSheet(true); }}>{t("Wasserzeichen")}
        </MenuItem>
        <MenuItem icon={<Minimize2 className="size-5" />} onClick={guardEdit(() => setCompressSheet(true))}>{t("Komprimieren")}
        </MenuItem>
        <p className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{t("Text")}</p>
        <MenuItem icon={<FileText className="size-5" />} onClick={() => { setMenu(false); setTextSheet(true); }}>{t("Erkannter Text")}
        </MenuItem>
        <MenuItem icon={<FileType2 className="size-5" />} onClick={toWord}>{t("Als Word-Datei exportieren")}
        </MenuItem>
        <p className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{t("Weitergeben")}</p>
        <MenuItem icon={<Share2 className="size-5" />} onClick={share}>{t("PDF teilen")}
        </MenuItem>
        <MenuItem icon={<Lock className="size-5" />} onClick={() => { setMenu(false); setPasswordSheet(true); }}>{t("Mit Passwort schützen")}
        </MenuItem>
        <MenuItem icon={<Images className="size-5" />} onClick={saveImages}>{t("Als Bilder speichern (Galerie)")}
        </MenuItem>
        <MenuItem icon={<Printer className="size-5" />} onClick={print}>{t("Drucken")}
        </MenuItem>
        <MenuItem icon={<Download className="size-5" />} onClick={download}>{t("PDF herunterladen")}
        </MenuItem>
      </Sheet>

      <Sheet open={confirmDiscardDraw} onClose={() => setConfirmDiscardDraw(false)} title={t("Zeichnungen verwerfen?")}>
        <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          {strokes.length === 1 ? t("1 Strich wurde noch nicht gespeichert.") : t("{n} Striche wurden noch nicht gespeichert.", { n: strokes.length })}
        </p>
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => setConfirmDiscardDraw(false)}>{t("Weiter zeichnen")}
          </Button>
          <Button variant="danger" className="flex-1" onClick={exitDraw}>{t("Verwerfen")}
          </Button>
        </div>
      </Sheet>
      {docId && <ShareSheet open={shareSheet} onClose={() => setShareSheet(false)} docId={docId} title={doc.title} version={doc.updatedAt} />}
      {docId && (
        <WatermarkSheet
          open={watermarkSheet}
          onClose={() => setWatermarkSheet(false)}
          docId={docId}
          title={doc.title}
          tags={doc.tags}
          onSaved={(id) => {
            setWatermarkSheet(false);
            window.location.href = `/reader/?id=${id}`;
          }}
        />
      )}
      <TextSheet open={textSheet} onClose={() => setTextSheet(false)} pdf={pdf} title={doc.title} ocrBusy={ocrBusy} docId={docId ?? undefined} />
      {docId && <CompressSheet open={compressSheet} onClose={() => setCompressSheet(false)} docId={docId} title={doc.title} />}
      {docId && <PasswordSheet open={passwordSheet} onClose={() => setPasswordSheet(false)} docId={docId} title={doc.title} />}
      {working && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40" role="status" aria-live="polite">
          <div className="flex items-center gap-3 rounded-2xl bg-white px-5 py-4 text-sm font-medium shadow-xl dark:bg-zinc-900">
            <Loader2 className="size-5 animate-spin text-accent-600" /> {working}
          </div>
        </div>
      )}

      <SignatureSheet open={sigSheet} onClose={() => setSigSheet(false)} onPick={pickStamp} />

      {editor && docId && <PageEditor pdf={pdf} docId={docId} onClose={() => setEditor(false)} />}
    </div>
  );
}

function localStorageGet(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function localStorageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Speicher nicht verfügbar – Einstellung gilt nur für diese Sitzung
  }
}
