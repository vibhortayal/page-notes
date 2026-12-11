// Builds the release zip and checks it. Node only, plus the `zip` and `unzip` programs (on macOS and GitHub's Ubuntu runners).
//
//   node scripts/package.js                      builds dist/page-notes-<version>.zip
//   node scripts/package.js --tag v0.5.0         also fails unless the tag matches manifest.json and package.json
//   node scripts/package.js --verify <file.zip>  only checks an existing zip
//
// The zip holds one folder, page-notes-<version>/, with only what Chrome needs to run the extension. It is an allowlist:
// a new top-level file is left out until it is added here. The check then confirms the zip would load: manifest present,
// version right, every file the manifest, the pages and the scripts name is inside, and nothing developer-only is.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const NOT_SHIPPED = new Set(['eslint.config.js', 'playwright.config.js']); // root .js files that are tooling
const SHIPPED_DIRS = ['icons', 'lib'];
const SHIPPED_EXT = new Set(['.html', '.js', '.css']);
const FORBIDDEN = /(^|\/)(test|tests|docs|scripts|node_modules|\.github|\.git|\.e2e-build|\.e2e-build-real|playwright-report|test-results|dist)(\/|$)|(^|\/)(package(-lock)?\.json|tsconfig\.json|eslint\.config\.js|playwright\.config\.js|\.gitignore|\.DS_Store)$|\.(md|zip|map|test\.js)$/;

function die(msg) { console.error('package: ' + msg); process.exit(1); }

function listFiles() {
  const out = ['manifest.json', 'LICENSE']; // MIT asks for the notice to travel with every copy
  for (const name of fs.readdirSync(ROOT).sort()) {
    const p = path.join(ROOT, name);
    if (fs.statSync(p).isFile() && SHIPPED_EXT.has(path.extname(name)) && !NOT_SHIPPED.has(name)) out.push(name);
  }
  const walk = (dir) => {
    for (const name of fs.readdirSync(path.join(ROOT, dir)).sort()) {
      const rel = dir + '/' + name;
      if (fs.statSync(path.join(ROOT, rel)).isDirectory()) walk(rel); else out.push(rel);
    }
  };
  SHIPPED_DIRS.forEach(walk);
  return out;
}

/** Every file the manifest, the pages and the scripts point at, relative to the extension folder. */
function referencedFiles(manifest, read) {
  const refs = new Set();
  const add = (f) => { if (f && !/^(https?:|data:|#|\/\/)/.test(f)) refs.add(f.replace(/^\//, '').split(/[?#]/)[0]); };
  const m = manifest;
  Object.values(m.icons || {}).forEach(add);
  if (m.action) { add(m.action.default_popup); Object.values(m.action.default_icon || {}).forEach(add); }
  if (m.background) add(m.background.service_worker);
  if (m.side_panel) add(m.side_panel.default_path);
  add(m.options_page);
  (m.web_accessible_resources || []).forEach((w) => (w.resources || []).forEach(add));
  (m.content_scripts || []).forEach((c) => [...(c.js || []), ...(c.css || [])].forEach(add));
  // Pages: local scripts, styles and images.
  for (const f of [...refs].filter((x) => x.endsWith('.html'))) {
    const html = read(f);
    if (html == null) continue;
    for (const mm of html.matchAll(/(?:src|href)="([^"]+)"/g)) add(mm[1]);
  }
  // The worker's file lists: importScripts('a.js', ...) and the NOTE_FILES / MOD_FILES arrays.
  const bg = m.background && read(m.background.service_worker);
  if (bg) {
    for (const mm of bg.matchAll(/(?:importScripts\(|_FILES\s*=\s*\[)([^\])]*)[\])]/g)) {
      for (const s of mm[1].matchAll(/'([^']+\.js)'/g)) add(s[1]);
    }
  }
  return [...refs].filter((f) => f && !f.startsWith('#'));
}

function unzipList(zip) { return execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(Boolean); }
function unzipRead(zip, entry) { return execFileSync('unzip', ['-p', zip, entry], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }

/** Returns a list of problems; empty means the zip would load. */
function verify(zip, tag) {
  const problems = [];
  const entries = unzipList(zip).filter((e) => !e.endsWith('/'));
  if (!entries.length) return ['the zip is empty'];
  const top = new Set(entries.map((e) => e.split('/')[0]));
  if (top.size !== 1) return ['expected exactly one top folder, found: ' + [...top].join(', ')];
  const dir = [...top][0];
  const set = new Set(entries.map((e) => e.slice(dir.length + 1)));
  if (!set.has('LICENSE')) return ['LICENSE is not in the zip (the MIT notice must travel with it)'];
  if (!set.has('manifest.json')) return ['manifest.json is not at ' + dir + '/manifest.json'];
  let manifest;
  try { manifest = JSON.parse(unzipRead(zip, dir + '/manifest.json')); } catch (e) { return ['manifest.json is not valid JSON: ' + e.message]; }
  if (manifest.manifest_version !== 3) problems.push('manifest_version is ' + manifest.manifest_version + ', expected 3');
  if (!manifest.version) problems.push('manifest has no version');
  if (tag) {
    const want = tag.replace(/^v/, '');
    if (manifest.version !== want) problems.push('tag ' + tag + ' does not match manifest version ' + manifest.version);
  }
  if (dir !== 'page-notes-' + manifest.version) problems.push('folder is ' + dir + ', expected page-notes-' + manifest.version);
  for (const f of set) if (FORBIDDEN.test(f)) problems.push('should not be in the zip: ' + f);
  const read = (f) => (set.has(f) ? unzipRead(zip, dir + '/' + f) : null);
  for (const f of referencedFiles(manifest, read)) if (!set.has(f)) problems.push('named by the extension but missing from the zip: ' + f);
  for (const f of set) {
    if (f.endsWith('.js')) {
      try { new Function(unzipRead(zip, dir + '/' + f)); } catch (e) { problems.push(f + ' does not parse: ' + e.message); }
    }
  }
  return problems;
}

function build(tag) {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (manifest.version !== pkg.version) die('manifest.json is ' + manifest.version + ' but package.json is ' + pkg.version);
  if (tag && tag.replace(/^v/, '') !== manifest.version) die('tag ' + tag + ' does not match version ' + manifest.version);
  const folder = 'page-notes-' + manifest.version;
  const stage = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pn-zip-'));
  const dest = path.join(stage, folder);
  for (const f of listFiles()) {
    fs.mkdirSync(path.dirname(path.join(dest, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dest, f));
  }
  const outDir = path.join(ROOT, 'dist');
  fs.mkdirSync(outDir, { recursive: true });
  const zip = path.join(outDir, folder + '.zip');
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-X', '-r', '-q', zip, folder], { cwd: stage });
  fs.rmSync(stage, { recursive: true, force: true });
  return zip;
}

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const tag = opt('--tag');
const only = opt('--verify');
const zip = only ? path.resolve(only) : build(tag);
const problems = verify(zip, tag);
if (problems.length) { problems.forEach((p) => console.error('  - ' + p)); die('the zip would not load: ' + zip); }
const n = unzipList(zip).filter((e) => !e.endsWith('/')).length;
console.log('ok: ' + path.relative(process.cwd(), zip) + ' (' + n + ' files, ' + Math.round(fs.statSync(zip).size / 1024) + ' KB)');
