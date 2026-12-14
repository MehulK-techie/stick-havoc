'use strict';
module.exports = {key: 'mystery', name: 'Mystery Loadout', icon: '🎁', blurb: 'Everyone starts holding a random weapon.',
    apply(w, {Weapons}) {
        for (const f of w.fighters) {
            if (f.dummy)
                continue;
            const kind = Weapons.NAMES[Math.floor(Math.random() * Weapons.NAMES.length)];
            f.weapon = {kind, uses: Weapons.KINDS[kind].uses};
        }
    }};
