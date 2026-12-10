// JSON Feed 1.1 플러그인: 다른 프로그램이 내보낸 feed.json을 카드로 받는다. 계약은 docs/CARDS.md.
// src = { id, type: 'jsonfeed', url | path, lane: 'news'|'video'|'study', max?, name?, cardType? }
//   url: 공개 주소 (GitHub Actions에서도 읽힘)
//   path: 이 저장소 안의 파일 (예: inbox/anatomy.json). 노트북의 다른 폴더는 Actions에서 못 읽으니 쓰지 말 것.
import { parseJsonFeed } from '../lib.mjs';

export async function collect(src, ctx) {
  let body;
  if (src.url) {
    const r = await ctx.fetchText(src.url);
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    body = r.body;
  } else if (src.path) {
    body = await ctx.readLocal(src.path);
  } else throw new Error('url이나 path가 필요해');
  return parseJsonFeed(body, src, ctx.now);
}
