// Room codes: 3 letters and 3 digits (HVX-492), with no look-alike letters (I, O) so they read well aloud.
'use strict';
const crypto = require('crypto');
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function newCode(taken) {
    for (let i = 0; i < 1000; i++) {
        const b = crypto.randomBytes(6);
        const code = [0, 1, 2].map(k => LETTERS[b[k] % LETTERS.length]).join('') + '-' +
            [3, 4, 5].map(k => b[k] % 10).join('');
        if (!taken || !taken(code))
            return code;
    }
    throw new Error('no free room code');
}

// "hvx492", "HVX 492", "hvx-492" all mean HVX-492; anything else is null
function normalize(raw) {
    const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /^[A-Z]{3}[0-9]{3}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3)}` : null;
}

module.exports = {newCode, normalize};
