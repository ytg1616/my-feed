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
// rank: 피드 안에서의 순서. 구글 뉴스 피드는 시간순이 아니라 구글이 매긴 중요도 순이라 이걸 살려서 고른다.
export function parseNewsRss(body, topic) {
  const doc = xml.parse(body);
  const items = arr(doc?.rss?.channel?.item);
  return items.map((it, rank) => {
    const source = text(it.source).trim();
    let title = text(it.title).trim();
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3)).trim();
    const url = text(it.link).trim();
    return {
      id: 'n-' + sha(url || title),
      type: 'news',
      lane: 'news',
      rank,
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
    // 피드의 <link href>가 /shorts/면 쇼츠, /watch면 일반 영상. 링크가 없으면 null (수집기가 따로 확인)
    const hrefs = arr(e.link).map((l) => String(l?.['@_href'] || ''));
    const isShort = hrefs.some((h) => h.includes('/shorts/')) ? true : hrefs.some((h) => h.includes('/watch')) ? false : null;
    return {
      id: 'v-' + videoId,
      type: 'video',
      lane: 'video',
      videoId,
      title: decodeEntities(text(e.title)),
      channel: channel.name,
      source: channel.name,
      channelLang: channel.lang || '',
      group: channel.group || '',
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      publishedAt: toIso(text(e.published)),
      isShort,
    };
  }).filter((x) => x.videoId);
}

// JSON Feed 1.1 (https://jsonfeed.org/version/1.1) → 카드. 다른 프로그램이 my-feed에 카드를 보내는 통로.
// 카드 고유 필드는 JSON Feed 확장 규칙(_로 시작하는 키)에 따라 item._myfeed = { type, fields } 에 담는다.
// 자세한 계약은 docs/CARDS.md.
export function parseJsonFeed(body, src, now = Date.now()) {
  const doc = JSON.parse(String(body).replace(/^﻿/, ''));
  if (!Array.isArray(doc?.items)) throw new Error('JSON Feed가 아님 (items 없음)');
  const source = src.name || doc.title || src.id;
  return doc.items.filter((it) => it && it.id != null).map((it) => {
    const ext = it._myfeed || {};
    const f = ext.fields || {};
    const type = ext.type || src.cardType || 'note';
    const base = {
      id: `p-${src.id}-${sha(it.id)}`,
      type,
      lane: src.lane || 'news',
      title: String(it.title || it.summary || it.content_text || '').slice(0, 140),
      summary: String(it.summary || it.content_text || '').slice(0, 300),
      url: safeUrl(it.url || it.external_url),
      image: safeUrl(it.image || it.banner_image),
      source,
      publishedAt: toIso(it.date_published || new Date(now).toISOString()),
      tags: Array.isArray(it.tags) ? it.tags.slice(0, 5).map(String) : [],
    };
    // 공부 카드는 study.json과 같은 모양으로: 돌아가며 반복해서 나온다 (cardId 기준으로 횟수를 센다)
    if (type === 'study') {
      return { ...base, cardId: `${src.id}:${it.id}`, deck: String(f.deck || source), term: String(f.term || base.title),
        sub: f.sub ? String(f.sub) : '', hint: f.hint ? String(f.hint) : '', back: Array.isArray(f.back) ? f.back.map(String) : [] };
    }
    return { ...base, ...pickPlain(f) };
  });
}
// 확장 필드는 문자열·숫자·불리언·문자열 배열만 받는다 (화면에 그대로 그려도 안전한 것만)
function pickPlain(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) {
    if (['id', 'type', 'lane', 'url', 'image', 'title', 'summary', 'source', 'publishedAt', 'tags', 'cardId'].includes(k)) continue;
    if (['string', 'number', 'boolean'].includes(typeof v)) out[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) out[k] = v;
  }
  return out;
}
// http(s) 주소만 통과 (javascript: 같은 주소가 화면 링크로 들어가지 않게)
export const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : '');

// 채널 페이지에서 "이 페이지의 주인" 채널 ID만 읽는다. 페이지 안의 아무 "channelId"나 잡으면
// 추천·연관 채널(예: @kurzgesagt 페이지의 Nightshift)이 먼저 걸려서 엉뚱한 채널이 된다 (2026-12-10 실제로 겪음).
export function findChannelId(html) {
  const pats = [
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/,
    /<meta itemprop="identifier" content="(UC[\w-]{22})"/,
    /"externalId":"(UC[\w-]{22})"/,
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
// 기명 칼럼 머리표: [민태기의 사이언스토리], [홍재화의 세상읽기] 같은 것. [오늘의 …], [이번 주의 …]는 제외.
const PERSONAL_COLUMN = /\[(?!오늘의|이번 ?주의|이주의)[가-힣]{2,4}의 [^\]]{1,20}\]/;
export function isOpinion(item, cfg) {
  const t = item.title;
  if (cfg.opinionMarkers.some((m) => t.includes(m))) return true;
  if (PERSONAL_COLUMN.test(t)) return true;
  // 참고: 구글 뉴스 기사 주소는 news.google.com 리다이렉트라 아래 주소 규칙은 거의 안 걸린다 (다른 RSS를 붙일 때를 위해 둠)
  const u = (item.url + ' ' + (item.sourceUrl || '')).toLowerCase();
  return (cfg.opinionUrlParts || []).some((p) => u.includes(p));
}
export const isPolitical = (item, cfg) => cfg.politicsKeywords.some((k) => item.title.includes(k));

// 주제에 안 맞는 기사: 과학의 주식·투자, 게임의 홍보성 예고, 문화의 협회·기관 소식 (topicBlock, 정규식). topicAllow에 맞으면 살린다.
export function isOffTopic(item, cfg) {
  const block = cfg.topicBlock?.[item.topic], allow = cfg.topicAllow?.[item.topic];
  if (!block || (allow && new RegExp(allow, 'i').test(item.title))) return false;
  return new RegExp(block, 'i').test(item.title);
}

export function hostOf(u) { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } }
// 잡음: 인사·부고·포토 같은 머리표, 기계번역·보도자료 사이트, 제목이 거의 외국어인 기사, 제목이 언론사 이름뿐인 깨진 항목
export function isNoise(item, cfg) {
  const t = item.title;
  if (item.source && t.trim() === item.source.trim()) return true;
  if ((cfg.noiseMarkers || []).some((m) => t.includes(m))) return true;
  // 언론사 이름 자리에 주소나 블로그가 온 것, 번역 사이트
  if (/^(https?:|www\.)|\.vn$|blog|블로그/i.test(item.source || '')) return true;
  const host = hostOf(item.sourceUrl);
  if (host && (cfg.blockSourceHosts || []).some((b) => host === b || host.endsWith('.' + b))) return true;
  const letters = t.match(/\p{L}/gu) || [], ko = t.match(/[가-힣]/g) || [];
  return letters.length >= 8 && ko.length / letters.length < 0.3;
}
// 언론사 묶음 키: 조선일보·Chosunbiz·IT조선처럼 도메인이 같은 계열사는 한 언론사로 센다
export function outletKey(item) {
  const host = hostOf(item.sourceUrl).replace(/^(www|m|mobile)\./, '');
  if (!host) return item.source;
  const p = host.split('.');
  const n = p.length >= 3 && /^(co|or|go|ne|re|ac|pe)$/.test(p[p.length - 2]) ? 3 : 2;
  return p.slice(-n).join('.');
}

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
  // 전체 겹침(Jaccard) 또는, 짧은 제목이 긴 제목에 거의 들어 있으면 같은 사건으로 본다
  const small = Math.min(A.size, B.size);
  return inter / (A.size + B.size - inter) >= 0.5 || (small >= 10 && inter / small >= 0.5);
}

// ---------- 고르기 ----------
// 뉴스: 주제를 돌아가며 한 개씩, 언론사당 상한, 정치 상한, 비슷한 제목은 하나만.
// 순서는 구글 피드 순위(rank)가 먼저, 같으면 최신 기사 먼저.
// recent: 최근 며칠 배치에 이미 나온 제목들. 거의 같은 기사는 다시 넣지 않는다.
export function pickNews(pool, cfg, want, now = Date.now(), recent = []) {
  const maxAge = cfg.newsMaxAgeHours * 3600e3;
  const fresh = pool
    .filter((x) => now - new Date(x.publishedAt).getTime() <= maxAge)
    .filter((x) => !isOpinion(x, cfg) && !isNoise(x, cfg) && !isOffTopic(x, cfg))
    .sort((a, b) => ((a.rank ?? 0) - (b.rank ?? 0)) || (new Date(b.publishedAt) - new Date(a.publishedAt)));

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
        const ok = outletKey(x);
        if ((outlet.get(ok) || 0) >= cfg.perOutletCap) continue;
        if (chosen.some((c) => similar(c.title, x.title)) || recent.some((t) => similar(t, x.title))) continue;
        const pol = isPolitical(x, cfg);
        if (pol && politics >= cfg.politicsCap) continue;
        if (pol) politics++;
        x.political = pol;
        outlet.set(ok, (outlet.get(ok) || 0) + 1);
        chosen.push(x); progress = true; break;
      }
    }
  }
  return chosen;
}

// 영상: 최신순. 같은 그룹(쿠르츠 영/한)은 한 배치에 한 채널만 (그 그룹에서 가장 최근 영상을 낸 채널).
// perChannelCap: 한 채널이 배치를 독차지하지 않게 채널당 상한. 0이면 상한 없음.
// groupChannel: 이미 고른 그룹→채널 (남는 칸을 더 채울 때 이어서 넘겨줌)
export function pickVideos(pool, want, { perChannelCap = 0, groupChannel = new Map() } = {}) {
  const sorted = [...pool].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  const perChannel = new Map(), out = [];
  for (const v of sorted) {
    if (out.length >= want) break;
    if (v.group) {
      const ch = groupChannel.get(v.group);
      if (ch && ch !== v.channel) continue;
    }
    if (perChannelCap && (perChannel.get(v.channel) || 0) >= perChannelCap) continue;
    if (v.group) groupChannel.set(v.group, v.channel);
    perChannel.set(v.channel, (perChannel.get(v.channel) || 0) + 1);
    out.push(v);
  }
  return out;
}

// 영상이 배치의 일정 비율(share)을 넘지 않게 하는 상한. others = 영상이 아닌 카드 수.
// 예) share 0.334(1/3), 나머지 20장 → 영상 최대 10장. share가 없거나 1 이상이면 상한 없음.
export function videoLimit(others, share) {
  if (!share || share >= 1) return Infinity;
  return Math.floor((others * share) / (1 - share));
}

// 공부 카드: 덜 나온 카드부터, 같은 횟수면 오래전에 나온 카드부터.
export function pickStudy(cards, stats, want) {
  return [...cards]
    .sort((a, b) => {
      const sa = stats[a.id] || { n: 0, last: 0 }, sb = stats[b.id] || { n: 0, last: 0 };
      return (sa.n - sb.n) || (sa.last - sb.last) || a.id.localeCompare(b.id);
    })
    .slice(0, want)
    .map((c) => ({ ...c, id: 's-' + c.id, cardId: c.id, type: 'study', lane: 'study' }));
}

// 공부 칸 나누기: 같은 카드를 repeat번(2~3번) 연달아 보여주고 다음 카드로. 한 번만 나오는 카드가 안 생기게 나눈다.
// 예) repeat 3: 5칸 → [3,2], 4칸 → [2,2], 7칸 → [3,2,2], 6칸 → [3,3]
export function studyGroups(slots, repeat = 1) {
  if (repeat <= 1) return Array(Math.max(0, slots)).fill(1);
  const g = []; let left = slots;
  while (left > 0) {
    let k = Math.min(repeat, left);
    if (left - k === 1 && k > 2) k--;
    g.push(k); left -= k;
  }
  return g;
}
// 카드 목록을 칸 수에 맞게 반복해서 편다. rep/reps는 화면의 '다시 한 번 2/3' 표시용.
export function repeatStudy(cards, groups) {
  return cards.slice(0, groups.length).flatMap((c, i) =>
    Array.from({ length: groups[i] }, (_, r) => ({ ...c, rep: r + 1, reps: groups[i] })));
}

// 상식 카드: 덜 나온 것부터, 같은 횟수면 무작위. 한 배치에는 되도록 서로 다른 분야로.
export function leastShown(cards, stats, random = Math.random) {
  return cards.map((c) => ({ c, n: stats[c.id]?.n || 0, r: random() })).sort((a, b) => (a.n - b.n) || (a.r - b.r)).map((x) => x.c);
}
export function pickTrivia(cards, stats, want, random = Math.random) {
  const order = leastShown(cards.map((c) => ({ ...c, id: 'trivia:' + c.id })), stats, random), out = [], cats = new Set();
  const least = Math.min(...order.slice(0, 1).map((c) => stats[c.id]?.n || 0));
  // 1차: 가장 덜 나온 묶음 안에서 분야가 겹치지 않게, 2차: 남은 칸은 순서대로
  for (const c of order) if (out.length < want && !cats.has(c.cat) && (stats[c.id]?.n || 0) === least) { cats.add(c.cat); out.push(c); }
  for (const c of order) if (out.length < want && !out.includes(c)) out.push(c);
  return out.map((c) => ({ id: 't-' + c.id, cardId: c.id, type: 'trivia', lane: 'study', cat: c.cat, title: c.q, answer: c.a, summary: c.text,
    source: '상식', url: 'https://ko.wikipedia.org/wiki/Special:Search?search=' + encodeURIComponent(c.wiki) }));
}

// ---------- 섞기 ----------
// 뉴스는 bundle개씩 묶어 한 덩어리로 놓고(화면이 한 카드로 그린다), 덩어리 사이에 영상과 공부·상식 카드를 고르게 놓는다.
export function mix({ news, videos, study, batchSize, bundle = 1 }) {
  const spread = (few, many) => { // few를 many 사이에 고르게 끼운다
    const out = [], total = few.length + many.length, slots = new Set();
    for (let i = 0; i < few.length; i++) slots.add(Math.floor(((i + 0.5) * total) / few.length));
    let f = 0, m = 0;
    for (let i = 0; i < total; i++) out.push(slots.has(i) ? few[f++] : many[m++]);
    return out;
  };
  const big = study.length <= videos.length ? spread(study, videos) : spread(videos, study);
  const n = Math.ceil(news.length / bundle), blocks = [];
  for (let i = 0; i < n; i++) blocks.push(news.slice(Math.round((i * news.length) / n), Math.round(((i + 1) * news.length) / n)));
  const out = [];
  if (big.length >= blocks.length) { // 뉴스 묶음으로 시작해서 큰 카드들 사이에 하나씩
    let b = 0;
    for (let i = 0; i < blocks.length; i++) { out.push(...blocks[i]); const end = Math.round(((i + 1) * big.length) / blocks.length); while (b < end) out.push(big[b++]); }
    out.push(...big.slice(b));
  } else {
    let k = 0;
    for (let i = 0; i < big.length; i++) { const end = Math.round(((i + 1) * blocks.length) / (big.length + 1)); while (k < end) out.push(...blocks[k++]); out.push(big[i]); }
    while (k < blocks.length) out.push(...blocks[k++]);
  }
  return out.slice(0, batchSize);
}
