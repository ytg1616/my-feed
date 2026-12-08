// 순수 함수 모음: 파싱, 정리, 걸러내기, 고르기, 섞기.
// 네트워크는 collect.mjs에서만 다룬다 (여기는 테스트하기 쉽게 유지).
import { XMLParser } from 'fast-xml-parser';
import { createHash } from 'node:crypto';

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text' });

export const sha = (s) => createHash('sha1').update(String(s)).digest('hex').slice(0, 12);
const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const text = (x) => (x == null ? '' : typeof x === 'object' ? String(x['#text'] ?? '') : String(x));

// ---------- 피드 주소 ----------
const GN = 'hl=ko&gl=KR&ceid=KR:ko';
export function feedUrl(spec) {
  const [kind, a, ...rest] = spec.split(':');
  if (kind !== 'gnews') throw new Error('알 수 없는 피드: ' + spec);
  if (a === 'top') return `https://news.google.com/rss?${GN}`;
  if (a === 'topic') return `https://news.google.com/rss/headlines/section/topic/${rest[0]}?${GN}`;
  if (a === 'search') {
    const q = rest.join(':') + ' when:2d';
    return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${GN}`;
  }
  throw new Error('알 수 없는 피드: ' + spec);
}
export const ytFeedUrl = (channelId) => `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;

// ---------- 파싱 ----------
export function parseNewsRss(body, topic) {
  const doc = xml.parse(body);
  const items = arr(doc?.rss?.channel?.item);
  return items.map((it) => {
    const source = text(it.source).trim();
    let title = text(it.title).trim();
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3)).trim();
    const url = text(it.link).trim();
    return {
      id: 'n-' + sha(url || title),
      type: 'news',
      topic: topic.id,
      topicLabel: topic.label,
      title: decodeEntities(title),
      source: source || '출처 미상',
      sourceUrl: it.source?.['@_url'] || '',
      url,
      publishedAt: toIso(text(it.pubDate)),
    };
  }).filter((x) => x.title && x.url);
}

export function parseYoutubeAtom(body, channel) {
  const doc = xml.parse(body);
  const entries = arr(doc?.feed?.entry);
  return entries.map((e) => {
    const videoId = text(e['yt:videoId']);
    const group = e['media:group'] || {};
    return {
      id: 'v-' + videoId,
      type: 'video',
      videoId,
      title: decodeEntities(text(e.title)),
      channel: channel.name,
      channelLang: channel.lang || '',
      group: channel.group || '',
      preferred: !!channel.preferred,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      desc: text(group['media:description']).slice(0, 400),
      publishedAt: toIso(text(e.published)),
      isShort: null,
    };
  }).filter((x) => x.videoId);
}

export function findChannelId(html) {
  const pats = [
    /"channelId":"(UC[\w-]{22})"/,
    /"externalId":"(UC[\w-]{22})"/,
    /youtube\.com\/channel\/(UC[\w-]{22})/,
  ];
  for (const p of pats) { const m = html.match(p); if (m) return m[1]; }
  return null;
}

function toIso(s) { const d = new Date(s); return isNaN(d) ? new Date().toISOString() : d.toISOString(); }
function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

// ---------- 걸러내기 ----------
export function isOpinion(item, cfg) {
  const t = item.title;
  if (cfg.opinionMarkers.some((m) => t.includes(m))) return true;
  const u = (item.url + ' ' + (item.sourceUrl || '')).toLowerCase();
  return cfg.opinionUrlParts.some((p) => u.includes(p));
}
export const isPolitical = (item, cfg) => cfg.politicsKeywords.some((k) => item.title.includes(k));

function bigrams(s) {
  const c = s.replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  const out = new Set();
  for (let i = 0; i < c.length - 1; i++) out.add(c.slice(i, i + 2));
  return out;
}
export function similar(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return false;
  let inter = 0; for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter) >= 0.5;
}

// ---------- 고르기 ----------
// 뉴스: 주제를 돌아가며 한 개씩, 언론사당 상한, 정치 상한, 비슷한 제목은 하나만.
export function pickNews(pool, cfg, want, now = Date.now()) {
  const maxAge = cfg.newsMaxAgeHours * 3600e3;
  const fresh = pool
    .filter((x) => now - new Date(x.publishedAt).getTime() <= maxAge)
    .filter((x) => !isOpinion(x, cfg))
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  const byTopic = new Map();
  for (const x of fresh) { if (!byTopic.has(x.topic)) byTopic.set(x.topic, []); byTopic.get(x.topic).push(x); }
  const order = cfg.topics.map((t) => t.id).filter((id) => byTopic.has(id));

  const chosen = [], outlet = new Map();
  let politics = 0, progress = true;
  while (chosen.length < want && progress) {
    progress = false;
    for (const id of order) {
      if (chosen.length >= want) break;
      const q = byTopic.get(id);
      while (q.length) {
        const x = q.shift();
        if ((outlet.get(x.source) || 0) >= cfg.perOutletCap) continue;
        if (chosen.some((c) => similar(c.title, x.title))) continue;
        const pol = isPolitical(x, cfg);
        if (pol && politics >= cfg.politicsCap) continue;
        if (pol) politics++;
        x.political = pol;
        outlet.set(x.source, (outlet.get(x.source) || 0) + 1);
        chosen.push(x); progress = true; break;
      }
    }
  }
  return chosen;
}

// 영상: 최신순. 같은 그룹(쿠르츠 영/한)은 한 배치에 한 채널만, 선호 채널(한국어) 우선.
export function pickVideos(pool, want) {
  const sorted = [...pool].sort((a, b) =>
    (b.preferred - a.preferred) || (new Date(b.publishedAt) - new Date(a.publishedAt)));
  const groupChannel = new Map(), out = [];
  for (const v of sorted) {
    if (out.length >= want) break;
    if (v.group) {
      const ch = groupChannel.get(v.group);
      if (ch && ch !== v.channel) continue;
      groupChannel.set(v.group, v.channel);
    }
    out.push(v);
  }
  return out.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
}

// 공부 카드: 덜 나온 카드부터, 같은 횟수면 오래전에 나온 카드부터.
export function pickStudy(cards, stats, want) {
  return [...cards]
    .sort((a, b) => {
      const sa = stats[a.id] || { n: 0, last: 0 }, sb = stats[b.id] || { n: 0, last: 0 };
      return (sa.n - sb.n) || (sa.last - sb.last) || a.id.localeCompare(b.id);
    })
    .slice(0, want)
    .map((c) => ({ ...c, id: 's-' + c.id, cardId: c.id, type: 'study' }));
}

// ---------- 섞기 ----------
// 6번째마다 공부 카드. 나머지 칸에는 영상을 고르게 흩고 사이를 뉴스로 채운다.
export function mix({ news, videos, study, studyEvery, batchSize }) {
  const content = [];
  const total = Math.min(news.length + videos.length, batchSize - Math.floor(batchSize / studyEvery));
  const vCount = Math.min(videos.length, total);
  const nCount = Math.min(news.length, total - vCount);
  const slots = vCount + nCount;
  const vSlots = new Set();
  for (let i = 0; i < vCount; i++) vSlots.add(Math.min(slots - 1, Math.floor(((i + 0.5) * slots) / vCount)));
  let vi = 0, ni = 0;
  for (let i = 0; i < slots; i++) {
    if (vSlots.has(i) && vi < vCount) content.push(videos[vi++]);
    else if (ni < nCount) content.push(news[ni++]);
    else content.push(videos[vi++]);
  }
  const out = []; let si = 0;
  for (const c of content) {
    out.push(c);
    if ((out.length + 1) % studyEvery === 0 && si < study.length && out.length < batchSize) out.push(study[si++]);
  }
  return out.slice(0, batchSize);
}
