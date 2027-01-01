// 위키백과에서 자료를 한 번 만들어 저장소에 저장한다. 평소 수집과 따로, 필요할 때만 손으로 돌린다.
//   node collector/build-library.mjs history   → config/history.json (366일치 사건)
//   node collector/build-library.mjs wide      → data/wide-source.json (낯선 분야 카드의 근거: 도입부 글, 사진, 사진 저작권)
// GitHub에서는 Actions 탭의 "자료 만들기"로 돌린다.
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseDayPage, crossCheck } from './history.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...p) => path.join(ROOT, ...p);
const UA = 'my-feed/1.0 (personal reader; https://github.com/ytg1616/my-feed)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, 'api-user-agent': UA }, signal: AbortSignal.timeout(20000) });
      if (r.ok) { await sleep(60); return await r.json(); }
      if (r.status === 404) return null;
      await r.body?.cancel();
      await sleep((+r.headers.get('retry-after') || 2 ** i * 2) * 1000);
    } catch { await sleep(2 ** i * 1500); }
  }
  throw new Error('못 받음: ' + url.slice(0, 160));
}
const api = async (host, params) => {
  const r = await get(`https://${host}/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', ...params }));
  if (r?.error && r.error.code !== 'missingtitle') throw new Error(`${host}: ${r.error.code}`); // 조용히 빈 자료가 되지 않게
  return r;
};
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
// 요청한 제목 → 실제 문서 제목 (띄어쓰기 정리, 넘겨주기)
function resolver(q) {
  const next = new Map();
  for (const x of [...(q.normalized || []), ...(q.redirects || [])]) next.set(x.from, x.to);
  return (t) => { for (let i = 0; i < 4 && next.has(t); i++) t = next.get(t); return t; };
}

const RAW = '.work/history-raw.json'; // 받은 원본. 있으면 다시 안 받고 고르기만 새로 한다 (git에는 안 올라감)
async function fetchHistory() {
  const ko = {}, en = {};
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; d++) {
    const key = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    const page = await api('ko.wikipedia.org', { action: 'parse', page: `${m}월 ${d}일`, prop: 'wikitext', redirects: '1' });
    ko[key] = parseDayPage(page?.parse?.wikitext || '');
    if (!ko[key].length) console.log('사건을 못 읽은 날', key, JSON.stringify((page?.parse?.wikitext || '').match(/^==.*$/gm)?.slice(0, 8)));
    en[key] = [];
    for (const kind of ['events', 'selected']) {
      const r = await get(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/${kind}/${key.replace('-', '/')}`);
      for (const e of r?.[kind] || []) en[key].push({ year: e.year, qids: (e.pages || []).map((p) => p.wikibase_item).filter(Boolean), selected: kind === 'selected' });
    }
    if (d === 1) console.log(key, 'ko', ko[key].length, 'en', en[key].length);
  }
  // 영어판에 같은 해가 있는 줄의 링크만 번호를 물어본다
  const titles = new Set();
  for (const [key, list] of Object.entries(ko)) { const ys = new Set(en[key].map((e) => e.year)); for (const e of list) if (ys.has(e.year)) e.links.forEach((l) => titles.add(l)); }
  console.log('문서', titles.size, '개의 번호와 언어 수 확인');
  const facts = {};
  for (const part of chunk([...titles], 50)) {
    const r = await api('ko.wikipedia.org', { action: 'query', prop: 'pageprops|langlinkscount', ppprop: 'wikibase_item', redirects: '1', titles: part.join('|') });
    const real = resolver(r?.query || {}), pages = new Map((r?.query?.pages || []).map((p) => [p.title, p]));
    for (const t of part) { const p = pages.get(real(t)); if (p?.pageprops?.wikibase_item) facts[t] = { q: p.pageprops.wikibase_item, langs: p.langlinkscount || 0 }; }
  }
  return { ko, en, facts };
}
async function buildHistory() {
  let raw;
  if (existsSync(P(RAW))) raw = JSON.parse(await readFile(P(RAW), 'utf8'));
  else { raw = await fetchHistory(); await mkdir(P('.work'), { recursive: true }); await writeFile(P(RAW), JSON.stringify(raw)); }
  const { ko, en, facts } = raw, out = {}; let total = 0;
  const extra = JSON.parse(await readFile(P('config/history-extra.json'), 'utf8')).events;
  for (const key of Object.keys(ko)) {
    const mine = extra.filter((e) => e.d === key).map((e) => ({ y: e.y, t: e.t, w: e.w, s: 10, c: 1 }));
    // 같은 해에 같은 일이 두 번 들어가지 않게: 직접 쓴 글이 있으면 그 해의 자동 항목은 뺀다
    out[key] = [...mine, ...crossCheck(ko[key], en[key], facts, { key }).filter((e) => !mine.some((m) => m.y === e.y))].sort((a, b) => b.s - a.s).slice(0, 10);
    total += out[key].length;
  }
  const counts = Object.values(out).map((x) => x.length);
  console.log(`사건 ${total}개 · 하루 평균 ${(total / counts.length).toFixed(1)} · 2개 미만인 날 ${counts.filter((n) => n < 2).length} · 3개 미만인 날 ${counts.filter((n) => n < 3).length}`);
  const lines = Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: [\n${v.map((e) => '   ' + JSON.stringify(e)).join(',\n')}\n  ]`);
  await writeFile(P('config/history.json'), `{\n "note": "오늘의 역사. 한국어 위키백과 날짜 문서에서, 영어판에도 같은 날·같은 해·같은 대상으로 있는 사건만 남겼다 (글: 위키백과, CC BY-SA 4.0). c가 붙은 것은 Claude가 쓴 글. y 연도, t 글, w 문서, s 점수. node collector/build-library.mjs history 로 다시 만든다.",\n "days": {\n${lines.join(',\n')}\n }\n}\n`);
}

const strip = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();
async function buildWide() {
  const wide = JSON.parse(await readFile(P('config/wide.json'), 'utf8'));
  const want = [...new Set(wide.cards.map((c) => c.wiki))], out = {};
  for (const part of chunk(want, 20)) {
    const r = await api('ko.wikipedia.org', { action: 'query', redirects: '1', prop: 'extracts|pageimages|langlinkscount', exintro: '1', explaintext: '1', exlimit: '20', piprop: 'name|thumbnail', pithumbsize: '500', pilimit: '50', titles: part.join('|') });
    const real = resolver(r?.query || {}), pages = new Map((r?.query?.pages || []).map((p) => [p.title, p]));
    for (const t of part) {
      const p = pages.get(real(t));
      if (!p || p.missing) { out[t] = { missing: true }; continue; }
      out[t] = { title: p.title, langs: p.langlinkscount || 0, extract: String(p.extract || '').replace(/\s+/g, ' ').slice(0, 900), file: p.pageimage || '', thumb: p.thumbnail?.source || '' };
    }
  }
  const files = Object.values(out).filter((x) => x.file);
  for (const part of chunk(files, 40)) {
    const r = await api('commons.wikimedia.org', { action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata|size', iiextmetadatafilter: 'LicenseShortName|Artist|ImageDescription', titles: part.map((x) => 'File:' + x.file).join('|') });
    const real = resolver(r?.query || {}), pages = new Map((r?.query?.pages || []).map((p) => [p.title, p]));
    for (const x of part) {
      const i = pages.get(real('File:' + x.file))?.imageinfo?.[0];
      if (!i) { x.thumb = ''; continue; }
      const m = i.extmetadata || {};
      Object.assign(x, { license: strip(m.LicenseShortName?.value), artist: strip(m.Artist?.value).slice(0, 60), desc: strip(m.ImageDescription?.value).slice(0, 160), page: i.descriptionurl, w: i.width, h: i.height });
    }
  }
  const bad = Object.entries(out).filter(([, v]) => v.missing).map(([k]) => k);
  console.log(`문서 ${want.length - bad.length}/${want.length} · 사진 ${files.length} · 없는 문서: ${bad.join(', ') || '없음'}`);
  await mkdir(P('data'), { recursive: true });
  await writeFile(P('data/wide-source.json'), JSON.stringify(out, null, 1) + '\n');
}

const job = process.argv[2];
if (job === 'history') await buildHistory();
else if (job === 'wide') await buildWide();
else { console.error('history 또는 wide를 적어줘'); process.exit(1); }
