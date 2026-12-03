"use client";

import { t } from "@/lib/i18n";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, Camera, Crop, FileCheck2, RefreshCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, IconButton, MenuItem, Sheet } from "../ui";
import type { ScanPage } from "./types";

interface Props {
  pages: ScanPage[];
  /** Wenn gesetzt, werden die Seiten an dieses Dokument angehängt */
  appendTitle?: string;
  title: string;
  saving: boolean;
  onTitle: (t: string) => void;
  onReorder: (pages: ScanPage[]) => void;
  onDelete: (index: number) => void;
  onRetake: (index: number) => void;
  onEdit: (index: number) => void;
  onAddMore: () => void;
  onSave: () => void;
}

export default function ReviewStep(props: Props) {
  const { pages, appendTitle, title, saving, onTitle, onReorder, onDelete, onRetake, onEdit, onAddMore, onSave } = props;
  const [menu, setMenu] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = pages.findIndex((p) => p.id === active.id);
    const to = pages.findIndex((p) => p.id === over.id);
    onReorder(arrayMove(pages, from, to));
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-zinc-50 dark:bg-zinc-950">
      <div className="safe-top flex items-center gap-2 border-b border-zinc-200 px-2 dark:border-zinc-800">
        <div className="flex h-14 w-full items-center gap-2">
          <IconButton label={t("Zurück zur Kamera")} onClick={onAddMore}>
            <ArrowLeft className="rtl:-scale-x-100 size-5" />
          </IconButton>
          <p className="flex-1 text-base font-semibold">
            {pages.length} {pages.length === 1 ? t("Seite") : t("Seiten")}
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {appendTitle ? (
          <p className="mb-4 rounded-xl bg-accent-50 px-3 py-2.5 text-sm text-accent-700 dark:bg-accent-600/15 dark:text-accent-100">{t("Die Seiten werden am Ende von „{title}“ angefügt.", { title: appendTitle })}
          </p>
        ) : (
          <>
            <label htmlFor="scan-title" className="text-sm font-medium">{t("Name des Dokuments")}
            </label>
            <input
              id="scan-title"
              value={title}
              onChange={(e) => onTitle(e.target.value)}
              className="mt-1 mb-4 h-11 w-full rounded-xl bg-white px-3 text-[16px] ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-900 dark:ring-zinc-800"
            />
          </>
        )}
        <p className="mb-2 text-xs text-zinc-500">{t("Gedrückt halten und ziehen, um die Reihenfolge zu ändern. Tippen für Optionen.")}</p>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {pages.map((p, i) => (
                <SortableThumb key={p.id} page={p} index={i} onTap={() => setMenu(i)} />
              ))}
              <button
                onClick={onAddMore}
                className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-300 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-900"
              >
                <Camera className="size-6" />{" "}{t("Seite hinzufügen")}
              </button>
            </div>
          </SortableContext>
        </DndContext>
      </div>

      <div className="safe-bottom border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
        <Button variant="primary" className="h-12 w-full" loading={saving} disabled={!pages.length || (!appendTitle && !title.trim())} onClick={onSave}>
          <FileCheck2 className="size-5" /> {appendTitle ? t("Seiten hinzufügen") : t("Als PDF speichern")}
        </Button>
      </div>

      <Sheet open={menu !== null} onClose={() => setMenu(null)} title={t("Seite {n}", { n: menu !== null ? menu + 1 : "" })}>
        <MenuItem
          icon={<Crop className="size-5" />}
          onClick={() => {
            const i = menu!;
            setMenu(null);
            onEdit(i);
          }}
        >{t("Zuschnitt und Filter bearbeiten")}
        </MenuItem>
        <MenuItem
          icon={<RefreshCcw className="size-5" />}
          onClick={() => {
            const i = menu!;
            setMenu(null);
            onRetake(i);
          }}
        >{t("Neu aufnehmen")}
        </MenuItem>
        <MenuItem
          danger
          icon={<Trash2 className="size-5" />}
          onClick={() => {
            const i = menu!;
            setMenu(null);
            onDelete(i);
          }}
        >{t("Seite löschen")}
        </MenuItem>
      </Sheet>
    </div>
  );
}

function SortableThumb({ page, index, onTap }: { page: ScanPage; index: number; onTap: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: page.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : undefined }}
      className="relative touch-manipulation"
      {...attributes}
      {...listeners}
    >
      <button
        onClick={onTap}
        className={`block aspect-[3/4] w-full overflow-hidden rounded-xl bg-white ring-1 ring-zinc-200 dark:ring-zinc-800 ${isDragging ? "scale-105 shadow-2xl" : ""}`}
        aria-label={t("Seite {n}, Optionen öffnen", { n: index + 1 })}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={page.previewUrl} alt="" className="size-full object-contain" draggable={false} />
      </button>
      <span className="tabular pointer-events-none absolute bottom-2 start-2 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white">
        {index + 1}
      </span>
    </div>
  );
}
