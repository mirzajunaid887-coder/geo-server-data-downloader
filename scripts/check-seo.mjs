#!/usr/bin/env node
// Verifies every prerendered page in dist/ has the basics: one <h1>, a unique <title> and
// meta description, a canonical URL, Open Graph tags and parseable JSON-LD.
// Usage: node scripts/check-seo.mjs   (run after the build/prerender)
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const DIST = 'dist';
const SKIP = ['export.html', '404.html'];

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!['assets', 'fonts', 'images'].includes(e.name)) out.push(...(await walk(p))); }
    else if (e.name.endsWith('.html') && !SKIP.includes(e.name)) out.push(p);
  }
  return out;
}

const files = await walk(DIST);
const titles = new Map();
const descs = new Map();
let problems = 0;
const fail = (f, msg) => { problems++; console.log(`  ✗ ${relative(DIST, f)}: ${msg}`); };

for (const f of files) {
  const html = await readFile(f, 'utf8');
  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) fail(f, `${h1} <h1> tags`);
  const title = (html.match(/<title[^>]*>([^<]*)<\/title>/) || [])[1];
  if (!title) fail(f, 'missing <title>');
  else titles.set(title, [...(titles.get(title) || []), f]);
  const desc = (html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/) || html.match(/<meta[^>]+content="([^"]*)"[^>]+name="description"/) || [])[1];
  if (!desc) fail(f, 'missing meta description');
  else descs.set(desc, [...(descs.get(desc) || []), f]);
  if (!/<link[^>]+rel="canonical"/.test(html)) fail(f, 'missing canonical');
  for (const og of ['og:title', 'og:description', 'og:url', 'og:image']) {
    if (!html.includes(`property="${og}"`)) fail(f, `missing ${og}`);
  }
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)];
  if (!ld.length) fail(f, 'no JSON-LD');
  for (const m of ld) { try { JSON.parse(m[1]); } catch { fail(f, 'invalid JSON-LD'); } }
}
for (const [t, fs] of titles) if (fs.length > 1) fail(fs[0], `duplicate title shared by ${fs.length} pages: "${t}"`);
for (const [d, fs] of descs) if (fs.length > 1) fail(fs[0], `duplicate description shared by ${fs.length} pages`);

console.log(`${files.length} pages checked, ${problems} problem${problems === 1 ? '' : 's'}.`);
process.exit(problems ? 1 : 0);
