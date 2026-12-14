// Stick Havoc: phone controls. A floating joystick under the left thumb
// (sideways: move; down: guard; up: aims the launcher) and arcade buttons on
// the right thumb's arc, with a short buzz on every press.
'use strict';
const Touch = (() => {
    const IN = Physics.IN;
    // the right thumb: [label, small text, bit, size, right, bottom]; null bit = the E action
    // every button is at least 56 px across, with 14+ px between neighbours, measured from the safe area
    const BUTTONS = [
        ['👊', 'ATTACK', IN.LIGHT, 84, 110, 26],
        ['⤒', 'JUMP', IN.JUMP, 66, 24, 100],
        ['⇥', 'DASH', IN.DASH, 60, 30, 18],
        ['⤴', 'LAUNCH', IN.HEAVY, 60, 128, 128],
        ['✋', 'THROW', null, 56, 214, 30],          // (pick up a crate's weapon; with one in hand, throw it)
        ['🤼', 'GRAB', IN.GRAB, 56, 206, 100],
        ['🔥', 'RAGE', IN.RAGE, 60, 210, 170],        // (glows when the Rage Art is ready)
    ];
    let api = null, stickBits = 0, rageBtn = null;
    let fixedPad = false;
    try {
        fixedPad = localStorage.getItem('sh-fixedpad') === '1';
    } catch { /* private window */ }

    function buzz(ms = 15) {
        try {
            if (navigator.vibrate)
                navigator.vibrate(ms);
        } catch { /* not allowed: fine */ }
    }

    function button(root, label, sub, bit, w, h, right, bottom, pill) {
        const b = document.createElement('button');
        b.className = 'btn' + (pill ? ' pill' : '');
        Object.assign(b.style, {width: `${w}px`, height: `${h}px`, right: `calc(${right}px + var(--sr))`,
            bottom: `calc(${bottom}px + var(--sb))`, fontSize: `${Math.round(h * 0.34)}px`});
        b.innerHTML = sub ? `${label}<small>${sub}</small>` : label;
        const down = e => {
            e.preventDefault();
            b.setPointerCapture?.(e.pointerId);
            b.classList.add('down');
            const r = document.createElement('i');            // a press ripple
            r.className = 'ripple';
            b.appendChild(r);
            setTimeout(() => r.remove(), 420);
            buzz(bit === IN.RAGE ? 40 : 12);
            if (bit === null)
                api.use();
            else
                api.bits(bit, true);
        };
        const up = e => {
            e.preventDefault();
            b.classList.remove('down');
            if (bit !== null)
                api.bits(bit, false);
        };
        b.addEventListener('pointerdown', down);
        b.addEventListener('pointerup', up);
        b.addEventListener('pointercancel', up);
        b.addEventListener('lostpointercapture', up);
        root.appendChild(b);
        return b;
    }

    // the joystick appears where the left thumb lands
    function stick(root) {
        const zone = document.createElement('div');
        zone.className = 'stickzone';
        const base = document.createElement('div');
        base.className = 'base';
        const knob = document.createElement('div');
        knob.className = 'knob';
        base.appendChild(knob);
        const hint = document.createElement('div');
        hint.className = 'hint';
        hint.textContent = 'Move: drag here';
        const mode = document.createElement('button');      // floating stick, or a fixed pad in the corner
        mode.className = 'padmode';
        const label = () => { mode.textContent = fixedPad ? '🕹 Fixed pad' : '🕹 Floating stick'; };
        label();
        mode.addEventListener('pointerdown', e => {
            e.stopPropagation();
            e.preventDefault();
            fixedPad = !fixedPad;
            try { localStorage.setItem('sh-fixedpad', fixedPad ? '1' : '0'); } catch { /* private */ }
            label();
            home();
        });
        zone.append(base, hint, mode);
        const home = () => {                                  // the fixed pad sits here, always shown
            if (!fixedPad) {
                base.style.display = 'none';
                return;
            }
            const r = zone.getBoundingClientRect();
            Object.assign(base.style, {display: 'block', left: '110px', top: `${r.height - 100}px`});
        };
        setTimeout(home, 0);
        window.addEventListener('resize', home);
        root.appendChild(zone);
        let id = null, ox = 0, oy = 0;
        const set = bits => {
            if (bits === stickBits)
                return;
            for (const bit of [IN.LEFT, IN.RIGHT, IN.UP, IN.DOWN])
                api.bits(bit, !!(bits & bit));
            if (bits & ~stickBits & (IN.LEFT | IN.RIGHT | IN.DOWN))
                buzz(8);
            stickBits = bits;
        };
        zone.addEventListener('pointerdown', e => {
            e.preventDefault();
            id = e.pointerId;
            zone.setPointerCapture?.(id);
            const r = zone.getBoundingClientRect();
            if (fixedPad) {                                   // (the pad stays put: measure from its centre)
                const br = base.getBoundingClientRect();
                ox = br.left + br.width / 2; oy = br.top + br.height / 2;
            } else {
                ox = e.clientX; oy = e.clientY;
                Object.assign(base.style, {display: 'block', left: `${ox - r.left}px`, top: `${oy - r.top}px`});
            }
            knob.style.transform = '';
            hint.style.display = 'none';
        });
        zone.addEventListener('pointermove', e => {
            if (e.pointerId !== id)
                return;
            let dx = e.clientX - ox, dy = e.clientY - oy;
            const d = Math.hypot(dx, dy), max = 46;
            if (d > max) {
                dx = dx / d * max; dy = dy / d * max;
            }
            knob.style.transform = `translate(${dx}px, ${dy}px)`;
            let bits = 0;
            if (dx < -16) bits |= IN.LEFT;
            if (dx > 16) bits |= IN.RIGHT;
            if (dy > 26) bits |= IN.DOWN;            // down: guard (or down + K in the air: dive)
            if (dy < -30) bits |= IN.UP;             // up: aims J into the launcher
            set(bits);
        });
        const end = e => {
            if (e.pointerId !== id)
                return;
            id = null;
            knob.style.transform = '';
            if (!fixedPad)
                base.style.display = 'none';
            set(0);
        };
        zone.addEventListener('pointerup', end);
        zone.addEventListener('pointercancel', end);
    }

    function init(handlers) {
        api = handlers;
        const root = document.getElementById('touch');
        root.textContent = '';
        stick(root);
        for (const [label, sub, bit, size, right, bottom] of BUTTONS) {
            const b = button(root, label, sub, bit, size, size, right, bottom);
            if (bit === IN.RAGE)
                rageBtn = b;
        }
    }

    function setRage(ready) {
        if (rageBtn)
            rageBtn.classList.toggle('ready', !!ready);
    }

    return {init, buzz, setRage, BUTTONS};
})();
