// 유튜브 채널·재생목록 피드. src.channel = config/sources.json의 channels 한 줄
//   { name, channelId | playlistId | handle, lang, group?, onlyRecentDays? }
// channelId를 직접 적는 게 가장 안전하다. handle은 첫 실행 때 채널 페이지에서 찾아 state에 기억한다.
// (검색으로 찾기는 유튜브가 몇 번 만에 캡차로 막고, 틀린 채널을 집어도 알 수 없어서 뺐다)
import { ytFeedUrl, parseYoutubeAtom, findChannelId } from '../lib.mjs';

async function feedUrlFor(ch, ctx) {
  if (ch.playlistId) return `https://www.youtube.com/feeds/videos.xml?playlist_id=${ch.playlistId}`;
  if (ch.channelId) return ytFeedUrl(ch.channelId);
  const remembered = ctx.state.channelIds[ch.name];
  if (remembered) return ytFeedUrl(remembered);
  if (ch.handle) {
    const id = findChannelId((await ctx.fetchText(`https://www.youtube.com/@${ch.handle.replace(/^@/, '')}`)).body);
    if (id) { ctx.state.channelIds[ch.name] = id; ctx.log('채널 찾음', ch.name, id); return ytFeedUrl(id); }
  }
  throw new Error('채널을 못 찾음 — config/sources.json에 channelId를 적어줘');
}

export async function collect(src, ctx) {
  const ch = src.channel;
  const r = await ctx.fetchText(await feedUrlFor(ch, ctx));
  if (r.status !== 200) throw new Error('HTTP ' + r.status);
  let list = parseYoutubeAtom(r.body, ch);
  if (ch.onlyRecentDays) list = list.filter((v) => ctx.now - new Date(v.publishedAt) <= ch.onlyRecentDays * 864e5);
  return list;
}
