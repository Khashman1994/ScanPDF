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
import type { PDFDocumentProxy } from "pdfjs-dist";
import { RotateCcw, RotateCw, Trash2, Undo2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { getPdfBlob } from "@/lib/db";
import { replacePdf } from "@/lib/documents";
import { applyPageEdits } from "@/lib/pdf";
import { Button, IconButton, toast } from "../ui";
import Thumbnail from "./Thumbnail";

interface Item {
  key: string;
  source: number;
  rotate: number;
}

export default function PageEditor({
  pdf,
  docId,
  onClose,
}: {
  pdf: PDFDocumentProxy;
  docId: number;
  onClose: () => void;
}) {
  const initial = useMemo<Item[]>(
    () => Array.from({ length: pdf.numPages }, (_, i) => ({ key: `s${i}`, source: i, rotate: 0 })),
    [pdf]
  );
  const [items, setItems] = useState<Item[]>(initial);
  const [saving, setSaving] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const changed =
    items.length !== initial.length || items.some((it, i) => it.source !== i || it.rotate % 360 !== 0);

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setItems((s) => arrayMove(s, s.findIndex((i) => i.key === active.id), s.findIndex((i) => i.key === over.id)));
  };

  const rotate = (key: string, delta: number) =>
    setItems((s) => s.map((it) => (it.key === key ? { ...it, rotate: it.rotate + delta } : it)));

  const remove = (key: string) => {
    if (items.length <= 1) {
      toast(t("Ein Dokument braucht mindestens eine Seite."));
      return;
    }
    setItems((s) => s.filter((it) => it.key !== key));
  };

  const save = async () => {
    setSaving(true);
    try {
      const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
      const bytes = await applyPageEdits(
        original,
        items.map((it) => ({ source: it.source, rotate: ((it.rotate % 360) + 360) % 360 }))
      );
      await replacePdf(docId, bytes);
      toast(t("Seiten gespeichert"));
      onClose();
    } catch (e) {
      console.error(e);
      toast(t("Speichern fehlgeschlagen."));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-zinc-50 dark:bg-zinc-950">
      <div className="safe-top border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex h-14 items-center gap-2 px-2">
          <IconButton label={t("Ohne Speichern schließen")} onClick={onClose}>
            <X className="size-5" />
          </IconButton>
          <p className="flex-1 text-base font-semibold">{t("Seiten bearbeiten")}</p>
          <IconButton label={t("Alle Änderungen zurücksetzen")} onClick={() => setItems(initial)} disabled={!changed}>
            <Undo2 className="size-5" />
          </IconButton>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        <p className="mb-3 text-xs text-zinc-500">{t("Gedrückt halten und ziehen, um Seiten neu anzuordnen.")}</p>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={items.map((i) => i.key)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {items.map((it, index) => (
                <EditTile
                  key={it.key}
                  item={it}
                  index={index}
                  pdf={pdf}
                  onRotate={(d) => rotate(it.key, d)}
                  onDelete={() => remove(it.key)}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
      <div className="safe-bottom border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
        <Button variant="primary" className="h-12 w-full" disabled={!changed} loading={saving} onClick={save}>{t("Änderungen speichern")}
        </Button>
      </div>
    </div>
  );
}

function EditTile({
  item,
  index,
  pdf,
  onRotate,
  onDelete,
}: {
  item: Item;
  index: number;
  pdf: PDFDocumentProxy;
  onRotate: (delta: number) => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.key });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : undefined }}
      className="flex flex-col items-center gap-1.5"
    >
      <div
        {...attributes}
        {...listeners}
        className={`flex aspect-square w-full touch-manipulation items-center justify-center rounded-xl bg-zinc-200/60 p-2 dark:bg-zinc-900 ${isDragging ? "shadow-2xl ring-2 ring-accent-500" : ""}`}
        aria-label={t("Seite {n} verschieben", { n: index + 1 })}
      >
        <div className="shadow ring-1 ring-black/10">
          <Thumbnail pdf={pdf} pageNumber={item.source + 1} width={110} extraRotation={item.rotate} />
        </div>
      </div>
      <div className="flex items-center gap-1">
        <IconButton label={t("Seite {n} nach links drehen", { n: index + 1 })} onClick={() => onRotate(-90)} className="size-9">
          <RotateCcw className="size-4" />
        </IconButton>
        <span className="tabular w-6 text-center text-xs font-semibold text-zinc-500">{index + 1}</span>
        <IconButton label={t("Seite {n} nach rechts drehen", { n: index + 1 })} onClick={() => onRotate(90)} className="size-9">
          <RotateCw className="size-4" />
        </IconButton>
        <IconButton label={t("Seite {n} löschen", { n: index + 1 })} onClick={onDelete} className="size-9 text-red-600 dark:text-red-400">
          <Trash2 className="size-4" />
        </IconButton>
      </div>
    </div>
  );
}
