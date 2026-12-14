#!/usr/bin/env node
/**
 * Removes source files left over from older versions of the project so the
 * build never trips on a file this version no longer owns.
 * Everything listed in rekoai-files.json is kept untouched.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MANIFEST = path.join(ROOT, 'rekoai-files.json');

const owned = new Set();
try {
  const list = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  for (const entry of list) owned.add(String(entry).replace(/^\.\//, ''));
} catch {
  // No manifest: nothing to compare against, so do nothing.
  process.exit(0);
}

const SCAN_DIRS = ['app', 'components', 'lib', 'pages', 'src', 'styles'];
const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.scss', '.sass', '.less']);
const STALE_ROOT = [
  'next.config.js',
  'next.config.ts',
  'next.config.cjs',
  'postcss.config.js',
  'postcss.config.mjs',
  'postcss.config.cjs',
  'tailwind.config.js',
  'tailwind.config.ts',
  'tailwind.config.mjs',
  '.babelrc',
  'babel.config.js',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
];

let removed = 0;

function removeFile(abs) {
  try {
    fs.rmSync(abs, { force: true });
    removed += 1;
    console.log(`removed ${path.relative(ROOT, abs)}`);
  } catch (err) {
    console.log(`skip ${path.relative(ROOT, abs)} (${err.code || 'error'})`);
  }
}

function walk(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    if (entry.isDirectory()) {
      walk(abs);
      continue;
    }
    if (!SOURCE_EXT.has(path.extname(entry.name).toLowerCase())) continue;
    if (!owned.has(rel)) removeFile(abs);
  }
}

try {
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) walk(abs);
  }

  for (const name of STALE_ROOT) {
    const abs = path.join(ROOT, name);
    if (fs.existsSync(abs) && !owned.has(name)) removeFile(abs);
  }

  // Empty folders left behind would still be compiled by Next if they hold a route.
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    const entries = fs.readdirSync(abs);
    if (!entries.length && !owned.has(dir)) {
      try {
        fs.rmdirSync(abs);
        console.log(`removed empty ${dir}/`);
      } catch {
        /* ignore */
      }
    }
  }

  console.log(`clean: ${removed} stale file(s) removed`);
} catch (err) {
  console.log(`clean: skipped (${err && err.message ? err.message : 'error'})`);
}
process.exit(0);
