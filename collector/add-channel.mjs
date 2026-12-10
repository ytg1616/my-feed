// 영상 채널 확인·추가: npm run add-channel -- <채널 주소 | @핸들 | UC… | 재생목록 주소 | PL…> [옵션]
//   옵션: --yes(실제로 적기, 없으면 확인만) --name "표시 이름" --lang ko|en --group 이름 --recent 일수
// 하는 일: 채널 ID를 찾고 → 그 채널의 피드를 직접 받아 진짜 이름·최근 영상을 보여준다.
// 사칭 채널(예: @kurzgesagt_ko)이나 엉뚱한 채널(EBS 전체)을 막으려면 사람이 이름과 영상을 보고 고르는 게 확실해서,
// 기본은 "보여주기만" 하고 --yes를 붙였을 때만 config/sources.json에 한 줄 넣는다.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { findChannelId, ytFeedUrl } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'config/sources.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

// 입력이 무엇인지 가린다 → { playlistId } | { channelId } | { handle }
export function parseInput(raw) {
  const s = String(raw || '').trim();
  const pl = s.match(/[?&]list=((?:PL|UU|OL)[\w-]{10,})/) || s.match(/^((?:PL|UU|OL)[\w-]{10,})$/);
  if (pl) return { playlistId: pl[1] };
  const uc = s.match(/(?:^|\/channel\/)(UC[\w-]{22})(?:$|[/?#])/);
  if (uc) return { channelId: uc[1] };
  const at = s.match(/(?:^|youtube\.com\/)@([\w.\-가-힣%]+)/);
  if (at) return { handle: decodeURIComponent(at[1]) };
  throw new Error('채널 주소, @핸들, UC로 시작하는 채널 ID, 재생목록 주소 중 하나를 줘: ' + s);
}

// 유튜브 Atom 피드 → 이름·영상 목록 요약
export function describeFeed(body) {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' }).parse(body);
  const f = doc?.feed;
  if (!f) throw new Error('유튜브 피드가 아님');
  const list = f.entry == null ? [] : Array.isArray(f.entry) ? f.entry : [f.entry];
  const videos = list.map((e) => {
    const links = (Array.isArray(e.link) ? e.link : [e.link]).map((l) => String(l?.['@_href'] || ''));
    return { title: String(e.title ?? ''), publishedAt: String(e.published ?? ''), isShort: links.some((h) => h.includes('/shorts/')) };
  });
  const author = Array.isArray(f.author) ? f.author[0] : f.author;
  return { title: String(f.title ?? ''), author: String(author?.name ?? ''), channelId: String(f['yt:channelId'] ?? ''), videos };
}

// sources.json의 "channels" 배열 끝에 한 줄을 끼워 넣는다. 파일 전체를 다시 쓰지 않는 건
// 존이 띄어 둔 빈 줄·순서를 그대로 두려고. 결과가 올바른 JSON인지 마지막에 확인한다.
export function insertChannel(text, ch) {
  const key = text.indexOf('"channels"');
  const open = text.indexOf('[', key);
  if (key < 0 || open < 0) throw new Error('sources.json에서 "channels"를 못 찾음');
  let depth = 0, inStr = false, close = -1;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) { close = i; break; }
  }
  if (close < 0) throw new Error('channels 배열이 안 닫힘');
  const before = text.slice(0, close).replace(/\s*$/, '');
  const empty = before.endsWith('[');
  const block = JSON.stringify(ch, null, 2).split('\n').map((l) => '    ' + l).join('\n');
  const out = before + (empty ? '\n' : ',\n') + block + '\n  ' + text.slice(close);
  const want = JSON.parse(text); want.channels = [...(want.channels || []), ch];
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(want)) throw new Error('끼워 넣은 결과가 예상과 다름');
  return out;
}

export function sameChannel(a, b) {
  return (a.channelId && a.channelId === b.channelId) || (a.playlistId && a.playlistId === b.playlistId);
}

function parseArgs(argv) {
  const o = { yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--yes') o.yes = true;
    else if (['--name', '--lang', '--group', '--recent'].includes(a)) o[a.slice(2)] = argv[++i];
    else if (!o.input) o.input = a;
  }
  return o;
}

async function get(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'ko-KR,ko;q=0.9' }, signal: AbortSignal.timeout(40000) });
  return { status: r.status, body: await r.text(), url: r.url };
}

const daysAgo = (iso) => Math.floor((Date.now() - new Date(iso)) / 864e5);

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!o.input) { console.log('쓰는 법: npm run add-channel -- @핸들 [--yes] [--name 이름] [--lang ko|en] [--group 묶음] [--recent 일수]'); process.exit(1); }
  const want = parseInput(o.input);

  if (want.handle) {
    const page = await get(`https://www.youtube.com/@${encodeURIComponent(want.handle)}`);
    if (page.status !== 200) throw new Error(`@${want.handle} 채널 페이지가 안 열림 (HTTP ${page.status}) — 핸들이 맞는지 확인`);
    if (/consent\.youtube|captcha|unusual traffic/i.test(page.url + page.body.slice(0, 3000))) throw new Error('유튜브가 확인 페이지를 띄움 — 채널 주소에서 UC… ID를 직접 복사해서 줘');
    want.channelId = findChannelId(page.body);
    if (!want.channelId) throw new Error(`@${want.handle} 페이지에서 채널 ID를 못 찾음 — UC… ID를 직접 줘`);
  }
  const feedUrl = want.playlistId ? `https://www.youtube.com/feeds/videos.xml?playlist_id=${want.playlistId}` : ytFeedUrl(want.channelId);
  const feed = await get(feedUrl);
  if (feed.status !== 200) throw new Error(`피드가 안 열림 (HTTP ${feed.status}) — ID가 틀렸거나 비공개`);
  const info = describeFeed(feed.body);

  const ch = { name: o.name || (want.playlistId ? info.title : info.author || info.title) };
  if (want.playlistId) ch.playlistId = want.playlistId; else ch.channelId = want.channelId;
  ch.lang = o.lang || (/[가-힣]/.test(ch.name + info.videos.slice(0, 5).map((v) => v.title).join('')) ? 'ko' : 'en');
  if (o.group) ch.group = o.group;
  if (o.recent) ch.onlyRecentDays = Number(o.recent);

  const v = info.videos, shorts = v.filter((x) => x.isShort).length;
  console.log(`\n${want.playlistId ? '재생목록' : '채널'}: ${want.playlistId ? `${info.title} (올린 채널: ${info.author})` : info.author}`);
  console.log(`주소: ${want.playlistId ? 'https://www.youtube.com/playlist?list=' + want.playlistId : 'https://www.youtube.com/channel/' + want.channelId}`);
  console.log(`피드 영상 ${v.length}개 (쇼츠 ${shorts}) · 마지막 업로드 ${v[0] ? daysAgo(v[0].publishedAt) + '일 전' : '없음'}`);
  for (const x of v.slice(0, 5)) console.log(`  - ${x.publishedAt.slice(0, 10)} ${x.isShort ? '[쇼츠] ' : ''}${x.title}`);

  const warn = [];
  if (!v.length) warn.push('영상이 하나도 없음');
  else if (daysAgo(v[0].publishedAt) > 90) warn.push('석 달 넘게 새 영상이 없음 — 피드에 거의 안 나올 것');
  if (v.length && shorts / v.length > 0.7) warn.push('대부분 쇼츠');
  const text = readFileSync(CONFIG, 'utf8');
  const cfg = JSON.parse(text.replace(/^﻿/, ''));
  const dup = (cfg.channels || []).find((c) => sameChannel(c, ch));
  if (dup) warn.push(`이미 있음: "${dup.name}"`);
  for (const w of warn) console.log('주의: ' + w);

  console.log('\n넣을 줄:', JSON.stringify(ch));
  if (!o.yes) { console.log('\n확인만 했어. 이 채널이 맞으면 같은 명령 끝에 --yes를 붙여서 다시 돌려.'); return; }
  if (dup) { console.log('이미 있어서 안 넣었어.'); process.exitCode = 1; return; }
  writeFileSync(CONFIG, insertChannel(text.replace(/^﻿/, ''), ch));
  console.log('config/sources.json에 넣었어. npm test로 확인한 뒤 커밋하면 다음 수집부터 나와.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('실패: ' + e.message); process.exit(1); });
}
