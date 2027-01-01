// 이어지는 이슈: 며칠째 나오는 사건을 지난 배치의 기사 제목에서 찾아 시간순 한 장으로 묶는다.
// 본문은 없고 제목만 있으니, '같은 낱말 둘이 여러 날 함께 나온다'를 한 사건의 표시로 본다.
import { similar, sha } from './lib.mjs';

const JOSA = /(으로부터|에서는|에서도|까지도|이라는|이라고|에게서|으로|에서|에게|까지|부터|이나|라는|라고|처럼|보다|마다|조차|밖에|은|는|이|가|을|를|의|에|도|로|과|와|만|서)$/;
const LATIN = { 美: '미국', 中: '중국', 日: '일본', 러: '러시아', 北: '북한', 英: '영국', 獨: '독일', 우크라: '우크라이나', 나사: 'NASA', 이: '이스라엘' };
// 사건을 가리키지 못하는 흔한 말. 나라·인물 이름은 혼자서는 사건이 못 되지만 짝으로는 쓸 수 있어 WEAK에 따로 둔다
const STOP = new Set(('오늘 내일 어제 올해 내년 지난해 최근 이번 다음 연말 새해 연초 하루 이틀 사흘 나흘 오전 오후 이날 당시 이후 이전 속보 종합 단독 영상 사진 포토 현장 인터뷰 분석 전망 이유 논란 공개 발표 출시 예고 시작 개최 진행 추진 확대 강화 지원 선정 수상 참여 참가 개발 연구 연구팀 교수 세계 최초 최대 최고 최다 역대 사상 기록 경신 글로벌 국내 국제 해외 전국 서울 부산 기업 업계 시장 사업 기술 서비스 신규 신작 게임 업데이트 이벤트 전시 공연 앨범 신곡 무료 할인 사전 예약 정식 시즌 캐릭터 콘텐츠 작가 작품 미술관 박물관 음악 무대 힙합 래퍼 가수 아티스트 우주 과학 과학자 지구 인공지능 시대 미래 사람 인간 우리 모두 함께 그대로 다시 결국 또다시 이제 아직 여전히 벌써 정말 진짜 가장 더욱 모든 위해 위한 대한 통해 따라 앞두고 앞둔 사이 이상 이하 이내 가능성 필요 문제 상황 결과 계획 방안 대책 우려 경고 주장 요구 촉구 비판 반발 지적 강조 언급 답변 입장 의혹 조사 수사 확인 대통령 장관 총리 대표 의원 위원장 정부 국회 가능 예정 완료 성공 실패 도전 변화 혁신 가치 경험 비밀 정체 순간 모습 이야기 소식 뉴스 기자 특집 결산 선정 올해의 10대 대상 명 건 개 만에 첫 새 전 후 중 등 및 속 달 때 수 것').split(' '));
const NAMES = '한국 미국 중국 일본 북한 러시아 유럽 영국 프랑스 독일 이란 이스라엘 트럼프 푸틴 시진핑 김정은 AI NASA 삼성 스팀 정치 경제 사회 기지 도심 지역 국방부 백악관 연구진 국민 시민 주민 학교 학생 병원 경찰 검찰 법원 법정 정권'.split(' ');
const ACTS = '전쟁 공격 공습 미사일 드론 사망 부상 회담 정상 협상 합의 대사 외교 군사 병력 압박 위기 정상회담 외무장관 재판 판결 구속 기소'.split(' ');
const WEAK = new Set([...NAMES, ...ACTS]);

export function tokens(title) {
  const t = title.replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】/g, ' ').replace(/[·ㆍ&/]/g, ' ').replace(/[^\p{L}\p{N} ]/gu, ' ');
  const out = new Set();
  for (let w of t.split(/\s+/)) {
    if (LATIN[w]) { out.add(LATIN[w]); continue; }
    if (/^[가-힣]{3,}$/.test(w)) w = w.replace(JOSA, '') || w;
    if (LATIN[w]) w = LATIN[w];
    if (w.length < 2 || /^\d/.test(w) || STOP.has(w) || /^[a-z]{1,3}$/i.test(w) && !WEAK.has(w.toUpperCase())) continue;
    out.add(/^[A-Za-z]+$/.test(w) ? w.toUpperCase() : w);
  }
  return [...out];
}
const dayOf = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 10);

// articles: [{ id, title, source, url, publishedAt, topic }] → [{ key, title, items }] 점수 높은 순
export function findIssues(articles, { now = Date.now(), minDays = 4, minItems = 4, freshHours = 48, topics = ['current'] } = {}) {
  const A = articles.filter((a) => topics.includes(a.topic)).map((a) => ({ ...a, tk: tokens(a.title), day: dayOf(a.publishedAt) })).sort((a, b) => new Date(a.publishedAt) - new Date(b.publishedAt));
  const df = new Map(); for (const a of A) for (const t of a.tk) df.set(t, (df.get(t) || 0) + 1);
  // 1) 짝: 함께 나온 낱말 둘. 적어도 하나는 흔한 이름(WEAK)이 아니어야 사건을 가리킨다
  const pairs = new Map();
  for (const a of A) for (let i = 0; i < a.tk.length; i++) for (let j = i + 1; j < a.tk.length; j++) {
    const [x, y] = [a.tk[i], a.tk[j]].sort(); if (WEAK.has(x) && WEAK.has(y)) continue;
    const k = x + '|' + y; if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push(a);
  }
  const out = [];
  for (const [k, seed] of pairs) {
    if (seed.length < 3 || new Set(seed.map((a) => a.day)).size < 3) continue;
    // 2) 이 사건의 낱말들: 씨앗 기사 셋 중 하나 이상에 나오는 말
    const cnt = new Map(); for (const a of seed) for (const t of a.tk) cnt.set(t, (cnt.get(t) || 0) + 1);
    const core = new Set([...cnt].filter(([, n]) => n >= Math.max(2, seed.length / 3)).map(([t]) => t));
    const strong = k.split('|').filter((t) => !WEAK.has(t));
    // 3) 씨앗 낱말(흔한 이름 제외) 하나 + 이 사건의 다른 낱말 하나가 있는 기사를 더한다
    const items = A.filter((a) => a.tk.some((t) => strong.includes(t)) && a.tk.filter((t) => core.has(t)).length >= 2);
    const days = new Set(items.map((a) => a.day));
    if (items.length < minItems || days.size < minDays) continue;
    const last = new Date(items.at(-1).publishedAt).getTime();
    if (now - last > freshHours * 3600e3) continue;
    const spread = strong.reduce((s, t) => s + Math.log(A.length / df.get(t)), 0) / strong.length; // 드문 낱말일수록 사건이 또렷하다
    out.push({ key: k, words: k.split('|'), items, days: days.size, score: days.size * spread });
  }
  // 4) 같은 기사를 많이 나눠 갖는 것끼리는 점수 높은 하나만
  out.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of out) { const ids = new Set(c.items.map((a) => a.id)); if (!kept.some((o) => o.items.filter((a) => ids.has(a.id)).length >= Math.min(o.items.length, c.items.length) * 0.4)) kept.push(c); }
  return kept;
}

// 통신사·방송 속보는 해석보다 사실을 적는 제목이 많아서 먼저 고른다 (정치 중립)
const WIRE = /연합뉴스|뉴스1|뉴시스|BBC|VOA|로이터|KBS|YTN/;
// 타임라인 4~5줄: 기간을 고르게 나눠 칸마다 하나씩. 한 언론사는 2줄까지, 거의 같은 제목은 하나만
export function timeline(issue, max = 5) {
  const core = new Map(); for (const a of issue.items) for (const t of a.tk) core.set(t, (core.get(t) || 0) + 1);
  const days = [...new Set(issue.items.map((a) => a.day))], n = Math.min(max, days.length), rows = [], used = new Map();
  const value = (a) => a.tk.reduce((s, t) => s + (core.get(t) >= 3 ? 1 : 0), 0) + (WIRE.test(a.source) ? 1.5 : 0) - (used.get(a.source) || 0) * 2;
  for (const i of [n - 1, ...Array(n - 1).keys()]) { // 마지막 칸은 꼭 가장 새 날짜에서
    const part = new Set(i === n - 1 ? days.slice(-1) : days.slice(Math.round((i * (days.length - 1)) / (n - 1)), Math.round(((i + 1) * (days.length - 1)) / (n - 1))));
    const pool = issue.items.filter((a) => part.has(a.day) && !rows.some((r) => similar(r.title, a.title))).sort((a, b) => value(b) - value(a));
    const best = pool.find((a) => (used.get(a.source) || 0) < 2) || (i === n - 1 ? pool[0] : null);
    if (best) { rows.push(best); used.set(best.source, (used.get(best.source) || 0) + 1); }
  }
  return rows.sort((a, b) => new Date(a.publishedAt) - new Date(b.publishedAt));
}
// 제목: 가장 많이 나온 낱말 + 그다음으로 많이 나온 '일' (나라·인물 이름은 첫 자리에만). "쿠바 · 공격"
export function issueTitle(issue) {
  const cnt = new Map(); for (const a of issue.items) for (const t of a.tk) cnt.set(t, (cnt.get(t) || 0) + 1);
  const by = [...cnt].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  const head = by.find((t) => !ACTS.includes(t) && !['트럼프', '미국', '한국'].includes(t)) || by[0];
  return [head, by.find((t) => t !== head && !NAMES.includes(t))].filter(Boolean).join(' · ');
}

// 카드 하나. log = 지금까지 보여준 이슈 [{ at, ids }]. 하루에 하나, 같은 이슈는 3일 지나고 새 기사가 있을 때만 다시.
export function issueCard(articles, log = [], { now = Date.now(), gapHours = 20, againDays = 3, ...opt } = {}) {
  if (log.some((l) => now - l.at < gapHours * 3600e3)) return null;
  for (const c of findIssues(articles, { now, ...opt })) {
    const ids = c.items.map((a) => a.id);
    const before = log.filter((l) => l.ids.filter((id) => ids.includes(id)).length >= Math.min(l.ids.length, ids.length) * 0.4);
    if (before.some((l) => now - l.at < againDays * 864e5) || (before.length && ids.every((id) => before.some((l) => l.ids.includes(id))))) continue;
    const rows = timeline(c); if (rows.length < 4) continue;
    return { card: { id: 'n-i-' + sha(ids.join()), type: 'issue', lane: 'news', topic: rows[0].topic, title: issueTitle(c), days: c.days, total: c.items.length,
      rows: rows.map((a) => ({ date: a.publishedAt, title: a.title, source: a.source, url: a.url })), source: '이어지는 이슈', publishedAt: rows.at(-1).publishedAt }, log: { at: now, ids } };
  }
  return null;
}
