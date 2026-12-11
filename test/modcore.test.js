const test = require('node:test');
const assert = require('node:assert');
const M = require('../lib/modcore.js');
const DAY = M.DAY;

test('rabbit hole: path, branch point and trail', () => {
  const g = { nodes: [] };
  M.addVisit(g, { id: 'a', url: 'https://news/x', t: 1 });
  M.addVisit(g, { id: 'b', url: 'https://wiki/mercator', t: 2, parent: 'a' });
  M.addVisit(g, { id: 'c', url: 'https://wiki/equal-earth', t: 3, parent: 'b' });
  M.addVisit(g, { id: 'd', url: 'https://wiki/greenland', t: 4, parent: 'b' });
  M.addVisit(g, { id: 'e', url: 'https://forum/q', t: 5, parent: 'c' });
  M.addVisit(g, { id: 'f', url: 'https://video', t: 6, parent: 'e' });
  M.addVisit(g, { id: 'z', url: 'https://other', t: 7 });
  assert.deepEqual(M.pathTo(g, 'f').map((n) => n.id), ['a', 'b', 'c', 'e', 'f']);
  assert.equal(M.branchPoint(g, 'f').id, 'b');
  assert.equal(M.branchPoint(g, 'b').id, 'a');
  assert.equal(M.branchPoint(g, 'a'), null);
  assert.deepEqual(M.trailOf(g, 'f').map((n) => n.id).sort(), ['a', 'b', 'c', 'd', 'e', 'f']);
  const pos = M.layoutTrail(M.trailOf(g, 'f'));
  assert.equal(pos.get('a').x, 0);
  assert.equal(pos.get('f').x, 4);
  assert.notEqual(pos.get('d').y, pos.get('f').y);
});

test('rabbit hole: prune drops old and orphans', () => {
  const now = 100 * DAY;
  const g = { nodes: [{ id: 'a', t: 10 * DAY }, { id: 'b', t: 90 * DAY, parent: 'a' }] };
  M.pruneGraph(g, now, 30);
  assert.equal(g.nodes.length, 1);
  assert.equal(g.nodes[0].parent, null);
});

const MIN = 60000;
let n = 0;
const ids = () => 'id' + (++n);
const copy = (id, url, t, extra) => Object.assign({ id, t, type: 'text', text: 'copy ' + id, page: { url, title: 'Title of ' + url } }, extra || {});
const secName = (org, it) => (org.sections.find((s) => s.id === it.sec) || {}).name;
const nbName = (org, it) => { const s = org.sections.find((x) => x.id === it.sec); const nb = s && org.notebooks.find((x) => x.id === s.nb); return nb && nb.name; };

test('organize: same site goes together, lone copies of one session go together, the rest waits in the Inbox', () => {
  const T = 1e12;
  const items = [
    copy('a', 'https://en.wikipedia.org/wiki/Map', T),
    copy('b', 'https://www.en.wikipedia.org/wiki/Atlas', T + MIN),
    copy('c', 'https://blog.one/x', T + 2 * MIN),
    copy('d', 'https://news.two/y', T + 5 * MIN),
    copy('e', 'https://lonely.example/z', T + 300 * MIN)
  ];
  const { org } = M.organize(items, null, { newId: ids });
  assert.equal(items[0].via, 'site');
  assert.equal(items[0].sec, items[1].sec);
  assert.equal(secName(org, items[0]), 'en.wikipedia.org');
  assert.equal(items[2].via, 'session');
  assert.equal(items[2].sec, items[3].sec);
  assert.match(secName(org, items[2]), /^Session /);
  assert.equal(nbName(org, items[2]), 'Sessions');
  assert.equal(items[4].sec, null);
  assert.equal(items[4].via, 'inbox');
  assert.deepEqual(org.notebooks.map((x) => x.name).sort(), ['Sessions', 'Sites']);
});

test('organize: hostOf drops www only', () => {
  assert.equal(M.hostOf('https://www.wikipedia.org/a'), 'wikipedia.org'); assert.equal(M.hostOf('https://en.wikipedia.org/a'), 'en.wikipedia.org'); assert.equal(M.hostOf('nope'), '');
});

test('organize: copies from one rabbit-hole trail make one section linked to the trail', () => {
  const T = 2e12;
  const graph = { nodes: [
    { id: 'r', url: 'https://news.example/maps', title: 'Maps news', t: T, parent: null },
    { id: 'm', url: 'https://wiki.example/mercator', title: 'Mercator', t: T + MIN, parent: 'r' },
    { id: 'g', url: 'https://forum.example/greenland', title: 'Greenland', t: T + 2 * MIN, parent: 'm' }
  ] };
  const items = [copy('a', 'https://wiki.example/mercator', T + 1.5 * MIN), copy('b', 'https://forum.example/greenland', T + 3 * MIN), copy('c', 'https://other.example/', T + 3 * MIN)];
  const { org } = M.organize(items, null, { graph, newId: ids });
  assert.equal(items[0].via, 'trail');
  assert.equal(items[0].sec, items[1].sec);
  const s = org.sections.find((x) => x.id === items[0].sec);
  assert.equal(s.trail, 'r');
  assert.equal(s.name, 'Rabbit hole: Maps news');
  assert.equal(nbName(org, items[0]), 'Rabbit holes');
  assert.equal(items[2].sec, null);
  // A copy made before the page was visited does not join the trail.
  const early = [copy('x', 'https://wiki.example/mercator', T - 10 * MIN), copy('y', 'https://forum.example/greenland', T - 9 * MIN)];
  M.organize(early, null, { graph, newId: ids });
  assert.notEqual(early[0].via, 'trail');
});

test('organize: AI topics and notebooks win over site rules; your moves win over everything and teach a site rule', () => {
  const T = 3e12;
  const items = [
    copy('a', 'https://docs.arya.app/setup', T, { topic: 'Grocery app setup', tnb: 'Arya' }),
    copy('b', 'https://github.com/arya/issues/1', T + MIN, { topic: 'grocery app SETUP', tnb: 'Arya' }),
    copy('c', 'https://cricket.example/rules', T + 2 * MIN, { topic: 'Cricket rules', tnb: 'KheloHQ' }),
    copy('d', 'https://cricket.example/teams', T + 3 * MIN)
  ];
  let { org } = M.organize(items, null, { newId: ids });
  assert.equal(items[0].via, 'topic');
  assert.equal(items[0].sec, items[1].sec, 'topic names match without case');
  assert.equal(nbName(org, items[0]), 'Arya');
  assert.equal(nbName(org, items[2]), 'KheloHQ');
  assert.equal(items[3].sec, null, 'one untopiced copy from a site stays in the Inbox');
  // Move d to the cricket section: it stays there, and new copies from that site follow.
  const cricket = items[2].sec;
  org = M.moveCopy(org, items[3], cricket);
  assert.deepEqual(org.rules, [{ host: 'cricket.example', sec: cricket }]);
  items.push(copy('e', 'https://cricket.example/stats', T + 4 * MIN));
  ({ org } = M.organize(items, org, { newId: ids }));
  assert.equal(items[3].sec, cricket); assert.equal(items[3].via, 'manual');
  assert.equal(items[4].sec, cricket); assert.equal(items[4].via, 'rule');
  assert.equal(items[2].via, 'rule', 'the learned rule also covers the copy that had a topic');
  org = M.forgetRule(org, 'cricket.example');
  M.organize(items, org, { newId: ids });
  assert.equal(items[3].sec, cricket, 'a copy you moved yourself stays');
  assert.notEqual(items[4].via, 'rule');
});

test('organize: rename, merge, own sections and notebooks survive re-sorting; empty auto sections go away', () => {
  const T = 4e12;
  const items = [copy('a', 'https://a.example/1', T), copy('b', 'https://a.example/2', T + MIN)];
  let { org } = M.organize(items, null, { newId: ids });
  const site = items[0].sec;
  org = M.renameSection(org, site, '  Research <b>notes</b>  ');
  assert.equal(org.sections.find((s) => s.id === site).name, 'Research b notes /b');
  let r = M.addNotebook(org, 'Arya', ids); org = r.org; const arya = r.id;
  r = M.addSection(org, arya, 'Ideas', ids); org = r.org; const ideas = r.id;
  org = M.moveSection(org, site, arya);
  const sitesNb = org.notebooks.find((x) => x.name === 'Sites');
  ({ org } = M.organize(items, org, { newId: ids }));
  assert.ok(!org.notebooks.some((x) => x.name === 'Sites'), 'auto notebook with no sections is dropped');
  assert.equal(org.sections.find((s) => s.id === site).nb, arya);
  assert.ok(org.sections.some((s) => s.id === ideas), 'empty section you made stays');
  r = M.addNotebook(org, 'Khelo', ids); org = r.org;
  org = M.mergeNotebooks(org, arya, r.id);
  assert.ok(!org.notebooks.some((x) => x.id === arya));
  assert.equal(org.sections.find((s) => s.id === ideas).nb, r.id);
  org = M.renameNotebook(org, r.id, 'KheloHQ');
  assert.equal(org.notebooks.find((x) => x.id === r.id).name, 'KheloHQ');
  // Deleting a section you made sends its copies back to sorting.
  org = M.moveCopy(org, items[0], ideas);
  org = M.deleteSection(org, ideas);
  ({ org } = M.organize(items, org, { newId: ids }));
  assert.equal(items[0].manual, false);
  assert.equal(items[0].sec, items[1].sec);
  assert.ok(!org.rules.length);
  assert.ok(sitesNb);
});

test('organize: old copies without a place (v0.2 data) are sorted, and a second run changes nothing', () => {
  const T = 5e12;
  const items = [copy('a', 'https://x.example/1', T), copy('b', 'https://x.example/2', T + MIN)];
  const first = M.organize(items, undefined, { newId: ids });
  assert.equal(first.changed.length, 2);
  const again = M.organize(items, first.org, { newId: ids });
  assert.deepEqual(again.changed, []);
  assert.deepEqual(again.org, first.org);
});

test('pages: copies grouped under the page they came from', () => {
  const pages = M.pagesOf([copy('a', 'https://p/1', 1), copy('b', 'https://p/2', 5), copy('c', 'https://p/1', 3)]);
  assert.deepEqual(pages.map((p) => p.url), ['https://p/2', 'https://p/1']);
  assert.deepEqual(pages[1].items.map((i) => i.id), ['c', 'a']);
});

test('built-in AI: prompt, answer parsing and names stay short and plain', () => {
  const p = M.aiTopicPrompt(copy('a', 'https://www.site.example/x', 1, { text: 'x'.repeat(2000) }), ['Maps'], ['Arya']);
  assert.match(p, /Existing topics: Maps/);
  assert.match(p, /Website: site\.example/);
  assert.ok(p.length < 1000);
  assert.deepEqual(M.parseAiTopic('{"topic":"Map projections","notebook":"Learning","sure":true}'), { topic: 'Map projections', notebook: 'Learning', sure: true });
  assert.equal(M.parseAiTopic('{"topic":"x","notebook":"y","sure":false}').sure, false);
  assert.equal(M.parseAiTopic('not json'), null);
  assert.equal(M.parseAiTopic('{"topic":"   ","notebook":"y","sure":true}'), null);
  assert.equal(M.parseAiTopic('{"topic":"' + 'a'.repeat(100) + '\\n<script>","notebook":"y","sure":true}').topic.length, 40);
  assert.equal(M.parseAiName('{"name":"Map projections"}'), 'Map projections');
  assert.match(M.aiTrailPrompt(['News', 'Mercator']), /News > Mercator/);
  assert.equal(M.AI_SCHEMA.required.length, 3);
});

test('paste memory: classify, search, prune, blocked hosts', () => {
  assert.equal(M.classifyCopy(' https://a.com/x '), 'link');
  assert.equal(M.classifyCopy('hello https://a.com'), 'text');
  const items = [
    { type: 'text', text: 'Greenland is big', t: 3, page: { title: 'Maps', url: 'https://blog' } },
    { type: 'link', text: 'https://x.org/greenland-ice', t: 2, page: { title: 'Forum', url: 'https://f' } },
    { type: 'text', text: 'unrelated', t: 1, pinned: true, page: { title: 'Other', url: 'https://o' } }
  ];
  assert.deepEqual(M.searchCopies(items, 'greenland', 'all').map((i) => i.t), [3, 2]);
  assert.deepEqual(M.searchCopies(items, '', 'link').map((i) => i.t), [2]);
  assert.deepEqual(M.searchCopies(items, '', 'pinned').map((i) => i.t), [1]);
  const many = Array.from({ length: 10 }, (_, i) => ({ t: i * DAY, text: 'x' }));
  many[0].pinned = true;
  const kept = M.prunePastes(many, 100 * DAY, 95, 4);
  assert.equal(kept.length, 4);
  assert.ok(kept.some((i) => i.pinned));
  assert.equal(M.pasteBlocked('https://www.chase-bank.com/acct'), true);
  assert.equal(M.pasteBlocked('https://accounts.google.com/'), true);
  assert.equal(M.pasteBlocked('https://en.wikipedia.org/wiki/Map'), false);
  assert.equal(M.pasteBlocked('https://docs.work.com/x', ['work.com']), true);
});

test('time capsule: due dates', () => {
  const from = new Date(2026, 11, 5, 14, 0).getTime();
  const d = new Date(M.dueDate(from, '6m'));
  assert.equal(d.getMonth(), 5); assert.equal(d.getFullYear(), 2027); assert.equal(d.getHours(), 9);
  assert.equal(new Date(M.dueDate(from, '1w')).getDate(), 12);
  assert.throws(() => M.dueDate(from, 'x'));
  assert.equal(M.ago(from - 180 * DAY, from), '6 months ago');
});
