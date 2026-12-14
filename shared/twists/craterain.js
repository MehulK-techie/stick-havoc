'use strict';
module.exports = {key: 'craterain', name: 'Crate Rain', icon: '📦', blurb: 'Weapon crates every few seconds.',
    apply(w) { Object.assign(w, {weapons: true, crateEvery: 2.5, crateT: 1}); }};
