# ScanPDF – Scanner & PDF-Reader (PWA)

Private Alternative zu Adobe Scan / Acrobat Reader. Alles läuft lokal im Browser:
Kantenerkennung (OpenCV), Texterkennung (Tesseract, Deutsch + Englisch), PDF-Erstellung und -Bearbeitung (pdf-lib, pdf.js).
Dokumente werden in IndexedDB auf dem Gerät gespeichert. Nach dem ersten Laden funktioniert die App komplett offline.

## Starten
    npm install      # kopiert OpenCV/Tesseract/pdf.js nach public/vendor und erzeugt die Icons
    npm run build    # statischer Export nach out/ + Service Worker (out/sw.js)
    npx serve out    # lokal testen

Für die Kamera braucht die App HTTPS (oder localhost).

## Veröffentlichen (z. B. Vercel)
Framework: „Other“, Build Command `npm run build`, Output Directory `out`.

## Auf Android installieren
Seite in Chrome öffnen → Menü ⋮ → „App installieren“ / „Zum Startbildschirm hinzufügen“.
