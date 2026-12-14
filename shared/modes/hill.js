// King of the Hill (zone): a capture zone that moves around the map. Stand in it alone to score.
'use strict';
const MOVE_EVERY = 15;
module.exports = {
    key: 'hill', name: 'King of the Hill', icon: '⛰️',
    blurb: 'A glowing zone moves every 15 s. Stand in it alone to score; share it and nobody does.',
    goal: 20, respawn: 2, noDamage: true, shuffleWeight: 2,
    setup({ms, api}) {
        ms.zone = {t: MOVE_EVERY, i: -1};
        place(ms.zone, api);
    },
    tick({w, ms, api}, dt) {
        const z = ms.zone;
        z.t -= dt;
        if (z.t <= 0) {
            place(z, api);
            z.t = MOVE_EVERY;
            api.event({type: 'zoneMove', x: Math.round(z.x), y: Math.round(z.y)});
        }
        const inside = w.fighters.filter(f => f.st !== 'ko' && f.st !== 'gone' && !f.dummy && f.ground &&
            f.x > z.x - z.w / 2 && f.x < z.x + z.w / 2 && Math.abs(f.y - z.y) < 6);
        const sides = new Set(inside.map(f => f.team || f.id));
        z.owner = sides.size === 1 ? inside[0].id : null;
        z.contested = sides.size > 1;
        if (z.owner !== null)
            api.addPoints(z.owner, dt);
    },
    state({ms}) {
        const z = ms.zone;
        return {zone: [Math.round(z.x), Math.round(z.y), z.w, z.owner === null ? 0 : z.owner, z.contested ? 1 : 0,
            Math.ceil(z.t)]};
    },
};

// a new spot: a different wide, safe top each time
function place(z, api) {
    const tops = api.tops().filter(p => p.w >= 180);
    if (!tops.length)
        return Object.assign(z, {x: 800, y: 800, w: 240});
    let i = Math.floor(Math.random() * tops.length);
    if (tops.length > 1 && i === z.i)
        i = (i + 1) % tops.length;
    const p = tops[i];
    const w = Math.min(260, p.w - 20);
    Object.assign(z, {i, w, x: p.x + p.w / 2, y: p.y});
}
