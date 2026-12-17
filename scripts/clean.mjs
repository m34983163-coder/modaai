#!/usr/bin/env node
/**
 * Removes files left over from older versions of this project before the build.
 *
 * The list of files THIS version owns is written into this file, so it always
 * matches the zip it shipped in. An earlier version read that list from
 * rekoai-files.json in the repo root; when an uploaded zip did not contain that
 * file, a stale copy from an older version was used and this script deleted
 * source files the current code needs (app/api/job/route.ts, app/manifest.ts,
 * components/icons.tsx, lib/jobs.ts, lib/store.ts, lib/kv.ts), which broke the
 * build with "Module not found".
 *
 * What it does now:
 *   1. removes the explicit OBSOLETE list below, when present;
 *   2. removes any other source file under app/ components/ lib/ pages/ src/
 *      styles/ that is not in OWNED, because a leftover module that imports a
 *      deleted one fails `next build` type checking;
 *   3. removes folders left empty by that cleanup;
 *   4. touches nothing else: no node_modules, no .next, no .git, no public/.
 *
 * Every removal is guarded and the script always exits 0, so it can never fail
 * the build.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

/** Every file this version ships. */
const OWNED = new Set([
  ".env.example",
  ".gitignore",
  "README-AR.md",
  "app/api/chat/route.ts",
  "app/api/extract/route.ts",
  "app/api/health/route.ts",
  "app/api/invite/route.ts",
  "app/api/job/route.ts",
  "app/api/status/route.ts",
  "app/api/unlock/route.ts",
  "app/apple-icon.png",
  "app/favicon.ico",
  "app/globals.css",
  "app/icon.png",
  "app/layout.tsx",
  "app/manifest.ts",
  "app/page.tsx",
  "components/App.tsx",
  "components/Home.tsx",
  "components/LevelSheet.tsx",
  "components/Login.tsx",
  "components/Markdown.tsx",
  "components/Mascot.tsx",
  "components/PreviewModal.tsx",
  "components/SupportCard.tsx",
  "components/icons.tsx",
  "lib/ai.ts",
  "lib/auth.ts",
  "lib/codefiles.ts",
  "lib/curriculum.ts",
  "lib/datafiles.ts",
  "lib/export.ts",
  "lib/highlight.ts",
  "lib/invite.ts",
  "lib/jobs.ts",
  "lib/kv.ts",
  "lib/preview.ts",
  "lib/profile.ts",
  "lib/prompts.ts",
  "lib/store.ts",
  "lib/types.ts",
  "lib/unlock.ts",
  "lib/version.ts",
  "lib/zip.ts",
  "middleware.ts",
  "next-env.d.ts",
  "next.config.mjs",
  "package-lock.json",
  "package.json",
  "public/icon-192-maskable.png",
  "public/icon-192.png",
  "public/icon-512-maskable.png",
  "public/icon-512.png",
  "public/icon-96.png",
  "scripts/clean.mjs",
  "tsconfig.json",
  "vercel.json",
]);

/** Known leftovers from older versions, including files outside the source folders. */
const OBSOLETE = [
  'app/icon.svg',
  'rekoai-files.json',
  'components/PlanCard.tsx',
  'components/QuizCard.tsx',
  'lib/levels.ts',
  'lib/conversations.ts',
  'lib/extract.ts',
  'tailwind.config.js',
  'tailwind.config.ts',
  'tailwind.config.mjs',
  'postcss.config.js',
  'postcss.config.mjs',
  'postcss.config.cjs',
  'next.config.js',
  'next.config.ts',
  'next.config.cjs',
  '.babelrc',
  'babel.config.js',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
];

const SCAN_DIRS = ['app', 'components', 'lib', 'pages', 'src', 'styles'];
const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.scss', '.sass', '.less']);

let removed = 0;

function rel(abs) {
  return path.relative(ROOT, abs).split(path.sep).join('/');
}

function removeFile(abs) {
  try {
    if (!fs.existsSync(abs)) return;
    fs.rmSync(abs, { force: true });
    removed += 1;
    console.log('clean: removed ' + rel(abs));
  } catch (err) {
    console.log('clean: left ' + rel(abs) + ' (' + ((err && err.code) || 'error') + ')');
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
    if (entry.isDirectory()) {
      walk(abs);
      continue;
    }
    if (!SOURCE_EXT.has(path.extname(entry.name).toLowerCase())) continue;
    if (!OWNED.has(rel(abs))) removeFile(abs);
  }
}

function pruneEmpty(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) pruneEmpty(path.join(dir, entry.name));
  }
  try {
    if (!fs.readdirSync(dir).length) {
      fs.rmdirSync(dir);
      console.log('clean: removed empty ' + rel(dir) + '/');
    }
  } catch {
    /* not empty, or in use */
  }
}

try {
  for (const name of OBSOLETE) removeFile(path.join(ROOT, name));
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) walk(abs);
  }
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) pruneEmpty(abs);
  }
  console.log('clean: ' + removed + ' file(s) removed, ' + OWNED.size + ' owned file(s) kept');
} catch (err) {
  console.log('clean: skipped (' + ((err && err.message) || 'error') + ')');
}
process.exit(0);
