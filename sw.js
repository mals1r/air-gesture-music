
const CACHE = "air-music-v2";

const FILES = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./manifest.webmanifest"
];

// Установка новой версии
self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE)
            .then(cache => cache.addAll(FILES))
            .then(() => self.skipWaiting())
    );
});

// Удаление старых кэшей
self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(names => Promise.all(
                names
                    .filter(name => name !== CACHE)
                    .map(name => caches.delete(name))
            ))
            .then(() => self.clients.claim())
    );
});

// Загрузка актуальных файлов
self.addEventListener("fetch", event => {
    const request = event.request;
    const url = new URL(request.url);

    if (
        url.origin !== self.location.origin ||
        request.method !== "GET"
    ) {
        return;
    }

    event.respondWith(
        fetch(request)
            .then(response => {
                if (response && response.ok) {
                    const copy = response.clone();

                    caches.open(CACHE)
                        .then(cache => cache.put(request, copy));

                    return response;
                }

                throw new Error("Ошибка загрузки");
            })
            .catch(() => {
                return caches.match(request)
                    .then(cached => {
                        if (cached) return cached;

                        return new Response(
                            "Файл недоступен",
                            {
                                status: 503,
                                headers: {
                                    "Content-Type": "text/plain"
                                }
                            }
                        );
                    });
            })
    );
});
