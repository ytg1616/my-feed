// 우주 사진 카드: NASA 이미지 라이브러리(images.nasa.gov, 키 필요 없음)에서 주제에 맞는 사진을 한 장 고른다.
// 설명 글은 config/trivia.json의 photos에 있다 (한국어, Claude 초안). 사진은 매번 다를 수 있어서 주제 자체를 설명한다.
export const photoUrl = (search) => `https://images-api.nasa.gov/search?q=${encodeURIComponent(search)}&media_type=image&page_size=60`;

// 그림·포스터·행사 사진·저작권 표시가 있는 사진은 뺀다
const SKIP_TITLE = /artist|concept|illustrat|infographic|poster|logo|diagram|chart|graphic|animation|briefing|conference|visit|award|team|crew portrait|model of|coloring|prepar|training|rehears/i;
const SKIP_DESC = /©|copyright|all rights reserved/i;

export function parsePhotos(body, topic) {
  const doc = JSON.parse(body), want = new RegExp(topic.match, 'i');
  return (doc?.collection?.items || []).flatMap((it) => {
    const d = it.data?.[0], title = String(d?.title || ''), desc = String(d?.description || '');
    const thumb = (it.links || []).map((l) => l.href).find((u) => /^https:\/\/.+~(thumb|small|medium)\.jpg$/i.test(String(u)));
    if (!d?.nasa_id || !thumb || !want.test(title) || SKIP_TITLE.test(title) || SKIP_DESC.test(desc)) return [];
    const credit = desc.match(/credits?:\s*([^\n<.]{3,90})/i)?.[1]?.trim() || '';
    return [{ nasaId: d.nasa_id, title, thumb, credit }];
  });
}

// 덜 나온 주제부터 시도. 네트워크나 검색 결과가 안 맞으면 다음 주제로 (최대 3번), 그래도 없으면 null.
export async function pickPhoto(topics, stats, { fetchText, order, random, log }) {
  for (const t of order(topics.map((x) => ({ ...x, id: 'photo:' + x.id, key: x })), stats).slice(0, 3)) {
    try {
      const r = await fetchText(photoUrl(t.key.search));
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      const list = parsePhotos(r.body, t.key).slice(0, 12);
      if (!list.length) { log('맞는 사진 없음:', t.key.id); continue; }
      const p = list[Math.floor(random() * list.length)];
      return {
        id: 't-' + t.id, cardId: t.id, type: 'photo', lane: 'study', title: t.key.title, summary: t.key.text,
        image: p.thumb.replace(/~(thumb|small)\.jpg$/i, '~medium.jpg'), thumb: p.thumb,
        source: 'NASA', credit: p.credit, url: 'https://images.nasa.gov/details/' + encodeURIComponent(p.nasaId),
      };
    } catch (e) { log('NASA 사진 실패:', t.key.id, e.message); }
  }
  return null;
}
