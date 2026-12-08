// 수집기: 뉴스·유튜브를 모아 30개짜리 배치 하나를 만든다.
// 실행: node collector/collect.mjs   (GitHub Actions가 몇 시간마다 실행)
// 테스트: FEED_FIXTURES=collector/fixtures node collector/collect.mjs
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  feedUrl, ytFeedUrl, parseNewsRss, parseYoutubeAtom, findChannelId,
  pickNews, pickVideos, pickStudy, mix, sha,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...p) => path.join(ROOT, ...p);
const FIXTURES = process.env.FEED_FIXTURES ? path.resolve(process.env.FEED_FIXTURES) : null;
const NOW = process.env.FEED_NOW ? new Date(process.env.FEED_NOW).getTime() : Date.now();
const UA = 'Mozilla/5.0 (my-feed personal reader)';

const readJson = async (f, dflt) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : dflt);
const writeJson = (f, v) => writeFile(f, JSON.stringify(v, null, 1) + '\n');
const log = (...a) => console.log('[feed]', ...a);

// ---------- 네트워크 (테스트 때는 fixtures 폴더에서 읽음) ----------
async function fetchText(url, { manual = false } = {}) {
  if (FIXTURES) {
    const map = await readJson(path.join(FIXTURES, 'map.json'), {});
    const f = map[url];
    if (!f) return { status: 404, body: '' };
    if (typeof f === 'number') return { status: f, body: '' };
    return { status: 200, body: await readFile(path.join(FIXTURES, f), 'utf8') };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { 'user-agent': UA, 'accept-language': 'ko-KR,ko;q=0.9' },
        redirect: manual ? 'manual' : 'follow',
        signal: AbortSignal.timeout(15000),
      });
      return { status: r.status, body: manual ? '' : await r.text() };
    } catch (e) {
      if (attempt === 1) { log('실패', url, e.message); return { status: 0, body: '' }; }
    }
  }
}

async function pool(tasks, n = 6) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); } }));
  return out;
}

// ---------- 채널 ID 찾기 (handle 또는 검색어로) ----------
async function resolveChannel(ch, state) {
  if (ch.channelId) return ch.channelId;
  if (state.channelIds[ch.name]) return state.channelIds[ch.name];
  let id = null;
  if (ch.handle) id = findChannelId((await fetchText(`https://www.youtube.com/@${ch.handle.replace(/^@/, '')}`)).body);
  if (!id && ch.search) {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(ch.search)}&sp=EgIQAg%3D%3D`;
    id = findChannelId((await fetchText(url)).body);
  }
  if (id) { state.channelIds[ch.name] = id; log('채널 찾음', ch.name, id); }
  else log('채널 못 찾음', ch.name);
  return id;
}

// 쇼츠 여부: /shorts/ID 가 200이면 쇼츠, 리다이렉트되면 일반 영상
async function detectShort(v, state) {
  if (v.videoId in state.shorts) return state.shorts[v.videoId];
  const r = await fetchText(`https://www.youtube.com/shorts/${v.videoId}`, { manual: true });
  const isShort = r.status === 200 ? true : r.status >= 300 && r.status < 400 ? false : null;
  if (isShort !== null) state.shorts[v.videoId] = isShort;
  return isShort;
}

// ---------- 메인 ----------
async function main() {
  const cfg = await readJson(P('config/sources.json'));
  const study = await readJson(P('config/study.json'), { cards: [] });
  const state = await readJson(P('data/state.json'), { shown: {}, study: {}, channelIds: {}, shorts: {} });
  for (const k of ['shown', 'study', 'channelIds', 'shorts']) state[k] ||= {};
  const index = await readJson(P('site/data/index.json'), { batches: [] });
  await mkdir(P('site/data/batches'), { recursive: true });
  await mkdir(P('data'), { recursive: true });

  // 1) 뉴스
  const newsTasks = cfg.topics.flatMap((t) => t.feeds.map((spec) => async () => {
    const r = await fetchText(feedUrl(spec));
    return r.status === 200 ? parseNewsRss(r.body, t) : [];
  }));
  const news = dedupeById((await pool(newsTasks)).flat()).filter((x) => !state.shown[x.id]);

  // 2) 영상
  const vidTasks = cfg.channels.map((ch) => async () => {
    const id = await resolveChannel(ch, state);
    if (!id) return [];
    const r = await fetchText(ytFeedUrl(id));
    let list = r.status === 200 ? parseYoutubeAtom(r.body, ch) : [];
    if (ch.onlyRecentDays) list = list.filter((v) => NOW - new Date(v.publishedAt) <= ch.onlyRecentDays * 864e5);
    return list;
  });
  const videos = dedupeById((await pool(vidTasks, 3)).flat()).filter((x) => !state.shown[x.id]);

  log(`새 뉴스 ${news.length}개, 새 영상 ${videos.length}개`);

  // 3) 고르기
  const contentSlots = cfg.batchSize - Math.floor(cfg.batchSize / cfg.studyEvery);
  const pickedVideos = pickVideos(videos, cfg.videoTarget);
  for (const v of pickedVideos) v.isShort = await detectShort(v, state);
  const pickedNews = pickNews(news, cfg, contentSlots - pickedVideos.length, NOW);
  // 영상이 부족해서 남는 칸은 뉴스로, 뉴스가 부족하면 영상으로 더 채운다
  let extraVideos = [];
  const room = contentSlots - pickedVideos.length - pickedNews.length;
  if (room > 0) {
    extraVideos = pickVideos(videos.filter((v) => !pickedVideos.includes(v)), room);
    for (const v of extraVideos) v.isShort = await detectShort(v, state);
  }
  const allVideos = [...pickedVideos, ...extraVideos];
  const fresh = pickedNews.length + allVideos.length;

  if (fresh < cfg.minNewItems) {
    log(`새 항목이 ${fresh}개뿐이라 이번엔 배치를 만들지 않음 (최소 ${cfg.minNewItems})`);
    index.checkedAt = new Date(NOW).toISOString();
    index.updateEveryHours = cfg.updateEveryHours;
    await writeJson(P('site/data/index.json'), index);
    await writeJson(P('data/state.json'), state);
    return;
  }

  const studyCount = Math.floor((fresh + Math.floor(fresh / (cfg.studyEvery - 1))) / cfg.studyEvery);
  const pickedStudy = pickStudy(study.cards || [], state.study, studyCount);
  const items = mix({ news: pickedNews, videos: allVideos, study: pickedStudy, studyEvery: cfg.studyEvery, batchSize: cfg.batchSize });

  // 4) 저장
  const createdAt = new Date(NOW).toISOString();
  const id = createdAt.slice(0, 13).replace(/[-T:]/g, '') + '-' + sha(items.map((x) => x.id).join()).slice(0, 4);
  await writeJson(P('site/data/batches', id + '.json'), { id, createdAt, items });

  for (const x of items) {
    if (x.type === 'study') {
      const s = state.study[x.cardId] || { n: 0, last: 0 };
      state.study[x.cardId] = { n: s.n + 1, last: NOW };
    } else state.shown[x.id] = createdAt;
  }
  // 뉴스 기록은 2주만 보관 (어차피 48시간 지난 뉴스는 안 나옴). 영상 기록은 계속 보관.
  for (const [k, v] of Object.entries(state.shown)) if (k.startsWith('n-') && NOW - new Date(v) > 14 * 864e5) delete state.shown[k];

  const counts = { news: 0, video: 0, study: 0 };
  for (const x of items) counts[x.type]++;
  index.batches = [{ id, createdAt, count: items.length, counts }, ...index.batches.filter((b) => b.id !== id)];
  index.updatedAt = createdAt;
  index.checkedAt = createdAt;
  index.updateEveryHours = cfg.updateEveryHours;
  await writeJson(P('site/data/index.json'), index);
  await writeJson(P('data/state.json'), state);
  log(`배치 ${id}: 뉴스 ${counts.news} · 영상 ${counts.video} · 공부 ${counts.study}`);
}

function dedupeById(list) { const m = new Map(); for (const x of list) if (!m.has(x.id)) m.set(x.id, x); return [...m.values()]; }

main().catch((e) => { console.error(e); process.exit(1); });
