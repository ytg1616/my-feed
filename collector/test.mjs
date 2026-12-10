// 수집기 테스트: 가짜 RSS로 임시 폴더에서 두 번 돌려 규칙이 지켜지는지 확인
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { similar, isOpinion, isNoise, parseJsonFeed, outletKey, pickVideos, studyGroups } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = mkdtempSync(path.join(tmpdir(), 'feedtest-'));
for (const d of ['config', 'collector', 'node_modules', 'package.json']) cpSync(path.join(ROOT, d), path.join(T, d), { recursive: true });
const cfgPath = path.join(T, 'config/sources.json');
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const NOW1 = '2026-12-08T06:00:00Z';
const run = (now, fixtures = 'collector/fixtures') => execFileSync('node', ['collector/collect.mjs'], { cwd: T, env: { ...process.env, FEED_FIXTURES: fixtures, FEED_NOW: now }, encoding: 'utf8' });

// ---------- 플러그인 (JSON Feed) 준비: 정상 2개 + 일부러 망가뜨린 3개 ----------
mkdirSync(path.join(T, 'inbox'));
const jf = (title, items) => JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title, items });
writeFileSync(path.join(T, 'inbox/anat.json'), '﻿' + jf('해부학 암기장', [
  { id: 'trap', title: '승모근', content_text: '등 위쪽', _myfeed: { type: 'study', fields: { deck: '해부학', term: '승모근', sub: 'm. trapezius', back: ['신경: 더부신경'] } } },
  { id: 'lat', title: '광배근', content_text: '등 아래쪽', _myfeed: { type: 'study', fields: { term: '광배근', back: ['신경: 흉배신경'] } } },
]));
writeFileSync(path.join(T, 'inbox/todo.json'), jf('마감', [
  { id: 'd1', title: '공모전 마감 D-3', url: 'javascript:alert(1)', date_published: NOW1, _myfeed: { type: 'deadline', fields: { due: '2026-12-11', publishedAt: 'garbage' } } },
  { id: 'd2', title: '레포트 마감 D-5', url: 'https://example.com/r', date_published: NOW1, _myfeed: { type: 'deadline' } },
]));
writeFileSync(path.join(T, 'inbox/broken.json'), '<html>이건 JSON이 아님</html>');
cfg.plugins = [
  { id: 'anat', type: 'jsonfeed', path: 'inbox/anat.json', lane: 'study' },
  { id: 'todo', type: 'jsonfeed', path: 'inbox/todo.json', lane: 'study', max: 1 },
  { id: 'broken', type: 'jsonfeed', path: 'inbox/broken.json' },
  { id: 'escape', type: 'jsonfeed', path: '../outside.json' },
  { id: 'weird', type: 'nope' },
];
writeFileSync(cfgPath, JSON.stringify(cfg));
// state.json이 BOM으로 시작해도 죽지 않아야 함 (PowerShell로 저장한 경우)
mkdirSync(path.join(T, 'data'));
// 기존 공부 카드는 이미 한 번씩 본 상태로 → 아직 안 본 플러그인 공부 카드가 먼저 순환에 들어오는지 본다
const seenStudy = Object.fromEntries(JSON.parse(readFileSync(path.join(T, 'config/study.json'), 'utf8')).cards.map((c) => [c.id, { n: 1, last: 1 }]));
writeFileSync(path.join(T, 'data/state.json'), '﻿' + JSON.stringify({ shown: {}, study: seenStudy, channelIds: {}, shorts: {} }));

execFileSync('node', ['collector/make-fixtures.mjs'], { cwd: T, env: { ...process.env, FEED_NOW: NOW1 } });
console.log(run(NOW1).trim());
console.log(run('2026-12-08T12:00:00Z').trim());

const index = JSON.parse(readFileSync(path.join(T, 'site/data/index.json'), 'utf8'));
const batches = readdirSync(path.join(T, 'site/data/batches')).map((f) => JSON.parse(readFileSync(path.join(T, 'site/data/batches', f), 'utf8')));
assert.ok(batches.length >= 1, '배치가 하나 이상');
const first = batches.find((b) => b.id === index.batches.at(-1).id);
const all = batches.flatMap((b) => b.items);

// 1) 30개 이하, 6번째마다 공부 칸(lane study)
assert.ok(first.items.length <= 30);
first.items.forEach((x, i) => assert.equal(x.lane === 'study', (i + 1) % 6 === 0, `${i + 1}번째 칸 공부 칸 규칙`));
assert.equal(first.v, 1, '배치에 계약 버전');
// 2) 사설·잡음·오래된 기사 없음
for (const x of all.filter((x) => x.type === 'news')) {
  assert.ok(!isOpinion(x, cfg) && !isNoise(x, cfg), '사설·잡음 제외: ' + x.title);
  assert.ok(!x.title.includes('빠져야') && !x.title.includes('오래된'), '걸러져야 할 기사: ' + x.title);
  assert.ok(!('sourceUrl' in x) && !('rank' in x), '화면에 안 쓰는 필드는 빠짐');
}
// 3) 언론사당 상한, 정치 상한
const per = {}; let pol = 0;
for (const x of first.items.filter((x) => x.type === 'news')) { per[x.source] = (per[x.source] || 0) + 1; if (x.political) pol++; }
assert.ok(Object.values(per).every((c) => c <= cfg.perOutletCap), '언론사 상한 ' + JSON.stringify(per));
assert.ok(pol <= cfg.politicsCap, '정치 상한 ' + pol);
// 4) 비슷한 제목 중복 없음
const titles = first.items.filter((x) => x.type === 'news').map((x) => x.title);
for (let i = 0; i < titles.length; i++) for (let j = i + 1; j < titles.length; j++) assert.ok(!similar(titles[i], titles[j]), `중복: ${titles[i]} / ${titles[j]}`);
// 5) 쿠르츠 영/한이 한 배치에 같이 나오지 않음, 채널당 상한
for (const b of batches) {
  const kz = new Set(b.items.filter((x) => x.group === 'kurzgesagt').map((x) => x.channel));
  assert.ok(kz.size <= 1, '쿠르츠 채널 섞임');
}
const perCh = {}; for (const x of first.items.filter((x) => x.type === 'video')) perCh[x.channel] = (perCh[x.channel] || 0) + 1;
// 채널당 상한은 고르기 첫 단계에만 적용 (뉴스가 모자라 남는 칸을 채울 때는 풀림) → 함수로 직접 확인
const vpool = all.filter((x) => x.type === 'video').map((v) => ({ ...v, channel: v.videoId.startsWith('hobby') ? 'A' : 'B', group: '' }));
const capped = pickVideos(vpool, 10, { perChannelCap: 2 });
assert.ok(['A', 'B'].every((c) => capped.filter((v) => v.channel === c).length <= 2), '채널당 상한');
assert.ok(Object.keys(perCh).length >= 2, '영상이 여러 채널에서 옴 ' + JSON.stringify(perCh));
// 6) 두 배치 사이에 같은 항목 반복 없음 (공부 카드 순환은 제외)
const seen = new Set();
for (const b of batches) for (const x of b.items.filter((x) => !(x.type === 'study' && x.cardId))) { assert.ok(!seen.has(x.id), '반복 ' + x.title); seen.add(x.id); }
// 7) 주제 골고루
const topics = new Set(first.items.filter((x) => x.type === 'news').map((x) => x.topic));
assert.equal(topics.size, cfg.topics.length, '모든 주제 포함');
// 8) 쇼츠 판별: 피드 링크(1순위) → /shorts/ 응답(예비). 동의 화면으로 튕기면 '모름'(null)
for (const v of all.filter((x) => x.type === 'video')) {
  const want = v.videoId.includes('-001') ? true : v.videoId.startsWith('kz-ko-002') ? null : false;
  assert.equal(v.isShort, want, '쇼츠 판별 ' + v.videoId);
}
// 9) 플러그인: 마감 카드가 공부 칸에 한 번(max 1) 나오고, 위험한 주소는 비워짐. 해부학 카드는 공부 순환에 합류.
const deadlines = all.filter((x) => x.type === 'deadline');
assert.equal(deadlines.length, 2, '마감 카드는 배치마다 1개씩 (max 1), 총 2개');
assert.ok(deadlines.every((d) => d.lane === 'study'), '플러그인 카드는 지정한 칸으로');
assert.equal(deadlines.find((d) => d.title.startsWith('공모전')).url, '', 'javascript: 주소 차단');
assert.ok(deadlines.every((d) => !isNaN(new Date(d.publishedAt))), '확장 필드가 날짜를 덮어쓰지 못함');
assert.ok(all.some((x) => x.cardId?.startsWith('anat:')), '플러그인 공부 카드가 순환에 들어감');
// 9-2) 공부 카드 반복: 같은 카드가 2~3번 연달아 나오고 다음 카드로. 횟수 기록은 배치당 1번.
for (const b of batches) {
  const ids = b.items.filter((x) => x.type === 'study').map((x) => x.cardId);
  const runs = []; for (const id of ids) (runs.at(-1)?.id === id ? runs.at(-1).n++ : runs.push({ id, n: 1 }));
  assert.ok(runs.every((r) => r.n >= 2 && r.n <= cfg.studyRepeat), '공부 카드 2~3번 연속 ' + JSON.stringify(runs));
  assert.equal(new Set(runs.map((r) => r.id)).size, runs.length, '한 카드는 한 묶음으로만');
  const reps = b.items.filter((x) => x.type === 'study').map((x) => x.rep + '/' + x.reps).join(' ');
  console.log('공부 칸:', runs.map((r) => r.id + '×' + r.n).join(', '), '|', reps);
}
const st = JSON.parse(readFileSync(path.join(T, 'data/state.json'), 'utf8')).study;
assert.ok(Object.values(st).every((x) => x.n <= 1 + batches.length), '배치당 1번만 셈 ' + JSON.stringify(st));
assert.deepEqual(studyGroups(5, 3), [3, 2]); assert.deepEqual(studyGroups(4, 3), [2, 2]);
assert.deepEqual(studyGroups(7, 3), [3, 2, 2]); assert.deepEqual(studyGroups(6, 3), [3, 3]); assert.deepEqual(studyGroups(3, 1), [1, 1, 1]);
// 10) 망가진 플러그인은 그것만 빠지고 기록됨
for (const id of ['broken', 'escape', 'weird']) assert.equal(index.health[id]?.ok, false, '실패 기록 ' + id);
assert.ok(index.health['anat'].ok && Object.entries(index.health).filter(([k]) => k.startsWith('gnews:')).every(([, h]) => h.ok), '나머지 소스는 정상');
// 11) 네트워크가 통째로 끊기면: 실패 코드로 끝나지만 배치·state는 그대로
mkdirSync(path.join(T, 'collector/fixtures-down'));
writeFileSync(path.join(T, 'collector/fixtures-down/map.json'), '{}');
const before = readFileSync(path.join(T, 'data/state.json'), 'utf8');
const down = spawnSync('node', ['collector/collect.mjs'], { cwd: T, env: { ...process.env, FEED_FIXTURES: 'collector/fixtures-down', FEED_NOW: '2026-12-08T18:00:00Z' }, encoding: 'utf8' });
assert.equal(down.status, 1, '네트워크 장애는 실패 코드');
assert.equal(readdirSync(path.join(T, 'site/data/batches')).length, batches.length, '장애 때 배치를 만들지 않음');
assert.deepEqual(Object.keys(JSON.parse(readFileSync(path.join(T, 'data/state.json'), 'utf8')).shown), Object.keys(JSON.parse(before).shown), 'state 보존');
// 12) 단위 검사: 계열사 묶기, JSON Feed 파서
assert.equal(outletKey({ sourceUrl: 'https://biz.chosun.com', source: 'Chosunbiz' }), outletKey({ sourceUrl: 'https://www.chosun.com', source: '조선일보' }));
assert.throws(() => parseJsonFeed('{"nope":1}', { id: 'x' }), /JSON Feed/);
// 13) 화면 스크립트 문법 검사 (실행하지 않고 읽기만). 화면이 통째로 하얗게 나오는 실수를 미리 잡는다.
const html = readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
assert.ok(scripts.length >= 1, '화면 스크립트 있음');
for (const code of [...scripts, readFileSync(path.join(ROOT, 'site/sw.js'), 'utf8')]) new vm.Script(code);

console.log('순서:', first.items.map((x) => x.type[0]).join(''));
console.log('언론사별:', JSON.stringify(per), '정치:', pol, '채널별:', JSON.stringify(perCh), '배치 수:', batches.length);
console.log('ALL TESTS PASSED');
rmSync(T, { recursive: true, force: true });
