# my feed — 이어서 작업할 때 읽을 것

존(John)이 혼자 보는 아이폰·아이패드용 피드. 뉴스·과학 유튜브·상식 카드(학기 중엔 공부 카드)를 섞어 한 배치에 최대 30장, 다 보면 "오늘은 여기까지". GitHub Actions가 6시간마다 수집 → GitHub Pages로 배포 (서버 없음).

## 존이 정한 것
- 테마: 검정·회색·초록(스타벅스 계열) + 쿠르츠게작트풍 평평한 일러스트. 기본은 이것, 머리글 버튼으로 우주 테마(남색·청록, kurz-style-kit의 cosmos)로 바꿀 수 있음
- 관심 주제: 과학·기술, 국내외 시사, 힙합·문화, 게임. 뉴스는 정치 중립(사설·칼럼 제외, 언론사 분산, 정치 상한)
- 영상: 쿠르츠게작트 영어·한국어, 취미는 과학(EBS 채널 전체가 아니라 프로그램 재생목록) + minutephysics, TED-Ed, 안될과학(2026-12-10 추가)
- 영상 비율(2026-12-25): **한 배치의 1/3 이하** (`videoTarget` 10, `videoMaxShare` 0.334). 상식 늘리기가 목적이라 꼭 최근 영상일 필요 없음
- 카드 칸(2026-12-25): `cardSlot`으로 고름. 지금은 방학이라 `"trivia"`(상식 카드 + NASA 우주 사진, 7장마다 1칸). 학기가 시작되면 `"study"`(공부 카드), 없애려면 `"off"`. 공부 카드 규칙: 6장마다 1칸, **같은 카드를 2~3번 연달아 보여준 뒤 다음 카드로** (`studyRepeat`). 해부학 자료는 존이 줄 예정 — 지금 study.json은 예시
- 뉴스(2026-12-25): 큰 그림 없이 3개씩 한 카드에 묶어 제목 위주로(`newsBundle`). 홍보성 게임 소식·과학의 주식 기사·협회 소식은 거르고(`topicBlock`, 살릴 말은 `topicAllow`), 최근 72시간 판과 거의 같은 기사는 안 넣음(`repeatHours`). 힙합 비중을 늘림
- 새 카드(2027-01-01, 뉴닉·Kagi News 등 사례 조사 뒤 존이 승인): 30장은 그대로 두고 카드 종류만 늘림. **역사·낯선 분야·뭐가 먼저** 하루 한 장씩(`dailyCards`, 한 판 2장까지), **이어지는 이슈** 하루 한 장까지(`issueCards`, 뉴스 칸 하나 대신). 연속 기록·댓글·알림은 일부러 안 넣음
- 출처(2027-01-01): 위키백과면 충분하다고 함 — "절대적인 진리만 쫓으려고 만드는 게 아니니까". 그래도 역사 자료는 한국어·영어판 교차 확인 + Claude가 더한 84개(history-extra.json) + 영어판에 없는 한국 사건 15개(history.mjs의 ALLOW). 1~3월 글만 직접 읽고 검토함, 4월 이후는 퀴즈 후보만 봄
- 지난 피드에 "안 본 개수"를 띄우지 않음 — 밀린 숙제처럼 보여서. 다시 열면 보던 자리에서 이어 봄
- 작업 방식: 시작 전에 단계 계획을 보여주고 확인받기

## 명령
- `npm test` — 가짜 RSS로 규칙·플러그인·장애 상황·화면 스크립트 문법까지 검사
- `npm run collect` — 실제 수집. **저장소에서 직접 돌리면 그 배치가 진짜 기록이 됨** → 시험은 `.work/`(git 제외)에 복사해서
- 화면 보기: `py -m http.server 5181 --bind 127.0.0.1 -d site`
- `npm run add-channel -- @핸들` — 채널을 찾아 이름·최근 영상을 보여줌(확인만). 맞으면 `--yes`를 붙여 sources.json에 넣음. 채널은 존이 고른 것만
- `npm run sync-kit` — kurz-style-kit/svg/flat.mjs를 site/lib/flat.mjs로 복사. 일러스트는 키트 원본을 고치고 이걸 돌린다(사본 직접 수정 금지, 테스트가 어긋남을 잡음). 그 뒤 sw.js의 SHELL 숫자 올리기

## 주의
- JSON 파일은 VS Code나 Claude 도구로 편집 (PowerShell `Set-Content`는 BOM을 붙임 — 수집기는 견디지만 다른 도구가 깨질 수 있음)
- 채널은 `channelId`/`playlistId`를 직접 적는다. 검색으로 찾기는 유튜브가 캡차로 막아서 뺐음
- 무료 Pages = **공개 저장소**. 개인 일정·메모는 꽂지 말 것 (docs/CARDS.md 끝)
- 줄바꿈은 LF 고정(.gitattributes) — Windows(존)와 Actions 봇이 같이 커밋하기 때문

## 구조
- config/sources.json — 주제·피드·채널·플러그인·규칙 숫자 / config/study.json — 공부 카드 / config/trivia.json — 상식 카드·우주 사진 설명 (**글은 Claude 초안**, 화면에도 "글 Claude"로 표시)
- collector/sources/ — 소스 어댑터(gnews, youtube, jsonfeed). 새 소스 종류 = 파일 하나 + index.mjs 한 줄
- collector/lib.mjs — 파싱·거르기·고르기·섞기 (순수 함수) / collect.mjs — 네트워크·상태·배치 저장
- collector/history.mjs — 오늘의 역사·뭐가 먼저(날짜 문서 읽기, 교차 확인, 고르기) / issues.mjs — 이어지는 이슈(제목 낱말로 묶기) / wide.mjs — 낯선 분야
- collector/build-library.mjs — 위키백과에서 자료를 한 번 받아 config/history.json, data/wide-source.json 만들기. Actions의 "자료 만들기"로 돌림(평소 수집은 이 파일들만 읽음). 고르는 기준만 바꿀 땐 .work/history-raw.json이 있으면 다시 안 받음
- config/history.json — 366일치 사건(자동 생성, 직접 고치지 말고 history.mjs의 FIX·ALLOW나 config/history-extra.json에 적고 다시 만들기) / config/wide.json — 낯선 분야 카드 85장(**글은 Claude 초안**)
- collector/backlog.mjs — 옛날 영상 창고(YouTube Data API) / collector/photos.mjs — NASA 이미지 라이브러리에서 우주 사진 고르기(키 없음)
- site/index.html — 화면. `RENDERERS`에 없는 카드 종류는 범용 카드로 그림 / sw.js — 오프라인 캐시
- docs/CARDS.md — 카드 계약, 다른 프로그램을 플러그인(JSON Feed)으로 꽂는 방법
- data/state.json — 본 항목·공부 횟수 / site/data/index.json — 배치 목록 + 소스별 health

## 지금 상태 (2027-01-01)
- 배포됨: https://ytg1616.github.io/my-feed/ (공개 저장소 ytg1616/my-feed, Pages Source = GitHub Actions)
- 6시간마다 자동 수집. 미국 서버에서도 소스 17/17 성공 확인. 손으로 돌리기: `gh workflow run update.yml`
- 봇이 site/data·data를 커밋하니 **작업 전에 `git pull`** 부터
- 영상: 새 영상 먼저, 남는 자리는 옛날 영상(collector/backlog.mjs)으로 채워 한 판 10개. 2026-12-25 실제 API로 확인(채널 5개, 5,928개). 키는 저장소 Secret `YOUTUBE_API_KEY` (Google Cloud `Project hermes`에서 발급 — 프로젝트를 지우면 같이 사라짐. 파일이나 채팅에 적지 말 것)
- 옛날 영상 목록은 data/backlog.json, 25일마다 새로 받음(유튜브 약관: 30일). 상태는 index.json의 health `youtube:옛날 영상`. 유튜브 RSS가 가끔 503을 내도 옛날 영상으로 채워짐
- 상식 카드 101장 중 48장을 일주일에 씀 → 새 카드로 하루 소비를 줄임. 떨어지면 trivia.json에 추가
- 쿠르츠 한국어판은 전체가 66개뿐이라 빨리 떨어짐 → 떨어지면 영어판 옛날 영상(`backlog: false` 제거) 검토
- 남은 일: 아이폰·아이패드 Safari → 공유 → 홈 화면에 추가 (존이 직접)

## 나중에 만들 것 (트리거가 오면)
- 다른 기기 동기화 → 계정 대신 저장 목록 내보내기/가져오기 / 남과 공유 → 템플릿 저장소로 fork
- 개인 데이터(일정·메모) 연결 → 호스팅부터 다시 정하기 (비공개 저장소 + Cloudflare Pages 등)
- 같은 사건 다른 제목 중복(글자 비교 한계), 영상이 여전히 적으면 → add-channel로 채널 추가
- 정치 기사(2026-12-10 존 결정): 장기적으로 국내 언론 대신 해외 언론사 1~2곳으로 통일. 지금 상태가 괜찮아서 보류 — 정치 쪽 불만이 생기면 그때 바꾼다
