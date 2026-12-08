// 테스트용 가짜 RSS를 만든다 (실제 뉴스 아님). node collector/make-fixtures.mjs
import { fileURLToPath } from 'node:url';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { feedUrl, ytFeedUrl } from './lib.mjs';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const cfg = JSON.parse(await readFile(path.resolve(DIR, '../../config/sources.json'), 'utf8'));
const NOW = new Date(process.env.FEED_NOW || '2026-12-08T06:00:00Z').getTime();
await mkdir(DIR, { recursive: true });

const outlets = ['가나일보', '다라신문', '마바뉴스', '사아방송', '자차경제', '카타타임스', '파하통신', '한빛저널'];
const subjects = {
  science: ['초전도 신소재 실험', '화성 탐사선 착륙 후보지', '면역세포 기억 연구', '양자컴퓨터 오류 보정', '심해 미생물 발견', '중력파 관측 신호', '해양 플라스틱 분해 효소', '태양 플레어 예보'],
  current: ['대통령 해외 순방 일정', '국회 예산안 처리', '여당 원내대표 발언', '야당 대변인 논평', '수도권 한파 특보', '국제 유가 변동', '유럽 정상회의 결과', '지하철 요금 조정안', '고속도로 정체 예보'],
  culture: ['힙합 레이블 새 앨범', '언더그라운드 공연 소식', '미술관 특별 전시', '힙합 페스티벌 라인업', '독립영화제 개막'],
  game: ['ARC Raiders 시즌 업데이트', '게임 신작 출시일', '인디 게임 수상작', '게임 패치 노트 요약', 'e스포츠 결승 일정'],
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rss = (items) => `<?xml version="1.0"?><rss><channel>${items.map((i) => `<item><title>${esc(i.title)} - ${i.src}</title><link>${i.link}</link><pubDate>${new Date(i.t).toUTCString()}</pubDate><source url="https://${i.host}">${i.src}</source></item>`).join('')}</channel></rss>`;

const map = {};
let n = 0;
for (const t of cfg.topics) {
  for (const [fi, spec] of t.feeds.entries()) {
    const subs = subjects[t.id];
    const items = subs.map((s, k) => {
      n++;
      const src = outlets[(k + fi) % outlets.length];
      return { title: `[테스트] ${s} ${fi === 0 ? '' : '관련 후속'}`.trim(), src, host: 'example.com', link: `https://example.com/${t.id}/${fi}/${k}`, t: NOW - (k * 3 + fi) * 3600e3 };
    });
    // 걸러져야 하는 것들
    items.push({ title: '[사설] 테스트 사설은 빠져야 함', src: '가나일보', host: 'example.com', link: `https://example.com/op/${t.id}/${fi}`, t: NOW - 3600e3 });
    items.push({ title: '테스트 오래된 기사', src: '다라신문', host: 'example.com', link: `https://example.com/old/${t.id}/${fi}`, t: NOW - 80 * 3600e3 });
    const f = `news-${t.id}-${fi}.xml`;
    await writeFile(path.join(DIR, f), rss(items));
    map[feedUrl(spec)] = f;
  }
}

const atom = (ch, vids) => `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">${vids.map((v) => `<entry><yt:videoId>${v.id}</yt:videoId><title>${esc(v.title)}</title><published>${new Date(v.t).toISOString()}</published><author><name>${ch}</name></author><media:group><media:description>테스트 설명</media:description></media:group></entry>`).join('')}</feed>`;
const chans = [
  ['UCsXVk37bltHxD1rDPwtNM8Q', 'kz-en', 'Kurzgesagt test video', 4],
  ['UCtestKoreanKurzgesagt01', 'kz-ko', '쿠르츠게작트 테스트 영상', 6],
  ['UCtestHobbyScience000001', 'hobby', '취미는 과학 테스트 영상', 6],
];
for (const [id, slug, title, count] of chans) {
  const vids = Array.from({ length: count }, (_, k) => ({ id: `${slug}-${String(k).padStart(3, '0')}`.padEnd(11, 'x').slice(0, 11), title: `${title} ${k + 1}`, t: NOW - k * 9 * 864e5 }));
  const f = `yt-${slug}.xml`;
  await writeFile(path.join(DIR, f), atom(title, vids));
  map[ytFeedUrl(id)] = f;
  for (const v of vids) map[`https://www.youtube.com/shorts/${v.id}`] = v.id.endsWith('1x') || v.id.includes('-001') ? 200 : 303;
}
await writeFile(path.join(DIR, 'search-kz.html'), '<script>var x={"channelId":"UCtestKoreanKurzgesagt01"}</script>');
await writeFile(path.join(DIR, 'search-hobby.html'), '<link href="https://www.youtube.com/channel/UCtestHobbyScience000001">');
map[`https://www.youtube.com/results?search_query=${encodeURIComponent('한 눈에 보는 세상 Kurzgesagt')}&sp=EgIQAg%3D%3D`] = 'search-kz.html';
map[`https://www.youtube.com/results?search_query=${encodeURIComponent('취미는 과학')}&sp=EgIQAg%3D%3D`] = 'search-hobby.html';
await writeFile(path.join(DIR, 'map.json'), JSON.stringify(map, null, 1));
console.log('fixtures:', Object.keys(map).length, 'urls,', n, 'news');
