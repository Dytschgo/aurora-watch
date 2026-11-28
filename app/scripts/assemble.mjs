// Builds app/www: the web app plus the Aurora Lens SDK, wrapped as a full mobile document.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(app, '..');
const www = path.join(app, 'www');
fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(path.join(repo, 'site'), www, { recursive: true });
execFileSync(process.execPath, [path.join(repo, 'sdk', 'scripts', 'build.mjs')], { stdio: 'inherit' });
fs.cpSync(path.join(repo, 'sdk', 'dist'), path.join(www, 'sdk', 'dist'), { recursive: true });
execFileSync(process.execPath, [path.join(repo, 'tools', 'pages-wrap.mjs'), path.join(www, 'index.html')], { stdio: 'inherit' });
console.log('assembled', www);
