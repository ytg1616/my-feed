# 카드 계약 (v1)

my feed의 배치(`site/data/batches/*.json`)에 들어가는 카드의 모양, 그리고 다른 프로그램이 my feed에 카드를 보내는 방법.

## 배치 파일

```json
{ "v": 1, "id": "202612081517-a1b2c3", "createdAt": "2026-12-08T15:17:00.000Z", "items": [카드, ...] }
```

## 카드 공통 필드

| 필드 | 뜻 |
|---|---|
| `id` | 전역에서 유일. 뉴스 `n-`, 영상 `v-`, 공부 `s-`, 상식·사진 `t-`, 플러그인 `p-<소스id>-` 로 시작 |
| `type` | **어떻게 그리나.** `news` · `video` · `study` · `trivia` · `photo` · `history` · `first` · `wide` · `issue` 는 전용 카드(이어진 `news`는 한 카드로 묶임), 그 밖(`note`, `deadline` 등)은 범용 카드 |
| `lane` | **어느 칸에 들어가나.** `news` · `video` · `study` 중 하나. `study` 칸에는 설정(`cardSlot`)에 따라 공부 카드나 상식·사진이 들어감 |
| `title` | 제목 |
| `url` | 눌렀을 때 열 주소. `http(s)://` 만 허용 (다른 건 빈 문자열이 됨) |
| `publishedAt` | ISO 날짜 |
| `source` | 출처 이름 (언론사, 채널, 플러그인 이름) |
| `summary`, `image`, `tags` | 선택. 범용 카드가 그린다 |

종류별 추가 필드
- news: `topic`, `topicLabel`, `political`
- video: `videoId`, `channel`, `channelLang`, `group`, `thumb`, `isShort` (`true`/`false`/`null`=모름)
- trivia: `cardId`, `cat`, `title`(질문), `answer`, `summary`(설명)
- photo: `cardId`, `image`, `thumb`(예비), `summary`, `credit`
- history: `cardId`, `title`, `day`, `events`[{ `year`, `text`, `url` }] — 그날 있었던 일 3개 (시간순)
- first: `cardId`, `options`[2], `years`[2], `links`[2], `answer`(0 또는 1, 먼저 일어난 쪽)
- wide: `cardId`, `field`, `title`, `summary`, `image`(없으면 그림), `mat`(도표면 밝은 바탕), `credit`, `creditUrl`
- issue: `title`, `days`, `total`, `rows`[{ `date`, `title`, `source`, `url` }] — 며칠째 나오는 사건 (시간순, lane은 news)
- study: `cardId`(반복 횟수를 세는 기준), `deck`, `term`, `sub`, `hint`, `back[]`

필드 이름을 바꾸면 아이폰에 저장해 둔 옛 카드가 깨질 수 있다. 바꿀 일이 생기면 배치의 `v`를 올리고 화면에서 둘 다 읽게 한다.

## 다른 프로그램에서 카드 보내기 (플러그인)

형식은 새로 만들지 않고 [JSON Feed 1.1](https://www.jsonfeed.org/version/1.1/)을 쓴다. 다른 RSS 리더에서도 그대로 읽히는 표준이다.

1. 다른 프로그램이 `feed.json`을 만든다.
2. `config/sources.json`의 `plugins`에 한 줄 추가한다.

```json
"plugins": [
  { "id": "anat", "type": "jsonfeed", "path": "inbox/anatomy.json", "lane": "study", "name": "해부학 암기장" },
  { "id": "contest", "type": "jsonfeed", "url": "https://ytg1616.github.io/어떤-저장소/feed.json", "lane": "news", "max": 2 }
]
```

| 키 | 뜻 |
|---|---|
| `id` | 짧은 영문 이름. 카드 id 앞머리와 상태 기록에 쓰임 |
| `path` | 이 저장소 안의 파일 (예: `inbox/…json`). 노트북의 다른 폴더는 GitHub Actions에서 못 읽으니 안 됨 |
| `url` | 공개 주소의 feed.json |
| `lane` | 들어갈 칸. 기본 `news` |
| `max` | 한 배치에 이 소스에서 넣을 최대 개수. 기본 3 |
| `disabled` | `true`면 잠깐 끄기 |

### feed.json 예시

```json
{
  "version": "https://jsonfeed.org/version/1.1",
  "title": "해부학 암기장",
  "items": [
    { "id": "trapezius", "title": "승모근", "content_text": "등 위쪽",
      "_myfeed": { "type": "study", "fields": { "deck": "해부학", "term": "승모근", "sub": "m. trapezius",
                   "hint": "어깨를 으쓱", "back": ["신경: 더부신경"] } } },
    { "id": "contest-1", "title": "아이디어 공모전 마감 D-3", "url": "https://…", "date_published": "2026-12-08T00:00:00Z",
      "_myfeed": { "type": "deadline" } }
  ]
}
```

- `_myfeed`는 JSON Feed의 확장 규칙(밑줄로 시작하는 키)이다. 다른 리더는 무시한다.
- `type: "study"` + `lane: "study"` 카드는 공부 카드 순환에 합류해 반복해서 나온다. 그 밖의 카드는 한 번만 나온다.
- 깨진 feed.json은 그 소스만 빠지고 나머지는 계속 돈다. 결과는 `site/data/index.json`의 `health`에 남는다.

### 주의: 공개 저장소

무료 GitHub Pages를 쓰면 저장소와 배치 파일이 **누구나 볼 수 있다.** 공개돼도 괜찮은 것만 꽂는다 (공개 뉴스, 공부 카드, 공개 공고). 일정·개인 메모처럼 사적인 내용이 필요해지는 순간이 호스팅을 다시 정할 때다.

## 새 종류의 소스(어댑터) 만들기

`collector/sources/`에 파일 하나(`collect(src, ctx) → 카드[]`)를 만들고 `collector/sources/index.mjs`에 한 줄 추가한다. 화면에 전용 모양이 필요하면 `site/index.html`의 `RENDERERS`에 그리는 함수를 추가한다. 없으면 범용 카드로 나온다.
