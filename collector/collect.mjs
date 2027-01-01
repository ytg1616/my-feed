// 수집기: 소스(뉴스·유튜브·플러그인)를 모아 30개짜리 배치 하나를 만든다.
// 실행: node collector/collect.mjs   (GitHub Actions가 몇 시간마다 실행)
// 테스트: FEED_FIXTURES=collector/fixtures node collector/collect.mjs
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pickNews, pickVideos, videoLimit, pickStudy, studyGroups, repeatStudy, pickTrivia, leastShown, mix, sha } from './lib.mjs';
import { ADAPTERS } from './sources/index.mjs';
import { pickPhoto } from './photos.mjs';
import { historyCard, firstCard, kstDay } from './history.mjs';
import { issueCard } from './issues.mjs';
import { wideCard } from './wide.mjs';
import { refreshBacklog, backlogCards, pickBacklog, findDead } from './backlog.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...p) => path.join(ROOT, ...p);
const FIXTURES = process.env.FEED_FIXTURES ? path.resolve(process.env.FEED_FIXTURES) : null;
const NOW = process.env.FEED_NOW ? new Date(process.env.FEED_NOW).getTime() : Date.now();
const UA = 'Mozilla/5.0 (my-feed personal reader)';
const YT_KEY = (process.env.YOUTUBE_API_KEY || '').trim(); // 옛날 영상용. 없으면 그 기능만 쉰다
const ISSUE_DAYS = 14; // 이어지는 이슈를 찾을 때 돌아보는 날수
const BATCH_FORMAT = 1; // 카드 계약 버전 (docs/CARDS.md)

// BOM(Windows 메모장·PowerShell이 붙이는 보이지 않는 글자)이 있어도 읽히게
const readJson = async (f, dflt) => (existsSync(f) ? JSON.parse((await readFile(f, 'utf8')).replace(/^﻿/, '')) : dflt);
const writeJson = (f, v) => writeFile(f, JSON.stringify(v, null, 1) + '\n');
const log = (...a) => console.log('[feed]', ...a);

// ---------- 네트워크 (테스트 때는 fixtures 폴더에서 읽음) ----------
async function fetchText(url, { manual = false, headers = {} } = {}) {
  if (FIXTURES) {
    const map = await readJson(path.join(FIXTURES, 'map.json'), {});
    const f = map[url];
    if (!f) return { status: 404, body: '' };
    if (typeof f === 'number') return { status: f, body: '' };
    if (typeof f === 'object') return { status: f.status, location: f.location || '', body: '' };
    return { status: 200, body: await readFile(path.join(FIXTURES, f), 'utf8') };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { 'user-agent': UA, 'accept-language': 'ko-KR,ko;q=0.9', ...headers },
        redirect: manual ? 'manual' : 'follow',
        signal: AbortSignal.timeout(15000),
      });
      if (manual) { await r.body?.cancel(); return { status: r.status, location: r.headers.get('location') || '', body: '' }; }
      return { status: r.status, body: await r.text() };
    } catch (e) {
      if (attempt === 1) { log('실패', url, e.message); return { status: 0, body: '' }; }
    }
  }
}

// 저장소 안의 파일만 읽는다 (플러그인 path용)
async function readLocal(rel) {
  const f = path.resolve(ROOT, rel);
  if (!f.startsWith(ROOT + path.sep)) throw new Error('저장소 밖 경로는 못 읽어: ' + rel);
  return readFile(f, 'utf8');
}

async function pool(tasks, n = 6) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); } }));
  return out;
}

// 쇼츠 여부: 보통은 피드 링크(/shorts/)로 이미 정해져 있다. 없을 때만 /shorts/ID 를 찔러 본다.
async function detectShort(v, state) {
  if (typeof v.isShort === 'boolean') return v.isShort;
  if (v.videoId in state.shorts) return state.shorts[v.videoId];
  const r = await fetchText(`https://www.youtube.com/shorts/${v.videoId}`, { manual: true });
  let isShort = null;
  if (r.status === 200) isShort = true;
  // 동의 화면·봇 확인 같은 엉뚱한 리다이렉트는 '모름'으로 둔다 (틀린 값을 영구히 기억하지 않게)
  else if (r.status >= 300 && r.status < 400 && /^https:\/\/(www|m)\.youtube\.com\/watch\?v=/.test(r.location || '')) isShort = false;
  if (isShort !== null) state.shorts[v.videoId] = isShort;
  return isShort;
}

// ---------- 설정 → 소스 목록 ----------
const LANES = ['news', 'video', 'study'];
function buildSources(cfg) {
  const out = [];
  for (const t of cfg.topics || []) for (const spec of t.feeds) out.push({ id: `gnews:${t.id}:${spec}`, type: 'gnews', lane: 'news', spec, topic: { id: t.id, label: t.label } });
  for (const ch of cfg.channels || []) out.push({ id: `youtube:${ch.name}`, type: 'youtube', lane: 'video', channel: ch });
  // lane은 news·video·study 셋 중 하나만 (오타면 news로)
  for (const p of cfg.plugins || []) if (!p.disabled) out.push({ ...p, lane: LANES.includes(p.lane) ? p.lane : 'news' });
  return out;
}

// 화면이 쓰지 않는 필드는 배치에 싣지 않는다 (배치 크기 절약)
const STRIP = ['rank', 'sourceUrl', 'fromBacklog'];
const slim = (x) => { const o = { ...x }; for (const k of STRIP) delete o[k]; return o; };

// ---------- 메인 ----------
async function main() {
  const cfg = await readJson(P('config/sources.json'));
  const study = await readJson(P('config/study.json'), { cards: [] });
  const trivia = await readJson(P('config/trivia.json'), { cards: [], photos: [] });
  const history = await readJson(P('config/history.json'), { days: {} });
  const wide = await readJson(P('config/wide.json'), { cards: [] }), wideSource = await readJson(P('data/wide-source.json'), {});
  const state = await readJson(P('data/state.json'), { shown: {}, study: {}, channelIds: {}, shorts: {} });
  for (const k of ['shown', 'study', 'channelIds', 'shorts']) state[k] ||= {};
  const index = await readJson(P('site/data/index.json'), { batches: [] });
  await mkdir(P('site/data/batches'), { recursive: true });
  await mkdir(P('data'), { recursive: true });

  // 1) 모든 소스에서 카드 모으기. 소스 하나가 실패해도 나머지는 계속.
  const ctx = { fetchText, readLocal, state, now: NOW, log };
  const sources = buildSources(cfg);
  const health = {};
  const results = await pool(sources.map((src) => async () => {
    const adapter = ADAPTERS[src.type];
    if (!adapter) { log('모르는 소스 종류, 건너뜀:', src.type, src.id); health[src.id] = { ok: false, error: '모르는 종류 ' + src.type }; return { src, cards: [] }; }
    try {
      const cards = await adapter.collect(src, ctx);
      health[src.id] = { ok: true, count: cards.length };
      return { src, cards };
    } catch (e) {
      log('소스 실패:', src.id, e.message);
      health[src.id] = { ok: false, error: String(e.message).slice(0, 200) };
      return { src, cards: [] };
    }
  }));
  const okCount = Object.values(health).filter((h) => h.ok).length;
  const failed = sources.length - okCount;

  // 2) 갈래(lane)별로 나누기
  const seen = (x) => state.shown[x.id];
  const builtIn = (r) => r.src.type === 'gnews' || r.src.type === 'youtube';
  const news = dedupeById(results.filter((r) => r.src.type === 'gnews').flatMap((r) => r.cards)).filter((x) => !seen(x));
  const videos = dedupeById(results.filter((r) => r.src.type === 'youtube').flatMap((r) => r.cards)).filter((x) => !seen(x));
  // 플러그인 카드: 소스마다 max개까지. 공부 카드(type study)는 반복 순환에 합류, 나머지는 한 번만 나옴.
  const plugin = { news: [], video: [], study: [] }, studyPool = [...(study.cards || [])];
  for (const r of results.filter((r) => !builtIn(r))) {
    const fresh = [];
    for (const c of r.cards) {
      if (c.type === 'study' && c.lane === 'study') studyPool.push({ ...c, id: c.cardId });
      else if (!seen(c)) fresh.push(c);
    }
    (plugin[r.src.lane] || plugin.news).push(...fresh.slice(0, r.src.max ?? 3));
  }
  log(`소스 ${okCount}/${sources.length}개 성공 · 새 뉴스 ${news.length} · 새 영상 ${videos.length} · 플러그인 ${plugin.news.length + plugin.video.length + plugin.study.length}`);

  // 3) 고르기
  // 카드 칸(cardSlot): 'trivia' 상식·우주 사진 / 'study' 공부 카드 / 'off' 없음.
  // 없을 때는 이 칸으로 오던 플러그인 카드(마감 등)를 뉴스 갈래로 옮겨 잃지 않게 한다.
  const slot = cfg.cardSlot || 'off';
  const studyEvery = slot === 'study' ? cfg.studyEvery : slot === 'trivia' ? cfg.triviaEvery : 0;
  if (!studyEvery) plugin.news.push(...plugin.study.splice(0));
  const contentSlots = cfg.batchSize - (studyEvery ? Math.floor(cfg.batchSize / studyEvery) : 0);
  const studySlots = (n) => (studyEvery ? Math.floor((n + Math.floor(n / (studyEvery - 1))) / studyEvery) : 0);
  const groupChannel = new Map();
  const pickedVideos = [...plugin.video, ...pickVideos(videos, Math.max(0, cfg.videoTarget - plugin.video.length), { perChannelCap: cfg.perChannelCap || 0, groupChannel })];
  // 새 영상이 목표보다 적으면 옛날 영상으로 채운다 (채널 골고루, 이미 본 것 제외)
  const store = await readJson(P('data/backlog.json'), { channels: {} });
  const { errors: backlogErrors, wanted } = await refreshBacklog(store, cfg.channels || [], { key: YT_KEY, fetchText, channelIds: state.channelIds, now: NOW, log });
  const dead = new Set(), inFeed = new Set(videos.map((v) => v.id));
  const need = Math.max(0, cfg.videoTarget - pickedVideos.length);
  let old = [];
  for (let i = 0; i < 4 && need; i++) {
    const pool = backlogCards(store, wanted, (id) => state.shown[id] || inFeed.has(id) || dead.has(id));
    old = pickBacklog(pool, need, { picked: pickedVideos, perChannelCap: cfg.perChannelCap || 0, groupChannel });
    let bad; try { bad = await findDead(old, { key: YT_KEY, fetchText }); } catch (e) { backlogErrors.push('재생 확인: ' + e.message); break; }
    if (!bad.size) break;
    for (const id of bad) dead.add('v-' + id);
    old = old.filter((v) => !bad.has(v.videoId));
  }
  for (const c of Object.values(store.channels)) c.videos = c.videos.filter(([id]) => !dead.has('v-' + id));
  if (old.length) log(`옛날 영상 ${old.length}개로 채움`);
  if (Object.keys(store.channels).length) await writeFile(P('data/backlog.json'), JSON.stringify(store) + '\n');
  pickedVideos.push(...old);
  for (const v of old) if (v.group) groupChannel.set(v.group, v.channel);

  // 최근 며칠 배치에 나온 제목 (거의 같은 기사가 판을 바꿔 가며 다시 나오지 않게)
  const recent = [], past = []; // past: 이어지는 이슈를 찾을 2주치 기사
  for (const b of index.batches || []) {
    const age = NOW - new Date(b.createdAt); if (age > ISSUE_DAYS * 864e5) break; // 최신순
    for (const x of (await readJson(P('site/data/batches', b.id + '.json'), { items: [] })).items) if (x.type === 'news') { past.push(x); if (age <= (cfg.repeatHours || 0) * 3600e3) recent.push(x.title); }
  }
  const pickedNews = [...plugin.news, ...pickNews(news, cfg, Math.max(0, contentSlots - pickedVideos.length - plugin.news.length), NOW, recent)];
  // 이어지는 이슈 한 장 (정치 기사는 빼고). 뉴스 칸 하나를 대신 쓴다
  const issue = cfg.issueCards ? issueCard([...past, ...pickedNews].filter((x) => x.type === 'news' && !x.political), state.issues || [], { now: NOW }) : null;
  if (issue && pickedNews.length > plugin.news.length && pickedNews.length + pickedVideos.length >= contentSlots) pickedNews.pop();
  const issues = issue ? [issue.card] : [];
  // 뉴스가 부족해서 남는 칸은 영상으로 더 채운다 (채널 상한은 풀고, 쿠르츠 영/한 규칙은 유지)
  const room = contentSlots - pickedVideos.length - pickedNews.length - issues.length;
  const extraVideos = room > 0 ? pickVideos(videos.filter((v) => !pickedVideos.includes(v)), room, { groupChannel }) : [];
  // 영상은 전체의 videoMaxShare(1/3)를 넘지 않는다. 뉴스가 모자란 날엔 영상으로 메우지 않고 배치가 짧아진다.
  let allVideos = [...pickedVideos, ...extraVideos];
  while (allVideos.length > videoLimit(pickedNews.length + issues.length + studySlots(pickedNews.length + issues.length + allVideos.length), cfg.videoMaxShare)) allVideos.pop();
  for (const v of allVideos) if (v.type === 'video' && v.videoId) v.isShort = await detectShort(v, state);
  const fresh = pickedNews.length + issues.length + allVideos.length;

  index.checkedAt = new Date(NOW).toISOString();
  index.updateEveryHours = cfg.updateEveryHours;
  if (YT_KEY) health['youtube:옛날 영상'] = backlogErrors.length ? { ok: false, error: backlogErrors.join(' / ').slice(0, 200) } : { ok: true, count: old.length };
  index.health = summarizeHealth(index.health || {}, health, NOW);

  if (fresh < cfg.minNewItems) {
    log(`새 항목이 ${fresh}개뿐이라 이번엔 배치를 만들지 않음 (최소 ${cfg.minNewItems})`);
    await writeJson(P('site/data/index.json'), index);
    await writeJson(P('data/state.json'), state);
    return finish(failed, sources.length);
  }

  const studyCount = studySlots(fresh);
  // 한 번만 나오는 플러그인 카드(마감 등)가 먼저, 남은 공부 칸은 같은 카드를 studyRepeat번씩 연달아
  const oneShots = plugin.study.slice(0, studyCount);
  const left = studyCount - oneShots.length;
  let pickedStudy = oneShots;
  if (slot === 'trivia' && left > 0) { // 하루 한 장짜리(역사·낯선 분야·뭐가 먼저)를 먼저, 그다음 우주 사진 1장, 나머지는 상식
    const today = kstDay(NOW).key, done = state.daily?.day === today ? state.daily.types : [];
    const MAKE = { history: () => historyCard(history, NOW), wide: () => wideCard(wide, wideSource, state.study), first: () => firstCard(history, NOW, (state.quizUsed ||= [])) };
    const daily = [];
    for (const t of cfg.dailyCards || []) if (daily.length < Math.min(cfg.dailyPerBatch || 2, left) && !done.includes(t)) { const c = MAKE[t]?.(); if (c) daily.push(c); }
    state.daily = { day: today, types: [...done, ...daily.map((c) => c.type)] };
    const rest = left - daily.length;
    const photo = rest > 0 ? await pickPhoto(trivia.photos || [], state.study, { fetchText, order: (l, s) => leastShown(l, s), random: Math.random, log }) : null;
    const quiz = pickTrivia(trivia.cards || [], state.study, rest - (photo ? 1 : 0));
    // 비슷한 모양끼리 붙지 않게 번갈아 놓는다
    const others = [...quiz]; if (photo) others.splice(Math.floor(quiz.length / 2), 0, photo);
    const row = []; while (daily.length || others.length) { if (daily.length) row.push(daily.shift()); if (others.length) row.push(others.shift()); }
    pickedStudy = [...oneShots, ...row];
  } else if (left > 0) {
    const groups = studyGroups(left, cfg.studyRepeat || 1);
    pickedStudy = [...oneShots, ...repeatStudy(pickStudy(studyPool, state.study, groups.length), groups)];
  }
  const items = mix({ news: pickedNews, videos: allVideos, study: [...pickedStudy.slice(0, 1), ...issues, ...pickedStudy.slice(1)], batchSize: cfg.batchSize, bundle: cfg.newsBundle || 1 }).map(slim);

  // 4) 저장
  const createdAt = new Date(NOW).toISOString();
  const id = createdAt.slice(0, 16).replace(/[-T:]/g, '') + '-' + sha(items.map((x) => x.id).join()).slice(0, 6);
  await writeJson(P('site/data/batches', id + '.json'), { v: BATCH_FORMAT, id, createdAt, items });

  const studied = new Set(); // 한 배치에서 여러 번 나와도 1번으로 센다
  for (const x of items) {
    if (x.lane === 'study' && x.cardId) { // 공부·상식·사진 카드는 돌아가며 다시 나오고(횟수만 센다), 나머지는 한 번만
      if (studied.has(x.cardId)) continue;
      studied.add(x.cardId);
      const s = state.study[x.cardId] || { n: 0, last: 0 };
      state.study[x.cardId] = { n: s.n + 1, last: NOW };
    } else state.shown[x.id] = createdAt;
  }
  // 뉴스 기록은 2주만 보관 (어차피 48시간 지난 뉴스는 안 나옴). 영상·플러그인 기록은 계속 보관.
  for (const [k, v] of Object.entries(state.shown)) if (k.startsWith('n-') && NOW - new Date(v) > 14 * 864e5) delete state.shown[k];

  if (issue) state.issues = [...(state.issues || []), issue.log].filter((l) => NOW - l.at < 30 * 864e5);

  const counts = {};
  for (const x of items) { const k = ['trivia', 'photo', 'history', 'first', 'wide'].includes(x.type) ? 'trivia' : x.lane || x.type; counts[k] = (counts[k] || 0) + 1; }
  index.batches = [{ id, createdAt, count: items.length, counts }, ...(index.batches || []).filter((b) => b.id !== id)];
  index.updatedAt = createdAt;
  await writeJson(P('site/data/index.json'), index);
  await writeJson(P('data/state.json'), state);
  log(`배치 ${id}: ` + Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(' · '));
  return finish(failed, sources.length);
}

// 소스별 마지막 성공 시각을 남긴다. 화면이나 사람이 '어느 소스가 며칠째 죽었나'를 볼 수 있게.
function summarizeHealth(prev, now, t) {
  const at = new Date(t).toISOString(), out = {};
  for (const [id, h] of Object.entries(now)) {
    out[id] = h.ok ? { ok: true, count: h.count, lastOkAt: at } : { ok: false, error: h.error, lastOkAt: prev[id]?.lastOkAt || null };
  }
  return out;
}

// 소스의 절반 넘게 실패하면 실패로 끝낸다 → GitHub가 실패 메일을 보내서 고장을 알 수 있다 (데이터는 이미 안전하게 저장됨).
// 플러그인 하나가 깨진 정도는 넘어가고(로그와 index.json의 health에 남음), 네트워크 장애처럼 크게 깨진 건 잡는다.
function finish(failed, total) {
  if (failed * 2 > total) { console.error(`[feed] 소스 ${total}개 중 ${failed}개가 실패했어 — 네트워크나 설정을 확인해줘`); process.exitCode = 1; }
}

function dedupeById(list) { const m = new Map(); for (const x of list) if (!m.has(x.id)) m.set(x.id, x); return [...m.values()]; }

main().catch((e) => { console.error(e); process.exit(1); });
