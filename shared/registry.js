// The content registries: game modes, Twist Cards and host presets, each a folder of self-contained files.
// Adding a mode or a twist is one new file in shared/modes/ or shared/twists/: the server picks it up at start.
'use strict';
const fs = require('fs');
const path = require('path');

function load(dir) {
    const out = [];
    for (const file of fs.readdirSync(path.join(__dirname, dir)).filter(f => f.endsWith('.js')).sort()) {
        const mod = require(path.join(__dirname, dir, file));
        out.push(...(Array.isArray(mod) ? mod : [mod]));
    }
    return out;
}

const MODES = Object.fromEntries(load('modes').map(m => [m.key, m]));
const TWISTS = Object.fromEntries(load('twists').map(t => [t.key, t]));
const PRESETS = require('./presets.js');
const PRESET_LIST = Object.entries(PRESETS).map(([key, p]) => ({key, name: p.name, icon: p.icon, blurb: p.blurb}));

module.exports = {MODES, TWISTS, PRESETS, PRESET_LIST,
    modeNames: () => Object.fromEntries(Object.values(MODES).map(m => [m.key, m.name])),
    twistCards: () => Object.values(TWISTS).map(t => ({key: t.key, name: t.name, icon: t.icon, blurb: t.blurb}))};
