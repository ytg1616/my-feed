# my feed — 이어서 작업할 때 읽을 것

존(John)이 혼자 보는 아이폰용 피드. 인스타처럼 슥슥 내리는 형태에 뉴스, 과학 유튜브, 공부 카드가 섞여 있어. 한 배치에 최대 30개까지만 나오고, 다 보면 "오늘은 여기까지"에서 끝나. 지난 배치는 계속 쌓여.

## 존이 정한 것
- 테마: 검정·회색·초록 (스타벅스 계열) 바탕 + 쿠르츠게작트풍 디테일 (둥글고 평평한 도형, 외곽선 없는 일러스트)
- 관심 주제: 과학·기술, 국내외 시사, 힙합·문화, 게임
- 영상: 존이 고른 채널만. 쿠르츠게작트 영어 원본 + 한국어 더빙(한 눈에 보는 세상) 둘 다, 취미는 과학
- 공부 카드: 6장 중 1장. 자료(해부학 등)는 존이 따로 줄 예정 — 지금 config/study.json은 예시
- 뉴스: 정치적으로 중립. 사설·칼럼 제외, 언론사 분산, 정치 기사 상한
- 업데이트 주기: 일단 6시간, 써보면서 조정
- 작업 방식: 시작 전에 단계 계획을 먼저 보여주고 확인받기

## 지금 상태 (2026-12-08)
- 화면(site/index.html), 수집기(collector/), Actions 워크플로 완성
- `npm test` (가짜 RSS로 규칙 검증) 통과
- **아직 안 한 것: 실제 네트워크로 수집 돌려보기** — 만든 환경에서 외부 접속이 막혀 있었음
- GitHub 저장소·Pages 배포 아직 안 함

## 다음에 할 일
0. **먼저**: `_move_to_.github/workflows/update.yml` 을 `.github/workflows/update.yml` 로 옮기고 `_move_to_.github` 폴더는 지우기 (옮길 때 원격 도구가 .github 폴더에 직접 쓸 수 없어서 임시 이름으로 넣어둠)
1. `npm ci && npm test` 로 확인
2. `npm run collect` 를 실제 네트워크로 돌려서 site/data/batches에 나온 배치 확인
   - 사설이 잘 걸러지는지, 언론사가 고르게 섞이는지, 정치 상한이 맞는지
   - 한국어 쿠르츠게작트·취미는 과학 채널 ID를 검색으로 제대로 찾았는지 (data/state.json의 channelIds) — 틀리면 config/sources.json에 channelId를 직접 넣기
   - 쇼츠 판별(/shorts/ID 응답 코드)이 맞는지
3. 로컬에서 site/ 를 띄워서 화면 확인 (`npx serve site` 등)
4. `gh repo create` → push → 저장소 Settings → Pages → Source: GitHub Actions → 워크플로 수동 실행
   - 무료 Pages는 공개 저장소 필요. 공개가 싫으면 Cloudflare Pages 같은 대안 검토 (존에게 물어보기)
5. 아이폰 Safari → 공유 → 홈 화면에 추가

## 알려진 한계
- 쿠르츠 영/한 중복: 영어판은 최근 30일 것만 넣고 한 배치에 두 채널이 같이 안 나오게 했지만, 나중에 더빙판이 나오면 한 번 더 나올 수 있음
- 뉴스 이미지는 없음 (Google News RSS에 없음) → 주제별 일러스트로 대체
- 영상은 채널이 3개뿐이라 새 영상이 적음 → 채널 추가하면 좋아짐
- 정치 판별은 키워드 기반이라 완벽하지 않음

## 파일 지도
- config/sources.json — 주제·피드·채널·규칙 숫자
- config/study.json — 공부 카드 { id, deck, term, sub, hint, back[] }
- collector/lib.mjs — 파싱, 거르기, 고르기(pickNews/pickVideos/pickStudy), 섞기(mix)
- collector/collect.mjs — 네트워크, 상태 저장, 배치 쓰기. FEED_FIXTURES/FEED_NOW 환경변수로 테스트
- collector/make-demo.mjs — 미리보기용 예시 데이터 (`npm run demo`는 site/data에 씀 — 실제 데이터와 섞이니 주의)
- site/index.html — 화면 전체 (카드 3종, 일러스트, 진행 표시, 탭)
- data/state.json — 보여준 항목 id, 공부 카드 노출 횟수, 찾은 채널 id, 쇼츠 여부 캐시
