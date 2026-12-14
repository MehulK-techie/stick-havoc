// The modes built into the room core (server/room.js). New modes don't need to touch the core:
// drop a file next to this one that exports {key, name, blurb, ...hooks} (see crown.js for the shape).
'use strict';
module.exports = [
    {key: 'koth', name: 'Winner Stays On', blurb: 'Two in the ring, the rest queue; the winner stays.', builtin: true},
    {key: 'rumble', name: 'Last Stick Standing', blurb: 'Free-for-all: the last one up wins the round.', builtin: true},
    {key: 'bomb', name: 'Bomb Tag', blurb: 'Hot potato: land a hit to pass the ticking bomb before it blows.', builtin: true},
    {key: 'lava', name: 'Floor Is Lava', blurb: 'The floor heats up: stay off it.', builtin: true},
    {key: 'team', name: 'Team Brawl', blurb: 'Red vs blue, no friendly fire. The smaller side gets Overdrive.', builtin: true},
    {key: 'chrono', name: 'Chrono Shift', blurb: 'Time warps: normal, matrix slow-mo, hyper speed.', builtin: true},
];
