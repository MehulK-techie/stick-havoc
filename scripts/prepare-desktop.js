// Gets everything the desktop app bundles ready, before `tauri build` / `tauri dev`:
//   1. the server's production dependencies, in dist/prod/node_modules (bundled as app resources)
//   2. a Node runtime for this platform as the Tauri sidecar: src-tauri/binaries/node-<target triple>[.exe]
//   3. the app icons, generated from src-tauri/icons/source-1024.png if they aren't there yet
//   node scripts/prepare-desktop.js            (TAURI_TARGET_TRIPLE=... to build for another target)
'use strict';
const {execSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const run = (cmd, cwd = root) => execSync(cmd, {cwd, stdio: 'inherit'});

// 1. production node_modules
const prod = path.join(root, 'dist', 'prod');
fs.rmSync(prod, {recursive: true, force: true});
fs.mkdirSync(prod, {recursive: true});
for (const f of ['package.json', 'package-lock.json'])
    fs.copyFileSync(path.join(root, f), path.join(prod, f));
run('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', prod);

// 2. the Node sidecar
const triple = process.env.TAURI_TARGET_TRIPLE ||
    execSync('rustc -vV').toString().split('\n').find(l => l.startsWith('host:')).split(':')[1].trim();
const bins = path.join(root, 'src-tauri', 'binaries');
fs.mkdirSync(bins, {recursive: true});
const ext = triple.includes('windows') ? '.exe' : '';
const dest = path.join(bins, `node-${triple}${ext}`);
fs.copyFileSync(process.env.NODE_SIDECAR || process.execPath, dest);
fs.chmodSync(dest, 0o755);
console.log(`sidecar: ${path.relative(root, dest)} (Node ${process.version})`);

// 3. icons
if (!fs.existsSync(path.join(root, 'src-tauri', 'icons', 'icon.ico')))
    run('npx tauri icon src-tauri/icons/source-1024.png');
