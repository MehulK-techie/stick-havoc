// Stick Havoc: the launcher (Host Online Room / Host LAN Room / Join by Code) and the room chip
// (the code, Copy Invite Link, and a QR code for phones). In the desktop app it is the first screen; on the
// web it shows when there is no room to join yet (online mode, or a code that doesn't exist).
'use strict';
const Launcher = (() => {
    const $ = id => document.getElementById(id);
    const DEFAULT_RELAY_KEY = 'sh-relay';
    let cfg = {mode: 'lan', room: null}, onPick = null, current = null;
    // (the desktop app opens the page with ?desktop=1; kept for this tab so a reload still shows the launcher)
    const desktop = (() => {
        try {
            if (new URLSearchParams(location.search).get('desktop') === '1')
                sessionStorage.setItem('sh-desktop', '1');
            return !!(window.__TAURI__ || window.__TAURI_INTERNALS__) || sessionStorage.getItem('sh-desktop') === '1';
        } catch {
            return false;
        }
    })();

    function relay() {
        try {
            return localStorage.getItem(DEFAULT_RELAY_KEY) || (window.STICK_HAVOC_RELAY || '');
        } catch {
            return window.STICK_HAVOC_RELAY || '';
        }
    }

    function normalize(raw) {
        const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        return /^[A-Z]{3}\d{3}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3)}` : null;
    }

    function note(text) {
        $('lNote').textContent = text || '';
    }

    function open(why) {
        $('launcher').classList.remove('hidden');
        $('lLan').classList.toggle('hidden', !(desktop || cfg.mode === 'lan'));
        $('lRelay').value = relay();
        $('lWhere').classList.toggle('hidden', !desktop);
        $('lRelayRow').classList.toggle('hidden', !desktop && cfg.mode === 'online');
        note(why);
        setTimeout(() => $('lCode').focus(), 50);
    }

    function close() {
        $('launcher').classList.add('hidden');
    }

    // a new room on a server (the page's own, or the public relay from the desktop app)
    async function createOnline() {
        const server = desktop ? relay().replace(/\/+$/, '') : '';
        if (desktop && !server)
            return note('Set your online relay address first (the server you deployed on Render or Fly).');
        note('Creating a room…');
        try {
            const r = await fetch(`${server}/api/rooms`, {method: 'POST'});
            const j = await r.json();
            if (!r.ok)
                throw new Error(j.error || r.statusText);
            close();
            onPick({room: j.code, server});
        } catch (e) {
            note(`Couldn't create a room: ${e.message}`);
        }
    }

    function join() {
        const code = normalize($('lCode').value);
        if (!code)
            return note('A room code looks like HVX-492.');
        close();
        const server = desktop && cfg.mode === 'lan' && $('lWhere').value === 'online' ? relay().replace(/\/+$/, '') : '';
        onPick({room: code, server});
    }

    function init(pick) {
        onPick = pick;
        $('lOnline').addEventListener('click', createOnline);
        $('lLan').addEventListener('click', () => { close(); onPick({room: cfg.room, server: ''}); });
        $('lJoin').addEventListener('click', join);
        $('lCode').addEventListener('keydown', e => { if (e.key === 'Enter') join(); e.stopPropagation(); });
        $('lRelay').addEventListener('change', () => {
            try { localStorage.setItem(DEFAULT_RELAY_KEY, $('lRelay').value.trim()); } catch { /* private */ }
        });
        $('lRelay').addEventListener('keydown', e => e.stopPropagation());
        $('roomChip').addEventListener('click', copyInvite);
        $('roomQrBtn').addEventListener('click', () => $('roomQr').classList.toggle('hidden'));
        $('roomQr').addEventListener('click', () => $('roomQr').classList.add('hidden'));
        $('lSwitch').addEventListener('click', () => open(''));
    }

    // the page decides where to go: a room in the URL, the LAN room, or the launcher
    async function start(connect) {
        try {
            cfg = await (await fetch('/api/config')).json();
        } catch { /* an old server: LAN */ }
        const fromUrl = Net.roomFromUrl();
        if (fromUrl)
            return connect({room: fromUrl});
        if (cfg.mode === 'lan' && !desktop)
            return connect({room: null});
        open(desktop ? '' : 'Start a room and send your friends the link, or join one with its code.');
    }

    let inviteUrl = '';
    function joined(code) {
        current = code;
        const server = Net.server();
        $('roomChip').classList.toggle('hidden', !code);
        $('roomQrBtn').classList.toggle('hidden', !code);
        $('roomCode').textContent = code || '';
        if (typeof Lobby !== 'undefined')
            Lobby.setRoom(code, server);
        fetch(`${server}/info?room=${encodeURIComponent(code || '')}`).then(r => r.json()).then(info => {
            inviteUrl = info.invite;
            drawQr($('roomQrCanvas'), info.qr);
            $('roomQrUrl').textContent = inviteUrl;
        }).catch(() => {});
    }

    function drawQr(cv, rows) {
        if (!rows)
            return;
        const n = rows.length, cell = Math.floor(cv.width / (n + 4)), off = Math.floor((cv.width - cell * n) / 2);
        const c = cv.getContext('2d');
        c.fillStyle = '#fff';
        c.fillRect(0, 0, cv.width, cv.height);
        c.fillStyle = '#0f172a';
        rows.forEach((r, i) => {
            for (let k = 0; k < n; k++) {
                if (r[k] === '1')
                    c.fillRect(off + k * cell, off + i * cell, cell, cell);
            }
        });
    }

    async function copyInvite() {
        const text = inviteUrl || location.href;
        try {
            await navigator.clipboard.writeText(text);
            Hud.toast(`Invite link copied: ${text}`, 3000);
        } catch {
            if (navigator.share)
                navigator.share({title: 'Stick Havoc', text: `Join my Stick Havoc room ${current}`, url: text}).catch(() => {});
            else
                Hud.toast(text, 6000);
        }
    }

    return {init, start, open, close, joined, desktop};
})();
