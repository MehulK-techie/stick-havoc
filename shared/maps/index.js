// Maps are declarative data in public/physics.js (MAPS), shared by server and page. This re-exports them so
// server code can reach content through shared/. To add a map: add an entry to MAPS and its key to ARENAS.
'use strict';
const P = require('../../public/physics.js');
module.exports = {MAPS: P.MAPS, ARENAS: P.ARENAS};
