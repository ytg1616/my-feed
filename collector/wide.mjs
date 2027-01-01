// 낯선 분야 한 장: 존의 관심 주제 밖에서 하루 한 장. 글은 config/wide.json, 사진과 저작권은 data/wide-source.json(자료 만들기가 받아 둠).
import { leastShown } from './lib.mjs';

const FREE = /^(CC0|CC BY|Public domain|PD|GFDL|FAL)/i; // 출처만 밝히면 쓸 수 있는 사진만
export function wideCard(lib, source, stats, random = Math.random) {
  const cards = (lib.cards || []).map((c) => ({ ...c, id: 'wide:' + c.id }));
  if (!cards.length) return null;
  const lastOf = (f) => Math.max(0, ...cards.filter((c) => c.field === f).map((c) => stats[c.id]?.last || 0));
  const least = Math.min(...cards.map((c) => stats[c.id]?.n || 0));
  const pool = leastShown(cards, stats, random).filter((c) => (stats[c.id]?.n || 0) === least);
  const c = pool.sort((a, b) => lastOf(a.field) - lastOf(b.field))[0]; // 가장 오래 안 나온 분야부터 (같으면 무작위 순서 유지)
  const s = source?.[c.wiki] || {}, ok = c.photo !== false && s.thumb && FREE.test(s.license || '');
  return { id: 't-' + c.id, cardId: c.id, type: 'wide', lane: 'study', field: c.field, title: c.title, summary: c.text,
    image: ok ? s.thumb : '', mat: ok && /\.svg$/i.test(s.file), credit: ok ? [s.artist, s.license].filter(Boolean).join(' · ') : '', creditUrl: ok ? s.page || '' : '',
    source: '낯선 분야', url: 'https://ko.wikipedia.org/wiki/' + encodeURIComponent((s.title || c.wiki).replace(/ /g, '_')) };
}
