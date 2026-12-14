// One room: its players, its lobby and its match, run at a fixed timestep by the server's room manager.
// Every room is isolated: its own lobby, settings, match and snapshots. A room is found by its code
// (HVX-492); the LAN host also keeps one default room that anyone on the Wi-Fi lands in.
'use strict';
const P = require('../public/physics.js');
const Bot = require('../public/bot.js');
const Feedback = require('./feedback.js');
const Codec = require('../shared/codec.js');
const Delta = require('../shared/delta.js');
const Registry = require('../shared/registry.js');
const VERSION = require('../package.json').version;

const MAX_PLAYERS = 15;               // fighters per room (spectators beyond that watch from the balcony)
const MAX_SPECTATORS = 10;
const VOTE_EVERY = Number(process.env.VOTE_EVERY) || 45, VOTE_FOR = 5, HAZARD_FOR = 15;   // seconds
const GET_READY = 0.5;                // seconds of GET READY before the 3, 2, 1
const BOMB_FUSE = Number(process.env.BOMB_FUSE) || 20;
const RECONNECT_GRACE = Number(process.env.RECONNECT_GRACE) || 30;   // seconds a dropped player's stickman waits
const EMOJIS = ['🔥', '💀', '🤡', '🚀'];
const COLOR_VALUES = P.COLORS.map(c => c[1]);
const STATION_REACH = 90;
const {FEEDBACK} = Feedback;
const BACKLOG = 96 * 1024;
const CARD_VOTE_FOR = 5;              // seconds to pick a Twist Card between rounds            // a socket this far behind gets no more deltas until it drains (then a keyframe)

function createRoom(code, opts = {}) {
    const room = {code, created: Date.now(), emptySince: Date.now(), persistent: !!opts.persistent};
    let nextId = 1;
    const players = new Map();      // id -> {id, ws, name, color, gear, wins, joined, input, bot}
    // the room's settings: the host changes them at the console
    const sel = {mode: 'koth', map: 'rooftops', target: 5, timer: 0, weapons: true, limit: MAX_PLAYERS, bots: 0,
        surprise: true, cards: true, hazards: true, preset: 'squad'};
    const CHOICES = {mode: [...Object.keys(Registry.MODES), 'random', 'shuffle'], map: [...P.ARENAS, 'random'],
        target: [3, 5, 7], timer: [45, 60, 90, 0], weapons: [true, false], bots: [0, 1, 2, 3, 4, 5, 6, 7],
        surprise: [true, false], cards: [true, false], hazards: [true, false], preset: Object.keys(Registry.PRESETS),
        limit: Array.from({length: MAX_PLAYERS - 1}, (_, i) => i + 2)};
    // Banger Shuffle: one setting that deals a fresh mode and map together every round, weighted, never the last
    // round's mode or map again and never a pairing from the last 2 rounds
    const SHUFFLE_WEIGHTS = Object.assign({koth: 3, rumble: 3, bomb: 2, lava: 2, team: 2, chrono: 2},
        Object.fromEntries(Object.values(Registry.MODES).filter(d => d.shuffleWeight).map(d => [d.key, d.shuffleWeight])));
    const allModes = () => Registry.modeNames();
    const plugin = mode => { const d = Registry.MODES[mode]; return d && !d.builtin ? d : null; };
    const history = [];                   // the last 2 rounds' pairings, [{mode, map}], newest last
    // the 1P sandbox: any map, a mode against 1-3 bots, how hard they are, how often crates fall
    const SANDBOX = {
        mode: {duel: 'koth', rumble: 'rumble', bomb: 'bomb', lava: 'lava'},
        level: {easy: ['rookie', 'acrobat', 'training'], medium: ['brawler', 'acrobat', 'training'],
            hard: ['sparHard', 'ninja', 'brawler'], demon: ['demon', 'demon', 'demon']},
        crates: {off: 0, normal: 1, frequent: 3},
    };
    let lastHost = null;
    let lobbyGoals = 0;                   // the lobby's football score, kept for the whole session
    let climbBoard = [];                  // the parkour tower's leaderboard: each climber's best, [{t, name}], fastest first
    let scene = 'lobby';            // lobby | match
    let lobby = newLobby();
    let match = null;               // {mode, map, world, phase, phaseT, queue, active, roundWins, bomb, ...}
    let pendingEvents = [];

    function newLobby() {
        const w = P.createWorld('lobby');
        w.noDamage = true;           // the lobby is for practice: hits throw people about, nothing more
        const st = P.MAPS.lobby.stations;
        w.fighters.push(P.makeDummy(st.dummy.x, st.dummy.y));
        return w;
    }

    // the host: whoever has been here longest, among the fighters who are connected right now
    function hostId() {
        let best = null;
        for (const pass of [p => p.ws && !p.spectator && !p.guestOf, p => !p.spectator && !p.guestOf]) {
            for (const p of players.values()) {
                if (!p.bot && pass(p) && (!best || p.joined < best.joined))
                    best = p;
            }
            if (best)
                return best.id;
        }
        return null;
    }

    const humans = () => [...players.values()].filter(p => !p.bot);
    const fightersIds = () => [...players.values()].filter(p => !p.spectator).map(p => p.id);
    const newToken = () => require('crypto').randomBytes(18).toString('base64url');

    function send(ws, msg) {
        if (ws && ws.readyState === 1)
            ws.send(JSON.stringify(msg));
    }

    function broadcast(msg) {
        const s = JSON.stringify(msg);
        for (const p of players.values()) {
            if (p.ws && p.ws.readyState === 1)
                p.ws.send(s);
        }
    }

    function roster() {
        broadcast({type: 'roster', host: hostId(),
            list: [...players.values()].map(p => ({id: p.id, name: p.name, color: p.color, gear: p.gear,
                ghost: !!p.ghost, spar: !!p.spar, guestOf: p.guestOf || null,
                wins: match ? (match.roundWins.get(p.id) || 0) : 0, bot: !!p.bot, away: !!p.away, spectator: !!p.spectator,
                oracle: p.oracle || 0}))});
    }

    // a fighter in the lobby for player p (at a free spawn spot)
    function lobbySpawn(p) {
        const spots = P.MAPS.lobby.spawns;
        const [x, y] = spots[(p.id - 1) % spots.length];
        const f = P.makeFighter(p.id, p.name, p.color, x + (p.id % 3) * 20, y - 40, p.gear);
        f.shield = 0;
        f.ghost = !!(p.ghost || p.spar);
        lobby.fighters.push(f);
    }

    // ---------------------------------------------------------------- bots
    // a computer fighter (bot.js plays it): the training bot, or an arcade opponent
    function addBot(style, name) {
        const S = Bot.STYLES[style], id = nextId++;
        players.set(id, {id, name: name || S.name, color: S.color, gear: {hat: S.hat, eyes: !!S.eyes}, joined: Date.now(),
            input: {k: 0, aim: null}, bot: {style, mem: {}}});
        return id;
    }

    // alone in King of the Hill, you spar with the training bot until a second person is in
    function ensureBot() {
        if (match && (match.sandbox || match.botsSel))   // (the sandbox, or the host's Bots setting, brought its own)
            return;
        const bots = [...players.values()].filter(p => p.bot && p.bot.style === 'training');
        const want = scene === 'match' && match.mode === 'koth' && humans().length === 1;
        if (want && !bots.length) {
            match.queue.push(addBot('training'));
            roster();
        } else if (!want && bots.length) {
            for (const b of bots)
                removePlayer(b.id);
        }
    }

    // ---------------------------------------------------------------- matches
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const shuffled = list => list.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

    // spawn points come in mirrored pairs: deal the pairs in a new order every round, and flip each, so the
    // first two fighters always start across from each other but never on the same spot twice running
    function spawnOrder(spots) {
        const pairs = [];
        for (let i = 0; i < spots.length; i += 2)
            pairs.push(spots.slice(i, i + 2));
        return shuffled(pairs).flatMap(pr => Math.random() < 0.5 ? pr : pr.slice().reverse());
    }

    // a surprise for every round after the first
    const TWISTS = {lava: 'SHUFFLING LAVA', crates: 'VOLATILE CRATES', overcharge: 'OVERCHARGE', pinball: 'PINBALL HAVOC'};
    function rollTwist(m) {
        const w = m.world;
        const key = pick(Object.keys(TWISTS).filter(k => k !== m.twist && (k !== 'lava' || !P.MAPS[m.map].shuffle)));
        m.twist = key;
        if (key === 'lava') {
            w.shuffle = {t: 4, every: 4, warn: 1.2, next: null};
        } else if (key === 'crates') {
            Object.assign(w, {weapons: true, crateEvery: 4, crateT: 2, crateKb: 1.4});
        } else if (key === 'overcharge') {
            Object.assign(w, {speedMul: 1.3, rageMul: 2});
        } else {
            w.nodes = [{x: 800, y: 520, r: 38}, {x: 460, y: 400, r: 30}, {x: 1140, y: 400, r: 30}];
        }
        m.twistEvent = {type: 'twist', key, name: TWISTS[key]};
    }

    const BOT_POOL = ['training', 'brawler', 'acrobat', 'rookie', 'ninja'];

    function weighted(weights) {
        const total = Object.values(weights).reduce((a, b) => a + b, 0);
        let r = Math.random() * total;
        for (const [k, v] of Object.entries(weights)) {
            if ((r -= v) < 0)
                return k;
        }
        return Object.keys(weights)[0];
    }

    // the settings as a real mode and map: Random and Banger Shuffle are picked here, on the server, before anyone
    // is told, so no client is ever handed 'shuffle' to look up
    function bangerShuffle() {
        const last = history[history.length - 1] || {};
        const modes = Object.fromEntries(Object.entries(SHUFFLE_WEIGHTS).filter(([k]) => k !== last.mode));
        for (let tries = 0; tries < 50; tries++) {
            const mode = weighted(modes), map = pick(P.ARENAS.filter(m => m !== last.map));
            if (!history.some(h => h.mode === mode && h.map === map))
                return {mode, map};
        }
        return {mode: weighted(modes), map: pick(P.ARENAS.filter(m => m !== last.map))};
    }

    function remember(mode, map) {
        history.push({mode, map});
        if (history.length > 2)
            history.shift();
    }

    function resolvePick(want = sel) {
        if (want.mode === 'shuffle')
            return bangerShuffle();
        const mode = want.mode === 'random' ? pick(Object.keys(Registry.MODES)) : want.mode;
        const map = want.map === 'random' || want.map === 'shuffle' ? pick(P.ARENAS) : want.map;
        return {mode: Registry.MODES[mode] ? mode : 'koth', map: P.MAPS[map] && map !== 'lobby' ? map : P.ARENAS[0]};
    }

    function newMatch(mode, map, extra) {
        remember(mode, map);
        return Object.assign({mode, map, world: null, phase: 'countdown', phaseT: 0, queue: [], active: [], target: sel.target,
            cards: sel.cards, hazardsOn: sel.hazards,
            timeLimit: sel.timer, clock: 0, weapons: sel.weapons,
            roundWins: new Map(), bomb: null, voteClock: 0, vote: null, round: 0, winner: null, champion: null,
            bestCombo: new Map(), finisher: null}, extra);
    }

    function startMatch(picked) {
        const ids = humans().filter(p => !p.spectator).map(p => p.id);
        const {mode, map} = picked || resolvePick();
        match = newMatch(mode, map, {shuffle: sel.mode === 'shuffle', surprise: sel.surprise && mode !== 'lava'});
        // the host's Bots setting: that many computer fighters, up to the room's player limit
        const want = Math.max(0, Math.min(sel.bots, Math.min(MAX_PLAYERS, sel.limit) - humans().length));
        const botIds = [];
        for (let i = 0; i < want; i++) {
            const style = BOT_POOL[i % BOT_POOL.length], n = botIds.filter(b => players.get(b).bot.style === style).length;
            botIds.push(addBot(style, n ? `${Bot.STYLES[style].name} ${n + 1}` : null));
        }
        match.botsSel = want > 0;
        if (match.mode === 'koth')
            match.queue = ids.concat(botIds);
        scene = 'match';
        ensureBot();
        startRound();
        pendingEvents.push({type: 'match', mode: match.mode, map: match.map, name: P.MAPS[match.map].name});
    }

    // 1P sandbox: the one person here picks a map and a mode, and bots fill the arena
    function startSandbox(playerId, o) {
        const {map} = resolvePick({mode: 'koth', map: o.map});
        const styles = SANDBOX.level[o.level].slice(0, o.mode === 'duel' ? 1 : o.bots);
        match = newMatch(SANDBOX.mode[o.mode], map, {target: o.target, weapons: SANDBOX.crates[o.crates] > 0,
            sandbox: {player: playerId, crates: SANDBOX.crates[o.crates]}});
        // the host's own names for them (kept in their browser), else the style's (two of a kind: Demon, Demon 2)
        const names = Array.isArray(o.names) ? o.names.slice(0, 3).map(clean) : [];
        const bots = styles.map((style, i) => {
            const n = styles.slice(0, i).filter(s => s === style).length;
            return addBot(style, names[i] || (n ? `${Bot.STYLES[style].name} ${n + 1}` : null));
        });
        if (match.mode === 'koth')
            match.queue = [playerId, ...bots];
        scene = 'match';
        startRound();
        pendingEvents.push({type: 'match', mode: match.mode, map: match.map, name: P.MAPS[match.map].name});
    }

    function startRound() {
        const m = match;
        if (m.reshuffle) {                       // Banger Shuffle: a fresh mode and map for every round
            m.reshuffle = false;
            const was = m.mode, next = bangerShuffle();
            remember(next.mode, next.map);
            m.mode = next.mode;
            m.map = next.map;
            m.world = null;
            m.bomb = null;
            if (next.mode === 'koth' && was !== 'koth') {      // (into the queue: everyone in line, two in the ring)
                m.active = [];
                m.queue = fightersIds();
            }
            pendingEvents.push({type: 'match', mode: m.mode, map: m.map, name: P.MAPS[m.map].name, shuffle: true});
        } else if (m.surprise && !m.sandbox && !m.arcade && m.round >= 1) {
            // a series never replays the same stage: a different arena every round (not one of the last two)
            const fresh = P.ARENAS.filter(a => a !== m.map && !history.some(h => h.map === a));
            m.map = pick(fresh.length ? fresh : P.ARENAS.filter(a => a !== m.map));
            remember(m.mode, m.map);
            pendingEvents.push({type: 'match', mode: m.mode, map: m.map, name: P.MAPS[m.map].name, rotate: true});
        }
        const keep = m.world && m.world.hazard ? {hazard: m.world.hazard, hazardT: m.world.hazardT} : {};
        m.world = Object.assign(P.createWorld(m.map), keep);
        m.world.noDamage = m.mode === 'bomb';
        m.world.floorLava = m.world.airReset = m.mode === 'lava';
        m.world.weapons = m.weapons || (m.mode === 'arcade' && m.arcade.stage >= 3);
        const preset = Registry.PRESETS[sel.preset] || Registry.PRESETS.squad;
        m.world.crateRate = m.sandbox ? m.sandbox.crates : preset.world.crateRate || 1;
        m.world.kbMul = m.sandbox || m.arcade ? 1 : preset.world.kbMul;
        m.round++;
        m.clock = 0;
        m.winner = null;
        m.predict = new Map();
        if (m.mode === 'arcade') {
            m.active = [m.arcade.player, m.arcade.bot].filter(id => players.has(id));
            m.queue = humans().map(p => p.id).filter(id => id !== m.arcade.player);
        } else if (m.mode === 'koth') {
            m.queue = m.queue.filter(id => players.has(id));
            m.active = m.active.filter(id => players.has(id));
            while (m.active.length < 2 && m.queue.length)
                m.active.push(m.queue.shift());
        } else {
            m.active = fightersIds();
            m.queue = [];
        }
        const spots = spawnOrder(P.MAPS[m.map].spawns);
        m.active = m.active.filter(id => players.has(id));     // (someone may have just left)
        m.active.forEach((id, i) => {
            const p = players.get(id);
            const [x, y] = spots[i % spots.length];
            const nudge = Math.floor(i / spots.length) * 36 * (i % 2 ? 1 : -1);
            m.world.fighters.push(P.makeFighter(id, p.name, p.color, x + nudge, y, p.gear));
        });
        if (m.mode === 'bomb')
            m.bomb = null;
        if (m.mode === 'team')
            dealTeams(m);
        m.ms = null;
        const def = plugin(m.mode);
        if (def) {                               // a registry mode: its own setup, points and respawns
            m.ms = {pts: new Map(), respawn: new Map()};
            m.world.noDamage = !!def.noDamage;
            def.setup && def.setup(modeCtx(m));
        }
        m.world.chrono = m.mode === 'chrono' ? {phase: 'normal', t: P.CHRONO.normal.secs} : null;
        m.twist = null;
        m.card = null;
        if (m.cardPick) {                        // the Twist Card the room voted for between rounds
            const t = Registry.TWISTS[m.cardPick];
            m.cardPick = null;
            if (t) {
                t.apply(m.world, {Weapons: require('../public/weapons.js'), P});
                m.card = t.key;
                m.twistEvent = {type: 'twist', key: t.key, name: t.name, card: true, icon: t.icon};
            }
        } else if (m.surprise && !m.cards && m.round >= 2 && ['koth', 'rumble', 'team'].includes(m.mode)) {
            rollTwist(m);
        }
        // match point for both of the two in the ring: the climax clash comes in at half health
        // who would clinch the match by winning this round: only their final blow gets the K.O. cinematic
        // (the arcade's rounds each decide a stage: every one does)
        m.world.clinch = m.mode === 'arcade' ? null : m.active.filter(id => (m.roundWins.get(id) || 0) >= m.target - 1);
        m.world.matchPoint = m.active.length === 2 && m.mode !== 'bomb' &&
            m.active.every(id => (m.roundWins.get(id) || 0) >= m.target - 1);
        setPhase(m.active.length >= 2 ? 'countdown' : 'waiting');
        if (m.phase === 'countdown') {
            pendingEvents.push({type: 'getReady', round: m.round});
            if (m.twistEvent) {
                pendingEvents.push(m.twistEvent);
                m.twistEvent = null;
            }
        }
        roster();
    }

    // Team Brawl: red and blue, dealt out alternately (dealt again when the line-up changes); the smaller side
    // gets Overdrive: a quarter off every blow, 1.15x speed, the Rage Art from the start
    function dealTeams(m) {
        if (!m.teams || m.active.some(id => !m.teams.has(id))) {
            const order = [...m.active].sort((a, b) => !!players.get(a).bot - !!players.get(b).bot ||
                players.get(a).joined - players.get(b).joined);
            m.teams = new Map(order.map((id, i) => [id, i % 2 ? 'blue' : 'red']));
        }
        const count = side => m.active.filter(id => m.teams.get(id) === side).length;
        const red = count('red'), blue = count('blue');
        const under = red < blue ? 'red' : blue < red ? 'blue' : null;
        // the smaller side: +30 % max health for each teammate it's short, 25 % faster Rage, 15 % harder to knock about
        const missing = Math.abs(red - blue);
        for (const f of m.world.fighters) {
            f.team = m.teams.get(f.id);
            f.overdrive = !!under && f.team === under;
            if (f.overdrive) {
                f.maxHp = Math.round(P.C.HP * (1 + 0.3 * missing));
                f.hp = f.maxHp;
                f.rageGain = 1.25;
                f.kbResist = 0.85;
            }
        }
        if (under)
            pendingEvents.push({type: 'overdrive', team: under});
    }

    // ---------------------------------------------------------------- registry modes (shared/modes/)
    function modeCtx(m) {
        const w = m.world;
        return {m, w, ms: m.ms, api: {
            center: () => [P.W / 2, (P.surfaceBelow(w, P.W / 2, 0) || {y: 700}).y],
            surfaceBelow: (x, y) => P.surfaceBelow(w, x, y),
            tops: () => w.plats.filter(p => p.alive && !p.solid && p.heat !== 2 && !p.crumble),
            addPoints: (id, n) => m.ms.pts.set(id, (m.ms.pts.get(id) || 0) + n),
            event: e => pendingEvents.push(e),
        }};
    }

    function pluginTick(m, def, dt) {
        const w = m.world, ctx = modeCtx(m);
        if (def.hit) {
            for (const e of w.events) {
                if (e.type === 'hit' && e.on !== undefined && e.by !== e.on)
                    def.hit(ctx, e);
            }
        }
        def.tick && def.tick(ctx, dt);
        if (def.respawn) {                        // points modes: a fighter who falls or is K.O.'d is back shortly
            for (const f of [...w.fighters]) {
                if (f.st !== 'ko' && f.st !== 'gone')
                    continue;
                const t = (m.ms.respawn.get(f.id) || 0) + dt;
                m.ms.respawn.set(f.id, t);
                const p = players.get(f.id);
                if (t >= def.respawn && p) {
                    m.ms.respawn.delete(f.id);
                    const spots = P.MAPS[m.map].spawns, [x, y] = spots[Math.floor(Math.random() * spots.length)];
                    const g = P.makeFighter(f.id, p.name, p.color, x, y - 20, p.gear);
                    g.team = f.team;
                    w.fighters[w.fighters.indexOf(f)] = g;
                    pendingEvents.push({type: 'respawn', id: f.id, x: Math.round(x), y: Math.round(y)});
                }
            }
        }
        if (def.goal) {
            const top = [...m.ms.pts].sort((a, b) => b[1] - a[1])[0];
            if (top && top[1] >= def.goal && !w.koWait)
                endRound(top[0]);
        }
    }

    // ---------------------------------------------------------------- the bleachers
    // whoever is out of the round (or watching) can drop a crate or a banana peel on the arena: once every 12 s
    const DROP_EVERY = 12;
    function bleacherDrop(p, m) {
        const now = Date.now(), w = match.world;
        if (now - (p.lastDrop || 0) < DROP_EVERY * 1000)
            return;
        const x = Math.max(60, Math.min(P.W - 60, m.x));
        const below = P.surfaceBelow(w, x, -60);
        if (!below || below.solid)
            return;
        p.lastDrop = now;
        if (m.what === 'peel') {
            w.peels = w.peels || [];
            if (w.peels.length >= 6)
                w.peels.shift();
            w.peels.push({x, y: -40, landed: false, life: 20, by: p.id});
        } else {
            if (w.crates.length >= 6)
                return;
            const Weapons = require('../public/weapons.js');
            const kind = Weapons.NAMES[Math.floor(Math.random() * Weapons.NAMES.length)];
            w.crates.push({x, y: -60, kind, landed: false, life: 22, vy: 150});
        }
        pendingEvents.push({type: 'bleacher', id: p.id, what: m.what === 'peel' ? 'peel' : 'crate', x: Math.round(x),
            y: Math.round(below.y), name: p.name});
        send(p.ws, {type: 'dropCd', t: DROP_EVERY});
    }

    // ---------------------------------------------------------------- Twist Cards (shared/twists/)
    // between rounds: 3 random cards, 5 seconds, everyone in the room votes (spectators too); the winner
    // shapes the next round
    function startCardVote(m) {
        const all = Object.keys(Registry.TWISTS).filter(k => k !== m.card);
        const options = shuffled(all).slice(0, 3);
        m.cardVote = {options, t: CARD_VOTE_FOR, by: new Map()};
        pendingEvents.push({type: 'cardVote', options});
    }

    function cardVoteTick(m, dt) {
        const v = m.cardVote;
        v.t -= dt;
        const voters = humans().filter(p => p.ws).length;
        if (v.t > 0 && v.by.size < voters)
            return;
        const counts = v.options.map((_, i) => [...v.by.values()].filter(x => x === i).length);
        const most = Math.max(...counts), tied = v.options.filter((_, i) => counts[i] === most);
        m.cardPick = pick(tied);
        m.cardVote = null;
        const t = Registry.TWISTS[m.cardPick];
        pendingEvents.push({type: 'cardPicked', key: t.key, name: t.name, icon: t.icon, votes: counts});
        m.phaseT = Math.max(m.phaseT, CARD_VOTE_FOR - 1.2);   // (everyone voted early: on with the next round)
    }

    function setPhase(phase) {
        match.phase = phase;
        match.phaseT = 0;
        match.count = null;
    }

    function endRound(forced) {
        const m = match;
        const standing = m.world.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone' && f.hp > 0);
        m.winner = forced !== undefined ? forced : standing.length === 1 ? standing[0].id : null;
        if (m.mode === 'arcade')
            return arcadeRoundEnd();
        let team = null;
        if (m.mode === 'team' || (plugin(m.mode) && plugin(m.mode).teams)) {   // the side still standing wins: a point each
            const sides = new Set(standing.map(f => f.team));
            team = forced !== undefined ? (m.teams && m.teams.get(forced)) || null : sides.size === 1 ? [...sides][0] : null;
            m.winner = team ? (standing.find(f => f.team === team) || {}).id || m.active.find(id => m.teams.get(id) === team) : null;
            for (const id of team ? m.active.filter(i => m.teams.get(i) === team && i !== m.winner) : [])
                m.roundWins.set(id, (m.roundWins.get(id) || 0) + 1);
        }
        if (m.winner)
            m.roundWins.set(m.winner, (m.roundWins.get(m.winner) || 0) + 1);
        const champ = m.world.fighters.find(f => f.id === m.winner);
        if (champ && champ.hp >= (champ.maxHp || P.C.HP) && m.mode !== 'bomb')      // not a scratch on them
            pendingEvents.push({type: 'callout', x: Math.round(champ.x), y: Math.round(champ.y - 130), text: 'PERFECT!'});
        if (m.mode === 'koth') {   // the loser goes to the back of the line; the winner stays
            const losers = m.active.filter(id => id !== m.winner);
            m.active = m.active.filter(id => id === m.winner);
            m.queue.push(...losers.filter(id => players.has(id)));
        }
        if (m.winner && m.roundWins.get(m.winner) >= m.target)
            m.champion = m.winner;
        if (m.predict && m.predict.size && m.winner) {     // the spectators' calls on the last two
            const right = [...m.predict].filter(([, pick_]) => pick_ === m.winner).map(([id]) => (players.get(id) || {}).name)
                .filter(Boolean);
            for (const [id, call] of m.predict) {         // Oracle streaks: right calls in a row
                const p = players.get(id);
                if (p)
                    p.oracle = call === m.winner ? (p.oracle || 0) + 1 : 0;
            }
            pendingEvents.push({type: 'predictResult', winner: m.winner, names: right, calls: m.predict.size});
        }
        if (m.shuffle && !m.champion)
            m.reshuffle = true;
        pendingEvents.push({type: 'roundEnd', winner: m.winner, champion: m.champion, round: m.round, team,
            stats: m.champion ? championStats(m) : null});
        setPhase(m.champion ? 'end' : 'ko');
        if (!m.champion && m.cards && !m.sandbox)
            startCardVote(m);
        roster();
    }

    // ---------------------------------------------------------------- 1P arcade
    // five opponents in a row, each harder; one round each; lose and it's over
    function startArcade(playerId) {
        match = {mode: 'arcade', map: P.ARENAS[0], world: null, phase: 'countdown', phaseT: 0, queue: [], active: [],
            target: 1, timeLimit: 0, clock: 0, weapons: sel.weapons, roundWins: new Map(), bomb: null, voteClock: 0,
            vote: null, round: 0, winner: null, champion: null, bestCombo: new Map(), finisher: null,
            arcade: {player: playerId, stage: 0, bot: addBot(Bot.LADDER[0]), t0: Date.now()}};
        scene = 'match';
        startRound();
        pendingEvents.push({type: 'match', mode: 'arcade', map: match.map,
            name: `STAGE 1 · ${Bot.STYLES[Bot.LADDER[0]].name.toUpperCase()}`});
    }

    function arcadeRoundEnd() {
        const m = match, a = m.arcade;
        const secs = Math.round((Date.now() - a.t0) / 1000);
        if (m.winner === a.player) {
            a.stage++;
            if (a.stage >= Bot.LADDER.length) {
                m.champion = a.player;
                pendingEvents.push({type: 'arcadeWin', time: secs});
                pendingEvents.push({type: 'roundEnd', winner: a.player, champion: a.player, stats: championStats(m)});
                return setPhase('end');
            }
            pendingEvents.push({type: 'stageClear', stage: a.stage, time: secs,
                next: Bot.STYLES[Bot.LADDER[a.stage]].name});
            return setPhase('clear');
        }
        const by = Bot.STYLES[Bot.LADDER[Math.min(a.stage, Bot.LADDER.length - 1)]].name;
        pendingEvents.push({type: 'gameOver', stage: a.stage + 1, by});
        setPhase('end');
    }

    function nextArcadeStage() {
        const m = match, a = m.arcade;
        players.delete(a.bot);
        a.bot = addBot(Bot.LADDER[a.stage]);
        a.t0 = Date.now();
        m.map = P.ARENAS[a.stage % P.ARENAS.length];
        m.world = null;                       // a new arena, health restored
        startRound();
        pendingEvents.push({type: 'match', mode: 'arcade', map: m.map,
            name: `STAGE ${a.stage + 1} · ${Bot.STYLES[Bot.LADDER[a.stage]].name.toUpperCase()}`});
    }

    // R in 1P: the round again, straight away (after the last round: the whole match, or the arcade stage)
    function restartSolo() {
        const m = match, fresh = m.phase === 'end' && !!m.arcade;
        if (fresh) {             // the run is over (won or lost): the ladder from the bottom
            players.delete(m.arcade.bot);
            Object.assign(m.arcade, {stage: 0, bot: addBot(Bot.LADDER[0]), t0: Date.now()});
            m.map = P.ARENAS[0];
            m.roundWins = new Map(); m.champion = null; m.round = 0;
            m.bestCombo = new Map(); m.finisher = null;
        } else if (m.phase === 'end') {
            m.roundWins = new Map(); m.champion = null; m.round = 0;
            m.bestCombo = new Map(); m.finisher = null;
        } else {
            m.round--;
        }
        if (m.mode === 'koth') {                         // (the one player and their bot, back in the ring)
            const all = [...new Set([...m.active, ...m.queue])].filter(id => players.has(id));
            m.active = all.slice(0, 2);
            m.queue = all.slice(2);
        }
        m.world = null;
        pendingEvents.push({type: 'restart'});
        startRound();
        if (fresh)
            pendingEvents.push({type: 'match', mode: 'arcade', map: m.map, name: `STAGE 1 · ${Bot.STYLES[Bot.LADDER[0]].name.toUpperCase()}`});
    }

    // the winner's card: rounds won and the best of the rest, the longest combo, the move that ended it
    const MOVE_NAMES = {jab: 'Jab', hook: 'Body Hook', straight: 'Straight', uppercut: 'Uppercut', airkick: 'Flying Kick',
        dive: 'Dive Kick', lunge: 'Lunging Straight', sweep: 'Low Sweep', pound: 'Ground Pound', grab: 'Throw',
        ledgekick: 'Ledge Hop Kick', rage: 'Rage Art',
        katana: 'Katana', bat: 'Home-Run Bat', laser: 'Laser Blaster', grenade: 'Bouncy Bomb', thrown: 'Thrown Weapon'};

    function championStats(m) {
        const wins = m.roundWins.get(m.champion) || (m.mode === 'arcade' ? m.arcade.stage : 0);
        const others = [...m.roundWins].filter(([id]) => id !== m.champion).map(([, n]) => n);
        const finisher = m.finisher && m.finisher.by === m.champion ? MOVE_NAMES[m.finisher.kind] || 'Knockout' : 'Knockout';
        const stats = {rounds: `${wins}-${others.length ? Math.max(...others) : 0}`, combo: m.bestCombo.get(m.champion) || 1,
            finisher};
        if (m.mode === 'team' && m.teams) {              // the whole winning side takes the podium
            const team = m.teams.get(m.champion);
            stats.squad = {team, names: [...m.teams].filter(([id, t]) => t === team && players.has(id))
                .map(([id]) => players.get(id).name), ids: [...m.teams].filter(([id, t]) => t === team && players.has(id))
                .map(([id]) => id)};
        }
        return stats;
    }

    function backToLobby() {
        scene = 'lobby';
        match = null;
        lobby = newLobby();
        for (const p of players.values()) {
            if (p.bot) {
                players.delete(p.id);
            } else {
                p.near = undefined;           // (so they're told afresh which station they're at)
                lobbySpawn(p);
            }
        }
        pendingEvents.push({type: 'lobby'});
        roster();
    }

    // Bomb Tag: a bomb on someone; a punch passes it on; at zero it goes off
    function bombTick(dt) {
        const m = match, w = m.world;
        const alive = w.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone');
        if (!m.bomb) {
            if (alive.length < 2)
                return;
            const carrier = alive[Math.floor(Math.random() * alive.length)];
            m.bomb = {id: carrier.id, t: BOMB_FUSE, passCd: 0};
            pendingEvents.push({type: 'bomb', id: carrier.id});
        }
        const b = m.bomb;
        b.t -= dt * w.timeScale;
        b.passCd = Math.max(0, b.passCd - dt);
        for (const e of w.events) {
            if (e.type === 'hit' && e.by === b.id && e.on !== b.id && b.passCd <= 0) {
                b.id = e.on;
                b.passCd = 0.6;          // no passing straight back
                pendingEvents.push({type: 'bombpass', from: e.by, to: e.on});
            }
        }
        const carrier = w.fighters.find(f => f.id === b.id);
        if (!carrier || carrier.st === 'ko' || carrier.st === 'gone') {
            m.bomb = null;
            return;
        }
        if (Math.floor(b.t) !== Math.floor(b.t + dt))
            pendingEvents.push({type: 'tick', t: Math.ceil(b.t)});
        if (b.t <= 0) {
            P.explode(w, carrier.x, carrier.y - 50, 300, 1300, carrier);
            P.knockOut(w, carrier, null);
            m.bomb = null;
        }
    }

    // ---------------------------------------------------------------- the crowd's vote
    function hazards(dt) {
        const m = match, w = m.world;
        if (m.mode === 'bomb' || !m.hazardsOn)
            return;
        if (m.vote) {
            m.vote.t -= dt;
            if (m.vote.t <= 0) {
                const [a, b] = m.vote.options;
                const ca = m.vote.ballots.filter(v => v === 0).length, cb = m.vote.ballots.length - ca;
                const pick = ca === cb ? (Math.random() < 0.5 ? a : b) : ca > cb ? a : b;
                w.hazard = pick;
                w.hazardT = HAZARD_FOR;
                w.anvilT = 0;
                pendingEvents.push({type: 'hazard', hazard: pick, name: P.HAZARDS[pick], votes: [ca, cb]});
                m.vote = null;
                m.voteClock = 0;
            }
            return;
        }
        if (w.hazard)
            return;
        m.voteClock += dt;
        if (m.voteClock >= VOTE_EVERY) {
            const options = P.VOTE_PAIRS[Math.floor(Math.random() * P.VOTE_PAIRS.length)];
            const voters = m.mode === 'koth' ? m.queue.filter(id => players.has(id) && !players.get(id).bot) :
                humans().map(p => p.id);
            m.vote = {options, t: VOTE_FOR, ballots: [], by: new Map(), voters};
            pendingEvents.push({type: 'vote', options, names: options.map(o => P.HAZARDS[o])});
        }
    }

    function lobbyTick(dt) {
        const inputs = {};
        for (const p of players.values())
            inputs[p.id] = p.input;
        lobby.events = [];
        P.step(lobby, inputs, dt);
        pendingEvents.push(...lobby.events);
        for (const e of lobby.events) {
            if (e.type === 'climb') {
                const name = (players.get(e.id) || {}).name || '?', mine = climbBoard.find(r => r.name === name);
                if (!mine || e.t < mine.t) {
                    climbBoard = [...climbBoard.filter(r => r.name !== name), {t: e.t, name}].sort((a, b) => a.t - b.t).slice(0, 5);
                    if (climbBoard[0].name === name && climbBoard[0].t === e.t)
                        pendingEvents.push({type: 'record', t: e.t, name});
                }
            }
        }
        // the goal against the right wall: the ball over the line scores, then comes back after 1.5 s
        const b = lobby.ball;
        if (b && b.goalT !== undefined) {
            b.goalT -= dt;
            Object.assign(b, {x: 1570, y: 760, vx: 0, vy: 0});
            if (b.goalT <= 0) {
                delete b.goalT;
                Object.assign(b, {x: P.W / 2 - 120, y: 360, vx: 0, vy: 0});     // a soft drop in the middle
            }
        } else if (b && b.x >= 1540 && b.y >= 650) {
            lobbyGoals++;
            b.goalT = 1.5;
            pendingEvents.push({type: 'goal', x: 1560, y: 720, goals: lobbyGoals, by: b.by || null});
        }
        // the stations: each player is told which one they stand at (the page shows its prompt)
        const st = P.MAPS.lobby.stations;
        for (const f of lobby.fighters) {
            const p = players.get(f.id);
            if (!p)
                continue;
            const near = Object.keys(st).find(k => k !== 'dummy' && Math.abs(f.x - st[k].x) < STATION_REACH &&
                Math.abs(f.y - st[k].y) < 120) || null;
            if (near !== p.near) {
                p.near = near;
                send(p.ws, {type: 'near', station: near});
            }
        }
    }

    function matchTick(dt) {
        const m = match;
        if (m.paused)                         // 1P, menu open: the whole match holds still
            return;
        m.phaseT += dt;
        ensureBot();
        if (m.phase === 'waiting') {
            if ((m.mode === 'koth' ? m.active.length + m.queue.length : fightersIds().length) >= 2 && m.phaseT > 0.5)
                startRound();
        } else if (m.phase === 'countdown') {
            // the one countdown: GET READY while the stage loads (0.5 s), then 3, 2, 1, FIGHT!, each announced
            // from here, so every browser plays the same chime on the same tick
            const n = m.phaseT < GET_READY ? 4 : 3 - Math.floor(m.phaseT - GET_READY);
            if (n <= 0) {
                setPhase('fight');
                pendingEvents.push({type: 'count', n: 0, text: 'FIGHT!'});
            } else if (n <= 3 && n !== m.count) {
                m.count = n;
                pendingEvents.push({type: 'count', n});
            }
        } else if (m.phase === 'ko') {
            if (m.cardVote)
                cardVoteTick(m, dt);
            if (m.phaseT >= (m.cardVote || m.cardPick ? CARD_VOTE_FOR + 0.6 : 3))
                startRound();
        } else if (m.phase === 'clear') {
            if (m.phaseT >= 3.5)
                nextArcadeStage();
        } else if (m.phase === 'end') {
            if (m.phaseT >= 7.5)                 // the K.O., then the winner's card with its countdown
                return backToLobby();
        }
        const w = m.world;
        for (const f of w.fighters) {
            const p = players.get(f.id);
            if (p && p.bot)
                p.input.k = m.phase === 'fight' ? Bot.think(f, w, p.bot.style, p.bot.mem, dt) : 0;
        }
        const inputs = {};
        for (const p of players.values())
            inputs[p.id] = m.phase === 'fight' ? p.input : {k: 0, aim: null};
        w.events = [];
        w.hold = m.phase !== 'fight';         // (islands don't crumble and tiles don't shuffle during the countdown)
        P.step(w, inputs, dt);
        for (const e of w.events) {           // for the winner's card: the best combo, the finishing blow
            if (e.type === 'combo')
                m.bestCombo.set(e.by, Math.max(m.bestCombo.get(e.by) || 0, e.n));
            if (e.type === 'ko' && e.by !== null && e.by !== undefined)
                m.finisher = {by: e.by, kind: e.kind};
        }
        if (m.phase === 'fight') {
            if (m.mode === 'bomb')
                bombTick(dt);
            const card = m.card && Registry.TWISTS[m.card];
            if (card && card.tick)
                card.tick(w, dt);
            const def = plugin(m.mode);
            const points = def && def.goal;
            if (def)
                pluginTick(m, def, dt);
            const standing = w.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone');
            const sides = new Set(standing.map(f => f.team || f.id));   // (Team Brawl: one team left ends it)
            if (!points && sides.size <= 1 && w.fighters.length >= 2 && !w.koWait)
                w.koWait = 1.2;              // let the K.O. play out before the round ends
            if (w.koWait) {
                w.koWait -= dt;
                if (w.koWait <= 0) {
                    w.koWait = 0;
                    endRound();
                }
            }
            // the round timer: at zero, the most health wins
            m.clock += dt;
            if (points && m.timeLimit && m.clock >= m.timeLimit && m.phase === 'fight') {
                const best = [...m.ms.pts].sort((a, b) => b[1] - a[1]);
                pendingEvents.push({type: 'timeup'});
                endRound(best.length && (best.length === 1 || best[0][1] > best[1][1]) ? best[0][0] : null);
            } else if (m.timeLimit && m.clock >= m.timeLimit && m.phase === 'fight' && !w.koWait && m.mode !== 'bomb') {
                const standing = w.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone').sort((a, b) => b.hp - a.hp);
                const best = standing.length && (standing.length === 1 || standing[0].hp > standing[1].hp) ? standing[0].id : null;
                pendingEvents.push({type: 'timeup'});
                endRound(best);
            }
            if (m.mode !== 'arcade')
                hazards(dt);
        }
        pendingEvents.push(...w.events);
    }

    // ---------------------------------------------------------------- snapshots
    const r1 = v => Math.round(v * 10) / 10;

    function snapshot() {
        const w = scene === 'lobby' ? lobby : match.world;
        const m = match;
        const bomb = m && m.bomb;
        return {
            type: 's', n: ++snapSeq, scene, map: w.map, host: hostId(), ts: r1(w.timeScale),
            sel, ready: humans().length, max: MAX_PLAYERS, starting: null,
            ph: m ? m.phase : 'lobby', pt: m ? r1(m.phaseT) : 0, mode: m ? m.mode : null, round: m ? m.round : 0,
            winner: m ? m.winner : null, champion: m ? m.champion : null,
            hz: w.hazard, hzT: r1(w.hazardT),
            vote: m && m.vote ? {o: m.vote.options, t: r1(m.vote.t), c: [m.vote.ballots.filter(v => v === 0).length,
                m.vote.ballots.filter(v => v === 1).length], v: m.vote.voters} : null,
            bomb: bomb ? {id: bomb.id, t: r1(bomb.t)} : null,
            beam: w.beam ? {ph: w.beam.phase, x: Math.round(w.beam.x), n: r1(w.beam.next)} : null,
            pl: w.plats.map(p => [p.alive ? 1 : 0, p.breaking > 0 ? 1 : 0, p.load > 0 ? r1(p.load / (p.crumbleAfter || 1.6)) : 0,
                p.solid ? p.hp : 0, Math.round(p.x), Math.round(p.y), p.heat || 0]),
            belt: w.belts ? {d: w.belts.dir, w: w.belts.warned} : null,
            deb: w.debris && w.debris.length ? w.debris.map(d => [Math.round(d.x), Math.round(d.y)]) : null,
            twist: m && m.twist ? TWISTS[m.twist] : m && m.card ? Registry.TWISTS[m.card].name : null, nodes: w.nodes ? w.nodes.map(n => [n.x, n.y, n.r]) : null,
            out: m && m.world ? m.world.fighters.filter(f => !f.dummy && (f.st === 'ko' || f.st === 'gone')).map(f => f.id) : [],
            pred: m && m.phase === 'fight' && m.world && m.world.fighters.some(f => f.st === 'ko' || f.st === 'gone') &&
                m.world.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone' && !f.dummy).length === 2 ?
                m.world.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone' && !f.dummy).map(f => f.id) : null,
            ball: w.ball ? [Math.round(w.ball.x), Math.round(w.ball.y)] : null,
            lavaY: w.lavaY !== null ? Math.round(w.lavaY) : null,
            tunnel: w.tunnel ? {x: w.tunnel.x === null ? null : Math.round(w.tunnel.x), warn: !!w.tunnel.warned} : null,
            heat: w.floorLava ? {hot: r1(w.hot), next: r1(w.hotT)} : null,
            f: w.fighters.filter(f => f.st !== 'gone').map(f => [
                f.id, Math.round(f.x), Math.round(f.y), Math.round(f.vx), Math.round(f.vy), f.face, Math.ceil(f.hp), f.st,
                f.atk ? f.atk.kind : 0, f.atk ? r1(f.atk.t / f.atk.move.dur) : f.mantle ? r1(f.mp || 0) : 0, f.combo,
                f.inv > 0 ? 1 : 0, f.shield > 0 ? 1 : 0, r1(f.spin), f.ground ? 1 : 0,
                f.atk && f.atk.dir ? r1(f.atk.dir.y) : 0, f.weapon ? f.weapon.kind : 0, f.weapon ? f.weapon.uses : 0,
                f.ghost ? 1 : 0, f.climbStart !== undefined ? Math.round((w.time - f.climbStart) * 100) / 100 : -1,
                f.team || 0, (P.raging(w, f) ? 1 : 0) | (f.overdrive ? 2 : 0) | (f.jugg ? 4 : 0) |
                    (m && m.ms && m.ms.crown && m.ms.crown.holder === f.id ? 8 : 0) | ((players.get(f.id) || {}).away ? 16 : 0), Math.round(f.maxHp || 100),
                Math.round(f.rage || 0), (p => p ? p.input.n || 0 : 0)(players.get(f.id))]),
            chrono: w.chrono ? w.chrono.phase : null,
            goals: lobbyGoals, record: climbBoard[0] || null, board: climbBoard, ballOut: !!(w.ball && w.ball.goalT !== undefined),
            cr: w.crates.map(c => [Math.round(c.x), Math.round(c.y), c.kind, c.landed ? 1 : 0]),
            sh: w.shots.map(s => [Math.round(s.x), Math.round(s.y), s.kind, Math.round(s.vx)]),
            tl: m && m.timeLimit ? Math.max(0, Math.ceil(m.timeLimit - m.clock)) : null,
            arcade: m && m.arcade ? {stage: m.arcade.stage + 1, of: Bot.LADDER.length, player: m.arcade.player,
                t: Math.round((Date.now() - m.arcade.t0) / 1000)} : null,
            target: m ? m.target : sel.target, version: VERSION, sandbox: !!(m && m.sandbox), paused: !!(m && m.paused),
            an: w.anvils.map(a => [Math.round(a.x), Math.round(a.y)]),
            pe: w.peels && w.peels.length ? w.peels.map(b => [Math.round(b.x), Math.round(b.y)]) : null,
            ms: m && m.ms ? Object.assign({pts: [...m.ms.pts].map(([id, n]) => [id, Math.floor(n)]),
                goal: (plugin(m.mode) || {}).goal || 0}, plugin(m.mode).state ? plugin(m.mode).state(modeCtx(m)) : {}) : null,
            cv: m && m.cardVote ? {o: m.cardVote.options, t: r1(m.cardVote.t),
                c: m.cardVote.options.map((_, i) => [...m.cardVote.by.values()].filter(x => x === i).length)} : null,
            card: m && m.card ? m.card : null,
            storm: w.storm ? [Math.round(w.storm.l), Math.round(w.storm.r)] : null,
            q: m ? m.queue : [], act: m ? m.active : [],
            wins: m ? [...m.roundWins] : [],
            ev: pendingEvents,
        };
    }

    // ---------------------------------------------------------------- sockets
    const clean = s => String(s || '').replace(/[^\p{L}\p{N} _.\-!?]/gu, '').trim().slice(0, 16);

    // 👥 Local 2P: a second human fighter played from the same browser (its keys arrive as 'in2')
    function addGuest(owner) {
        const id = nextId++;
        const used = new Set(humans().map(p => p.color));
        const color = COLOR_VALUES.find(c => !used.has(c)) || COLOR_VALUES[id % COLOR_VALUES.length];
        const g = {id, ws: null, name: `${owner.name} 2`.slice(0, 16), color, gear: {hat: null, trail: 'ghost'},
            joined: Date.now(), input: {k: 0, aim: null}, guestOf: owner.id};
        players.set(id, g);
        lobbySpawn(g);
        roster();
    }

    function removePlayer(id) {
        for (const g of [...players.values()].filter(o => o.guestOf === id))
            removePlayer(g.id);
        players.delete(id);
        if (match && (match.arcade || match.sandbox) && (match.arcade || match.sandbox).player === id) {   // the solo player left
            backToLobby();
            return roster();
        }
        lobby.fighters = lobby.fighters.filter(f => f.id !== id);
        if (match) {
            match.queue = match.queue.filter(q => q !== id);
            const wasActive = match.active.includes(id);
            match.active = match.active.filter(a => a !== id);
            match.world.fighters = match.world.fighters.filter(f => f.id !== id);
            if (match.bomb && match.bomb.id === id)
                match.bomb = null;
            if (wasActive && (match.phase === 'fight' || match.phase === 'countdown'))
                endRound();
            if (!humans().length)
                backToLobby();
        }
        if (!humans().length)
            room.emptySince = Date.now();
        roster();
    }

    // a colour belongs to one player at a time: freed when they change or leave
    const colorOwner = color => [...players.values()].find(p => p.color === color && !p.bot);

    function applyLook(p, m) {
        if (COLOR_VALUES.includes(m.color) && m.color !== p.color) {
            const owner = colorOwner(m.color);
            if (owner && owner !== p && m.restore) {   // a saved colour someone already wears: keep the free one given
                send(p.ws, {type: 'colorAssigned', color: p.color, remapped: true, wanted: m.color});
            } else if (owner && owner !== p) {
                send(p.ws, {type: 'colorTaken', color: m.color, by: owner.name});
            } else {
                p.color = m.color;
                pendingEvents.push({type: 'colorClaimed', id: p.id, color: m.color});
            }
        }
        const name = clean(m.name);
        if (name)
            p.name = name;
        // only what was sent changes (a name alone keeps your hat)
        if ('hat' in m)
            p.gear = Object.assign({}, p.gear, {hat: m.hat in P.HATS ? m.hat : null});
        if ('trail' in m && m.trail in P.TRAILS)
            p.gear = Object.assign({}, p.gear, {trail: m.trail});
        for (const w of [lobby, match && match.world]) {
            const f = w && w.fighters.find(o => o.id === p.id);
            if (f)
                Object.assign(f, {name: p.name, color: p.color, gear: p.gear});
        }
        roster();
    }

    // a socket arrives: a new player, a spectator (the room is full), or someone coming back with their token
    function join(ws, req, q = {}) {
        const addr = (req && req.socket && req.socket.remoteAddress) || '?';
        const token = typeof q.token === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(q.token) ? q.token : null;
        let me = token ? [...players.values()].find(p => p.token === token && !p.bot) : null;
        if (me) {                                   // back from a Wi-Fi drop or a locked screen: the same stickman
            if (me.ws && me.ws !== ws) {
                try { me.ws.close(4001, 'replaced'); } catch { /* already gone */ }
            }
            me.ws = ws;
            me.away = null;
        } else {
            const full = humans().filter(p => !p.spectator).length >= Math.min(MAX_PLAYERS, sel.limit);
            if (full && (q.noSpectate || humans().filter(p => p.spectator).length >= MAX_SPECTATORS)) {
                send(ws, {type: 'full'});
                return ws.close(4002, 'full');
            }
            // you arrive in the lobby at once, as "Player N" in a free colour (or, if the room is full, on the balcony)
            const id = nextId++;
            const used = new Set(humans().map(p => p.color));
            const color = COLOR_VALUES.find(c => !used.has(c)) || COLOR_VALUES[id % COLOR_VALUES.length];
            me = {id, ws, name: `Player ${id}`, color, gear: {hat: 'bandana', trail: 'ghost'}, joined: Date.now(),
                input: {k: 0, aim: null, n: 0}, token: token || newToken(), spectator: full};
            players.set(id, me);
            if (me.spectator)
                pendingEvents.push({type: 'spectator', id});
            else if (scene === 'lobby')
                lobbySpawn(me);
            else if (match.mode === 'koth')
                match.queue.push(id);
        }
        const id = me.id;
        me.bin = !!q.bin;
        me.needKey = true;                          // (binary clients: a full keyframe first, then deltas)
        room.emptySince = null;
        send(ws, {type: 'welcome', id, colors: P.COLORS, hats: P.HATS, trails: P.TRAILS, modes: allModes(),
            maps: P.ARENAS.map(k => [k, P.MAPS[k].name]), choices: CHOICES, version: VERSION,
            room: code, token: me.token, spectator: !!me.spectator, presets: Registry.PRESET_LIST,
            // (the 1P sandbox's line-up per difficulty, by name: the window shows who you'd be renaming)
            sandboxBots: Object.fromEntries(Object.entries(SANDBOX.level).map(([k, v]) => [k, v.map(s => Bot.STYLES[s].name)]))});
        roster();
        let budget = 120, last = Date.now();
        ws.on('message', raw => {
            try {
                onMessage(raw);
            } catch (e) {
                console.error(`[!] a message from player ${id} failed: ${e.message}`);
            }
        });
        const onMessage = raw => {
            const now = Date.now();
            budget = Math.min(120, budget + (now - last) * 0.12);    // at most ~120 messages a second
            last = now;
            if (--budget < 0)
                return;
            let m;
            try {
                m = JSON.parse(raw);
            } catch {
                return;
            }
            if (!m || typeof m !== 'object')
                return;
            const isHost = id === hostId();
            if (m.t === 'in') {
                me.input.k = (m.k | 0) & 2047;
                me.input.aim = typeof m.aim === 'number' && isFinite(m.aim) ? m.aim : null;
                me.input.n = (m.n | 0) >>> 0;              // (the client's input number: echoed back for its prediction)
            } else if (m.t === 'ping') {
                send(ws, {type: 'pong', c: typeof m.c === 'number' ? m.c : 0});
            } else if (m.t === 'in2') {                       // the local second player's keys (same keyboard)
                const g = [...players.values()].find(o => o.guestOf === id);
                if (g) {
                    g.input.k = (m.k | 0) & 2047;
                    g.input.aim = null;
                }
            } else if (m.t === 'local' && scene === 'lobby') {   // 👥 Local 2P: a second fighter on this keyboard
                const g = [...players.values()].find(o => o.guestOf === id);
                if (m.on && !g && humans().length < Math.min(MAX_PLAYERS, sel.limit))
                    addGuest(me);
                else if (!m.on && g)
                    removePlayer(g.id);
            } else if (m.t === 'stamp' && match && match.phase === 'fight' && ['clutch', 'parry', 'calculated'].includes(m.s) &&
                now - (me.lastStamp || 0) > 1200 && !match.world.fighters.some(f => f.id === id && f.st !== 'ko' && f.st !== 'gone')) {
                me.lastStamp = now;                          // (only from the balcony: someone who's out of the round)
                pendingEvents.push({type: 'stamp', id, s: m.s});
            } else if (m.t === 'predict' && match && match.phase === 'fight') {
                const standing = match.world.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone');
                if (standing.length === 2 && !standing.some(f => f.id === id) && standing.some(f => f.id === m.id))
                    match.predict.set(id, m.id);
            } else if (m.t === 'card' && match && match.cardVote && [0, 1, 2].includes(m.o)) {
                match.cardVote.by.set(id, m.o);              // (a change of mind just replaces the vote)
            } else if (m.t === 'drop' && match && match.phase === 'fight' && typeof m.x === 'number' && isFinite(m.x) &&
                (me.spectator || !match.world.fighters.some(f => f.id === id && f.st !== 'ko' && f.st !== 'gone'))) {
                bleacherDrop(me, m);
            } else if (m.t === 'look') {
                applyLook(me, m);
            } else if (m.t === 'ghost' || m.t === 'spar') {
                // in the wardrobe, or sparring the practice bot (in their own browser): untouchable in the lobby
                me[m.t] = !!m.on;
                const f = lobby.fighters.find(o => o.id === id);
                if (f)
                    f.ghost = !!(me.ghost || me.spar);
                roster();
            } else if (m.t === 'emoji' && EMOJIS.includes(m.e)) {
                if (now - (me.lastEmoji || 0) > 250) {
                    me.lastEmoji = now;
                    pendingEvents.push({type: 'emoji', e: m.e, color: me.color});
                }
            } else if (m.t === 'vote' && match && match.vote && (m.o === 0 || m.o === 1) &&
                match.vote.voters.includes(id) && !match.vote.by.has(id)) {
                match.vote.by.set(id, m.o);
                match.vote.ballots.push(m.o);
            } else if (m.t === 'settings' && isHost && scene === 'lobby' && typeof m.key === 'string' &&
                Object.hasOwn(CHOICES, m.key) && CHOICES[m.key].includes(m.value)) {   // (own keys only: not "toString")
                sel[m.key] = m.value;                      // everyone's wall screen shows it next tick
                if (m.key === 'preset')                    // a preset: its whole bundle of settings at once
                    Object.assign(sel, Registry.PRESETS[m.value].sel);
                pendingEvents.push({type: 'console'});
            } else if (m.t === 'arcade' && isHost && scene === 'lobby') {
                startArcade(id);
            } else if (m.t === 'sandbox' && isHost && scene === 'lobby' &&
                humans().length === 1 && Object.hasOwn(SANDBOX.mode, m.mode) && Object.hasOwn(SANDBOX.level, m.level) &&
                Object.hasOwn(SANDBOX.crates, m.crates) && CHOICES.map.includes(m.map) && CHOICES.target.includes(m.target) &&
                [1, 2, 3].includes(m.bots)) {
                startSandbox(id, m);
            } else if (m.t === 'pause' && scene === 'match' && (match.sandbox || match.arcade) &&
                (match.sandbox || match.arcade).player === id) {
                match.paused = !!m.on;               // (only a 1P match: with others in the room it goes on)
            } else if (m.t === 'restart' && scene === 'match' && (match.sandbox || match.arcade) &&
                (match.sandbox || match.arcade).player === id && ['countdown', 'fight', 'ko', 'end'].includes(match.phase)) {
                match.paused = false;
                restartSolo();
            } else if (m.t === 'console' && isHost && scene === 'lobby' && (me.near === 'console' || m.do === 'start')) {
                // the host's console: Q cycles the mode, Tab the map, Start starts
                if (m.do === 'mode') {
                    sel.mode = CHOICES.mode[(CHOICES.mode.indexOf(sel.mode) + 1) % CHOICES.mode.length];
                } else if (m.do === 'map') {
                    sel.map = CHOICES.map[(CHOICES.map.indexOf(sel.map) + 1) % CHOICES.map.length];
                } else if (m.do === 'start') {
                    // straight onto the stage: the match's own countdown is the only one. Random and Shuffle are
                    // settled here, before anyone is told
                    const picked = resolvePick();
                    pendingEvents.push({type: 'starting', mode: picked.mode, map: picked.map});
                    startMatch(picked);
                    return;
                }
                pendingEvents.push({type: 'console'});
            } else if (m.t === 'feedback' && Object.hasOwn(FEEDBACK, m.category) && typeof m.text === 'string') {
                const why = Feedback.submit(me, addr, m.category, m.text);
                send(ws, why ? {type: 'feedbackRefused', why} : {type: 'feedbackSaved'});
            } else if (m.t === 'lobby' && isHost && scene === 'match') {
                backToLobby();
            }
        };
        ws.on('close', closeCode => {
            try {
                onClose(closeCode);
            } catch (e) {
                console.error(`[!] room ${code}: player ${id} leaving failed: ${e.stack}`);
            }
        });
        const onClose = closeCode => {
            if (me.ws !== ws)                       // (replaced by a newer socket: nothing to do)
                return;
            me.ws = null;
            // a clean leave (closed on purpose) goes at once; a dropped connection (Wi-Fi, a locked phone, a
            // reload) keeps the stickman, its score and its place for RECONNECT_GRACE seconds
            if (closeCode === 1000 || closeCode === 1005 || closeCode === 4000 || !players.has(id)) {
                removePlayer(id);
            } else {
                me.away = Date.now();
                me.input = {k: 0, aim: null, n: me.input.n || 0};
                pendingEvents.push({type: 'away', id});
                roster();
            }
        };
    }

    // ---------------------------------------------------------------- the room's clock
    // the simulation runs at a fixed 60 Hz (deterministic, the same step every time); snapshots go out at 30 Hz
    function simulate(dt) {
        const host = hostId();
        if (host !== lastHost) {
            if (lastHost !== null && host !== null)
                pendingEvents.push({type: 'host', id: host});
            lastHost = host;
        }
        if (scene === 'lobby')
            lobbyTick(dt);
        else
            matchTick(dt);
        // players who dropped and never came back
        const now = Date.now();
        for (const p of [...players.values()]) {
            if (p.away && now - p.away > RECONNECT_GRACE * 1000)
                removePlayer(p.id);
        }
    }

    let prevSnap = null, snapSeq = 0;
    function publish() {
        // (frozen as plain data: the live state, such as the settings or the queue, changes in place, and the next
        // delta must compare against what was really sent)
        let json = JSON.stringify(snapshot());
        const s = JSON.parse(json);
        pendingEvents = [];
        let keyBin = null, deltaBin = null;
        const bytes = {json: 0, bin: 0};
        for (const p of players.values()) {
            const ws = p.ws;
            if (!ws || ws.readyState !== 1)
                continue;
            if (!p.bin) {
                ws.send(json);
                bytes.json += json.length;
                continue;
            }
            if (ws.bufferedAmount > BACKLOG) {       // a congested link: skip it, and resync with a keyframe later
                p.needKey = true;
                continue;
            }
            let buf;
            if (p.needKey || !prevSnap) {
                buf = keyBin = keyBin || Codec.encode({k: 1, s});
                p.needKey = false;
            } else {
                buf = deltaBin = deltaBin || Codec.encode({d: Delta.diff(prevSnap, s)});
            }
            ws.send(buf);
            bytes.bin += buf.length;
        }
        prevSnap = s;
        room.lastBytes = bytes;
    }

    Object.assign(room, {
        join, simulate, publish,
        humans: () => humans().filter(p => !p.away).length,
        size: () => players.size,
        info: () => ({code, players: humans().filter(p => !p.spectator).length, spectators: humans().filter(p => p.spectator).length,
            scene, mode: match ? match.mode : null, max: Math.min(MAX_PLAYERS, sel.limit)}),
        close() {
            for (const p of players.values()) {
                if (p.ws)
                    try { p.ws.close(4003, 'room closed'); } catch { /* gone */ }
            }
            players.clear();
        },
    });
    return room;
}

module.exports = {createRoom, MAX_PLAYERS};
