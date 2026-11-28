// Builds dist/ from src/: an ES module and a classic <script> build (window.AuroraLens).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'src', 'aurora-lens.js'), 'utf8');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

fs.writeFileSync(path.join(dist, 'aurora-lens.mjs'), src);

const end = src.indexOf('*/') + 2;
const banner = src.slice(0, end);
const body = src.slice(end)
  .replace(/^export (async function|function|const) /gm, '$1 ')
  .replace(/^export default \{/m, 'return {');
if (/^export /m.test(body)) throw new Error('unconverted export in the IIFE build');
fs.writeFileSync(path.join(dist, 'aurora-lens.iife.js'), `${banner}\nvar AuroraLens = (function () {\n'use strict';${body}})();\n`);
fs.copyFileSync(path.join(root, 'src', 'aurora-lens.d.ts'), path.join(dist, 'aurora-lens.d.ts'));

for (const f of fs.readdirSync(dist)) console.log(`dist/${f}`, fs.statSync(path.join(dist, f)).size, 'bytes');
