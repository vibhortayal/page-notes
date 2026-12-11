// Makes a test copy of the extension in .e2e-build/:
// - every optional permission becomes a normal one, because tests can't click Chrome's permission prompt
// - shadow roots open, so tests can look inside the overlay
// - the worker remembers why Chrome started it (install or update), so lifecycle tests can check it
// Nothing in the real extension changes.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, '.e2e-build');
const OUT_REAL = path.join(ROOT, '.e2e-build-real');
// scripts/ is developer tooling (the GIF checker and preview sheet): it is not part of the extension.
const SKIP = new Set(['.git', '.github', '.e2e-build', '.e2e-build-real', 'docs', 'node_modules', 'scripts', 'test', 'test-results', 'playwright-report']);

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (SKIP.has(name) || name.endsWith('.zip')) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

/** variant 'test': permissions granted up front, open shadow roots. variant 'real': an exact copy of the shipped extension. */
function build(variant = 'test') {
  if (variant === 'real') {
    fs.rmSync(OUT_REAL, { recursive: true, force: true });
    copyDir(ROOT, OUT_REAL);
    return OUT_REAL;
  }
  fs.rmSync(OUT, { recursive: true, force: true });
  copyDir(ROOT, OUT);
  const mPath = path.join(OUT, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(mPath, 'utf8'));
  m.permissions = [...new Set([...(m.permissions || []), ...(m.optional_permissions || [])])];
  m.host_permissions = [...new Set([...(m.host_permissions || []), ...(m.optional_host_permissions || [])])];
  delete m.optional_permissions;
  delete m.optional_host_permissions;
  m.name += ' (test build)';
  fs.writeFileSync(mPath, JSON.stringify(m, null, 2));
  for (const f of ['content.js']) {
    const p = path.join(OUT, f);
    const src = fs.readFileSync(p, 'utf8');
    const patched = src.replace(/attachShadow\(\{ mode: 'closed' \}\)/g, "attachShadow({ mode: 'open' })");
    if (patched === src) throw new Error('could not open shadow root in ' + f);
    fs.writeFileSync(p, patched);
  }
  // The welcome tab would open in every test (each test installs fresh), so the test build leaves it off; the real build is tested too.
  {
    const bp = path.join(OUT, 'background.js');
    const bsrc = fs.readFileSync(bp, 'utf8');
    const bpatched = bsrc.replace('const WELCOME_ON_INSTALL = true;', 'const WELCOME_ON_INSTALL = false;');
    if (bpatched === bsrc) throw new Error('could not switch the welcome tab off in the test build');
    fs.writeFileSync(bp, bpatched);
  }
  fs.appendFileSync(path.join(OUT, 'background.js'), `
/* Test build only: remember why Chrome ran onInstalled. */
chrome.runtime.onInstalled.addListener((d) => { chrome.storage.local.set({ 'test:installed': { reason: d.reason, previousVersion: d.previousVersion || null } }); });
`);
  return OUT;
}

module.exports = { build, OUT, OUT_REAL };
if (require.main === module) console.log('Built', build());
