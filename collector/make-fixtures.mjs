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
      const oi = (k + fi) % outlets.length, src = outlets[oi];
      return { title: `[테스트] ${s} ${fi === 0 ? '' : '관련 후속'}`.trim(), src, host: `www.outlet${oi}.co.kr`, link: `https://example.com/${t.id}/${fi}/${k}`, t: NOW - (k * 3 + fi) * 3600e3 };
    });
    // 걸러져야 하는 것들
    items.push({ title: '[사설] 테스트 사설은 빠져야 함', src: '가나일보', host: 'www.outlet0.co.kr', link: `https://example.com/op/${t.id}/${fi}`, t: NOW - 3600e3 });
    items.push({ title: '[인사] 테스트 인사 발령은 빠져야 함', src: '사아방송', host: 'www.outlet3.co.kr', link: `https://example.com/noise/${t.id}/${fi}`, t: NOW - 3600e3 });
    items.push({ title: '테스트 기계번역 사이트 기사는 빠져야 함', src: 'Vietnam.vn', host: 'www.vietnam.vn', link: `https://example.com/vn/${t.id}/${fi}`, t: NOW - 3600e3 });
    items.push({ title: '[홍길동의 과학산책] 테스트 기명 칼럼은 빠져야 함', src: '마바뉴스', host: 'www.outlet2.co.kr', link: `https://example.com/col/${t.id}/${fi}`, t: NOW - 3600e3 });
    items.push({ title: '테스트 오래된 기사', src: '다라신문', host: 'www.outlet1.co.kr', link: `https://example.com/old/${t.id}/${fi}`, t: NOW - 80 * 3600e3 });
    const f = `news-${t.id}-${fi}.xml`;
    await writeFile(path.join(DIR, f), rss(items));
    map[feedUrl(spec)] = f;
  }
}

const atom = (ch, vids) => `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">${vids.map((v) => `<entry><yt:videoId>${v.id}</yt:videoId>${v.link ? `<link rel="alternate" href="${v.link}"/>` : ''}<title>${esc(v.title)}</title><published>${new Date(v.t).toISOString()}</published><author><name>${ch}</name></author><media:group><media:description>테스트 설명</media:description></media:group></entry>`).join('')}</feed>`;
// 영상 피드. withLinks: 피드에 <link>가 있어 쇼츠 여부가 피드만으로 정해지는 경우(실제 유튜브와 같음).
// 링크가 없는 채널은 /shorts/ID 응답으로 판별하는 예비 경로를 시험한다 (-002는 동의 화면으로 튕기는 경우 → 모름).
const chans = [
  [ytFeedUrl('UCsXVk37bltHxD1rDPwtNM8Q'), 'kz-en', 'Kurzgesagt test video', 4, true],
  [ytFeedUrl('UC8rKCy_tipwTEY3RdkNCKmw'), 'kz-ko', '쿠르츠게작트 테스트 영상', 6, false],
  ['https://www.youtube.com/feeds/videos.xml?playlist_id=PLkKcqR2KGxgzqeKZo1Rx93kJFokuVkpye', 'hobby', '취미는 과학 테스트 영상', 6, true],
];
for (const [url, slug, title, count, withLinks] of chans) {
  const vids = Array.from({ length: count }, (_, k) => {
    const id = `${slug}-${String(k).padStart(3, '0')}`.padEnd(11, 'x').slice(0, 11);
    const short = id.includes('-001');
    return { id, title: `${title} ${k + 1}`, t: NOW - k * 9 * 864e5, link: withLinks ? `https://www.youtube.com/${short ? 'shorts/' + id : 'watch?v=' + id}` : '' };
  });
  const f = `yt-${slug}.xml`;
  await writeFile(path.join(DIR, f), atom(title, vids));
  map[url] = f;
  for (const v of vids) {
    map[`https://www.youtube.com/shorts/${v.id}`] = v.id.includes('-001') ? 200
      : v.id.includes('-002') ? { status: 302, location: 'https://consent.youtube.com/m?continue=x' }
      : { status: 303, location: `https://www.youtube.com/watch?v=${v.id}` };
  }
}
await writeFile(path.join(DIR, 'map.json'), JSON.stringify(map, null, 1));
console.log('fixtures:', Object.keys(map).length, 'urls,', n, 'news');
