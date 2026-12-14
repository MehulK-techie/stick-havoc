'use strict';
module.exports = {key: 'golden', name: 'One-Hit Golden Weapons', icon: '🏆', blurb: 'Crates fall fast and every weapon hit is a K.O.',
    apply(w) { Object.assign(w, {weapons: true, golden: true, crateEvery: 5, crateT: 2}); }};
