import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import * as esm from '../src/aurora-lens.js';

test('the <script> build exposes the same API as the module', () => {
  execFileSync(process.execPath, [new URL('../scripts/build.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')]);
  const code = fs.readFileSync(new URL('../dist/aurora-lens.iife.js', import.meta.url), 'utf8');
  const ctx = vm.createContext({});
  vm.runInContext(`${code};globalThis.out = AuroraLens;`, ctx);
  const api = ctx.out;
  const named = Object.keys(esm).filter((k) => k !== 'default').sort();
  assert.deepEqual(Object.keys(api).sort(), named);
  assert.equal(api.auroraTarget({ lat: 69.65, lon: 18.96, latGap: 3 }).text, 'Face NNW, look about 16° above the horizon');
});
