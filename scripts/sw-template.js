const VERSION = "__VERSION__";
const CACHE = "scanpdf-" + VERSION;
const PRECACHE = __PRECACHE__;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const batchSize = 8;
      for (let i = 0; i < PRECACHE.length; i += batchSize) {
        const batch = PRECACHE.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (url) => {
            const res = await fetch(url, { cache: "reload" });
            if (res.ok) await cache.put(url, res);
          })
        );
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("scanpdf-") && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

function normalizePath(pathname) {
  if (pathname === "" || pathname === "/") return "/";
  if (!pathname.endsWith("/") && !pathname.split("/").pop().includes(".")) return pathname + "/";
  return pathname;
}

// „Teilen“ → ScanPDF: Dateien kurz zwischenspeichern, dann die Bibliothek öffnen
async function handleShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll("files").filter((f) => f && typeof f !== "string");
    const cache = await caches.open("share-inbox");
    let i = 0;
    for (const f of files) {
      await cache.put(
        "/__shared/" + Date.now() + "-" + i++,
        new Response(f, { headers: { "content-type": f.type || "application/pdf", "x-file-name": encodeURIComponent(f.name || "Dokument.pdf") } })
      );
    }
    return Response.redirect(files.length ? "/?share=1" : "/?share=error", 303);
  } catch {
    return Response.redirect("/?share=error", 303);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method === "POST" && new URL(req.url).pathname.replace(/\/$/, "") === "/share-target") {
    event.respondWith(handleShare(req));
    return;
  }
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(normalizePath(url.pathname));
        if (cached) return cached;
        try {
          return await fetch(req);
        } catch {
          return (await cache.match("/")) || Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res.ok && res.type === "basic") cache.put(req, res.clone());
        return res;
      } catch {
        return Response.error();
      }
    })()
  );
});
