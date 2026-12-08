// 미리보기용 예시 데이터 (실제 뉴스 아님). node collector/make-demo.mjs <출력폴더>
import { fileURLToPath } from 'node:url';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pickStudy, mix } from './lib.mjs';

const OUT = path.resolve(process.argv[2] || 'demo/data');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const study = JSON.parse(await readFile(path.join(ROOT, 'config/study.json'), 'utf8')).cards;
const now = Date.now();
const hrs = (h) => new Date(now - h * 3600e3).toISOString();

const T = { science: '과학·기술', current: '국내외 시사', culture: '힙합·문화', game: '게임' };
const newsTitles = [
  ['science', '우주망원경이 보내온 먼 은하 사진, 어떻게 찍었나'],
  ['current', '이번 주 전국 한파, 출근길 빙판 주의'],
  ['culture', '언더그라운드 힙합 크루, 첫 단독 공연 연다'],
  ['game', '협동 슈터 신작, 겨울 시즌 업데이트 예고'],
  ['science', '면역세포가 바이러스를 기억하는 방식, 새 실험으로 확인'],
  ['current', '연말 대중교통 막차 시간 연장 검토'],
  ['culture', '미술관 겨울 특별전, 빛과 그림자를 주제로'],
  ['game', '인디 게임 시상식, 올해의 작품 후보 발표'],
  ['science', '심해에서 찾은 미생물, 플라스틱 분해 단서 될까'],
  ['current', '국제 유가 이번 주 소폭 하락'],
  ['culture', '힙합 앨범 차트, 신인 아티스트 상위권 진입'],
  ['game', '오래된 명작 게임, 리마스터판 출시일 공개'],
  ['science', '양자컴퓨터 오류를 줄이는 새 방법 제안'],
  ['current', '유럽 주요국 정상, 기후 대응 공동 성명'],
  ['science', '태양 활동 극대기, 오로라 관측 기회 늘어'],
];
const outlets = ['예시일보', '예시신문', '예시방송', '예시뉴스', '예시경제', '예시타임스'];
const news = newsTitles.map(([topic, title], i) => ({
  id: 'n-demo' + i, type: 'news', topic, topicLabel: T[topic], title,
  source: outlets[i % outlets.length], url: '#', publishedAt: hrs(1 + i * 1.3),
}));
const kz = (videoId, title, h) => ({ id: 'v-' + videoId, type: 'video', videoId, title, channel: 'Kurzgesagt – In a Nutshell', channelLang: 'en', group: 'kurzgesagt', url: `https://www.youtube.com/watch?v=${videoId}`, thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, publishedAt: hrs(h), isShort: false });
const ph = (i, channel, title, h, isShort = false) => ({ id: 'v-demo' + i, type: 'video', videoId: '', title, channel, channelLang: 'ko', url: '#', thumb: '', publishedAt: hrs(h), isShort });
const videos = [
  kz('zQGOcOUBi6s', 'The Immune System Explained I – Bacteria Infection', 3),
  ph(1, '취미는 과학', '예시 영상 · 취미는 과학 새 영상이 여기 들어가', 5),
  kz('h6fcK_fRYaI', 'The Egg - A Short Story', 8),
  ph(2, '한 눈에 보는 세상 – Kurzgesagt', '예시 영상 · 한국어 더빙 영상 자리', 10, true),
  kz('MBRqu0YOH14', 'Optimistic Nihilism', 12),
  ph(3, '취미는 과학', '예시 쇼츠 · 짧은 과학 영상 자리', 14, true),
  kz('QImCld9YubE', 'What Is Life? Is Death Real?', 16),
  ph(4, '한 눈에 보는 세상 – Kurzgesagt', '예시 영상 · 한국어 더빙 영상 자리', 18),
  ph(5, '취미는 과학', '예시 영상 · 취미는 과학 새 영상이 여기 들어가', 20),
  ph(6, '한 눈에 보는 세상 – Kurzgesagt', '예시 영상 · 한국어 더빙 영상 자리', 22),
];

await mkdir(path.join(OUT, 'batches'), { recursive: true });
const b1items = mix({ news, videos, study: pickStudy(study, {}, 5), studyEvery: 6, batchSize: 30 });
const b2items = mix({ news: news.slice(0, 8).map((x) => ({ ...x, id: x.id + 'b', publishedAt: hrs(8) })), videos: videos.slice(0, 2).map((x) => ({ ...x, id: x.id + 'b' })), study: pickStudy(study, {}, 2).reverse(), studyEvery: 6, batchSize: 30 });
const b1 = { id: 'demo-latest', createdAt: hrs(0.4), items: b1items };
const b2 = { id: 'demo-earlier', createdAt: hrs(6.4), items: b2items };
const cnt = (it) => it.reduce((c, x) => (c[x.type]++, c), { news: 0, video: 0, study: 0 });
for (const b of [b1, b2]) await writeFile(path.join(OUT, 'batches', b.id + '.json'), JSON.stringify(b));
await writeFile(path.join(OUT, 'index.json'), JSON.stringify({
  demo: true, updatedAt: b1.createdAt, updateEveryHours: 6,
  batches: [b1, b2].map((b) => ({ id: b.id, createdAt: b.createdAt, count: b.items.length, counts: cnt(b.items) })),
}));
console.log('demo:', b1.items.length, b2.items.length, b1.items.map((x) => x.type[0]).join(''));
