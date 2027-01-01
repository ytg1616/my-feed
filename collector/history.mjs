// 오늘의 역사: 한국어 위키백과 날짜 문서("1월 1일")의 사건 중, 영어판에도 같은 날·같은 해·같은 대상으로 올라온 것만 쓴다.
// 자료는 build-library.mjs가 한 번 만들어 config/history.json에 저장하고, 수집할 때는 그 파일만 읽는다 (매번 위키백과에 안 물어봄).

// ---------- 위키 문법 → 글 ----------
export function cleanWiki(s) {
  let t = String(s).replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[\s\S]*?<\/ref>/gi, '');
  for (let i = 0; i < 4; i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[(?:파일|그림|File|Image):[^\]]*\]\]/gi, '').replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+ ([^\]]*)\]/g, '$1').replace(/\[https?:\/\/\S+\]/g, '').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/\(\s*[,;]?\s*\)/g, '').replace(/\s+/g, ' ').trim();
  return t.replace(/\s+([.,)])/g, '$1').replace(/^[:\-–—·\s]+/, '').trim();
}
export const linksOf = (s) => [...String(s).matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map((m) => m[1].replace(/_/g, ' ').trim())
  .filter((t) => t && !/^(파일|그림|분류|File|Image|Category):/i.test(t) && !/^(기원전 )?\d+(년|세기|년대)$/.test(t) && !/^\d+월( \d+일)?$/.test(t));

const YEAR = /^(?:\[\[)?\s*(기원전\s*)?(\d{1,4})년(?:\s*\|[^\]]*)?(?:\]\])?/;
// 날짜 문서의 "사건" 구역만 읽는다. 한 해에 여러 건이면 "* 1995년" 아래 "** …"로 이어진다.
export function parseDayPage(wikitext) {
  const out = []; let on = false, year = null;
  for (const raw of String(wikitext).split('\n')) {
    const head = raw.match(/^==\s*([^=].*?)\s*==\s*$/);
    if (head) { on = /^사건/.test(head[1]); year = null; continue; }
    const li = on && raw.match(/^(\*+)\s*(.*)$/);
    if (!li) continue;
    let body = li[2];
    const y = body.match(YEAR);
    if (li[1].length === 1) year = null;
    if (y) { year = +y[2] * (y[1] ? -1 : 1); body = body.slice(y[0].length); }
    if (year == null) continue;
    const text = cleanWiki(body);
    if (text) out.push({ year, text, links: linksOf(body) });
  }
  return out;
}

// ---------- 거르기 ----------
// 카드로 쓰기 어려운 줄: 너무 짧거나 길거나, 음력·추정 날짜, 문법이 남은 것
export const usable = (t) => t.length >= 9 && t.length <= 76 && !/[{}[\]|]|음력|율리우스력|추정|https?:/.test(t) && /[가-힣]/.test(t);
// 가볍게 보는 피드라서 사고·범죄·처형은 뒤로 미룬다 (없애지는 않음)
const HEAVY = /추락|충돌|침몰|탈선|폭발 ?사고|총기|살해|살인|처형|학살|암살|테러|참수|화형|자살|사망|사형|숨지|숨졌|희생/;
const COURT = /왕위|즉위|국왕|황제|대관|교황|공작|왕비|결혼|선출|취임|퇴위|총리|대통령/; // 왕위 계승·취임 목록이 카드를 채우지 않게
const NEAR = /한국|대한민국|조선|고려|신라|백제|고구려|서울|부산|한글|독도/;
export function scoreEvent(e) {
  let s = Math.log2(1 + (e.langs || 0));          // 이 사건 문서가 몇 개 언어로 있나 = 널리 알려진 정도
  if (e.selected) s += 1.5;                        // 영어판 대문에 뽑힌 적이 있는 사건
  if (NEAR.test(e.text)) s += 2;
  if (HEAVY.test(e.text)) s -= 3;
  if (COURT.test(e.text)) s -= 2.5;
  if (e.year < 1000) s -= 1;
  return +s.toFixed(2);
}

// ko: parseDayPage 결과, en: [{ year, qids:[], selected }], facts: 문서 제목 → { q, langs }
// 같은 해에 같은 대상(위키데이터 번호)을 가리키는 것만 통과.
export function crossCheck(ko, en, facts, max = 8) {
  const byYear = new Map();
  for (const e of en) { if (!byYear.has(e.year)) byYear.set(e.year, []); byYear.get(e.year).push(e); }
  const out = [];
  for (const k of ko) {
    if (!usable(k.text)) continue;
    const mine = k.links.map((l) => ({ l, ...facts[l] })).filter((x) => x.q);
    let best = null, selected = false;
    for (const e of byYear.get(k.year) || []) for (const m of mine) if (e.qids.includes(m.q)) { selected ||= !!e.selected; if (!best || rarity(m) > rarity(best)) best = m; }
    if (!best || out.some((o) => o.y === k.year && o.w === best.l)) continue;
    out.push({ y: k.year, t: k.text, w: best.l, s: scoreEvent({ text: k.text, year: k.year, langs: best.langs, selected }) });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, max);
}
// 겹친 대상이 여럿이면 나라·도시(언어판이 아주 많음)보다 사건 쪽 문서를 대표로 삼는다
const rarity = (m) => (m.langs > 180 ? -m.langs : m.langs);

// ---------- 고르기 (수집할 때) ----------
export const kstDay = (now) => { const d = new Date(now + 9 * 3600e3); return { key: d.toISOString().slice(5, 10), year: d.getUTCFullYear(), label: `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일` }; };
export const yearText = (y) => (y < 0 ? `기원전 ${-y}년` : `${y}년`);
const wikiUrl = (title) => 'https://ko.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_'));

// 그날 카드에 쓸 사건 3개: 점수 높은 순으로 고르되 시대가 몰리지 않게, 보여줄 때는 시간순
export function dayEvents(list, n = 3) {
  const out = [];
  for (const gap of [60, 20, 0]) for (const e of list) if (out.length < n && !out.includes(e) && out.every((o) => Math.abs(o.y - e.y) >= gap)) out.push(e);
  return out;
}
export function historyCard(lib, now) {
  const day = kstDay(now), picked = dayEvents(lib.days?.[day.key] || []);
  if (picked.length < 2) return null;
  const list = [...picked].sort((a, b) => a.y - b.y);
  return { id: `t-history:${day.year}-${day.key}`, cardId: 'history:' + day.key, type: 'history', lane: 'study', title: day.label + '에 있었던 일', day: day.label,
    events: list.map((e) => ({ year: yearText(e.y), text: e.t, url: wikiUrl(e.w) })), source: '위키백과', url: wikiUrl(day.label) };
}
// 뭐가 먼저였을까: 그날 카드에 안 나온 사건 둘. 모자라면 지난 며칠 것에서 가져온다. 글에 연도가 적힌 사건은 답이 보여서 뺀다.
export function firstCard(lib, now, random = Math.random) {
  for (let back = 0; back < 7; back++) {
    const day = kstDay(now - back * 864e5), all = lib.days?.[day.key] || [], used = dayEvents(all);
    const rest = all.filter((e) => !used.includes(e) && e.y > 0 && !/\d{3,4}년|세기|주년/.test(e.t));
    const pairs = rest.flatMap((a, i) => rest.slice(i + 1).filter((b) => Math.abs(a.y - b.y) >= 8 && Math.abs(a.y - b.y) <= 400).map((b) => [a, b]));
    if (!pairs.length) continue;
    const top = pairs.sort((p, q) => q[0].s + q[1].s - p[0].s - p[1].s).slice(0, 3);
    const two = top[Math.floor(random() * top.length)];
    if (random() < 0.5) two.reverse();
    return { id: `t-first:${day.year}-${day.key}`, cardId: 'first:' + day.key, type: 'first', lane: 'study', title: '뭐가 먼저였을까?',
      options: two.map((e) => e.t), years: two.map((e) => yearText(e.y)), links: two.map((e) => wikiUrl(e.w)), answer: two[0].y < two[1].y ? 0 : 1, source: '위키백과', url: wikiUrl(two[0].w) };
  }
  return null;
}
