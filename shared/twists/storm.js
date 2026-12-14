// Shrinking Storm: walls of static close in from both sides; outside them you're pushed in and hurt.
'use strict';
module.exports = {key: 'storm', name: 'Shrinking Storm', icon: '🌪️', blurb: 'The arena closes in from both sides.',
    apply(w) { w.storm = {l: 0, r: 1600, min: 520, delay: 8, speed: 14}; },
    tick(w, dt) {
        const s = w.storm;
        if (!s || w.hold)
            return;
        if (s.delay > 0) {
            s.delay -= dt;
            return;
        }
        if (s.r - s.l > s.min) {
            s.l += s.speed * dt;
            s.r -= s.speed * dt;
        }
        for (const f of w.fighters) {
            if (f.st === 'ko' || f.st === 'gone' || f.dummy)
                continue;
            const out = f.x < s.l ? 1 : f.x > s.r ? -1 : 0;
            if (!out)
                continue;
            f.vx += out * 1400 * dt;
            if (!w.noDamage)
                f.hp = Math.max(1, f.hp - 6 * dt);
        }
    },
    state(w) { return w.storm ? [Math.round(w.storm.l), Math.round(w.storm.r)] : null; }};
