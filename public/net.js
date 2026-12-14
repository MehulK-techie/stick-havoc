// Stick Havoc: the connection. Finds the room (/join/HVX-492, ?room=, or the LAN room), connects with a player
// token kept in this browser (mk_player_token) so a dropped connection or a locked phone comes back as the same
// stickman, decodes the server's binary keyframes and deltas into whole snapshots, measures ping and jitter,
// and reconnects by itself with backoff.
'use strict';
const Net = (() => {
    const TOKEN_KEY = 'mk_player_token';
    let ws = null, handlers = null, room = null, server = '', last = null, closedOnPurpose = false;
    let tries = 0, downSince = 0, timer = null;
    const stats = {rtt: 0, jitter: 0, arrivalJitter: 0, connected: false, quality: 'good', kbps: 0};
    let lastArrival = 0, bytes = 0, bytesAt = performance.now();

    function token() {
        let t = null;
        try {
            t = localStorage.getItem(TOKEN_KEY);
        } catch { /* private window */ }
        if (!t || !/^[A-Za-z0-9_-]{16,64}$/.test(t)) {
            const b = new Uint8Array(18);
            crypto.getRandomValues(b);
            t = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            try {
                localStorage.setItem(TOKEN_KEY, t);
            } catch { /* private window: this tab only */ }
        }
        return t;
    }

    // the room this page is for: /join/HVX-492, ?room=HVX492, or none (the LAN room)
    function roomFromUrl() {
        const m = location.pathname.match(/\/join\/([A-Za-z]{3}-?\d{3})/);
        const raw = m ? m[1] : new URLSearchParams(location.search).get('room');
        if (!raw)
            return null;
        const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
        return /^[A-Z]{3}\d{3}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3)}` : null;
    }

    // ws:// or wss:// to the same host the page came from (or another server, for the desktop app)
    function wsUrl() {
        const base = server ? new URL(server) : location;
        const proto = base.protocol === 'https:' ? 'wss' : 'ws';
        const q = new URLSearchParams({bin: '1', token: token()});
        if (room)
            q.set('room', room);
        return `${proto}://${base.host}/ws?${q}`;
    }

    function open() {
        clearTimeout(timer);
        closedOnPurpose = false;
        const sock = ws = new WebSocket(wsUrl());
        sock.binaryType = 'arraybuffer';
        sock.onopen = () => {
            tries = 0;
            downSince = 0;
            stats.connected = true;
            handlers.status && handlers.status('open');
        };
        sock.onmessage = e => {
            if (sock !== ws)
                return;
            if (typeof e.data !== 'string') {
                bytes += e.data.byteLength;
                let m;
                try {
                    m = Codec.decode(new Uint8Array(e.data));
                } catch {
                    return;
                }
                if (m.k)
                    last = m.s;
                else if (last)
                    last = Delta.patch(last, m.d);
                else
                    return;                       // (a delta before any keyframe: wait for one)
                arrival();
                handlers.snapshot(last);
                return;
            }
            bytes += e.data.length;
            let m;
            try {
                m = JSON.parse(e.data);
            } catch {
                return;
            }
            if (m.type === 'pong') {
                const rtt = performance.now() - m.c;
                stats.jitter += (Math.abs(rtt - stats.rtt) - stats.jitter) * 0.2;
                stats.rtt = stats.rtt ? stats.rtt + (rtt - stats.rtt) * 0.3 : rtt;
                grade();
                return;
            }
            if (m.type === 's') {                     // (a JSON snapshot: a server without binary)
                arrival();
                handlers.snapshot(m);
                return;
            }
            if (m.type === 'welcome' && m.token) {
                try {
                    localStorage.setItem(TOKEN_KEY, m.token);
                } catch { /* private window */ }
                if (m.room)
                    room = m.room;
            }
            handlers.message(m);
        };
        sock.onclose = e => {
            if (sock !== ws)
                return;
            stats.connected = false;
            last = null;
            if (closedOnPurpose)
                return;
            if (e.code === 4004 || e.code === 4002) {  // no such room / full: don't hammer it
                handlers.status && handlers.status(e.code === 4004 ? 'noRoom' : 'full');
                return;
            }
            downSince = downSince || performance.now();
            handlers.status && handlers.status('down', performance.now() - downSince);
            // back as fast as it can, then backing off: 0.3 s, 0.6 s, 1.2 s ... at most 5 s
            const wait = Math.min(5000, 300 * 2 ** Math.min(tries++, 5));
            timer = setTimeout(open, wait);
        };
    }

    // snapshot arrival jitter (the interpolation buffer adapts to it)
    function arrival() {
        const now = performance.now();
        if (lastArrival) {
            const gap = now - lastArrival;
            stats.arrivalJitter += (Math.abs(gap - 1000 / 30) - stats.arrivalJitter) * 0.1;
        }
        lastArrival = now;
    }

    function grade() {
        const r = stats.rtt + stats.jitter * 2;
        stats.quality = !stats.connected ? 'down' : r < 90 ? 'good' : r < 200 ? 'fair' : 'poor';
    }

    // a ping every 2 s; and back at once when the page comes back to the front (a phone unlocked)
    setInterval(() => {
        if (ws && ws.readyState === 1)
            ws.send(JSON.stringify({t: 'ping', c: performance.now()}));
        const now = performance.now();
        stats.kbps = bytes / 1024 / ((now - bytesAt) / 1000);
        bytes = 0; bytesAt = now;
        grade();
    }, 2000);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && handlers && (!ws || ws.readyState > 1)) {
            tries = 0;
            open();
        }
    });
    window.addEventListener('online', () => {
        if (handlers && (!ws || ws.readyState > 1)) {
            tries = 0;
            open();
        }
    });

    return {
        start(h, opts = {}) {
            handlers = h;
            room = opts.room !== undefined ? opts.room : roomFromUrl();
            server = opts.server || '';
            open();
        },
        // move to another room (or server) without reloading the page
        switchTo(code, srv) {
            closedOnPurpose = true;
            if (ws)
                try { ws.close(4000); } catch { /* gone */ }
            room = code;
            if (srv !== undefined)
                server = srv;
            last = null;
            open();
        },
        send(m) {
            if (ws && ws.readyState === 1)
                ws.send(JSON.stringify(m));
        },
        room: () => room,
        server: () => server,
        roomFromUrl,
        stats,
        // how far behind real time to draw other players: 60-120 ms, more when the Wi-Fi is jittery
        renderDelay() {
            return Math.max(60, Math.min(120, 50 + stats.arrivalJitter * 2.5 + stats.jitter * 0.5));
        },
    };
})();
