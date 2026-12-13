// Stick Havoc wire codec: a compact binary form of plain JSON-like values (a small MessagePack cousin).
// Integers are varints (zig-zag for negatives), numbers with one decimal (the snapshots' 0.1 px / 0.1 s
// quantization) are sent as tenths, strings are UTF-8 with a length, and object keys are interned per message.
// Used by the server (Node) and the page (browser) alike.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports)
        module.exports = api;
    else
        root.Codec = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    // tags (one byte); 0x80..0xff is a small non-negative integer 0..127 in a single byte
    const NULL = 0, FALSE = 1, TRUE = 2, UINT = 3, NINT = 4, TENTHS = 5, F64 = 6, STR = 7, ARR = 8, OBJ = 9,
        KEYREF = 10, UNDEF = 11;
    const te = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
    const td = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

    function Writer() {
        let buf = new Uint8Array(1024), n = 0;
        const room = k => {
            if (n + k <= buf.length)
                return;
            let size = buf.length * 2;
            while (size < n + k)
                size *= 2;
            const b = new Uint8Array(size);
            b.set(buf.subarray(0, n));
            buf = b;
        };
        const f64 = new Float64Array(1), f64b = new Uint8Array(f64.buffer);
        return {
            byte(v) { room(1); buf[n++] = v; },
            varint(v) {                       // unsigned, up to 2^53
                room(8);
                while (v >= 0x80) {
                    buf[n++] = (v % 0x80) | 0x80;
                    v = Math.floor(v / 0x80);
                }
                buf[n++] = v;
            },
            f64(v) { room(8); f64[0] = v; buf.set(f64b, n); n += 8; },
            bytes(b) { room(b.length); buf.set(b, n); n += b.length; },
            done() { return buf.slice(0, n); },
        };
    }

    const utf8 = s => te ? te.encode(s) : Buffer.from(s, 'utf8');

    function encode(value) {
        const w = Writer(), keys = new Map();
        const str = s => {
            const b = utf8(s);
            w.varint(b.length);
            w.bytes(b);
        };
        const put = v => {
            if (v === null) return w.byte(NULL);
            if (v === undefined) return w.byte(UNDEF);
            if (v === false) return w.byte(FALSE);
            if (v === true) return w.byte(TRUE);
            if (typeof v === 'number') {
                if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) {
                    if (v >= 0 && v < 128) return w.byte(0x80 | v);
                    if (v >= 0) { w.byte(UINT); return w.varint(v); }
                    w.byte(NINT); return w.varint(-v - 1);
                }
                const t = Math.round(v * 10);
                if (Math.abs(t / 10 - v) < 1e-9 && Math.abs(t) < 2 ** 50) {
                    w.byte(TENTHS);
                    return w.varint(t >= 0 ? t * 2 : -t * 2 - 1);
                }
                w.byte(F64); return w.f64(v);
            }
            if (typeof v === 'string') { w.byte(STR); return str(v); }
            if (Array.isArray(v)) {
                w.byte(ARR); w.varint(v.length);
                for (const x of v) put(x);
                return;
            }
            if (typeof v === 'object') {
                const ks = Object.keys(v).filter(k => v[k] !== undefined);
                w.byte(OBJ); w.varint(ks.length);
                for (const k of ks) {
                    if (keys.has(k)) {
                        w.byte(KEYREF); w.varint(keys.get(k));
                    } else {
                        keys.set(k, keys.size);
                        w.byte(STR); str(k);
                    }
                    put(v[k]);
                }
                return;
            }
            w.byte(NULL);                     // (functions, symbols: nothing)
        };
        put(value);
        return w.done();
    }

    function decode(bytes) {
        const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        let i = 0;
        const keys = [];
        const varint = () => {
            let v = 0, mul = 1, c;
            do {
                c = b[i++];
                v += (c & 0x7f) * mul;
                mul *= 0x80;
            } while (c & 0x80);
            return v;
        };
        const str = () => {
            const len = varint(), s = td ? td.decode(b.subarray(i, i + len)) : Buffer.from(b.subarray(i, i + len)).toString('utf8');
            i += len;
            return s;
        };
        const get = () => {
            const t = b[i++];
            if (t >= 0x80) return t & 0x7f;
            switch (t) {
            case NULL: return null;
            case UNDEF: return undefined;
            case FALSE: return false;
            case TRUE: return true;
            case UINT: return varint();
            case NINT: return -varint() - 1;
            case TENTHS: { const z = varint(); return (z % 2 ? -(z + 1) / 2 : z / 2) / 10; }
            case F64: { const v = new DataView(b.buffer, b.byteOffset + i, 8).getFloat64(0, true); i += 8; return v; }
            case STR: return str();
            case ARR: { const n = varint(), a = new Array(n); for (let k = 0; k < n; k++) a[k] = get(); return a; }
            case OBJ: {
                const n = varint(), o = {};
                for (let k = 0; k < n; k++) {
                    const kt = b[i++];
                    let key;
                    if (kt === KEYREF) {
                        key = keys[varint()];
                    } else {
                        key = str();
                        keys.push(key);
                    }
                    o[key] = get();
                }
                return o;
            }
            default: throw new Error(`codec: bad tag ${t} at ${i - 1}`);
            }
        };
        return get();
    }

    return {encode, decode};
});
