// One-click host presets: each sets a handful of room settings and how the world plays.
'use strict';
module.exports = {
    family: {name: 'Family Chill', icon: '🛋️', blurb: 'Gentle knockback, lots of fun crates, Twist Cards on.',
        sel: {weapons: true, cards: true, surprise: true, hazards: true, target: 3, timer: 90}, world: {kbMul: 0.75, crateRate: 1.8}},
    squad: {name: 'Squad Brawl', icon: '⚔️', blurb: 'The balanced default.',
        sel: {weapons: true, cards: true, surprise: true, hazards: true, target: 5, timer: 0}, world: {kbMul: 1, crateRate: 1}},
    competitive: {name: 'Competitive', icon: '🎯', blurb: 'No random hazards or twists: pure skill.',
        sel: {weapons: false, cards: false, surprise: false, hazards: false, target: 5, timer: 0}, world: {kbMul: 1, crateRate: 0}},
};
