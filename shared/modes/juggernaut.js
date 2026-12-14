// Juggernaut: one oversized, armoured boss against everyone else. It rotates every round.
'use strict';
module.exports = {
    key: 'jugg', name: 'Juggernaut', icon: '🦍',
    blurb: 'One giant, armoured boss vs everyone. Topple it together, or get flattened.',
    teams: true, minPlayers: 2, shuffleWeight: 2,
    setup({w, m, api}) {
        const ids = w.fighters.map(f => f.id);
        m.juggTurn = ((m.juggTurn === undefined ? -1 : m.juggTurn) + 1) % Math.max(1, ids.length);
        const boss = w.fighters[m.juggTurn];
        const crew = w.fighters.length - 1;
        for (const f of w.fighters) {
            f.team = f === boss ? 'red' : 'blue';
            if (f === boss) {
                f.jugg = true;
                f.maxHp = Math.min(700, 120 + 70 * crew);
                f.hp = f.maxHp;
                f.kbResist = 0.45;
                f.rageGain = 1.5;
            }
        }
        m.teams = new Map(w.fighters.map(f => [f.id, f.team]));   // (the core scores red/blue like Team Brawl)
        if (boss)
            api.event({type: 'juggernaut', id: boss.id});
    },
};
