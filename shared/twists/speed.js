'use strict';
module.exports = {key: 'speed', name: 'Speed Boost', icon: '⚡', blurb: 'Everyone runs 35% faster.',
    apply(w) { w.speedMul = (w.speedMul || 1) * 1.35; }};
