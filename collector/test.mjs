// 수집기 테스트: 가짜 RSS로 임시 폴더에서 두 번 돌려 규칙이 지켜지는지 확인
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { similar, isOpinion } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = mkdtempSync(path.join(tmpdir(), 'feedtest-'));
for (const d of ['config', 'collector', 'node_modules', 'package.json']) cpSync(path.join(ROOT, d), path.join(T, d), { recursive: true });
const cfg = JSON.parse(readFileSync(path.join(T, 'config/sources.json'), 'utf8'));
const NOW1 = '2026-12-08T06:00:00Z';
const run = (now) => execFileSync('node', ['collector/collect.mjs'], { cwd: T, env: { ...process.env, FEED_FIXTURES: 'collector/fixtures', FEED_NOW: now }, encoding: 'utf8' });

execFileSync('node', ['collector/make-fixtures.mjs'], { cwd: T, env: { ...process.env, FEED_NOW: NOW1 } });
console.log(run(NOW1).trim());
console.log(run('2026-12-08T12:00:00Z').trim());

const index = JSON.parse(readFileSync(path.join(T, 'site/data/index.json'), 'utf8'));
const batches = readdirSync(path.join(T, 'site/data/batches')).map((f) => JSON.parse(readFileSync(path.join(T, 'site/data/batches', f), 'utf8')));
assert.ok(batches.length >= 1, '배치가 하나 이상');
const first = batches.find((b) => b.id === index.batches.at(-1).id);

// 1) 30개 이하, 6번째마다 공부 카드
assert.ok(first.items.length <= 30);
first.items.forEach((x, i) => assert.equal(x.type === 'study', (i + 1) % 6 === 0, `${i + 1}번째 칸 공부카드 규칙`));
// 2) 사설·오래된 기사 없음
for (const x of first.items.filter((x) => x.type === 'news')) {
  assert.ok(!isOpinion(x, cfg), '사설 제외: ' + x.title);
  assert.ok(!x.title.includes('오래된'), '오래된 기사 제외');
}
// 3) 언론사당 상한, 정치 상한
const per = {}; let pol = 0;
for (const x of first.items.filter((x) => x.type === 'news')) { per[x.source] = (per[x.source] || 0) + 1; if (x.political) pol++; }
assert.ok(Object.values(per).every((c) => c <= cfg.perOutletCap), '언론사 상한 ' + JSON.stringify(per));
assert.ok(pol <= cfg.politicsCap, '정치 상한 ' + pol);
// 4) 비슷한 제목 중복 없음
const titles = first.items.filter((x) => x.type === 'news').map((x) => x.title);
for (let i = 0; i < titles.length; i++) for (let j = i + 1; j < titles.length; j++) assert.ok(!similar(titles[i], titles[j]), `중복: ${titles[i]} / ${titles[j]}`);
// 5) 쿠르츠 영/한이 한 배치에 같이 나오지 않음
for (const b of batches) {
  const kz = new Set(b.items.filter((x) => x.group === 'kurzgesagt').map((x) => x.channel));
  assert.ok(kz.size <= 1, '쿠르츠 채널 섞임');
}
// 6) 두 배치 사이에 같은 항목 반복 없음
const seen = new Set();
for (const b of batches) for (const x of b.items.filter((x) => x.type !== 'study')) { assert.ok(!seen.has(x.id), '반복 ' + x.title); seen.add(x.id); }
// 7) 주제 골고루
const topics = new Set(first.items.filter((x) => x.type === 'news').map((x) => x.topic));
assert.equal(topics.size, cfg.topics.length, '모든 주제 포함');

console.log('순서:', first.items.map((x) => x.type[0]).join(''));
console.log('언론사별:', JSON.stringify(per), '정치:', pol, '배치 수:', batches.length);
console.log('ALL TESTS PASSED');
rmSync(T, { recursive: true, force: true });
