// 사본 — 원본은 Dev/kurz-style-kit/svg/flat.mjs. 여기서 고치지 말고 원본을 고친 뒤 npm run sync-kit
// 평평한 우주풍 SVG 그리기 (의존성 없음, 브라우저·Node 둘 다).
// 원래 my-feed(site/index.html)의 뉴스 카드 일러스트 코드를 꺼내서 색을 팔레트로 바꿔 끼울 수 있게 만든 것.
// 쓰는 법:
//   import { scene, palettes } from './flat.mjs';
//   el.innerHTML = scene('science', { seed: 'item-42', palette: palettes.cosmos });
// 같은 seed면 항상 같은 그림이 나온다 (카드 id를 seed로 쓰면 새로고침해도 그림이 안 바뀜).

// ---------- 팔레트 ----------
// 키 이름은 역할 기준: bg*(바탕), void(가장 어두운 곳), light/lightShade(밝은 천체), warm/warmShade(따뜻한 강조),
// main/mainShade(주인공 색), deep(그림자), dim(먼 별·선), groove(아주 옅은 선)
export const palettes = {
  // my-feed: 검정·회색·초록(스타벅스 계열)
  feed: {
    bgA: '#1e3932', bgB: '#16231f', bgC: '#1b1e1d', void: '#111312',
    light: '#d4e9e2', lightShade: '#9fd8c0', warm: '#cba258', warmShade: '#8a6d33',
    main: '#00a862', mainShade: '#00704a', deep: '#0e2a20', dim: '#5d6361', groove: '#2c302f',
  },
  // 쿠르츠게작트풍 공식: 순수한 검정 대신 남색·보라 바탕 + 청록 + 따뜻한 강조 하나.
  // 색값은 vendor/tugrulz_kurzgesagt-style/assets/theme.ts (MIT)의 cosmos 팔레트와 ramp에서 가져옴.
  cosmos: {
    bgA: '#141a5c', bgB: '#070b2b', bgC: '#1b1147', void: '#09011e',
    light: '#f4f1ff', lightShade: '#b39cff', warm: '#ffc857', warmShade: '#e08a14',
    main: '#3ddbd9', mainShade: '#1b7fb3', deep: '#2a1a6e', dim: '#6c4bd6', groove: '#2a1a6e',
  },
};

// ---------- 기본 도구 ----------
// seed 문자열 → 0~1 난수 함수 (같은 seed면 같은 수열)
export function rng(seed) {
  let x = 0; for (const c of String(seed)) x = (x * 31 + c.charCodeAt(0)) | 0;
  return () => ((x = (x * 1103515245 + 12345) | 0) >>> 0) / 4294967296;
}
let clipN = 0;
const uid = () => 'kf' + (++clipN).toString(36);

// 별 n개. 가끔 큰 별(15%)이 섞인다.
export function stars(r, n, w, h, cols) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, rad = r() < .15 ? 2.6 : 1 + r() * 1.2;
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad.toFixed(1)}" fill="${cols[i % cols.length]}" opacity="${(.45 + r() * .55).toFixed(2)}"/>`;
  }
  return s;
}

// 행성: 원 + 무늬 점 3개 + 어긋난 같은 크기 원으로 낸 초승달 그림자 (외곽선 없음)
export function planet(cx, cy, R, base, shade, r) {
  const id = uid();
  const dx = R * (.35 + r() * .25), dy = -R * (.25 + r() * .2);
  let spots = '';
  for (let i = 0; i < 3; i++) spots += `<circle cx="${(cx - R * .5 + r() * R).toFixed(1)}" cy="${(cy - R * .5 + r() * R).toFixed(1)}" r="${(R * (.08 + r() * .12)).toFixed(1)}" fill="${shade}" opacity=".55"/>`;
  return `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>
  <g clip-path="url(#${id})"><circle cx="${cx}" cy="${cy}" r="${R}" fill="${base}"/>${spots}<circle cx="${cx + dx}" cy="${cy - dy}" r="${R}" fill="${shade}" opacity=".55" transform="translate(${R * .55} ${R * .25})"/></g>`;
}

// 고리 행성: 뒤쪽 고리 → 행성 → 앞쪽 고리 반원 순서로 겹쳐서 고리가 행성을 감싸 보이게
export function ringedPlanet(cx, cy, R, p, r, tilt = -14) {
  const rx = R * 1.73, ry = R * .35;
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${p.warm}" stroke-width="7" opacity=".85" transform="rotate(${tilt} ${cx} ${cy})"/>`
    + planet(cx, cy, R, p.main, p.mainShade, r)
    + `<path d="M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy}" fill="none" stroke="${p.warm}" stroke-width="7" stroke-linecap="round" transform="rotate(${tilt} ${cx} ${cy})"/>`;
}

// 은은한 빛무리 (측정 자료: 실제 화풍은 생각보다 '덜 평평'하다 — 부드러운 빛과 그라데이션이 있음)
export function glow(cx, cy, R, color, strength = .35) {
  const id = uid();
  return `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${strength}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient><circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#${id})"/>`;
}

// ---------- 장면 ----------
// name: science(고리 행성) · current(지구와 궤도) · culture(레코드판) · game(게임패드) · video(행성계) · space(기본)
export const SCENES = ['science', 'current', 'culture', 'game', 'video', 'space'];
// 크기: w·h를 주면 그 크기로, null이면 크기 없이(CSS로 늘림). className은 <svg class>로 붙는다.
function open(viewBox, w, h, className) {
  const size = (w ? ` width="${w}"` : '') + (h ? ` height="${h}"` : '');
  const cls = className ? ` class="${className}"` : '';
  return `<svg viewBox="${viewBox}"${size}${cls} preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`;
}

export function scene(name, { seed = name, palette = palettes.feed, w = 400, h = 300, className = '' } = {}) {
  const r = rng(seed), p = palette, W = 400, H = 300;
  let bg = p.bgA, body = '';
  if (name === 'science') {
    bg = r() < .5 ? p.bgA : p.bgB;
    body = stars(r, 26, W, H, [p.light, p.warm, p.lightShade]) + glow(225, 160, 150, p.main, .18)
      + ringedPlanet(225, 160, 74, p, r)
      + planet(70 + r() * 30, 70 + r() * 30, 18, p.light, p.lightShade, r);
  } else if (name === 'current') {
    bg = p.bgC;
    const gid = uid();
    let land = '';
    for (let i = 0; i < 5; i++) land += `<ellipse cx="${(150 + r() * 120).toFixed(0)}" cy="${(90 + r() * 120).toFixed(0)}" rx="${(18 + r() * 34).toFixed(0)}" ry="${(12 + r() * 22).toFixed(0)}" fill="${p.main}"/>`;
    body = stars(r, 18, W, H, [p.light, p.dim])
      + `<ellipse cx="210" cy="152" rx="150" ry="44" fill="none" stroke="${p.dim}" stroke-width="2" stroke-dasharray="6 9" transform="rotate(-8 210 152)"/>`
      + `<clipPath id="${gid}"><circle cx="210" cy="152" r="86"/></clipPath><g clip-path="url(#${gid})"><circle cx="210" cy="152" r="86" fill="${p.mainShade}"/>${land}<circle cx="268" cy="182" r="86" fill="${p.deep}" opacity=".45"/></g>`
      + `<circle cx="352" cy="118" r="13" fill="${p.light}"/><circle cx="357" cy="114" r="13" fill="${p.lightShade}" opacity=".5"/>`
      + `<rect x="74" y="178" width="22" height="12" rx="3" fill="${p.warm}"/><rect x="58" y="181" width="12" height="6" rx="2" fill="${p.light}"/><rect x="100" y="181" width="12" height="6" rx="2" fill="${p.light}"/>`;
  } else if (name === 'culture') {
    bg = p.bgA;
    let grooves = '';
    for (let k = 0; k < 6; k++) grooves += `<circle cx="200" cy="155" r="${92 - k * 11}" fill="none" stroke="${p.groove}" stroke-width="2"/>`;
    let bars = '';
    for (let k = 0; k < 9; k++) { const hh = 14 + r() * 56; bars += `<rect x="${30 + k * 13}" y="${(262 - hh).toFixed(0)}" width="8" height="${hh.toFixed(0)}" rx="4" fill="${k % 3 ? p.main : p.warm}"/>`; }
    body = `<circle cx="200" cy="155" r="104" fill="${p.void}"/>${grooves}<circle cx="200" cy="155" r="30" fill="${p.warm}"/><circle cx="200" cy="155" r="5" fill="${p.void}"/>`
      + `<path d="M 152 74 A 104 104 0 0 1 252 66" fill="none" stroke="${p.light}" stroke-width="3" opacity=".25" stroke-linecap="round"/>`
      + bars + `<circle cx="338" cy="68" r="10" fill="${p.light}"/><rect x="345" y="26" width="4" height="44" rx="2" fill="${p.light}"/><path d="M349 26 q18 6 14 22" fill="none" stroke="${p.light}" stroke-width="4" stroke-linecap="round"/>`;
  } else if (name === 'game') {
    bg = p.bgC;
    let px = '';
    for (let k = 0; k < 14; k++) px += `<rect x="${(r() * W).toFixed(0)}" y="${(r() * H).toFixed(0)}" width="6" height="6" rx="1.5" fill="${k % 2 ? p.main : p.warm}" opacity=".7"/>`;
    body = px + `<rect x="100" y="104" width="200" height="104" rx="52" fill="${p.light}"/><rect x="100" y="150" width="200" height="58" rx="29" fill="${p.lightShade}" opacity=".55"/>`
      + `<rect x="140" y="146" width="40" height="13" rx="4" fill="${p.bgA}"/><rect x="153" y="133" width="13" height="40" rx="4" fill="${p.bgA}"/>`
      + `<circle cx="244" cy="141" r="9" fill="${p.main}"/><circle cx="264" cy="160" r="9" fill="${p.warm}"/><circle cx="225" cy="160" r="9" fill="${p.mainShade}"/><circle cx="244" cy="179" r="9" fill="${p.bgA}"/>`;
  } else if (name === 'video') {
    bg = p.bgB;
    body = stars(r, 30, W, H, [p.light, p.warm, p.lightShade])
      + `<ellipse cx="200" cy="150" rx="150" ry="150" fill="none" stroke="${p.bgA}" stroke-width="40"/>`
      + planet(200, 150, 70, p.light, p.lightShade, r)
      + planet(330, 70, 16, p.warm, p.warmShade, r) + planet(80, 230, 22, p.main, p.mainShade, r);
  } else {
    body = stars(r, 22, W, H, [p.light, p.warm]) + glow(200, 150, 140, p.main, .2) + planet(200, 150, 80, p.main, p.mainShade, r);
  }
  return open(`0 0 ${W} ${H}`, w, h, className) + `<rect width="${W}" height="${H}" fill="${bg}"/>${body}</svg>`;
}

// 밤하늘 끝 화면 (my-feed의 '오늘은 여기까지' 그림): 초승달, 언덕, 김 나는 컵
export function nightScene({ palette = palettes.feed, w = null, h = null, className = '' } = {}) {
  const r = rng('end'), p = palette;
  return open('0 0 400 200', w, h, className) + `<rect width="400" height="200" fill="${p.bgB}"/>${stars(r, 40, 400, 140, [p.light, p.warm, p.lightShade])}
  <circle cx="300" cy="64" r="30" fill="${p.light}"/><circle cx="316" cy="54" r="28" fill="${p.bgB}"/>
  <ellipse cx="200" cy="236" rx="290" ry="80" fill="${p.bgA}"/><ellipse cx="80" cy="226" rx="160" ry="56" fill="${p.mainShade}"/>
  <rect x="236" y="150" width="34" height="30" rx="8" fill="${p.light}"/><path d="M270 158 q14 2 10 14 q-3 6 -10 4" fill="none" stroke="${p.light}" stroke-width="5"/>
  <path d="M246 138 q-6 -8 0 -16 M258 138 q-6 -8 0 -16" fill="none" stroke="${p.lightShade}" stroke-width="3" stroke-linecap="round" opacity=".8"/>
  <circle cx="120" cy="150" r="4" fill="${p.warm}"/><circle cx="160" cy="160" r="3" fill="${p.warm}"/></svg>`;
}
