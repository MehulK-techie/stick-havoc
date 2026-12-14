// Stick Havoc — the game server: LAN host and online relay from the same code.
//   node server.js                 LAN mode (PORT=3000): everyone on the Wi-Fi lands in one room, no internet needed
//   HOST_MODE=online node server.js   online mode: friends create rooms and share a code / invite link
// Online mode is switched on by itself on Render / Fly.io, or when PUBLIC_URL is set.
//
// Each room (server/room.js) runs its own lobby and match at a fixed 60 Hz and sends snapshots at 30 Hz:
// compact binary deltas to the game page, plain JSON to anything that doesn't ask for binary.
'use strict';
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const {WebSocketServer} = require('ws');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
const {createRoom} = require('./server/room.js');
const Codes = require('./server/codes.js');
const VERSION = require('./package.json').version;

const PORT = Number(process.env.PORT) || 3000;
const BIND = process.env.BIND || '0.0.0.0';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const ONLINE = process.env.HOST_MODE === 'online' ||
    (process.env.HOST_MODE !== 'lan' && !!(PUBLIC_URL || process.env.RENDER || process.env.FLY_APP_NAME));
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 300;
const ROOM_IDLE_MIN = Number(process.env.ROOM_IDLE_MIN) || 10;     // an empty room is closed after this long
const SIM_HZ = 60, SEND_EVERY = 2;                                  // 60 Hz simulation, 30 Hz snapshots
const HEARTBEAT_MS = 10000;                                         // a socket silent this long twice is dropped

// ---------------------------------------------------------------- rooms
const rooms = new Map();              // code -> room
function openRoom(code, opts) {
    const room = createRoom(code || Codes.newCode(c => rooms.has(c)), opts);
    rooms.set(room.code, room);
    return room;
}
// LAN mode: one room everyone on the network lands in (it never closes)
const lanRoom = ONLINE ? null : openRoom(Codes.normalize(process.env.ROOM_CODE), {persistent: true});

// ---------------------------------------------------------------- addresses and QR codes
function lanUrls() {
    const urls = [];
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
        for (const a of addrs || []) {
            if (a.family === 'IPv4' && !a.internal)
                urls.push({name, url: `http://${a.address}:${PORT}`});
        }
    }
    return urls;
}

function qrMatrix(text) {
    const q = new QRCode(-1, QRLevel.M);
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), rows = [];
    for (let r = 0; r < n; r++) {
        let row = '';
        for (let c = 0; c < n; c++)
            row += q.isDark(r, c) ? '1' : '0';
        rows.push(row);
    }
    return rows;
}

// where friends should go: the public URL online, the LAN address on the Wi-Fi
function baseUrl(req) {
    if (PUBLIC_URL)
        return PUBLIC_URL;
    if (ONLINE && req) {
        const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0];
        return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
    }
    const urls = lanUrls();
    return (urls[0] || {url: `http://localhost:${PORT}`}).url;
}

// ---------------------------------------------------------------- web
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use((req, res, next) => {          // the service worker and manifest must never be cached stale
    if (req.path === '/sw.js' || req.path === '/manifest.json')
        res.set('Cache-Control', 'no-cache');
    next();
});
app.use(['/api', '/info', '/healthz'], (req, res, next) => {   // (the desktop app talks to the online relay)
    res.set('Access-Control-Allow-Origin', '*');
    next();
});
app.use(express.static(path.join(__dirname, 'public'), {maxAge: 0}));
app.use('/shared', express.static(path.join(__dirname, 'shared'), {maxAge: 0}));
app.get('/join/:code', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/healthz', (_req, res) => res.json({ok: true, rooms: rooms.size, version: VERSION}));
app.get('/api/config', (_req, res) => res.json({mode: ONLINE ? 'online' : 'lan', room: lanRoom ? lanRoom.code : null,
    version: VERSION}));

const created = new Map();            // address -> [times rooms were created], for a gentle rate limit
app.post('/api/rooms', (req, res) => {
    const now = Date.now(), ip = req.ip || '?';
    const recent = (created.get(ip) || []).filter(t => now - t < 60000);
    if (recent.length >= 6)
        return res.status(429).json({error: 'Too many new rooms: try again in a minute.'});
    if (rooms.size >= MAX_ROOMS)
        return res.status(503).json({error: 'The server is full right now.'});
    recent.push(now);
    created.set(ip, recent);
    const room = openRoom();
    res.json({code: room.code, invite: `${baseUrl(req)}/join/${room.code}`});
});
app.get('/api/rooms/:code', (req, res) => {
    const room = rooms.get(Codes.normalize(req.params.code));
    if (!room)
        return res.status(404).json({error: 'No room with that code.'});
    res.json(room.info());
});
app.get('/info', (req, res) => {
    const room = rooms.get(Codes.normalize(req.query.room)) || lanRoom;
    const base = baseUrl(req);
    const invite = room ? `${base}/join/${room.code}` : base;
    res.json({urls: ONLINE ? [] : lanUrls(), main: base, invite, code: room ? room.code : null, online: ONLINE,
        qr: qrMatrix(invite)});
});

const server = http.createServer(app);
const wss = new WebSocketServer({server, maxPayload: 8192});   // (room for a 1000-character feedback note)

wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    const q = url.searchParams;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => { /* (a reset connection: 'close' follows) */ });
    let room = null;
    const code = Codes.normalize(q.get('room'));
    if (code)
        room = rooms.get(code) || (lanRoom && code === lanRoom.code ? lanRoom : null);
    else
        room = lanRoom;
    if (!room) {
        try { ws.send(JSON.stringify({type: 'noRoom', code})); } catch { /* gone */ }
        return ws.close(4004, 'no such room');
    }
    room.join(ws, req, {token: q.get('token'), bin: q.get('bin') === '1', noSpectate: q.get('spectate') === '0'});
});

// dead sockets (a phone that walked out of Wi-Fi range never says goodbye): pinged, and dropped if silent
const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
        if (!ws.isAlive) {
            ws.terminate();                  // ('close' fires with 1006: the player keeps their seat for a while)
            continue;
        }
        ws.isAlive = false;
        try { ws.ping(); } catch { /* closing */ }
    }
}, HEARTBEAT_MS);

// ---------------------------------------------------------------- the clock
// fixed timestep: the simulation always advances in 1/60 s steps (catching up at most 6 at a time after a stall)
const STEP = 1 / SIM_HZ;
let acc = 0, steps = 0, last = process.hrtime.bigint();
const loop = setInterval(() => {
    const now = process.hrtime.bigint();
    acc = Math.min(acc + Number(now - last) / 1e9, STEP * 6);
    last = now;
    while (acc >= STEP) {
        acc -= STEP;
        steps++;
        for (const room of rooms.values()) {
            try {
                room.simulate(STEP);
                if (steps % SEND_EVERY === 0)
                    room.publish();
            } catch (e) {                     // log it and carry on: the next tick is a fresh chance
                console.error(`[!] room ${room.code}: tick failed: ${e.stack}`);
            }
        }
    }
}, 1000 / SIM_HZ / 2);

// empty rooms are closed after a while (never the LAN room)
const sweep = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
        if (!room.persistent && room.emptySince && now - room.emptySince > ROOM_IDLE_MIN * 60000) {
            room.close();
            rooms.delete(code);
        }
    }
    for (const [ip, times] of created) {
        if (!times.some(t => now - t < 60000))
            created.delete(ip);
    }
}, 30000);

// ---------------------------------------------------------------- start and stop
server.listen(PORT, BIND, () => {
    const actual = server.address().port;
    if (process.send)                         // (run by the desktop app: it learns the port this way too)
        process.send({ready: true, port: actual});
    console.log(`STICK_HAVOC_READY port=${actual}`);
    if (ONLINE) {
        console.log(`\n  STICK HAVOC online relay v${VERSION} on port ${actual}${PUBLIC_URL ? ` (${PUBLIC_URL})` : ''}\n`);
        return;
    }
    const urls = lanUrls();
    console.log('\n  STICK HAVOC is up. No internet needed.\n');
    console.log(`  Room code: ${lanRoom.code}\n`);
    if (!urls.length)
        console.log(`  No network found: on this computer, open http://localhost:${actual}\n`);
    for (const u of urls)
        console.log(`  ${u.name.padEnd(10)} ${u.url}`);
    if (urls.length) {
        console.log('\n  Everyone on the same Wi-Fi or hotspot: open that address, or scan:\n');
        qrcodeTerminal.generate(urls[0].url, {small: true});
    }
    console.log(`  (this computer: http://localhost:${actual})\n`);
    console.log('  ⚡ Stick Havoc         https://github.com/MehulK-techie/stick-havoc.git');
    console.log('  🐧 Fedora Workstation  https://github.com/MehulK-techie/fedora-workstation-config.git\n');
});

let stopping = false;
function shutdown(why) {
    if (stopping)
        return;
    stopping = true;
    console.log(`\n  Stick Havoc is stopping (${why}).`);
    clearInterval(loop); clearInterval(heartbeat); clearInterval(sweep);
    for (const room of rooms.values())
        room.close();
    for (const ws of wss.clients)
        ws.terminate();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// run by the desktop app: when it goes away (even if it crashes), so do we, so nothing is left running
if (process.send)
    process.on('disconnect', () => shutdown('parent gone'));
// (and, belt and braces, the desktop app's process id: if it's gone, even killed outright, so are we)
const parentPid = Number(process.env.STICK_HAVOC_PARENT_PID) || 0;
if (parentPid) {
    setInterval(() => {
        try {
            process.kill(parentPid, 0);
        } catch (e) {
            if (e.code === 'ESRCH')
                shutdown('parent gone');
        }
    }, 1500).unref();
}
if (process.env.STICK_HAVOC_PARENT_STDIN === '1') {
    process.stdin.on('end', () => shutdown('parent gone'));
    process.stdin.on('error', () => shutdown('parent gone'));
    process.stdin.resume();
}

module.exports = {server, rooms};
