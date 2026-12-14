// Stick Havoc service worker: the game's files load instantly from the cache (and work on a flaky connection),
// refreshed in the background. Live play still needs the server; /api, /info and sockets are never cached.
'use strict';
const VERSION = 'sh-v2';
const SHELL = ['/', 'index.html', 'style.css', 'manifest.json', 'shared/codec.js', 'shared/delta.js', 'weapons.js', 'physics.js',
    'keys.js', 'bot.js', 'audio.js', 'hud.js', 'touch.js', 'spar.js', 'lobby.js', 'net.js', 'launcher.js', 'modes.js',
    'engine.js', 'pwa.js', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
    e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
    e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
        .then(() => self.clients.claim()));
});

// stale-while-revalidate for the game's own files; /join/CODE gets the cached page
self.addEventListener('fetch', e => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET' || url.origin !== location.origin || /^\/(api|info|healthz|ws)/.test(url.pathname))
        return;
    const key = url.pathname.startsWith('/join/') ? 'index.html' : e.request;
    e.respondWith(caches.open(VERSION).then(async cache => {
        const hit = await cache.match(key);
        const fresh = fetch(e.request).then(res => {
            if (res.ok && !url.pathname.startsWith('/join/'))
                cache.put(e.request, res.clone());
            return res;
        }).catch(() => hit);
        return hit || fresh;
    }));
});
