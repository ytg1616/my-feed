// 구글 뉴스 RSS. src = { spec: 'gnews:search:검색어' | 'gnews:topic:SCIENCE' | 'gnews:top', topic: { id, label } }
import { feedUrl, parseNewsRss } from '../lib.mjs';

export async function collect(src, ctx) {
  const r = await ctx.fetchText(feedUrl(src.spec));
  if (r.status !== 200) throw new Error('HTTP ' + r.status);
  return parseNewsRss(r.body, src.topic);
}
