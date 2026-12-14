// Stick Havoc: installable app (service worker), and a phone that stays put: no pinch-zoom, no double-tap
// zoom, no pull-to-refresh, no long-press menus on the game.
'use strict';
(() => {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' ||
        location.hostname === '127.0.0.1') && !(window.__TAURI__ || window.__TAURI_INTERNALS__) &&
        !/desktop=1/.test(location.search))
        navigator.serviceWorker.register('/sw.js').catch(() => { /* not available: fine */ });
    const stop = e => e.preventDefault();
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend'])      // (iOS Safari's pinch)
        document.addEventListener(ev, stop, {passive: false});
    document.addEventListener('touchmove', e => {
        if (e.touches.length > 1 || !e.target.closest('.drawer, #solo, #controls, #moves, #feedback, #menu, #launcher, textarea'))
            e.preventDefault();
    }, {passive: false});
    let lastTap = 0;
    document.addEventListener('touchend', e => {                           // (double-tap zoom)
        const now = Date.now();
        if (now - lastTap < 320 && !e.target.closest('input, textarea, select'))
            e.preventDefault();
        lastTap = now;
    }, {passive: false});
    document.addEventListener('contextmenu', e => {
        if (!e.target.closest('input, textarea, a'))
            e.preventDefault();
    });
})();
