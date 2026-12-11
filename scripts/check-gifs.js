// Asks GIPHY whether every GIF in the starter pack still loads. Run it with: npm run check:gifs
//
// For each id in lib/starter-gifs.js it checks both addresses the extension uses:
//   https://media.giphy.com/media/<id>/200w_s.gif   the still picture shown in the picker
//   https://media.giphy.com/media/<id>/giphy.gif    the GIF a note stores and loads
// Each must answer 200 with content type image/gif. It prints the size of both (so a GIF that has grown huge shows
// up) and the size of the still's header against w and h in the list. Exit code 1 if any GIF fails.
// Not part of `npm run check` (that must work offline); a weekly GitHub workflow runs it (.github/workflows/gifs.yml).
// Node only, no dependencies. Add --json <file> to write the report as JSON.
'use strict';
const fs = require('fs');
const path = require('path');
const { GIFS, GROUPS } = require('../lib/starter-gifs.js');

const MEDIA = 'https://media.giphy.com/media/';
const TRIES = 3;
const BIG = 15 * 1024 * 1024; // a GIF note over this is worth a look

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kb = (n) => (n == null ? '?' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

/** Ask for one address. A 404 is final; a network error or a 5xx is tried again. */
async function ask(url, method) {
  let last = 'no answer';
  for (let i = 0; i < TRIES; i++) {
    try {
      const res = await fetch(url, { method, signal: AbortSignal.timeout(30000) });
      if (res.status >= 500 || res.status === 429) { last = 'HTTP ' + res.status; await sleep(800 * (i + 1)); continue; }
      return res;
    } catch (e) { last = String(e && e.cause && e.cause.code || e.message || e); await sleep(800 * (i + 1)); }
  }
  return { failed: last };
}

function typeOk(res) { return /^image\/gif\b/i.test(res.headers.get('content-type') || ''); }

async function checkOne(g) {
  const out = { id: g.id, group: g.group, title: g.title, ok: false, problems: [], stillBytes: null, gifBytes: null, header: null };
  const still = await ask(MEDIA + g.id + '/200w_s.gif', 'GET');
  if (still.failed) out.problems.push('still: ' + still.failed);
  else if (still.status !== 200) out.problems.push('still: HTTP ' + still.status);
  else if (!typeOk(still)) out.problems.push('still: content type ' + still.headers.get('content-type'));
  else {
    const buf = Buffer.from(await still.arrayBuffer());
    out.stillBytes = buf.length;
    if (buf.length > 10 && buf.toString('latin1', 0, 3) === 'GIF') out.header = { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
    else out.problems.push('still: not a GIF file');
  }
  let full = await ask(MEDIA + g.id + '/giphy.gif', 'HEAD');
  if (!full.failed && (full.status === 405 || full.status === 403)) full = await ask(MEDIA + g.id + '/giphy.gif', 'GET');
  if (full.failed) out.problems.push('gif: ' + full.failed);
  else if (full.status !== 200) out.problems.push('gif: HTTP ' + full.status);
  else if (!typeOk(full)) out.problems.push('gif: content type ' + full.headers.get('content-type'));
  else {
    const len = Number(full.headers.get('content-length'));
    out.gifBytes = Number.isFinite(len) && len > 0 ? len : null;
    if (full.body && full.body.cancel) await full.body.cancel().catch(() => {});
  }
  out.ok = out.problems.length === 0;
  out.sizeNote = out.header && (Math.abs(out.header.w - g.w) > 2 || Math.abs(out.header.h - g.h) > 2) ? `list says ${g.w}x${g.h}, still is ${out.header.w}x${out.header.h}` : '';
  return out;
}

async function main() {
  const jsonAt = process.argv.indexOf('--json') >= 0 ? process.argv[process.argv.indexOf('--json') + 1] : null;
  if (!GIFS.length) { console.error('The starter pack is empty.'); process.exit(1); }
  console.log(`Checking ${GIFS.length} GIFs in ${GROUPS.length} groups against media.giphy.com ...\n`);
  const results = new Array(GIFS.length);
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < GIFS.length) { const i = next++; results[i] = await checkOne(GIFS[i]); }
  }));
  let failed = 0, totalGif = 0, totalStill = 0, big = 0, sizeNotes = 0;
  for (const g of GROUPS) {
    console.log(g);
    for (const r of results.filter((x) => x.group === g)) {
      totalGif += r.gifBytes || 0; totalStill += r.stillBytes || 0;
      if (r.gifBytes > BIG) big++;
      if (r.sizeNote) sizeNotes++;
      if (!r.ok) failed++;
      console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.id.padEnd(20)} still ${kb(r.stillBytes).padStart(7)}  gif ${kb(r.gifBytes).padStart(8)}  ${r.title}${r.problems.length ? '  <- ' + r.problems.join('; ') : ''}${r.sizeNote ? '  (' + r.sizeNote + ')' : ''}`);
    }
  }
  console.log(`\n${GIFS.length - failed} of ${GIFS.length} GIFs load. Stills ${kb(totalStill)} in all, full GIFs ${kb(totalGif)} in all.`);
  if (big) console.log(`${big} GIF(s) are over ${kb(BIG)}: a note that uses one loads that much.`);
  if (sizeNotes) console.log(`${sizeNotes} GIF(s) differ in size from the list (not a failure; fix w and h in lib/starter-gifs.js).`);
  if (jsonAt) { fs.writeFileSync(path.resolve(jsonAt), JSON.stringify({ checkedAt: new Date().toISOString(), count: GIFS.length, failed, results }, null, 2)); console.log('Report written to ' + jsonAt); }
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
