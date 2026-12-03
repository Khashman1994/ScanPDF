"use client";

import { t, intlLocale } from "@/lib/i18n";

import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { db, type SignatureRecord } from "@/lib/db";
import { Button, IconButton, Sheet, cx, useObjectUrl } from "../ui";
import SignaturePad from "./SignaturePad";

export interface StampImage {
  blob: Blob;
  width: number;
  height: number;
}

const STAMPS = [
  { label: t("GENEHMIGT"), color: "#15803d" },
  { label: t("ERHALTEN"), color: "#1d4ed8" },
  { label: t("BEZAHLT"), color: "#15803d" },
  { label: t("GEPRÜFT"), color: "#7c3aed" },
  { label: t("ENTWURF"), color: "#b91c1c" },
  { label: t("VERTRAULICH"), color: "#b91c1c" },
];

async function makeStamp(label: string, color: string): Promise<StampImage> {
  const date = new Date().toLocaleDateString(intlLocale());
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = "800 72px system-ui, sans-serif";
  const textW = ctx.measureText(label).width;
  const w = Math.ceil(Math.max(textW, 260) + 80);
  const h = 190;
  c.width = w;
  c.height = h;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 22);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "800 72px system-ui, sans-serif";
  ctx.fillText(label, w / 2, 78);
  ctx.font = "600 36px system-ui, sans-serif";
  ctx.fillText(date, w / 2, 145);
  const blob = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error("Stempel"))), "image/png"));
  return { blob, width: w, height: h };
}

export default function SignatureSheet({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (img: StampImage) => void;
}) {
  const signatures = useLiveQuery(() => db.signatures.orderBy("createdAt").reverse().toArray(), []);
  const [drawing, setDrawing] = useState(false);
  const [tab, setTab] = useState<"signature" | "stamp">("signature");

  const close = () => {
    setDrawing(false);
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title={drawing ? t("Neue Unterschrift") : t("Unterschrift oder Stempel")} wide>
      {drawing ? (
        <SignaturePad
          onSaved={async (id) => {
            setDrawing(false);
            const rec = await db.signatures.get(id);
            if (rec) onPick({ blob: rec.image, width: rec.width, height: rec.height });
          }}
        />
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="tablist">
            {(["signature", "stamp"] as const).map((tb) => (
              <button
                key={tb}
                role="tab"
                aria-selected={tab === tb}
                onClick={() => setTab(tb)}
                className={cx(
                  "h-9 rounded-lg text-sm font-medium",
                  tab === tb ? "bg-white shadow-sm dark:bg-zinc-700" : "text-zinc-600 dark:text-zinc-400"
                )}
              >
                {tb === "signature" ? t("Unterschriften") : t("Stempel")}
              </button>
            ))}
          </div>

          {tab === "signature" ? (
            <div className="flex flex-col gap-2">
              {signatures?.map((s) => (
                <SavedSignature
                  key={s.id}
                  sig={s}
                  onPick={() => onPick({ blob: s.image, width: s.width, height: s.height })}
                  onDelete={() => db.signatures.delete(s.id!)}
                />
              ))}
              {signatures?.length === 0 && (
                <p className="py-4 text-center text-sm text-zinc-500">{t("Noch keine Unterschrift gespeichert.")}</p>
              )}
              <Button variant="primary" onClick={() => setDrawing(true)}>
                <Plus className="size-4" />{" "}{t("Neue Unterschrift zeichnen")}
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {STAMPS.map((s) => (
                <button
                  key={s.label}
                  onClick={async () => onPick(await makeStamp(s.label, s.color))}
                  className="flex h-16 items-center justify-center rounded-xl border-[3px] text-sm font-extrabold tracking-wide"
                  style={{ borderColor: s.color, color: s.color }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

function SavedSignature({ sig, onPick, onDelete }: { sig: SignatureRecord; onPick: () => void; onDelete: () => void }) {
  const url = useObjectUrl(sig.image);
  return (
    <div className="flex items-center gap-2 rounded-xl bg-white p-2 ring-1 ring-zinc-200 dark:bg-zinc-100 dark:ring-zinc-700">
      <button onClick={onPick} className="flex h-20 flex-1 items-center justify-center" aria-label={t("Diese Unterschrift verwenden")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt={t("Gespeicherte Unterschrift")} className="max-h-full max-w-full object-contain" />}
      </button>
      <IconButton label={t("Unterschrift löschen")} onClick={onDelete} className="text-red-600">
        <Trash2 className="size-5" />
      </IconButton>
    </div>
  );
}
