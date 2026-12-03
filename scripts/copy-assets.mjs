// Kopiert die großen Browser-Assets (OpenCV, Tesseract, pdf.js-Worker) nach public/vendor,
// damit sie von der eigenen Domain geladen und offline zwischengespeichert werden können.
import { cpSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");
const out = join(root, "public", "vendor");

const copies = [
  ["@techstark/opencv-js/dist/opencv.js", "opencv/opencv.js"],
  ["tesseract.js/dist/worker.min.js", "tesseract/worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract/core/tesseract-core-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract/core/tesseract-core-simd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz", "tesseract/lang/deu.traineddata.gz"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "tesseract/lang/eng.traineddata.gz"],
  ["@tesseract.js-data/ara/4.0.0_best_int/ara.traineddata.gz", "tesseract/lang/ara.traineddata.gz"],
  // Schrift mit arabischen Zeichen für die unsichtbare Textebene arabischer Scans
  ["@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff", "fonts/noto-sans-arabic.woff"],
  ["pdfjs-dist/build/pdf.worker.min.mjs", "pdfjs/pdf.worker.min.mjs"],
];

for (const [from, to] of copies) {
  const src = join(nm, from);
  const dest = join(out, to);
  if (!existsSync(src)) {
    console.error(`[copy-assets] Fehlt: ${from}`);
    process.exit(1);
  }
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest);
}
console.log(`[copy-assets] ${copies.length} Dateien nach public/vendor kopiert.`);
