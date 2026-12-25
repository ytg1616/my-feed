// 옛날 영상 창고: 고른 채널들의 전체 영상 목록을 받아 두고(data/backlog.json), 새 영상이 모자란 자리를 채운다.
// YouTube Data API를 쓴다. 키는 환경변수 YOUTUBE_API_KEY (GitHub Secrets) — 파일이나 로그에 절대 남기지 않는다.
// 키가 없으면 조용히 건너뛰고, API가 실패해도 새 영상·뉴스 수집은 그대로 계속된다.
const API = 'https://www.googleapis.com/youtube/v3/';
const REFRESH_DAYS = 25;  // 유튜브 약관상 받은 목록은 30일 안에 새로 받아야 한다
const MAX_PAGES = 60;     // 채널당 최대 3,000개 (한 쪽 50개)

export const listUrl = (playlistId, pageToken = '') => `${API}playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${playlistId}${pageToken ? '&pageToken=' + pageToken : ''}`;
export const checkUrl = (ids) => `${API}videos?part=status&maxResults=50&id=${ids.join(',')}`;

// 채널의 '업로드 전체' 재생목록은 채널 ID의 앞 두 글자 UC를 UU로 바꾼 것
export function playlistOf(ch, channelIds = {}) {
  if (ch.playlistId) return ch.playlistId;
  const id = ch.channelId || channelIds[ch.name];
  return id ? 'UU' + id.slice(2) : null;
}

// 키는 주소가 아니라 헤더로 보낸다 (주소는 실패 로그에 찍힐 수 있어서)
async function api(url, key, fetchText) {
  const r = await fetchText(url, { headers: { 'x-goog-api-key': key } });
  if (r.status !== 200) throw new Error('YouTube API HTTP ' + r.status);
  return JSON.parse(r.body);
}

async function fetchAll(playlistId, key, fetchText) {
  const out = []; let page = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const d = await api(listUrl(playlistId, page), key, fetchText);
    for (const it of d.items || []) {
      const id = it.contentDetails?.videoId, at = it.contentDetails?.videoPublishedAt; // 비공개·삭제된 영상은 날짜가 없다
      if (id && at) out.push([id, String(it.snippet?.title || ''), at]);
    }
    page = d.nextPageToken || '';
    if (!page) break;
  }
  return out;
}

// 채널별로 오래됐거나 없는 목록만 새로 받는다. 한 채널이 실패하면 그 채널은 예전 목록을 그대로 쓴다.
export async function refreshBacklog(store, channels, { key, fetchText, channelIds, now, log }) {
  store.channels ||= {};
  const wanted = channels.filter((c) => c.backlog !== false).map((c) => ({ c, pl: playlistOf(c, channelIds) })).filter((x) => x.pl);
  const keep = new Set(wanted.map((x) => x.pl));
  for (const pl of Object.keys(store.channels)) if (!keep.has(pl)) delete store.channels[pl];
  const errors = [];
  if (key) for (const { c, pl } of wanted) {
    const old = store.channels[pl];
    if (old && now - new Date(old.fetchedAt) < REFRESH_DAYS * 864e5) continue;
    try {
      const videos = await fetchAll(pl, key, fetchText);
      store.channels[pl] = { name: c.name, fetchedAt: new Date(now).toISOString(), videos };
      log(`옛날 영상 목록: ${c.name} ${videos.length}개`);
    } catch (e) { errors.push(`${c.name}: ${e.message}`); log('옛날 영상 목록 실패:', c.name, e.message); }
  }
  return { errors, wanted };
}

// 창고 → 카드. 이미 본 영상과 이번에 새 영상으로 들어온 것은 뺀다.
export function backlogCards(store, wanted, skip) {
  return wanted.flatMap(({ c, pl }) => (store.channels?.[pl]?.videos || []).filter(([id]) => !skip('v-' + id)).map(([id, title, at]) => ({
    id: 'v-' + id, type: 'video', lane: 'video', videoId: id, title,
    channel: c.name, source: c.name, channelLang: c.lang || '', group: c.group || '',
    url: `https://www.youtube.com/watch?v=${id}`, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    publishedAt: new Date(at).toISOString(), isShort: null, fromBacklog: true,
  })));
}

// 지금까지 가장 적게 뽑힌 채널부터 한 개씩, 채널 안에서는 무작위로. (picked = 이미 고른 새 영상)
export function pickBacklog(pool, want, { picked = [], perChannelCap = 0, groupChannel = new Map(), random = Math.random } = {}) {
  const by = new Map(), n = new Map();
  for (const v of picked) n.set(v.channel, (n.get(v.channel) || 0) + 1);
  for (const v of pool) { if (!by.has(v.channel)) by.set(v.channel, []); by.get(v.channel).push(v); }
  const groups = new Map(groupChannel), out = [];
  while (out.length < want) {
    const open = [...by].filter(([ch, l]) => l.length && (!perChannelCap || (n.get(ch) || 0) < perChannelCap)
      && (!l[0].group || !groups.has(l[0].group) || groups.get(l[0].group) === ch));
    if (!open.length) break;
    const least = Math.min(...open.map(([ch]) => n.get(ch) || 0));
    const tie = open.filter(([ch]) => (n.get(ch) || 0) === least);
    const [ch, list] = tie[Math.floor(random() * tie.length)];
    const [v] = list.splice(Math.floor(random() * list.length), 1);
    if (v.group) groups.set(v.group, ch);
    n.set(ch, (n.get(ch) || 0) + 1); out.push(v);
  }
  return out;
}

// 뽑은 영상이 아직 볼 수 있는지 확인. 지워졌거나, 비공개거나, 피드 안 재생이 막힌 영상의 ID를 돌려준다.
export async function findDead(videos, { key, fetchText }) {
  if (!key || !videos.length) return new Set();
  const d = await api(checkUrl(videos.map((v) => v.videoId)), key, fetchText);
  const ok = new Set((d.items || []).filter((x) => x.status?.privacyStatus === 'public' && x.status?.embeddable).map((x) => x.id));
  return new Set(videos.map((v) => v.videoId).filter((id) => !ok.has(id)));
}
