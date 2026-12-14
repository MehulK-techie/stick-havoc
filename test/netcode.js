// The online layer against a real server: room codes, invite links, binary delta snapshots (and how much
// smaller they are than JSON), silent reconnection with a player token, and the registry modes.
//   node test/netcode.js
'use strict';
const {spawn} = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const Codec = require('../shared/codec.js');
const Delta = require('../shared/delta.js');
const PORT = 3998;
const srv = spawn(process.execPath, [require.resolve('../server.js')],
    {env: {...process.env, PORT, HOST_MODE: 'online', RECONNECT_GRACE: 5}});
let out = '';
srv.stdout.on('data', d => out += d);
srv.stderr.on('data', d => process.stderr.write(d));
process.on('exit', () => srv.kill());
process.on('uncaughtException', e => { console.error(e); srv.kill(); process.exit(1); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (what, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures++; };

function api(method, path) {
    return new Promise((resolve, reject) => {
        const req = http.request({host: '127.0.0.1', port: PORT, method, path}, res => {
            let body = '';
            res.on('data', d => body += d);
            res.on('end', () => { let json = null; try { json = JSON.parse(body); } catch { /* a page */ } resolve({status: res.statusCode, json}); });
        });
        req.on('error', reject);
        req.end();
    });
}

// a client: JSON or binary (keyframe + deltas, patched back into whole snapshots, as the page does)
function client(room, {bin = false, token = null} = {}) {
    const q = new URLSearchParams({room});
    if (bin) q.set('bin', '1');
    if (token) q.set('token', token);
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/?${q}`);
    const c = {ws, id: null, token: null, snap: null, bytes: 0, frames: 0, msgs: [], evs: [], bySeq: new Map()};
    ws.on('message', (data, isBinary) => {
        c.bytes += data.length;
        if (isBinary) {
            const m = Codec.decode(data);
            c.snap = m.k ? m.s : Delta.patch(c.snap, m.d);
            c.bySeq.set(c.snap.n, JSON.stringify(Object.assign({}, c.snap, {ev: []})));
            c.frames++;
            c.evs.push(...c.snap.ev);
            return;
        }
        const m = JSON.parse(data);
        if (m.type === 's') {
            c.snap = m;
            c.bySeq.set(m.n, JSON.stringify(Object.assign({}, m, {ev: []})));
            c.frames++;
            c.evs.push(...m.ev);
            return;
        }
        c.msgs.push(m);
        if (m.type === 'welcome') {
            c.id = m.id;
            c.token = m.token;
        }
    });
    c.send = o => ws.readyState === 1 && ws.send(JSON.stringify(o));
    c.closed = new Promise(r => ws.on('close', (code) => r(code)));
    return new Promise(r => ws.on('open', () => setTimeout(() => r(c), 250)));
}

(async () => {
    await sleep(700);
    // ---------------- rooms
    const cfg = await api('GET', '/api/config');
    check('online mode: no default room', cfg.json.mode === 'online' && cfg.json.room === null);
    const made = await api('POST', '/api/rooms');
    const code = made.json.code;
    check(`a new room gets a code like HVX-492 (${code})`, /^[A-HJ-NP-Z]{3}-\d{3}$/.test(code));
    check('and an invite link', made.json.invite.endsWith(`/join/${code}`));
    const info = await api('GET', `/info?room=${code.toLowerCase().replace('-', '')}`);
    check('codes are forgiving (hvx492 = HVX-492), and the invite has a QR code', info.json.code === code &&
        Array.isArray(info.json.qr) && info.json.qr.length > 20);
    const other = (await api('POST', '/api/rooms')).json.code;
    check('rooms are isolated: a second room has its own code', other !== code);
    const nope = new WebSocket(`ws://127.0.0.1:${PORT}/?room=ZZZ-000`);
    const closeCode = await new Promise(r => nope.on('close', c => r(c)));
    check('an unknown code is turned away', closeCode === 4004);
    check('the join page is served at /join/CODE', (await api('GET', `/join/${code}`)).status === 200);

    // ---------------- binary deltas vs JSON, with a busy room (2 people and 7 bots fighting)
    const host = await client(code, {bin: true}), jsonc = await client(code, {bin: false});
    const watcher = await client(other, {bin: false});
    host.send({t: 'settings', key: 'mode', value: 'rumble'});
    host.send({t: 'settings', key: 'bots', value: 7});
    await sleep(200);
    host.send({t: 'console', do: 'start'});
    await sleep(2000);
    check('the match started in that room only', host.snap.scene === 'match' && watcher.snap.scene === 'lobby');
    host.bytes = jsonc.bytes = 0; host.frames = jsonc.frames = 0;
    await sleep(4000);
    const common = [...host.bySeq.keys()].filter(n => jsonc.bySeq.has(n));
    const mismatched = common.filter(n => host.bySeq.get(n) !== jsonc.bySeq.get(n));
    check(`binary deltas rebuild exactly the JSON snapshot, tick for tick (${common.length} ticks compared)`,
        common.length > 100 && mismatched.length === 0);
    if (mismatched.length) {
        const a = JSON.parse(host.bySeq.get(mismatched[0])), b = JSON.parse(jsonc.bySeq.get(mismatched[0]));
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
            if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) console.log('     differs:', k, JSON.stringify(a[k]).slice(0, 200), '|', JSON.stringify(b[k]).slice(0, 200));
    }
    const saved = 1 - host.bytes / jsonc.bytes;
    console.log(`     JSON ${(jsonc.bytes / 4 / 1024).toFixed(1)} KB/s vs binary delta ${(host.bytes / 4 / 1024).toFixed(1)} KB/s` +
        ` per client: ${Math.round(saved * 100)}% less`);
    check('binary deltas cut bandwidth by at least 60%', saved >= 0.6);

    // ---------------- reconnection: a dropped socket comes back as the same stickman
    const id = jsonc.id, token = jsonc.token;
    jsonc.ws.terminate();                             // (no goodbye: like Wi-Fi dropping out)
    await sleep(700);
    const away = host.snap.f.find(f => f[0] === id);
    check('a dropped player keeps their stickman for a while', !!away || host.msgs.some(m => m.type === 'roster' &&
        m.list.some(p => p.id === id && p.away)));
    const back = await client(code, {token});
    check('back with their token: the same player id', back.id === id);
    const roster = [...host.msgs].reverse().find(m => m.type === 'roster');
    check('and nobody is marked away any more', roster && !roster.list.some(p => p.id === id && p.away));
    const fresh = await client(code, {});
    check('a new token-less socket is a new player', fresh.id !== id && fresh.token && fresh.token !== token);
    fresh.ws.close();
    // a drop past the grace period: gone for good
    back.ws.terminate();
    await sleep(6500);
    const after = [...host.msgs].reverse().find(m => m.type === 'roster');
    check('past the grace period, a dropped player is removed', after && !after.list.some(p => p.id === id));

    // ---------------- the registry modes run end to end
    for (const mode of ['crown', 'hill', 'jugg']) {
        const room = (await api('POST', '/api/rooms')).json.code;
        const h = await client(room, {bin: true});
        h.send({t: 'settings', key: 'mode', value: mode});
        h.send({t: 'settings', key: 'bots', value: 3});
        await sleep(150);
        h.send({t: 'console', do: 'start'});
        await sleep(4500);
        const s = h.snap;
        if (mode === 'jugg') {
            check('Juggernaut: one giant boss on red, the rest on blue', s.mode === 'jugg' &&
                s.f.filter(f => f[21] & 4).length === 1 && s.f.filter(f => f[20] === 'blue').length === s.f.length - 1);
        } else {
            check(`${mode === 'crown' ? 'Crown Hunt' : 'King of the Hill'}: a points race with its marker on the map`,
                s.mode === mode && s.ms && s.ms.goal > 0 && (mode === 'crown' ? Array.isArray(s.ms.crown) : Array.isArray(s.ms.zone)));
        }
        h.ws.close();
    }

    // ---------------- presets
    const room = (await api('POST', '/api/rooms')).json.code;
    const h = await client(room, {});
    h.send({t: 'settings', key: 'preset', value: 'competitive'});
    await sleep(200);
    check('the Competitive preset: no weapons, no Twist Cards, no hazards', h.snap.sel.weapons === false &&
        h.snap.sel.cards === false && h.snap.sel.hazards === false);
    h.ws.close();

    console.log(failures ? `\n${failures} failed` : '\nall passed');
    process.exit(failures ? 1 : 0);
})();
