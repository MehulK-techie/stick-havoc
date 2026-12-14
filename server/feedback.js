// Players' bug reports and ideas, kept on the host's computer (not in git), shared by every room.
'use strict';
const fs = require('fs');
const path = require('path');

const FEEDBACK_FILE = process.env.FEEDBACK_FILE || path.join(__dirname, '..', 'feedback.json');
const FEEDBACK = {bug: 'Bug Report', feature: 'Feature Request', general: 'General Feedback'};
const FEEDBACK_MAX = 5000;            // entries kept in the file; past that, new ones are turned away

// the feedback list, kept in memory; read from disk only when the file has changed under us (the host
// cleared or edited it), so a stream of notes never means a stream of re-reads
const feedbackCache = {list: null, mtime: null};
function feedbackList() {
    let mtime = null;
    try {
        mtime = fs.statSync(FEEDBACK_FILE).mtimeMs;
    } catch { /* no file yet */ }
    if (feedbackCache.list && mtime === feedbackCache.mtime)
        return feedbackCache.list;
    let list = [];
    if (mtime !== null) {
        try {
            list = JSON.parse(fs.readFileSync(FEEDBACK_FILE, 'utf8'));
            if (!Array.isArray(list))
                throw new Error('not a list');
        } catch {                                  // unreadable: set it aside (never overwritten), start a new one
            const aside = FEEDBACK_FILE.replace(/\.json$/, '') + `.unreadable-${Date.now()}.json`;
            fs.renameSync(FEEDBACK_FILE, aside);
            console.log(`[Feedback] ${path.basename(FEEDBACK_FILE)} couldn't be read; kept it as ${path.basename(aside)}`);
            list = [];
            mtime = null;
        }
    }
    Object.assign(feedbackCache, {list, mtime});
    return list;
}

// a feedback entry, appended to feedback.json (written to a temporary file, then renamed over it,
// so a crash mid-write never leaves half a file). Returns null, or why it wasn't kept.
function saveFeedback(p, category, text) {
    const list = feedbackList();
    if (list.length >= FEEDBACK_MAX)
        return 'The feedback box is full: ask the host to clear it.';
    const entry = {author: p.name, category: FEEDBACK[category], text, timestamp: new Date().toISOString()};
    list.push(entry);
    const tmp = `${FEEDBACK_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + '\n');
    fs.renameSync(tmp, FEEDBACK_FILE);
    feedbackCache.mtime = fs.statSync(FEEDBACK_FILE).mtimeMs;
    const oneLine = text.replace(/\s+/g, ' ');
    console.log(`[Feedback] Received ${entry.category} from ${entry.author}: ` +
        (oneLine.length > 200 ? oneLine.slice(0, 200) + '…' : oneLine));
    return null;
}

const feedbackFrom = new Map();       // address -> when its last note came in
let feedbackAt = 0;                   // when the room's last note came in
// a note from player p at address addr: null if kept, else why not
function submit(p, addr, category, rawText) {
    const now = Date.now();
    // (control characters out, newlines kept; at most 1000 characters; one every 15 s each)
    const text = rawText.replace(/[^\P{C}\n]/gu, '').trim().slice(0, 1000);
    if (!text)
        return 'Write something first.';
    // one every 15 s from each computer (a new connection doesn't reset it), and one every 2 s for the
    // whole server; the clock starts with the attempt, whatever its outcome
    if (now - (feedbackFrom.get(addr) || 0) < 15000)
        return 'One every 15 seconds, please.';
    if (now - feedbackAt < 2000)
        return 'The box is busy: try again in a moment.';
    feedbackFrom.set(addr, now);
    feedbackAt = now;
    // (the per-address clock is forgotten after a minute, so the map never grows without bound)
    for (const [a, t] of feedbackFrom) {
        if (now - t > 60000)
            feedbackFrom.delete(a);
    }
    try {
        return saveFeedback(p, category, text);
    } catch (e) {
        console.error(`[!] feedback couldn't be saved: ${e.message}`);
        return "The host's computer couldn't save it.";
    }
}

module.exports = {FEEDBACK, submit};
