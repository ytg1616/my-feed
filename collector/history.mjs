// 오늘의 역사: 한국어 위키백과 날짜 문서("1월 1일")의 사건 중, 영어판에도 같은 날·같은 해·같은 대상으로 올라온 것만 쓴다.
// 자료는 build-library.mjs가 한 번 만들어 config/history.json에 저장하고, 수집할 때는 그 파일만 읽는다 (매번 위키백과에 안 물어봄).

// ---------- 위키 문법 → 글 ----------
export function cleanWiki(s) {
  let t = String(s).replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[\s\S]*?<\/ref>/gi, '');
  for (let i = 0; i < 4; i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[(?:파일|그림|File|Image):[^\]]*\]\]/gi, '').replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+ ([^\]]*)\]/g, '$1').replace(/\[https?:\/\/\S+\]/g, '').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '')
    .replace(/\s*\((?![A-Z]{2,6}\))[A-Za-z][A-Za-z .,'-]*\)/g, '').replace(/\((아래|위|오른쪽|왼쪽) ?사진\)/g, '').replace(/&nbsp;/g, ' ').replace(/\(\s*[,;]?\s*\)/g, '').replace(/\s+/g, ' ').trim();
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
const HEAVY = /추락|충돌|침몰|탈선|폭발|화재|방화|총격|총기|난사|살해|살인|처형|학살|암살|독살|테러|참수|화형|자살|사망|사형|숨지|숨졌|희생|습격|폭탄|붕괴 ?사고|참사|목숨을 잃|총살|눈사태|대지진|지진이|지진 |사린|납치|시체|성병|마약/;
const COURT = /왕위|즉위|국왕|황제|대관|교황|공작|왕비|결혼|선출|취임|퇴위|사임|총리|주석|파문/; // 왕위 계승·취임 목록이 카드를 채우지 않게
const DULL = /번째 주|주로 편입|주로 승격|전투|점령|침공|침략|격파|함락|반군|쿠데타|내전|항복|조약|회원국|가입하|창당|총선|국민투표/; // 연표식 전쟁·가입 기록
const FUN = /발견|발명|발사|착륙|탐사|우주|관측|개통|개장|개관|개교|완공|출판|발간|창간|발표|초연|공개|방영|방송|개막|올림픽|월드컵|노벨|영화|음악|노래|음반|소설|그림|특허|최초|처음|첫 |비행|실험|성공|화산|혜성|컴퓨터|인터넷|웹|로봇|전화|기차|철도|지하철|자동차|백신|수술|인공|등반|정상|횡단|박물관|설립|창립/;
const NEAR = /한국|대한민국|조선(?!인민)|고려|신라|백제|고구려|서울|부산|한글|독도|대한제국|제주/;
const MODERN_POLITICS = /윤석열|박근혜|문재인|이재명|이명박|노무현|전두환|노태우|계엄|탄핵|대통령 선거/; // 국내 정치는 뉴스 쪽 기준(중립)에 맡기고 여기선 안 다룬다
export function scoreEvent(e) {
  if (MODERN_POLITICS.test(e.text)) return -9;
  let s = Math.min(6, Math.log2(1 + (e.langs || 0)));  // 이 사건 문서가 몇 개 언어로 있나 = 널리 알려진 정도
  if (e.selected) s += 1;                        // 영어판 대문에 뽑힌 적이 있는 사건
  if (FUN.test(e.text)) s += 3;
  if (NEAR.test(e.text)) s += 2.5;
  if (HEAVY.test(e.text)) s -= 5;
  if (COURT.test(e.text)) s -= 2.5;
  if (DULL.test(e.text)) s -= 2;
  if (e.year < 1000) s -= 1;
  if (e.text.length > 60) s -= 1;
  return +s.toFixed(2);
}

// 직접 읽고 바로잡은 것 (1~3월을 2027-01-01에 검토). 날짜|연도 → 고친 글, null이면 뺌
export const FIX = {
  '01-01|1995': { '세계무역기구(WHO)가 출범하였다.': '세계무역기구(WTO)가 출범하였다.' },
  '01-12|2020': { '*': '필리핀의 탈 화산이 분화하였다.' },
  '01-15|1943': { '*': '미국 국방부 청사 펜타곤이 완성되다.' },
  '01-18|1535': { '*': '스페인의 정복자 프란시스코 피사로가 지금의 페루 수도 리마를 세우다.' },
  '02-01|2004': { '*': null },
  '02-14|1876': { '*': '알렉산더 그레이엄 벨과 일라이셔 그레이가 같은 날 각각 전화 특허를 내다.' },
  '02-21|1972': { '*': '미국의 리처드 닉슨 대통령이 중국을 방문하다.' },
  '03-01|1974': { '*': null },
  '05-09|1926': { '*': '리처드 버드가 비행기로 북극점 상공에 다녀왔다고 발표하다.' },
  '05-10|1994': { '*': '넬슨 만델라가 남아프리카 공화국 대통령에 취임하다.' },
  '05-14|1796': { '*': '에드워드 제너가 여덟 살 아이에게 처음으로 우두를 접종하다.' },
  '05-19|1911': { '*': '세계 첫 국립공원 관리 기관이 캐나다에 세워지다.' },
  '07-27|1949': { '*': '첫 제트 여객기 코멧이 처음으로 날다.' },
  '10-01|1969': { '*': '콩코드가 시험 비행에서 처음으로 음속을 넘다.' },
  '03-18|1965': { '*': '소련의 보스호트 2호에 탄 알렉세이 레오노프가 인류 최초로 우주 유영을 하다.' },
};
// 한국 사건은 영어판 날짜 문서에 거의 없어서, 한국어판에만 있어도 직접 확인한 것은 넣는다
export const ALLOW = {
  '01-01|1905': '서울과 부산을 잇는 경부선 철도가 개통되다.', '02-16|1971': '한국과학기술원(KAIST)의 전신인 한국과학원이 설립되다.', '02-18|1973': '장학퀴즈가 첫 방송되다.',
  '03-20|1902': '서울과 인천 사이에 전화가 개통되다.', '03-26|1910': '안중근이 뤼순 감옥에서 순국하다.', '04-11|1992': '서태지와 아이들이 방송에 처음 나와 〈난 알아요〉를 부르다.',
  '05-17|2024': '문화재청이 국가유산청으로 새로 출범하다.', '05-29|1898': '명동성당이 완공되다.', '06-02|1993': '대한민국 첫 잠수함 장보고함이 취역하다.', '06-07|1920': '독립군이 봉오동 전투에서 이기다.',
  '09-17|1988': '서울 올림픽이 개막하다.', '09-21|1985': '분단 뒤 처음으로 남북 이산가족이 만나다.', '09-30|1990': '대한민국과 소련이 수교하다.', '10-12|1897': '고종이 황제에 오르며 대한제국이 세워지다.', '10-26|1920': '독립군이 청산리 전투에서 승리하다.',
};
const tidy = (t, y) => cleanWiki(t).replace(new RegExp('^' + y + '년 ?(?=' + y + '년)'), '').replace(/^(\d{3,4})년 /, (m, n) => (+n === y ? '' : m)).replace(/[．.。]$/, '').replace(/,\s*$/, '');
const fixed = (key, e) => { const f = FIX[`${key}|${e.year}`]; if (!f) return tidy(e.text, e.year); return e.text in f ? f[e.text] : '*' in f ? f['*'] : e.text; };

const end = (t) => t.replace(/\.$/, '');
const keyLabel = (key) => key.split('-').map(Number).join('월 ') + '일';
// ko: parseDayPage 결과, en: [{ year, qids:[], selected }], facts: 문서 제목 → { q, langs }
// 같은 해에 같은 대상(위키데이터 번호)을 가리키는 것만 통과.
export function crossCheck(ko, en, facts, { max = 8, key = '' } = {}) {
  const byYear = new Map();
  for (const e of en) { if (!byYear.has(e.year)) byYear.set(e.year, []); byYear.get(e.year).push(e); }
  const out = [];
  for (const line of ko) {
    const k = { ...line, text: fixed(key, line) };
    if (!k.text || (!usable(k.text) && !ALLOW[`${key}|${k.year}`])) continue;
    const mine = k.links.map((l) => ({ l, ...facts[l] })).filter((x) => x.q);
    let best = null, selected = false;
    for (const e of byYear.get(k.year) || []) for (const m of mine) if (e.qids.includes(m.q)) { selected ||= !!e.selected; if (!best || rarity(m) > rarity(best)) best = m; }
    const own = ALLOW[`${key}|${k.year}`];
    if (own && !best) { if (!out.some((o) => o.t === own)) out.push({ y: k.year, t: end(own), w: mine[0]?.l || k.links[0] || keyLabel(key), s: 9.5, c: 1 }); continue; }
    if (!best || out.some((o) => o.y === k.year && o.w === best.l)) continue;
    out.push({ y: k.year, t: end(k.text), w: best.l, s: scoreEvent({ text: k.text, year: k.year, langs: best.langs, selected }) });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, max);
}
// 겹친 대상이 여럿이면 나라·도시(언어판이 아주 많음)보다 사건 쪽 문서를 대표로 삼는다
const rarity = (m) => (m.langs > 180 ? -m.langs : m.langs);

// ---------- 고르기 (수집할 때) ----------
export const kstDay = (now) => { const d = new Date(now + 9 * 3600e3); return { key: d.toISOString().slice(5, 10), year: d.getUTCFullYear(), label: `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일` }; };
export const yearText = (y) => (y < 0 ? `기원전 ${-y}년` : `${y}년`);
const wikiUrl = (title) => 'https://ko.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_'));
// 직접 쓴 글은 문서 제목이 조금 다를 수 있어 검색으로 잇는다 (제목이 맞으면 바로 그 문서가 열림)
const eventUrl = (e) => (e.c ? 'https://ko.wikipedia.org/wiki/Special:Search?search=' + encodeURIComponent(e.w) : wikiUrl(e.w));

// 그날 카드에 쓸 사건 3개: 점수 높은 순으로 고르되 시대가 몰리지 않게, 보여줄 때는 시간순
export function dayEvents(list, n = 3) {
  const out = [];
  for (const gap of [60, 20, 0]) for (const e of list) if (out.length < n && !out.includes(e) && out.every((o) => Math.abs(o.y - e.y) >= gap)) out.push(e);
  return out;
}
// 카드에 쓸 만한 사건만. 교황 취임, '미국의 N번째 주', 사고·범죄는 점수가 낮아 자료에만 남는다
const good = (lib, key, min) => (lib.days?.[key] || []).filter((e) => e.s >= min);
// 그날의 역사 3개. 볼 만한 사건이 2개가 안 되는 날은 쉰다 (그 칸은 상식·사진이 채움)
export function historyCard(lib, now) {
  const day = kstDay(now), list = dayEvents(good(lib, day.key, 6)).sort((a, b) => a.y - b.y);
  if (list.length < 2) return null;
  return { id: `t-history:${day.year}-${day.key}`, type: 'history', lane: 'study', title: day.label + '에 있었던 일', day: day.label,
    events: list.map((e) => ({ year: yearText(e.y), text: e.t, url: eventUrl(e) })), claude: list.some((e) => e.c), source: '위키백과', url: wikiUrl(day.label) };
}
// 퀴즈로는 안 쓰는 것: 전쟁·정치라 가볍게 맞히기 어색하거나, 질문으로 읽기 힘든 글 (2027-01-01에 후보를 직접 읽고 고름)
const NO_QUIZ = new Set(`01-01|1804 01-01|1982 01-05|1949 01-06|1941 03-05|1496 03-06|1788 03-07|1989 03-09|1997 03-14|1951 03-22|1933 03-23|1996 03-24|1603 04-05|1792 04-25|1974 04-26|1960 04-28|1945 05-09|1950 05-16|1961 05-18|1974 05-24|1738 05-28|1998 06-13|2000 06-15|1977 06-25|1950 06-27|1950 07-04|2009 07-04|1803 07-10|1948 07-10|1951 07-27|1953 08-21|1821 08-21|1858 08-28|1946 08-31|1939 09-08|1974 09-09|1948 09-15|1950 09-18|1931 09-19|1778 10-16|1916 10-25|1950 11-02|1917 11-05|1940 12-02|1409 12-21|1872 01-08|1942 01-08|1642 02-12|1809 02-15|1564 01-26|1905`.split(' '));
// 뭐가 먼저였을까: 날짜에 묶지 않고 1년 치에서 재미있는 사건 둘. used = 이미 나온 사건들(수집기가 기억). 글에 연도가 적힌 사건은 답이 보여서 뺀다.
export const quizPool = (lib) => Object.entries(lib.days || {}).flatMap(([key, list]) => list.filter((e) => e.s >= 8.5 && e.y > 1400 && e.t.length <= 62 && !/\d{3,4}년|세기|주년|세계 대전|대전 중|\d차 |코로나/.test(e.t)).map((e) => ({ ...e, id: `${key}|${e.y}` }))).filter((e) => !NO_QUIZ.has(e.id));
export function firstCard(lib, now, used = [], random = Math.random) {
  const all = quizPool(lib), today = (historyCard(lib, now)?.events || []).map((e) => e.text);
  let pool = all.filter((e) => !used.includes(e.id) && !today.includes(e.t)); if (pool.length < 12) { pool = all; used.length = 0; }
  for (let i = 0; i < 20 && pool.length > 1; i++) {
    const a = pool[Math.floor(random() * pool.length) % pool.length];
    const b = pool.filter((e) => Math.abs(e.y - a.y) >= 5 && Math.abs(e.y - a.y) <= 90 && e.w !== a.w); // 너무 쉽지 않게 90년 안쪽
    if (!b.length) { pool = pool.filter((e) => e !== a); continue; }
    const two = [a, b[Math.floor(random() * b.length) % b.length]];
    used.push(two[0].id, two[1].id);
    return { id: `t-first:${two.map((e) => e.id).join('+')}`, type: 'first', lane: 'study', title: '뭐가 먼저였을까?',
      options: two.map((e) => e.t), years: two.map((e) => yearText(e.y)), links: two.map(eventUrl), answer: two[0].y < two[1].y ? 0 : 1, claude: two.some((e) => e.c), source: '위키백과', url: eventUrl(two[0]) };
  }
  return null;
}
