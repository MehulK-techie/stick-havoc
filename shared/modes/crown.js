// Crown Hunt: hold the glowing crown to score. The carrier is marked and a little slower; any hit knocks it loose.
'use strict';
module.exports = {
    key: 'crown', name: 'Crown Hunt', icon: '👑',
    blurb: 'Grab the crown and hold it: 1 point a second. Any hit on the carrier knocks it loose.',
    goal: 25, respawn: 2, noDamage: true, shuffleWeight: 2,
    setup({w, ms, api}) {
        const [x, y] = api.center();
        ms.crown = {x, y: y - 40, vy: 0, holder: null, cd: new Map()};
    },
    tick({w, ms, api}, dt) {
        const c = ms.crown;
        const holder = c.holder !== null && w.fighters.find(f => f.id === c.holder && f.st !== 'ko' && f.st !== 'gone');
        if (c.holder !== null && !holder)
            drop(c, c.x, c.y);
        if (holder) {
            c.x = holder.x; c.y = holder.y - 120;
            holder.slow = 0.88;                          // (the carrier is a step slower)
            api.addPoints(holder.id, dt);
        } else {
            const below = api.surfaceBelow(c.x, c.y);
            c.vy = Math.min(900, c.vy + 1800 * dt);
            const ny = c.y + c.vy * dt;
            if (below && ny >= below.y - 14) {
                c.y = below.y - 14; c.vy = c.vy > 200 ? -c.vy * 0.35 : 0;
            } else {
                c.y = ny;
            }
            if (c.y > 1000)                              // (fell off the world: back to the middle)
                Object.assign(c, {x: api.center()[0], y: 100, vy: 0});
            for (const [id, t] of c.cd)
                c.cd.set(id, t - dt);
            const f = w.fighters.find(o => o.st !== 'ko' && o.st !== 'gone' && !(c.cd.get(o.id) > 0) &&
                Math.abs(o.x - c.x) < 40 && Math.abs(o.y - 50 - c.y) < 70);
            if (f) {
                c.holder = f.id;
                api.event({type: 'crownTake', id: f.id, x: Math.round(f.x), y: Math.round(f.y - 120)});
            }
        }
        for (const f of w.fighters)
            if (f.id !== c.holder) f.slow = 1;
    },
    hit({w, ms, api}, e) {                               // a hit on the carrier knocks the crown loose
        const c = ms.crown;
        if (c.holder !== e.on)
            return;
        const f = w.fighters.find(o => o.id === e.on);
        c.cd.set(e.on, 0.8);
        drop(c, f ? f.x : c.x, f ? f.y - 120 : c.y);
        c.vy = -500;
        api.event({type: 'crownDrop', id: e.on, by: e.by, x: Math.round(c.x), y: Math.round(c.y)});
    },
    state({ms}) {
        const c = ms.crown;
        return {crown: [Math.round(c.x), Math.round(c.y), c.holder === null ? 0 : c.holder]};
    },
};

function drop(c, x, y) {
    c.holder = null; c.x = x; c.y = y; c.vy = 0;
}
