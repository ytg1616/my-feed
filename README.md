# my feed

나만 보는 피드. 뉴스, 유튜브 영상, 공부 카드를 섞어서 한 번에 30개까지만 보여주고, 다 보면 "오늘은 여기까지"에서 끝나.

## 구조

```
site/                 아이폰에서 여는 웹앱 (GitHub Pages로 배포)
  index.html          화면 전체
  data/index.json     배치 목록 (수집기가 씀)
  data/batches/*.json 배치 하나 = 카드 최대 30개 (계속 쌓임)
collector/            수집기
  collect.mjs         뉴스·유튜브 RSS를 모아 새 배치를 만듦
  lib.mjs             거르기·고르기·섞기 규칙
  test.mjs            가짜 RSS로 규칙 테스트 (npm test)
config/
  sources.json        주제, 채널, 규칙 숫자
  study.json          공부 카드
data/state.json       이미 보여준 항목, 공부 카드 노출 횟수
.github/workflows/    6시간마다 수집 → 커밋 → 배포
```

## 규칙 (config/sources.json)

| 항목 | 값 | 뜻 |
|---|---|---|
| batchSize | 30 | 한 배치 최대 카드 수 |
| studyEvery | 6 | 6장마다 1장은 공부 카드 |
| videoTarget | 10 | 배치당 영상 목표 수 (모자라면 뉴스로 채움) |
| perOutletCap | 2 | 한 배치에 같은 언론사는 2개까지 |
| politicsCap | 3 | 정치 기사는 배치당 3개까지 |
| newsMaxAgeHours | 48 | 48시간 지난 뉴스는 안 넣음 |
| minNewItems | 8 | 새 항목이 8개 미만이면 배치를 만들지 않음 |

사설·칼럼·기고는 제목 머리표(`[사설]` 등)와 주소로 걸러.

## 채널 추가

`config/sources.json`의 `channels`에 한 줄 추가. `channelId`(UC로 시작)를 알면 그걸 쓰고, 모르면 `handle`(@ 뒤 이름)이나 `search`(검색어)를 넣으면 첫 실행 때 찾아서 `data/state.json`에 기억해.

```json
{ "name": "채널 이름", "handle": "채널핸들", "lang": "ko" }
```

## 공부 카드

`config/study.json`의 `cards`에 추가. 덜 나온 카드부터 돌아가며 나와.

```json
{ "id": "고유이름", "deck": "해부학", "term": "앞면 큰 글씨", "sub": "라틴어/영어", "hint": "힌트 한 줄", "back": ["뒷면 줄1", "뒷면 줄2"] }
```

## 아이폰에 설치

Safari로 페이지 열기 → 공유 버튼 → 홈 화면에 추가.

## 손으로 돌리기

```
npm ci
npm test        # 규칙 테스트
npm run collect # 실제로 수집 (인터넷 필요)
```
