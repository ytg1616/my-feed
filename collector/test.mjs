// 수집기 테스트: 가짜 RSS로 임시 폴더에서 두 번 돌려 규칙이 지켜지는지 확인
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { similar, isOpinion, isNoise, isOffTopic, mix, pickTrivia, parseJsonFeed, outletKey, pickVideos, videoLimit, studyGroups } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = mkdtempSync(path.join(tmpdir(), 'feedtest-'));
for (const d of ['config', 'collector', 'node_modules', 'package.json']) cpSync(path.join(ROOT, d), path.join(T, d), { recursive: true });
const cfgPath = path.join(T, 'config/sources.json');
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const NOW1 = '2026-12-08T06:00:00Z';
const run = (now, fixtures = 'collector/fixtures', key = '') => execFileSync('node', ['collector/collect.mjs'], { cwd: T, env: { ...process.env, FEED_FIXTURES: fixtures, FEED_NOW: now, YOUTUBE_API_KEY: key }, encoding: 'utf8' });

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
const liveSlot = cfg.cardSlot; // 실제 설정값. 아래 1)~14)는 공부 칸(study)으로 검사하고, 16)~18)에서 없음(off)·상식(trivia)을 검사
cfg.cardSlot = 'study';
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

// 1) 30개 이하, 6장 중 1장은 공부 칸(lane study)이고 서로 붙어 있지 않음. 뉴스는 최대 newsBundle개씩 묶임
assert.ok(first.items.length <= 30);
assert.equal(first.items.filter((x) => x.lane === 'study').length, Math.floor(first.items.length / 6), '공부 칸 개수');
first.items.forEach((x, i) => assert.ok(!(x.lane === 'study' && first.items[i + 1]?.lane === 'study'), '공부 칸이 붙지 않음'));
for (const b of batches) { let run = 0; for (const x of b.items) { run = x.type === 'news' ? run + 1 : 0; assert.ok(run <= cfg.newsBundle, '뉴스 묶음 크기'); } }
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
//     일반 스크립트는 vm.Script로, 모듈 스크립트(import 있음)는 임시 .mjs 파일로 저장해 node --check로.
const html = readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
const scripts = [...html.matchAll(/<script( type="module")?>([\s\S]*?)<\/script>/g)];
assert.ok(scripts.some((m) => m[1]), '화면 본체는 모듈 스크립트');
for (const [, mod, code] of scripts) {
  if (!mod) { new vm.Script(code); continue; }
  const f = path.join(T, 'site-check.mjs'); writeFileSync(f, code);
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  assert.equal(r.status, 0, '화면 모듈 스크립트 문법 오류:\n' + r.stderr);
}
new vm.Script(readFileSync(path.join(ROOT, 'site/sw.js'), 'utf8'));
// 14) 그리기 사본(site/lib/flat.mjs): 화면이 쓰는 이름이 있고, 두 테마 모두 깨진 값 없이 그려지는지
{
  const kit = await import(pathToFileURL(path.join(ROOT, 'site/lib/flat.mjs')).href);
  for (const name of ['scene', 'nightScene', 'palettes']) assert.ok(kit[name], 'lib/flat.mjs에 ' + name + ' 있음');
  for (const p of ['feed', 'cosmos']) for (const t of ['science', 'current', 'culture', 'game', 'video', undefined]) {
    const svg = kit.scene(t || 'science', { seed: 'n-1', palette: kit.palettes[p], w: null, h: null, className: 'art' });
    assert.ok(svg.includes('class="art"') && !/width="|NaN|undefined/.test(svg.slice(0, svg.indexOf('>'))) && !/NaN|undefined/.test(svg), `${p}/${t} 그림`);
  }
  assert.ok(readFileSync(path.join(ROOT, 'site/sw.js'), 'utf8').includes("'lib/flat.mjs'"), 'sw.js가 그리기 사본도 캐시');
  // 이 노트북처럼 키트 원본이 옆에 있으면 사본이 최신인지도 본다 (Actions 서버엔 없으니 건너뜀)
  const { KIT_SRC, COPY, HEADER } = await import(pathToFileURL(path.join(ROOT, 'tools/sync-kit.mjs')).href);
  if (existsSync(KIT_SRC)) assert.equal(readFileSync(COPY, 'utf8'), HEADER + readFileSync(KIT_SRC, 'utf8'), '키트 원본이 바뀜 → npm run sync-kit');
}

// 15) 채널 추가 도구(add-channel): 입력 가리기, sources.json에 한 줄 끼우기(빈 줄 보존), 중복 판정
{
  const { parseInput, insertChannel, sameChannel, describeFeed } = await import(pathToFileURL(path.join(ROOT, 'collector/add-channel.mjs')).href);
  assert.deepEqual(parseInput('https://www.youtube.com/@kurzgesagt'), { handle: 'kurzgesagt' });
  assert.deepEqual(parseInput('@취미는과학'), { handle: '취미는과학' });
  assert.deepEqual(parseInput('UCsXVk37bltHxD1rDPwtNM8Q'), { channelId: 'UCsXVk37bltHxD1rDPwtNM8Q' });
  assert.deepEqual(parseInput('https://www.youtube.com/channel/UCsXVk37bltHxD1rDPwtNM8Q/videos'), { channelId: 'UCsXVk37bltHxD1rDPwtNM8Q' });
  assert.deepEqual(parseInput('https://www.youtube.com/playlist?list=PLkKcqR2KGxgzqeKZo1Rx93kJFokuVkpye'), { playlistId: 'PLkKcqR2KGxgzqeKZo1Rx93kJFokuVkpye' });
  assert.throws(() => parseInput('그냥 글자'), /채널 주소/);
  const real = readFileSync(path.join(ROOT, 'config/sources.json'), 'utf8');
  const ch = { name: '새 채널 "따옴표" [괄호]', channelId: 'UC' + 'a'.repeat(22), lang: 'ko' };
  const out = insertChannel(real, ch);
  assert.deepEqual(JSON.parse(out).channels.at(-1), ch, '마지막에 들어감');
  assert.equal(out.split('\n\n').length, real.split('\n\n').length, '빈 줄(구역 나눔) 그대로');
  assert.equal(JSON.parse(insertChannel('{"a":1,"channels":[]}', ch)).channels.length, 1, '빈 배열에도');
  assert.ok(sameChannel(JSON.parse(real).channels[0], { channelId: JSON.parse(real).channels[0].channelId }));
  assert.ok(!sameChannel({ name: 'x' }, { name: 'y' }), 'ID 없으면 같은 채널 아님');
  const FX = path.join(T, 'collector/fixtures');
  const atom = readdirSync(FX).find((f) => f.startsWith('yt-'));
  const d = describeFeed(readFileSync(path.join(FX, atom), 'utf8'));
  assert.ok(d.videos.length > 0 && d.videos[0].title, '피드 요약');
  // 채널 페이지에 연관 채널 ID가 먼저 나와도 페이지 주인(canonical)을 고른다
  const { findChannelId } = await import(pathToFileURL(path.join(ROOT, 'collector/lib.mjs')).href);
  const other = 'UC' + 'o'.repeat(22), owner = 'UC' + 'k'.repeat(22);
  assert.equal(findChannelId(`{"channelId":"${other}"}<link rel="canonical" href="https://www.youtube.com/channel/${owner}">`), owner);
  assert.equal(findChannelId(`{"channelId":"${other}"}`), null, '주인 표시가 없으면 모른다고 함');
}
// 16) 영상 비율 상한(1/3)과 공부 칸 끄기
{
  const share = (b) => b.items.filter((x) => (x.lane || x.type) === 'video').length / b.items.length;
  for (const b of batches) assert.ok(share(b) <= 1 / 3 + 1e-9, '영상 1/3 이하 (공부 켬) ' + share(b));
  assert.equal(videoLimit(20, 0.334), 10); assert.equal(videoLimit(0, 0.334), 0); assert.equal(videoLimit(7, 0.334), 3);
  assert.equal(videoLimit(5, 0), Infinity, '비율 설정이 없으면 상한 없음');
  // 공부를 끄고 처음부터 다시 수집
  rmSync(path.join(T, 'site/data'), { recursive: true, force: true }); rmSync(path.join(T, 'data'), { recursive: true, force: true });
  writeFileSync(cfgPath, JSON.stringify({ ...cfg, cardSlot: 'off' }));
  run(NOW1);
  const [f] = readdirSync(path.join(T, 'site/data/batches'));
  const off = JSON.parse(readFileSync(path.join(T, 'site/data/batches', f), 'utf8'));
  assert.ok(off.items.length > 0 && off.items.length <= cfg.batchSize);
  assert.ok(off.items.every((x) => x.type !== 'study'), '공부를 끄면 공부 카드 없음');
  assert.ok(off.items.some((x) => x.type === 'deadline'), '공부 칸이 없어도 마감 카드는 나옴');
  assert.ok(off.items.some((x) => x.type === 'video') && share(off) <= 1 / 3 + 1e-9, '영상 1/3 이하 (공부 끔) ' + share(off));
  assert.equal(JSON.parse(readFileSync(path.join(T, 'data/state.json'), 'utf8')).study['anat-deltoid'], undefined, '끈 동안 공부 기록은 안 바뀜');
  console.log('공부 끔:', off.items.map((x) => x.type[0]).join(''), `영상 ${(share(off) * 100).toFixed(0)}%`, '| 실제 설정 cardSlot =', liveSlot);
}
// 17) 옛날 영상: 키가 있으면 창고에서 채널 골고루 채우고, 못 보는 영상은 빼고, 반복하지 않는다. 키는 어디에도 안 남는다.
{
  const { listUrl, checkUrl, playlistOf, pickBacklog } = await import(pathToFileURL(path.join(ROOT, 'collector/backlog.mjs')).href);
  const clean = () => { for (const d of ['site/data', 'data']) rmSync(path.join(T, d), { recursive: true, force: true }); };
  const FX = path.join(T, 'collector/fixtures'), mapF = path.join(FX, 'map.json'), map = JSON.parse(readFileSync(mapF, 'utf8'));
  const chans = cfg.channels.filter((c) => c.backlog !== false), KEY = 'TEST-SECRET-KEY';
  assert.ok(!chans.some((c) => c.name.includes('Nutshell')), '쿠르츠 옛날 영상은 한국어판만');
  chans.forEach((c, ci) => {   // 채널마다 두 쪽(3개 + 2개), 비공개 영상 하나 포함
    const it = (k, at = '2021-03-01T00:00:00Z') => ({ snippet: { title: `옛날 ${c.name} ${k}` }, contentDetails: { videoId: `old${ci}-${k}`, ...(at ? { videoPublishedAt: at } : {}) } });
    writeFileSync(path.join(FX, `api-${ci}-1.json`), JSON.stringify({ items: [it(0), it(1), it('private', null)], nextPageToken: 'P2' }));
    writeFileSync(path.join(FX, `api-${ci}-2.json`), JSON.stringify({ items: [it(2), it(3)] }));
    map[listUrl(playlistOf(c))] = `api-${ci}-1.json`; map[listUrl(playlistOf(c), 'P2')] = `api-${ci}-2.json`;
  });
  writeFileSync(mapF, JSON.stringify(map));
  // 가짜 기사가 몇 개 안 되니 반복 기사 거르기는 여기서 끈다 (18에서 따로 검사)
  writeFileSync(cfgPath, JSON.stringify({ ...cfg, cardSlot: 'off', repeatHours: 0, perOutletCap: 6 }));
  const load = () => readdirSync(path.join(T, 'site/data/batches')).map((f) => JSON.parse(readFileSync(path.join(T, 'site/data/batches', f), 'utf8')));
  const vids = (b) => b.items.filter((x) => x.type === 'video');
  // 재생 확인 API가 실패해도 배치는 만들어지고 실패만 기록된다
  clean(); run(NOW1, undefined, KEY); run('2026-12-08T12:00:00Z', undefined, KEY);
  const bs = load(), ids = bs.flatMap(vids).map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length, '옛날 영상도 반복 없음');
  assert.ok(ids.some((id) => id.startsWith('v-old')), '옛날 영상이 들어감');
  assert.ok(!ids.some((id) => id.includes('private')), '비공개 영상 제외');
  for (const b of bs) { assert.ok(vids(b).length / b.items.length <= 1 / 3 + 1e-9, '옛날 영상까지 합쳐 1/3 이하'); assert.ok(b.items.every((x) => !('fromBacklog' in x))); }
  const ix = readFileSync(path.join(T, 'site/data/index.json'), 'utf8');
  assert.equal(JSON.parse(ix).health['youtube:옛날 영상'].ok, false, '재생 확인 실패는 기록');
  for (const f of ['site/data/index.json', 'data/state.json', 'data/backlog.json']) assert.ok(!readFileSync(path.join(T, f), 'utf8').includes(KEY), '키가 파일에 안 남음 ' + f);
  // 키가 없으면 옛날 영상 없이 평소대로
  clean(); run(NOW1); assert.ok(!load().flatMap(vids).some((v) => v.id.startsWith('v-old')), '키 없으면 쉼'); assert.ok(!existsSync(path.join(T, 'data/backlog.json')));
  // 고르기: 적게 뽑힌 채널부터, 채널 상한, 같은 그룹은 한 채널만
  const mk = (ch, n, group = '') => Array.from({ length: n }, (_, i) => ({ id: ch + i, videoId: ch + i, channel: ch, group }));
  const got = pickBacklog([...mk('A', 9), ...mk('B', 9), ...mk('KO', 9, 'k')], 6, { picked: mk('A', 2), perChannelCap: 3, groupChannel: new Map([['k', 'EN']]) });
  assert.equal(got.filter((v) => v.channel === 'A').length, 1); assert.equal(got.filter((v) => v.channel === 'B').length, 3); assert.equal(got.filter((v) => v.channel === 'KO').length, 0);
  // 재생 확인: 지워진 것(목록에 없음)과 임베드가 막힌 것을 가려낸다
  const { findDead } = await import(pathToFileURL(path.join(ROOT, 'collector/backlog.mjs')).href);
  let sent; const deadSet = await findDead([{ videoId: 'a' }, { videoId: 'b' }, { videoId: 'c' }], { key: KEY, fetchText: async (u, o) => { sent = { u, o }; return { status: 200, body: JSON.stringify({ items: [{ id: 'a', status: { privacyStatus: 'public', embeddable: true } }, { id: 'b', status: { privacyStatus: 'public', embeddable: false } }] }) }; } });
  assert.deepEqual([...deadSet].sort(), ['b', 'c']); assert.equal(sent.u, checkUrl(['a', 'b', 'c'])); assert.ok(!sent.u.includes(KEY) && sent.o.headers['x-goog-api-key'] === KEY, '키는 헤더로만');
  console.log('옛날 영상:', bs.map((b) => vids(b).map((v) => (v.id.startsWith('v-old') ? 'o' : 'v')).join('')).join(' / '));
}
// 18) 상식 카드와 우주 사진, 주제 거르기, 반복 기사
{
  const { photoUrl, parsePhotos } = await import(pathToFileURL(path.join(ROOT, 'collector/photos.mjs')).href);
  const triv = JSON.parse(readFileSync(path.join(T, 'config/trivia.json'), 'utf8'));
  for (const c of triv.cards) for (const k of ['id', 'cat', 'q', 'a', 'text', 'wiki']) assert.ok(c[k], `상식 카드 ${c.id}에 ${k}`);
  assert.equal(new Set(triv.cards.map((c) => c.id)).size, triv.cards.length, '상식 id 중복 없음');
  for (const p of triv.photos) new RegExp(p.match, 'i');
  const FX = path.join(T, 'collector/fixtures'), mapF = path.join(FX, 'map.json'), map = JSON.parse(readFileSync(mapF, 'utf8'));
  const item = (id, title, description = 'Image credit: NASA/ESA') => ({ data: [{ nasa_id: id, title, description }], links: [{ href: `https://images-assets.nasa.gov/image/${id}/${id}~thumb.jpg` }] });
  triv.photos.forEach((p, i) => { // 짝수 주제만 사진이 나오게, 섞인 나쁜 결과는 걸러져야 함
    const good = { 'saturn': 'Saturn and its rings', 'io': 'Volcano on Io', 'pillars': 'The Pillars of Creation', 'saturn-ring': '' }[p.id] || p.match.replace(/\\b|\.\*/g, ' ').split('|')[0];
    writeFileSync(path.join(FX, `nasa-${i}.json`), JSON.stringify({ collection: { items: [item('X1', 'Unrelated press briefing'), item('X2', good + ' artist concept'), item('X3', good, '© Someone, all rights reserved'), ...(i % 2 ? [] : [item('OK' + i, good)])] } }));
    map[photoUrl(p.search)] = `nasa-${i}.json`;
    if (i % 2 === 0) assert.deepEqual(parsePhotos(readFileSync(path.join(FX, `nasa-${i}.json`), 'utf8'), p).map((x) => x.nasaId), ['OK' + i], 'NASA 사진 거르기 ' + p.id);
  });
  writeFileSync(mapF, JSON.stringify(map));
  for (const d of ['site/data', 'data']) rmSync(path.join(T, d), { recursive: true, force: true });
  writeFileSync(cfgPath, JSON.stringify({ ...cfg, cardSlot: 'trivia', plugins: [] }));
  run(NOW1); run('2026-12-08T12:00:00Z');
  const bs = readdirSync(path.join(T, 'site/data/batches')).sort().map((f) => JSON.parse(readFileSync(path.join(T, 'site/data/batches', f), 'utf8')));
  const quiz = bs.flatMap((b) => b.items.filter((x) => x.type === 'trivia')), photos = bs.flatMap((b) => b.items.filter((x) => x.type === 'photo'));
  for (const b of bs) {
    assert.equal(b.items.filter((x) => x.lane === 'study').length, Math.floor(b.items.length / cfg.triviaEvery), '상식 칸 개수');
    assert.ok(!b.items.some((x) => x.type === 'study'), '공부 카드는 안 나옴');
    assert.ok(b.items.filter((x) => x.type === 'video').length / b.items.length <= 1 / 3 + 1e-9, '영상 1/3 이하 (상식 켬)');
    assert.ok(b.items.filter((x) => x.type === 'photo').length <= 1, '사진은 한 판에 1장까지');
  }
  assert.equal(new Set(quiz.map((x) => x.cardId)).size, quiz.length, '다 돌기 전엔 상식이 반복되지 않음');
  assert.ok(quiz.every((x) => x.title && x.answer && x.summary && x.url.startsWith('https://ko.wikipedia.org/')));
  assert.ok(photos.every((x) => x.image.endsWith('~medium.jpg') && x.url.includes('OK') && x.summary));
  // 판이 바뀌어도 거의 같은 기사는 다시 안 나옴
  const [t1, t2] = bs.map((b) => b.items.filter((x) => x.type === 'news').map((x) => x.title));
  for (const b of t2 || []) assert.ok(!t1.some((a) => similar(a, b)), '앞 판과 같은 기사: ' + b);
  // 분야가 겹치지 않게
  const three = pickTrivia(triv.cards, {}, 3); assert.equal(new Set(three.map((c) => c.cat)).size, 3, '한 판의 상식은 서로 다른 분야');
  // 주제 거르기: 빠져야 할 것과 남아야 할 것
  const off = (topic, title) => isOffTopic({ topic, title }, cfg);
  assert.ok(off('science', "삼전닉스 주춤할 때 현대차그룹 달렸다…한 달 새 시총 56조 '쑥'") && off('game', "넷마블, '일곱 개의 대죄: Origin' 업데이트 예고") && off('culture', "김소린, '한류힙합문화대상' 우수 아티스트상 수상") && off('culture', '도끼, ♥︎이하이에 무릎 꿇더니…크리스마스엔 달달 뽀뽀') && off('culture', "[코트 위 힙합] '38 Flexing' 이관희"));
  assert.ok(!off('science', 'ESA, NASA 의존 끊고 2036년 독자 유인 우주선 띄운다…1억 유로 선행 투자 결정') && !off('game', 'ARC Raiders 2.9.0 업데이트 총정리') && !off('game', "뱀서 개발사 신작 '뱀파이어 파티' 스팀서 깜짝 무료 출시") && !off('culture', '평론가 14인이 뽑은 올해 최고의 앨범과 노래는?') && !off('current', '이벤트 예고'));
  // 섞기: 개수 보존, 뉴스 묶음, 극단적인 비율
  const N = (n, t) => Array.from({ length: n }, (_, i) => ({ id: t + i, type: t }));
  for (const [n, v, s] of [[16, 10, 4], [20, 10, 0], [27, 0, 3], [5, 2, 1], [30, 0, 0], [3, 10, 4], [0, 4, 1]]) {
    const m = mix({ news: N(n, 'news'), videos: N(v, 'video'), study: N(s, 'study'), batchSize: 30, bundle: 3 });
    assert.equal(new Set(m.map((x) => x.id)).size, Math.min(30, n + v + s), `섞기 개수 ${n}/${v}/${s}`);
  }
  console.log('상식:', bs.map((b) => b.items.map((x) => ({ news: 'n', video: 'v', trivia: 'T', photo: 'P' })[x.type]).join('')).join(' / '));
}
// 19) 새 카드: 오늘의 역사, 뭐가 먼저, 낯선 분야, 이어지는 이슈
{
  const load = (f) => import(pathToFileURL(path.join(ROOT, 'collector', f)).href);
  const { parseDayPage, crossCheck, historyCard, firstCard, kstDay, quizPool, cleanWiki } = await load('history.mjs');
  const { issueCard, tokens, timeline, findIssues } = await load('issues.mjs');
  const { wideCard } = await load('wide.mjs');
  // 날짜 문서 읽기: 사건 구역만, 한 해에 여러 줄, 기원전, 주석·틀 지우기
  const page = '== 탄생 ==\n* [[1900년]] - 누구\n== 사건 ==\n* [[기원전 45년]] - [[율리우스력]]이 시행되다.\n* [[1995년]] - [[세계 무역 기구|세계무역기구]]가 출범하다.<ref name="a">x</ref>\n* [[2002년]]\n** [[유로]] 지폐와 동전이 쓰이기 시작하다.\n** {{국기|독일}} [[독일]]에서 다른 일이 있었다.\n== 문화 ==\n* [[1999년]] - 빠져야 함';
  const ko = parseDayPage(page);
  assert.deepEqual(ko.map((e) => e.year), [-45, 1995, 2002, 2002]); assert.equal(ko[1].text, '세계무역기구가 출범하다.'); assert.deepEqual(ko[1].links, ['세계 무역 기구']);
  assert.equal(cleanWiki("'''[[가|나]]''' <small>다</small>{{라|{{마}}}}"), '나 다');
  // 교차 확인: 같은 해 + 같은 대상만 통과
  const facts = { '세계 무역 기구': { q: 'Q1', langs: 130 }, 유로: { q: 'Q2', langs: 200 }, 독일: { q: 'Q3', langs: 300 } };
  const ok = crossCheck(ko, [{ year: 1995, qids: ['Q1'] }, { year: 2002, qids: ['Q9'] }, { year: 2003, qids: ['Q2'] }], facts);
  assert.deepEqual(ok.map((e) => e.y), [1995], '영어판에 없는 사건은 빠짐');
  // 카드: 한국 시간 기준 날짜, 시간순, 정답 방향
  assert.equal(kstDay(Date.parse('2026-12-31T16:00:00Z')).key, '01-01', '한국 날짜');
  const ev = (y, t, s) => ({ y, t, w: t, s }), lib = { days: { '01-01': [ev(1995, '가 사건이 있었다', 9), ev(1863, '나 사건이 있었다', 8), ev(1502, '다 사건이 있었다', 7), ev(2002, '라 사건이 있었다', 6), ev(1983, '마 사건이 있었다', 5), ev(1950, '1949년에 이어진 사건', 4)] } };
  const t0 = Date.parse('2027-01-01T03:00:00Z'), hc = historyCard(lib, t0);
  assert.deepEqual(hc.events.map((e) => e.year), ['1502년', '1863년', '1995년']);
  // 퀴즈: 답이 보이는 글·오늘 카드에 나온 사건은 빼고, 한 번 나온 사건은 다시 안 쓴다
  const lib2 = { days: { '05-05': Array.from({ length: 30 }, (_, i) => ev(1800 + i * 7, `사건 ${String.fromCharCode(44032 + i * 28)}이 일어남`, 9)), '05-06': [ev(1950, '1949년에 이어진 사건', 9), ev(1900, '재미없는 사건 기록', 3)] } };
  const used = [], seenOpt = new Set();
  for (let i = 0; i < 8; i++) { const f = firstCard(lib2, t0, used); assert.ok(parseInt(f.years[f.answer]) < parseInt(f.years[1 - f.answer]), '정답이 더 이른 해'); for (const o of f.options) { assert.ok(!/\d{4}년|재미없는/.test(o) && !seenOpt.has(o), '퀴즈 거르기·반복 없음 ' + o); seenOpt.add(o); } }
  assert.equal(used.length, 16);
  assert.equal(historyCard({ days: { '01-01': [ev(1900, '가', 9), ev(1950, '나', 2)] } }, t0), null, '볼 만한 사건이 2개가 안 되면 쉼');
  assert.equal(historyCard({ days: {} }, t0), null); assert.equal(firstCard({ days: {} }, t0), null);
  // 실제 자료 점검
  const H = JSON.parse(readFileSync(path.join(ROOT, 'config/history.json'), 'utf8'));
  assert.equal(Object.keys(H.days).length, 366, '366일');
  for (const [k, list] of Object.entries(H.days)) for (const e of list) assert.ok(Number.isInteger(e.y) && e.t && e.w && !/[{}[\]|]/.test(e.t), '역사 자료 ' + k);
  const on = Object.keys(H.days).filter((k) => historyCard(H, Date.parse(`2028-${k}T03:00:00Z`))).length; assert.ok(on >= 180, '역사 카드가 나오는 날 ' + on);
  assert.ok(quizPool(H).length >= 150, '퀴즈 후보 ' + quizPool(H).length);
  // 낯선 분야
  const W = JSON.parse(readFileSync(path.join(ROOT, 'config/wide.json'), 'utf8')), S = JSON.parse(readFileSync(path.join(ROOT, 'data/wide-source.json'), 'utf8'));
  assert.equal(new Set(W.cards.map((c) => c.id)).size, W.cards.length, '낯선 분야 id 중복 없음');
  for (const c of W.cards) { for (const k of ['id', 'field', 'wiki', 'title', 'text']) assert.ok(c[k], `낯선 분야 ${c.id}에 ${k}`); assert.ok(S[c.wiki] && !S[c.wiki].missing, '근거 문서 있음 ' + c.wiki); }
  const stats = {}, fields = []; let at = 1;
  for (let i = 0; i < W.cards.length; i++) { const c = wideCard(W, S, stats); assert.ok(!stats[c.cardId], '다 돌기 전엔 반복 없음'); stats[c.cardId] = { n: 1, last: at++ }; fields.push(c.field); assert.ok(!c.image || (c.credit && c.creditUrl), '사진엔 저작권 표시 ' + c.cardId); }
  for (let i = 1; i < 20; i++) assert.notEqual(fields[i], fields[i - 1], '같은 분야가 이틀 연속 나오지 않음');
  // 이어지는 이슈
  assert.deepEqual(tokens('러·우크라, 성탄 휴전 앞두고 난타전(종합)').sort(), ['러시아', '우크라이나', '성탄', '휴전', '난타전'].sort());
  const D = (d, h = 3) => new Date(Date.parse('2027-01-10T00:00:00Z') - d * 864e5 + h * 3600e3).toISOString(), now = Date.parse('2027-01-10T06:00:00Z');
  const mk = (id, d, source, title, topic = 'current') => ({ id, type: 'news', topic, source, title, url: 'https://e.com/' + id, publishedAt: D(d) });
  const arts = [mk('a', 6, '갑신문', '화산섬 분화 시작해 주민 대피'), mk('b', 5, '갑신문', '화산섬 주민 대피 이틀째 항공편 취소'), mk('c', 3, '갑신문', '화산섬 분화로 공항 폐쇄'), mk('d', 1, '을일보', '화산섬 분화 잦아들어 주민 귀가'), mk('e', 0, '병뉴스', '화산섬 공항 다시 열려 주민 귀가 이어져'),
    mk('f', 4, '을일보', '지하철 요금 조정안 통과'), mk('g', 2, '병뉴스', '수도권 한파 특보 발령'), mk('h', 1, '갑신문', '국제 유가 소폭 상승')];
  const one = issueCard(arts, [], { now });
  assert.ok(one && one.card.title.startsWith('화산섬'), '이슈를 찾음'); assert.equal(one.card.rows.at(-1).source, '병뉴스', '마지막 줄은 가장 새 소식');
  assert.ok(one.card.rows.filter((r) => r.source === '갑신문').length <= 2, '한 언론사는 2줄까지'); assert.ok(!one.card.rows.some((r) => /지하철|한파|유가/.test(r.title)), '다른 사건이 안 섞임');
  assert.deepEqual(one.card.rows.map((r) => r.date), one.card.rows.map((r) => r.date).sort(), '시간순');
  assert.equal(issueCard(arts, [{ ...one.log, at: now - 864e5 }], { now }), null, '같은 이슈는 3일 안에 다시 안 나옴');
  assert.equal(issueCard(arts, [{ ...one.log, at: now - 5 * 864e5 }], { now }), null, '새 기사가 없으면 다시 안 나옴');
  assert.ok(issueCard(arts, [{ at: now - 5 * 864e5, ids: one.log.ids.slice(0, 3) }], { now }), '새 기사가 붙으면 다시 나옴');
  assert.equal(issueCard(arts.slice(5), [], { now }), null);
  // 수집기에 붙여서: 하루 첫 판에 역사·낯선 분야, 둘째 판에 퀴즈. 30장과 영상 1/3은 그대로. 정치 기사는 이슈에 안 들어감
  for (const d of ['site/data', 'data']) rmSync(path.join(T, d), { recursive: true, force: true });
  mkdirSync(path.join(T, 'data')); cpSync(path.join(ROOT, 'data/wide-source.json'), path.join(T, 'data/wide-source.json'));
  writeFileSync(cfgPath, JSON.stringify({ ...cfg, cardSlot: 'trivia', plugins: [], repeatHours: 0 }));
  const hf = JSON.parse(readFileSync(path.join(T, 'config/history.json'), 'utf8')); hf.days['12-08'] = [ev(1900, '가짜 사건 하나가 있었다', 9), ev(1950, '가짜 사건 둘이 있었다', 9)]; writeFileSync(path.join(T, 'config/history.json'), JSON.stringify(hf));
  const t1 = new Date(Date.parse(NOW1) - 8 * 864e5), old = ['202611300600-aaaaaa', t1.toISOString()];
  mkdirSync(path.join(T, 'site/data/batches'), { recursive: true });
  const back = (n) => new Date(Date.parse(NOW1) - n * 864e5).toISOString();
  const pastNews = [[6, '화산섬 분화 시작해 주민 대피'], [5, '화산섬 주민 대피 이틀째 항공편 취소'], [3, '화산섬 분화로 공항 폐쇄'], [1, '화산섬 분화 잦아들어 주민 귀가']].map(([d, title], i) => ({ ...mk('n-z' + i, 0, '을일보' + i, title), publishedAt: back(d) }));
  writeFileSync(path.join(T, 'site/data/batches', old[0] + '.json'), JSON.stringify({ v: 1, id: old[0], createdAt: old[1], items: [...pastNews, { ...pastNews[3], id: 'n-pol', title: '화산섬 분화 두고 여당 원내대표 발언', political: true }] }));
  writeFileSync(path.join(T, 'site/data/index.json'), JSON.stringify({ batches: [{ id: old[0], createdAt: old[1], count: 4, counts: {} }] }));
  run(NOW1); run('2026-12-08T12:00:00Z'); // 한국 시간으로 같은 날 15시, 21시
  const bs = readdirSync(path.join(T, 'site/data/batches')).sort().slice(1).map((f) => JSON.parse(readFileSync(path.join(T, 'site/data/batches', f), 'utf8')));
  const has = (b, t) => b.items.filter((x) => x.type === t).length;
  assert.deepEqual(['history', 'wide', 'first', 'issue'].map((t) => has(bs[0], t)), [1, 1, 0, 1], '첫 판'); assert.deepEqual(['history', 'wide', 'first', 'issue'].map((t) => has(bs[1], t)), [0, 0, 1, 0], '둘째 판');
  assert.equal(JSON.parse(readFileSync(path.join(T, 'data/state.json'), 'utf8')).quizUsed.length, 2, '나온 퀴즈를 기억');
  for (const b of bs) { assert.ok(b.items.length <= 30); assert.ok(has(b, 'video') / b.items.length <= 1 / 3 + 1e-9, '영상 1/3 이하 (새 카드)'); }
  assert.ok(!bs[0].items.find((x) => x.type === 'issue').rows.some((r) => r.title.includes('원내대표')), '정치 기사 제외');
  console.log('새 카드:', bs.map((b) => b.items.map((x) => ({ news: 'n', video: 'v', trivia: 'T', photo: 'P', history: 'H', first: 'F', wide: 'W', issue: 'I' })[x.type]).join('')).join(' / '));
}
console.log('순서:', first.items.map((x) => x.type[0]).join(''));
console.log('언론사별:', JSON.stringify(per), '정치:', pol, '채널별:', JSON.stringify(perCh), '배치 수:', batches.length);
console.log('ALL TESTS PASSED');
rmSync(T, { recursive: true, force: true });
