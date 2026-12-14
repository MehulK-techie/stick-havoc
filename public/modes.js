// Stick Havoc: what the registry modes and Twist Cards look like on the page — the crown, the capture zone,
// the storm walls, banana peels, the points race, the between-round Twist Card vote, the bleacher drop
// buttons for whoever is out of the round, and the live signal dot.
'use strict';
const Modes = (() => {
    const $ = id => document.getElementById(id);
    let send = null, fx = null, myId = null, roster = new Map(), lastCv = null, myCard = null;
    const CARD_INFO = {
        craterain: ['📦', 'Crate Rain', 'Weapon crates every few seconds'],
        lowgrav: ['🌙', 'Low Gravity', 'Floaty jumps, huge launches'],
        golden: ['🏆', 'One-Hit Golden Weapons', 'Every weapon hit is a K.O.'],
        bouncy: ['🏓', 'Bouncy Walls', 'Walls ricochet anyone moving fast'],
        speed: ['⚡', 'Speed Boost', 'Everyone runs 35% faster'],
        storm: ['🌪️', 'Shrinking Storm', 'The arena closes in'],
        mystery: ['🎁', 'Mystery Loadout', 'Everyone starts armed'],
    };
    const card = k => CARD_INFO[k] || ['🃏', k, ''];

    function init(sendMsg, effects) {
        send = sendMsg;
        fx = effects;
        for (let i = 0; i < 3; i++) {
            $(`cv${i}`).addEventListener('click', () => {
                myCard = i;
                send({t: 'card', o: i});
                for (let j = 0; j < 3; j++)
                    $(`cv${j}`).classList.toggle('on', j === i);
                try { navigator.vibrate && navigator.vibrate(12); } catch { /* fine */ }
            });
        }
        $('bCrate').addEventListener('click', () => drop('crate'));
        $('bPeel').addEventListener('click', () => drop('peel'));
        window.addEventListener('keydown', e => {
            if (!$('cardVote').classList.contains('hidden') && ['Digit1', 'Digit2', 'Digit3'].includes(e.code) && !e.repeat) {
                $(`cv${Number(e.code.slice(-1)) - 1}`).click();
                e.stopPropagation();
            }
        }, true);
    }

    // drop over where the action is: the middle of the standing fighters, give or take
    let lastView = null;
    function drop(what) {
        const fs = lastView ? lastView.f.filter(f => f[7] !== 'ko' && f[0] !== 0) : [];
        const x = fs.length ? fs.reduce((a, f) => a + f[1], 0) / fs.length + (Math.random() - 0.5) * 300 : 800;
        send({t: 'drop', what, x});
        try { navigator.vibrate && navigator.vibrate(20); } catch { /* fine */ }
    }

    function nameOf(id) {
        const p = roster.get(id);
        return p ? p.name : `#${id}`;
    }

    function update(s, ctx) {
        myId = ctx.myId;
        roster = ctx.roster;
        lastView = s;
        // the points race
        const pts = s.scene === 'match' && s.ms && s.ms.goal ? s.ms.pts.slice().sort((a, b) => b[1] - a[1]) : null;
        $('points').classList.toggle('hidden', !pts || !pts.length);
        if (pts && pts.length) {
            $('points').innerHTML = `<div class="label">${Physics.MODES[s.mode] || ''} · first to ${s.ms.goal}</div>` +
                pts.slice(0, 6).map(([id, n]) => {
                    const p = roster.get(id) || {};
                    return `<div class="row${id === myId ? ' me' : ''}"><i style="background:${p.color || '#94a3b8'}"></i>` +
                        `<span>${escape(p.name || '?')}</span><b>${n}</b><em style="width:${Math.min(100, n / s.ms.goal * 100)}%"></em></div>`;
                }).join('');
        }
        // the Twist Card vote
        const cv = s.cv;
        $('cardVote').classList.toggle('hidden', !cv);
        if (cv) {
            if (!lastCv || lastCv.o.join() !== cv.o.join())
                myCard = null;
            cv.o.forEach((k, i) => {
                const [icon, name, blurb] = card(k);
                const b = $(`cv${i}`);
                b.innerHTML = `<span class="ic">${icon}</span><b>${name}</b><small>${blurb}</small>` +
                    `<span class="n">${cv.c[i] ? '●'.repeat(Math.min(cv.c[i], 15)) : ''}</span><kbd>${i + 1}</kbd>`;
                b.classList.toggle('on', myCard === i);
            });
            $('cvT').textContent = `${Math.ceil(cv.t)}s`;
        }
        lastCv = cv;
        // the bleachers: out of the round (or watching), drop something on them
        const canDrop = s.scene === 'match' && s.ph === 'fight' && ctx.out;
        $('bleacher').classList.toggle('hidden', !canDrop);
        if (canDrop) {
            $('bleacher').classList.toggle('cool', !ctx.dropReady);
            $('bCd').textContent = ctx.dropReady ? 'Bleacher Drop' : `${Math.ceil(ctx.dropLeft)}s`;
        }
        // the oracle: my streak
        const me = roster.get(myId);
        $('oracle').classList.toggle('hidden', !(me && me.oracle >= 2));
        if (me && me.oracle >= 2)
            $('oracle').textContent = `🔮 Oracle ×${me.oracle}`;
        for (const ev of s.ev)
            event(ev);
        signal();
    }

    function event(e) {
        if (e.type === 'cardPicked') {
            const [icon, name] = card(e.key);
            fx.banner(`${icon} ${name.toUpperCase()}`, '#facc15', 1.6, 56);
            fx.sfx('hazard');
        } else if (e.type === 'crownTake' && e.id === myId) {
            fx.banner('👑 YOU HAVE THE CROWN', '#facc15', 1.1, 44);
        } else if (e.type === 'crownDrop' && e.by === myId) {
            fx.banner('CROWN KNOCKED LOOSE!', '#facc15', 0.9, 40);
        } else if (e.type === 'zoneMove') {
            fx.sfx('near');
        } else if (e.type === 'juggernaut') {
            fx.banner(e.id === myId ? '🦍 YOU ARE THE JUGGERNAUT' : `🦍 ${nameOf(e.id).toUpperCase()} IS THE JUGGERNAUT`,
                '#f97316', 1.8, 48);
        } else if (e.type === 'bleacher') {
            Hud.toast(`${e.name} dropped a ${e.what === 'peel' ? '🍌 banana peel' : '📦 crate'} from the bleachers`, 2000);
        } else if (e.type === 'slip') {
            fx.sfx('land');
        }
    }

    // the live signal dot: green, amber, red (and the ping, on hover / tap)
    function signal() {
        const st = Net.stats, dot = $('signal');
        dot.className = `q-${st.connected ? st.quality : 'down'}`;
        dot.title = st.connected ? `Ping ${Math.round(st.rtt)} ms · jitter ${Math.round(st.jitter)} ms · ${st.kbps.toFixed(1)} KB/s` :
            'Reconnecting…';
        $('sigMs').textContent = st.connected ? `${Math.round(st.rtt)}ms` : '…';
    }
    setInterval(signal, 1000);

    // in world space, under the fighters
    function drawWorld(ctx, v, t) {
        const s = v.s;
        if (s.storm) {                                    // the storm walls: static closing in from both sides
            const [l, r] = s.storm;
            for (const [x0, x1] of [[-400, l], [r, 2000]]) {
                ctx.fillStyle = 'rgba(139, 92, 246, 0.18)';
                ctx.fillRect(x0, -200, x1 - x0, 1300);
            }
            ctx.strokeStyle = `rgba(196, 181, 253, ${0.6 + 0.3 * Math.sin(t * 10)})`;
            ctx.lineWidth = 4;
            for (const x of [l, r]) {
                ctx.beginPath();
                for (let y = -100; y < 1000; y += 24)
                    ctx.lineTo(x + Math.sin(y * 0.05 + t * 12) * 6, y);
                ctx.stroke();
            }
        }
        if (s.ms && s.ms.zone) {                          // the capture zone
            const [x, y, w, owner, contested, left] = s.ms.zone;
            const col = contested ? '#f43f5e' : owner ? ((roster.get(owner) || {}).color || '#facc15') : '#facc15';
            const g = ctx.createLinearGradient(0, y - 160, 0, y);
            g.addColorStop(0, 'rgba(0,0,0,0)');
            g.addColorStop(1, hexA(col, 0.35 + 0.1 * Math.sin(t * 4)));
            ctx.fillStyle = g;
            ctx.fillRect(x - w / 2, y - 160, w, 160);
            ctx.strokeStyle = col;
            ctx.lineWidth = 3;
            ctx.setLineDash([12, 8]);
            ctx.strokeRect(x - w / 2, y - 160, w, 160);
            ctx.setLineDash([]);
            ctx.font = '800 16px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = col;
            ctx.fillText(contested ? 'CONTESTED' : owner ? `⛰️ ${nameOf(owner)}` : '⛰️ HILL', x, y - 170);
            if (left <= 3) {                              // the telegraph: it's about to move
                ctx.fillStyle = `rgba(250, 204, 21, ${0.5 + 0.5 * Math.sin(t * 20)})`;
                ctx.fillText(`MOVING IN ${left}`, x, y - 192);
            }
        }
        if (s.ms && s.ms.crown) {                         // the crown: glowing, bobbing
            const [x, y] = s.ms.crown;
            drawCrown(ctx, x, y + Math.sin(t * 4) * 4, t);
        }
        for (const [x, y] of s.pe || [])
            drawPeel(ctx, x, y);
    }

    function drawCrown(ctx, x, y, t) {
        ctx.save();
        ctx.translate(x, y);
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 20 + 8 * Math.sin(t * 6);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(-20, 10); ctx.lineTo(-22, -10); ctx.lineTo(-10, 0); ctx.lineTo(0, -16); ctx.lineTo(10, 0);
        ctx.lineTo(22, -10); ctx.lineTo(20, 10); ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#f43f5e';
        for (const cx of [-10, 0, 10]) {
            ctx.beginPath(); ctx.arc(cx, 4, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    function drawPeel(ctx, x, y) {
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#a16207';
        ctx.lineWidth = 1.5;
        for (const a of [-0.9, 0, 0.9]) {
            ctx.save();
            ctx.rotate(a);
            ctx.beginPath(); ctx.ellipse(0, -8, 4, 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }

    function hexA(hex, a) {
        const n = parseInt(String(hex).replace('#', ''), 16);
        return `rgba(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}, ${a})`;
    }

    function escape(s) {
        return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
    }

    return {init, update, drawWorld};
})();
document.getElementById('rotateOk').addEventListener('click', () => document.body.classList.add('rotate-ok'));
