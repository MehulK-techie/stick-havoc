// Snapshot deltas: only what changed since the last snapshot the same socket received.
// The server sends a keyframe first, then deltas; WebSockets are ordered and reliable, so a delta always
// applies to the snapshot before it. Fighters (the `f` rows, keyed by id in column 0) are diffed per field.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports)
        module.exports = api;
    else
        root.Delta = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const ALWAYS = new Set(['ev']);            // per-tick lists: always sent (empty is cheap)

    const same = (a, b) => a === b || (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' &&
        JSON.stringify(a) === JSON.stringify(b));

    function diffRows(a, b) {
        const before = new Map((a || []).map(r => [r[0], r]));
        const out = {};
        const order = b.map(r => r[0]);
        if (!a || a.length !== b.length || a.some((r, i) => r[0] !== order[i]))
            out.o = order;                       // the line-up changed: the new order of ids
        const u = [], n = [];
        for (const r of b) {
            const p = before.get(r[0]);
            if (!p || p.length !== r.length) {
                n.push(r);
                continue;
            }
            const ch = [r[0]];
            for (let i = 1; i < r.length; i++) {
                if (!same(p[i], r[i]))
                    ch.push(i, r[i]);
            }
            if (ch.length > 1)
                u.push(ch);
        }
        if (u.length)
            out.u = u;
        if (n.length)
            out.n = n;
        return out;
    }

    function patchRows(a, d) {
        const rows = new Map((a || []).map(r => [r[0], r.slice()]));
        for (const r of d.n || [])
            rows.set(r[0], r.slice());
        for (const ch of d.u || []) {
            const r = rows.get(ch[0]);
            if (!r)
                continue;
            for (let i = 1; i < ch.length; i += 2)
                r[ch[i]] = ch[i + 1];
        }
        const order = d.o || (a || []).map(r => r[0]);
        return order.map(id => rows.get(id)).filter(Boolean);
    }

    // what changed from snapshot a to snapshot b
    function diff(a, b) {
        const d = {};
        for (const k of Object.keys(b)) {
            if (k === 'f') {
                const fd = diffRows(a && a.f, b.f || []);
                if (Object.keys(fd).length)
                    d.f = fd;
            } else if (ALWAYS.has(k) || !a || !same(a[k], b[k])) {
                d[k] = b[k];
            }
        }
        const gone = a ? Object.keys(a).filter(k => !(k in b)) : [];
        if (gone.length)
            d.$x = gone;
        return d;
    }

    // snapshot a with delta d applied (a fresh object; a is left alone)
    function patch(a, d) {
        const s = Object.assign({}, a);
        for (const k of Object.keys(d)) {
            if (k === '$x')
                continue;
            s[k] = k === 'f' ? patchRows(a.f, d.f) : d[k];
        }
        if (!('f' in d))
            s.f = (a.f || []).map(r => r.slice());
        for (const k of d.$x || [])
            delete s[k];
        return s;
    }

    return {diff, patch};
});
