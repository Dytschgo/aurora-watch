// site/index.html is written as an artifact fragment: no doctype, viewport or manifest, because the
// claude.ai host adds its own skeleton. For a normal web host (GitHub Pages) this prepends the
// document head a phone needs: standards mode, mobile viewport and "Add to Home Screen" support.
// Usage: node tools/pages-wrap.mjs <file>
import fs from 'node:fs';

const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8');
if (/^\s*<!doctype/i.test(src)) process.exit(0);
const head = [
  '<!doctype html>',
  '<html lang="en">',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="theme-color" content="#050b16">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="Aurora">',
  '<link rel="manifest" href="pwa/manifest.webmanifest">',
  '<link rel="icon" href="pwa/icon.svg" type="image/svg+xml">',
  '<link rel="apple-touch-icon" href="pwa/icon-512.png">',
].join('\n');
fs.writeFileSync(file, `${head}\n${src}`);
console.log('wrapped', file);
