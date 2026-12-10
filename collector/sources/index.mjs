// 소스 어댑터 목록. 새 종류의 소스를 붙이려면 이 폴더에 파일을 하나 만들고 여기에 한 줄 추가한다.
// 어댑터 = { collect(src, ctx) → Promise<카드[]> }
//   src: config/sources.json에서 만든 소스 하나 ({ id, type, lane, ... })
//   ctx: { fetchText, readLocal, state, now, log }
// 어댑터가 throw하면 그 소스만 빠지고 나머지는 계속 돈다 (collect.mjs가 감싼다).
import * as gnews from './gnews.mjs';
import * as youtube from './youtube.mjs';
import * as jsonfeed from './jsonfeed.mjs';

export const ADAPTERS = { gnews, youtube, jsonfeed };
