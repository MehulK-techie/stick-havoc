// Weapons are declarative data in public/weapons.js (KINDS, SHOTS), shared by server and page. To add one:
// add an entry to KINDS (melee frame data, or a `shot`), and a case in its draw().
'use strict';
module.exports = require('../../public/weapons.js');
