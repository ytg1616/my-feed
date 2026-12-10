// kurz-style-kit의 그리기 코드를 화면으로 복사한다: npm run sync-kit
// 키트는 이 노트북에만 있는 별도 저장소라 공개 사이트가 직접 불러올 수 없어서, 사본을 site/lib/에 둔다.
// 키트의 svg/flat.mjs를 고친 뒤 이걸 돌리고, sw.js의 SHELL 숫자를 올린다.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KIT_SRC = path.resolve(ROOT, '../kurz-style-kit/svg/flat.mjs');
export const COPY = path.join(ROOT, 'site/lib/flat.mjs');
export const HEADER = '// 사본 — 원본은 Dev/kurz-style-kit/svg/flat.mjs. 여기서 고치지 말고 원본을 고친 뒤 npm run sync-kit\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!existsSync(KIT_SRC)) { console.error('키트가 없어: ' + KIT_SRC); process.exit(1); }
  writeFileSync(COPY, HEADER + readFileSync(KIT_SRC, 'utf8'));
  console.log('복사함 →', path.relative(ROOT, COPY));
}
