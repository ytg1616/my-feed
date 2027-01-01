# my feed

나만 보는 피드. 뉴스, 유튜브 영상, 상식 카드(또는 공부 카드)를 섞어서 한 번에 30개까지만 보여주고, 다 보면 "오늘은 여기까지"에서 끝나.

## 구조

```
site/                   아이폰에서 여는 웹앱 (GitHub Pages로 배포)
  index.html            화면 전체
  data/index.json       배치 목록, 소스별 상태(health) (수집기가 씀)
  data/batches/*.json   배치 하나 = 카드 최대 30개 (계속 쌓임)
collector/              수집기
  collect.mjs           소스를 모아 새 배치를 만듦
  sources/              소스 어댑터: gnews(구글 뉴스), youtube, jsonfeed(플러그인)
  lib.mjs               거르기·고르기·섞기 규칙
  test.mjs              가짜 RSS로 규칙 테스트 (npm test)
config/
  sources.json          주제, 채널, 플러그인, 규칙 숫자
  study.json            공부 카드
  trivia.json           상식 카드와 우주 사진 설명 (Claude 초안)
  history.json          오늘의 역사 (한국어·영어 위키백과 교차 확인)
  wide.json             낯선 분야 카드 (Claude 초안)
docs/CARDS.md           카드 모양과 플러그인 연결 방법
data/state.json         이미 보여준 항목, 공부 카드 노출 횟수
.github/workflows/      6시간마다 수집 → 커밋 → 배포
```

## 규칙 (config/sources.json)

| 항목 | 값 | 뜻 |
|---|---|---|
| batchSize | 30 | 한 배치 최대 카드 수 |
| cardSlot | "trivia" | 카드 칸에 넣을 것: `trivia` 상식·우주 사진 / `study` 공부 카드 / `off` 없음 |
| triviaEvery | 7 | 상식일 때 7장마다 1장 |
| dailyCards | history, wide, first | 하루 한 장씩: 오늘의 역사 / 낯선 분야 / 뭐가 먼저였을까. 빼고 싶은 건 지우면 돼 |
| dailyPerBatch | 2 | 한 판에 하루 한 장짜리를 몇 장까지 |
| issueCards | true | 이어지는 이슈 카드 (`false`면 안 나옴) |
| newsBundle | 3 | 뉴스를 몇 개씩 한 카드에 묶을지 |
| repeatHours | 72 | 이 시간 안에 나온 것과 거의 같은 기사는 안 넣음 |
| studyEvery | 6 | 공부 카드일 때 6장마다 1장은 공부 칸 |
| studyRepeat | 3 | 같은 공부 카드를 최대 몇 번 연달아 보여줄지 (2~3번 뒤 다음 카드) |
| videoTarget | 10 | 배치당 영상 목표 수 (모자라면 옛날 영상, 그래도 모자라면 뉴스로 채움) |
| videoMaxShare | 0.334 | 영상은 배치의 1/3까지만 (뉴스가 모자라도 넘지 않음) |
| perChannelCap | 4 | 한 채널 영상은 배치당 4개까지 |
| perOutletCap | 2 | 같은 언론사(계열사 포함)는 배치당 2개까지 |
| politicsCap | 3 | 정치 기사는 배치당 3개까지 |
| newsMaxAgeHours | 48 | 48시간 지난 뉴스는 안 넣음 |
| minNewItems | 8 | 새 항목이 8개 미만이면 배치를 만들지 않음 |

뉴스는 구글 뉴스가 매긴 순서대로 고른다. 사설·칼럼(`opinionMarkers`, 기명 칼럼 머리표), 잡음(`noiseMarkers`: [인사]·[포토] 등, `blockSourceHosts`: 기계번역·보도자료 사이트)은 걸러.

## 채널 추가

`config/sources.json`의 `channels`에 한 줄. `channelId`(UC로 시작)나 `playlistId`(PL로 시작)를 직접 적는 게 가장 확실해.

```json
{ "name": "채널 이름", "channelId": "UC...", "lang": "ko" }
```

## 옛날 영상

저장소 Settings → Secrets and variables → Actions에 `YOUTUBE_API_KEY`를 넣으면 켜져. 채널의 전체 영상 목록을 받아 두고, 새 영상이 모자란 자리를 채워. 채널에 `"backlog": false`를 적으면 그 채널의 옛날 영상은 안 써.

## 상식 카드

`config/trivia.json`의 `cards`에 추가. 덜 나온 카드부터, 한 판에 서로 다른 분야로 나와.

```json
{ "id": "고유이름", "cat": "우주", "q": "앞면 질문", "a": "짧은 답", "text": "설명 두세 문장", "wiki": "한국어 위키백과 검색어" }
```

분야(`cat`)는 우주·지구·몸·마음·동물·물리·음식·수학·역사·기술·문화. `photos`는 NASA 사진 주제야.

## 하루 한 장 카드와 이어지는 이슈

- **역사**: 그날 볼 만한 사건이 2개 이상인 날에만 나와(1년에 217일). `config/history.json`은 자동으로 만든 자료라 직접 고치지 마. 한국어 위키백과 날짜 문서 가운데 영어판에도 같은 날·같은 해·같은 대상으로 올라온 사건만 남기고, 거기에 `config/history-extra.json`(Claude가 쓴 것)을 더했어.
- **뭐가 먼저였을까**: 같은 자료에서 1년 치 사건 둘을 골라. 한 번 나온 사건은 다 돌 때까지 다시 안 나와.
- **낯선 분야**: `config/wide.json`. 관심 주제 밖 22개 분야에서 하루 한 장. 카드를 더했으면 Actions → "자료 만들기" → `wide`를 한 번 돌려서 사진과 근거 글을 받아.
- **이어지는 이슈**: 지난 2주 기사 제목에서 같은 낱말 둘이 나흘 넘게 함께 나오는 사건을 찾아 시간순으로 묶어. 하루에 한 장까지, 같은 이슈는 3일 뒤 새 기사가 있을 때만 다시 나와. 정치 기사는 빼고, 한 언론사는 2줄까지.

## 공부 카드

`config/study.json`의 `cards`에 추가. 덜 나온 카드부터 돌아가며, 한 카드를 2~3번 연달아 보여준 뒤 다음으로 넘어가.

```json
{ "id": "고유이름", "deck": "해부학", "term": "앞면 큰 글씨", "sub": "라틴어/영어", "hint": "힌트 한 줄", "back": ["뒷면 줄1", "뒷면 줄2"] }
```

## 다른 프로그램 연결 (플러그인)

다른 프로그램이 [JSON Feed](https://www.jsonfeed.org/) 파일을 내보내면 `plugins`에 한 줄로 꽂혀. 자세한 건 [docs/CARDS.md](docs/CARDS.md).

## 아이폰·아이패드에 설치

주소: https://ytg1616.github.io/my-feed/

Safari로 페이지 열기 → 공유 버튼 → 홈 화면에 추가.

## 손으로 돌리기

```
npm ci
npm test        # 규칙 테스트
npm run collect # 실제로 수집 (인터넷 필요, 결과가 진짜 기록이 됨)
npm run add-channel -- @핸들        # 영상 채널 확인 (맞으면 끝에 --yes 붙여서 추가)
npm run sync-kit                    # kurz-style-kit의 그리기 코드를 site/lib/로 복사
```
