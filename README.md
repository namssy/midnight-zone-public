# Midnight Zone (심연)

[![CI](https://github.com/namssy/midnight-zone/actions/workflows/ci.yml/badge.svg)](https://github.com/namssy/midnight-zone/actions/workflows/ci.yml)

[![Midnight Zone 심연: 어두운 심해에서 발광 플랑크톤과 성게에 둘러싸인 작은 잠수정](apps/web/public/og.png)](https://midnight.namssy.com)

사방에서 몰려오는 심해 생물을 피해 오래 버티는 웹 게임이다. 작은 잠수정을 8방향으로 움직이고, 한 번 닿으면 끝난다. 점수는 버틴 시간이다.

**▶ 지금 플레이: https://midnight.namssy.com** (설치 없이 PC와 모바일 브라우저에서 바로 된다)

고전 탄막 회피 게임의 장르와 핵심 규칙만 따르는 오리지널 게임이다. 이름과 그래픽은 새로 만들었다.

| 플레이 | 타이틀 |
|---|---|
| ![플레이 화면: 잠수정이 플랑크톤과 성게를 피하다가 맞는 장면](docs/images/play.gif) | ![타이틀 화면](docs/images/title.png) |
| **게임 오버** | **랭킹** |
| ![게임 오버 화면: 버틴 시간과 현재 순위](docs/images/gameover.png) | ![랭킹 화면: 순위, 닉네임, 버틴 시간](docs/images/ranking.png) |

## 무엇을 만들었나

- **브라우저에서 바로 플레이.** PC는 방향키나 WASD, 모바일은 화면 아래 가운데에 고정된 가상 조이스틱
- **조작할 수 없는 공개 랭킹.** 점수 숫자를 받지 않는다. 서버가 발급한 시드와 입력 기록을 받아 같은 게임 로직으로 다시 돌려 보고, 그 결과만 기록한다
- **모든 기록의 리플레이.** 랭킹에 오른 판은 누구나 다시 볼 수 있다. 검증에 쓰는 입력 기록이 곧 리플레이다
- **아이템전.** 아이템 8종이 나오는 별도 모드. 닿으면 바로 발동하고, 랭킹은 클래식과 따로 겨룬다. 규칙과 수치는 [`docs/design-item-mode.md`](docs/design-item-mode.md)
- **일시정지.** 시간과 횟수에 상한이 있고, 넘기면 그 판은 기록을 올릴 수 없다. 멈춘 동안에는 화면을 가려 탄의 배치를 보며 길을 계획하지 못하게 한다
- **도트 그래픽과 칩튠 배경음악.** 음악은 Suno AI로 만들었다. 잔잔한 곡으로 시작해 판이 60초를 넘기면 빠른 곡으로 넘어간다

| 동작 | PC | 모바일 |
|---|---|---|
| 이동 (8방향) | 방향키 또는 WASD | 조이스틱 |
| 모드 고르기 (타이틀), 랭킹 탭 바꾸기 | ← → | 화면의 버튼 |
| 시작, 다시 하기 | Enter 또는 Space (게임오버에서는 R도 가능) | 화면의 버튼 |
| 일시정지, 재개 | Esc 또는 P (재개는 Enter, Space도 가능) | 오른쪽 위 버튼 |
| 배경음악 끄기, 켜기 | M | 타이틀과 일시정지 화면의 버튼 |
| 랭킹, 리플레이에서 나가기 | Esc | 화면의 버튼 |

## 어떻게 동작하나

게임 로직을 그리기와 완전히 분리해 `packages/core`에 두었다. 같은 시드와 입력이면 브라우저에서든 서버에서든 결과가 비트 단위로 같다. 이 성질 하나로 위조 방지와 리플레이가 함께 해결된다.

```mermaid
sequenceDiagram
    participant W as 브라우저 (apps/web)
    participant S as 서버 (apps/server)
    W->>S: 판을 시작할 때 세션 요청
    S-->>W: sessionId, seed, 규칙 버전
    Note over W: core로 시뮬레이션하며 틱마다 입력을 기록
    W->>S: 피격 즉시 제출: sessionId, 입력 기록, 틱 수
    Note over S: 같은 core로 seed와 입력을 다시 시뮬레이션
    Note over S: 마지막 입력 틱에서 정확히 맞았는가<br/>실제로 흐른 시간이 플레이 시간과 맞는가
    S-->>W: 통과하면 기록 저장, 현재 순위
```

pnpm 워크스페이스 모노레포다.

```
packages/core   순수 TypeScript 게임 시뮬레이션. 같은 시드와 입력이면 어디서나 같은 결과
apps/web        Phaser 4 + Vite. core 상태를 그리고 입력을 모은다
apps/server     Fastify + SQLite(Drizzle) + zod. 세션 발급, 리플레이 검증, 랭킹 API
```

- **결정론을 지키는 규칙.** core 안에서는 `Math.random`, `Date`, 삼각함수와 초월함수를 쓰지 않는다 (JavaScript 엔진마다 결과가 다를 수 있다). 사칙연산과 `Math.sqrt`, 정수 난수만 쓰고, 난수 라이브러리는 버전을 고정한다
- **막는 것과 못 막는 것.** 점수 숫자 조작, 무적이나 총알 제거 같은 클라이언트 변조는 재시뮬레이션에서 걸린다. 자동 회피 봇처럼 규칙 안에서 잘하는 부정행위는 완전히 막지 못한다. 이 한계는 설계 단계에서 감수하기로 정했다. 일정한 주기로 쉴 새 없이 방향을 바꾸는 입력은 자동으로 보류해 랭킹에서 빼고 플레이어에게 경고하며, 운영자가 리플레이를 보고 풀거나 지운다 ([설계 8.6절](docs/design.md))
- **배포.** Docker 컨테이너 하나다. 서버가 웹 빌드 결과물도 함께 제공하고, 데이터는 SQLite 파일 하나다

자세한 규칙, 검증 흐름, API는 [설계 문서](docs/design.md)에 있다.

## 어떻게 만들었나

AI 도구와 함께 만들었다. 설계, 구현, 검증은 [Claude Code](https://claude.com/claude-code)로 했고, 도트 그림은 [Codex](https://openai.com/codex/)로 찍었고, 배경음악은 [Suno AI](https://suno.com)로 만들었다. 사람이 방향과 제약을 정하고, 에이전트가 설계안을 내고 구현하고 검증했다. 코드를 받아 적게 하는 대신 **결정을 누가 했는지 남기고, 결과를 눈으로 확인할 수 있게 만드는 데** 신경을 썼다.

### 1. 설계 문서를 먼저 쓰고, 구현 전에 두 번 검토했다

[설계 문서](docs/design.md)의 모든 항목에는 누가 정했는지가 붙어 있다.

| 표기 | 뜻 | 예 |
|---|---|---|
| **[결정]** | 사람이 직접 정한 것 | 리플레이 검증 방식, Phaser 4, 직접 운영하는 서버에 배포, 봇류 부정행위는 감수 |
| **[제안]** | 설계 단계에서 에이전트가 정한 것 (사람이 검토) | Fastify + SQLite, 입력 기록의 압축 형식, 난이도 곡선 |
| **[빌더]** | 구현하면서 판단해도 되는 것 | 세션 만료 시간, 네트워크 오차 허용폭 |

검토 단계에서 코드를 쓰기 전에 걸러 낸 문제들이 있다 (설계 문서 12절).

- 닉네임을 입력하는 시간이 "실제 경과 시간" 상한에 걸려 **정상 기록이 탈락**할 수 있었다 → 맞는 즉시 제출하고 닉네임은 나중에 붙이는 흐름으로 바꿨다
- 일시정지와 재개를 반복하면 재개 카운트다운 동안 멈춘 화면을 계속 볼 수 있었다 → 카운트다운을 허용량에 넣고 횟수 상한을 추가했다
- 탄이 전부 정조준이면 계속 움직이기만 해도 피해졌다 → 조준 오차를 넣었다

### 2. 사람이 일일이 확인하지 않아도 되도록 검증 수단을 함께 만들었다

- **골든 리플레이.** 고정된 시드와 입력의 결과(틱 수, 최종 상태 해시)를 저장해 두고, 규칙이 의도치 않게 바뀌면 테스트가 깨지게 했다
- **브라우저 간 결정론 확인.** 같은 리플레이를 Node, Chromium, Firefox, WebKit에서 돌려 결과가 같은지 비교하는 스크립트 (`pnpm --filter @game/core determinism`)
- **봇으로 난이도 측정.** 가만히 있기, 빙빙 돌기, 회피 봇의 생존 시간 분포를 뽑아 난이도 수치를 잡았다 (`pnpm --filter @game/core balance`, 아이템전은 `--item`)
- **위조 시나리오 테스트.** 조작한 틱 수, 맞지 않고 끝난 기록, 맞은 뒤에 입력이 더 붙은 기록, 재사용한 세션, 너무 빠르거나 느린 제출이 모두 거부되는지 확인한다
- **화면은 실제 브라우저로.** 에이전트가 빌드한 서버를 띄우고 브라우저를 조작해 화면별 스크린샷을 찍어 확인했다. 150ms짜리 전환 연출은 시간을 멈춰 가며 프레임 단위로 찍었다. 이 README의 이미지도 같은 방법으로 만들었다

테스트는 245개다 (core 125, server 84, web 36). PR마다 CI가 린트, 타입 검사, 테스트, 빌드를 돌린다.

### 3. 그림과 소리도 코드로 다룰 수 있게 했다

- **도트는 Codex로 찍었다.** 그림 도구로 그리지 않고 에이전트가 픽셀을 코드로 찍게 했다. 그래서 그림도 코드처럼 diff로 검토하고 다시 만들 수 있다
- **스프라이트**는 Python 스크립트 안의 문자 그림과 팔레트로 만든다 ([`tools/gen_sprites.py`](tools/gen_sprites.py)). 고치려면 글자를 바꾸고 다시 실행한다
- **잠수정의 방향 전환**은 50프레임이 필요한데, 측면과 정면 그림 몇 장을 돌려서 만들고 뭉개지는 대각선 프레임만 스크립트에서 보정한다 ([`tools/gen_sub_poses.py`](tools/gen_sub_poses.py))
- **링크 미리보기 이미지와 아이콘**도 게임 스프라이트와 글꼴로 조합해 만든다 ([`tools/gen_og.py`](tools/gen_og.py))
- **배경음악은 Suno AI로 만들었다.** 레트로 칩튠 풍 연주곡 2곡이다. 받은 파일의 코덱(Opus)이 iOS Safari에서 재생되지 않을 수 있어 AAC로 다시 인코딩했다 ([`assets/music/README.md`](assets/music/README.md))
- **글꼴**은 한글 도트 글꼴 Galmuri11이다

### 4. 올린 뒤의 일까지 했다

플레이가 되는 것에서 멈추지 않고, 공개된 서비스로서 빠진 것을 점검해 채웠다.

| 항목 | 한 일 |
|---|---|
| 전송 크기 | JS 번들이 압축 없이 1.42MB로 내려가고 있었다. brotli로 349KB (-76%) |
| 캐시 | 이름에 해시가 든 파일에 1년 캐시. 음악(약 4MB)을 방문할 때마다 다시 확인하지 않는다 |
| 보안 | CSP 등 보안 헤더, 레이트리밋, 프록시 뒤에서도 실제 접속 IP 기준으로 제한 |
| 공유 | 오픈 그래프 메타 태그와 미리보기 이미지, 웹 앱 매니페스트, 파비콘 |
| 접근성 | 버튼과 입력란의 이름, 상태와 오류 알림, 키보드 포커스 표시, 움직임 줄이기 설정 존중 |
| 배포 | `main`에 머지하면 CI 통과 후 self-hosted 러너가 빌드해 배포하고 healthy가 될 때까지 기다린다 |
| 집계 | 외부 분석 도구 대신 서버에서 방문과 플레이를 센다. 쿠키가 없고 IP를 저장하지 않는다 |

공개 저장소에 self-hosted 러너를 붙이는 일은 위험하다. 배포 워크플로가 항상 `main`에 있는 파일로만 돌게 하고, 포크에서 온 PR의 워크플로는 승인해야 돌도록 막았다 (아래 "자동 배포").

## 실행

Node 22 이상과 pnpm이 필요하다.

```sh
pnpm install
pnpm dev        # 서버와 웹을 함께 띄운다
pnpm test       # 전체 테스트
pnpm typecheck
pnpm lint       # Biome으로 린트와 포맷 검사. 고치려면 pnpm format
pnpm build
```

`pnpm dev`는 API 서버(3000번 포트)와 Vite 개발 서버를 함께 띄운다. 브라우저에서는 Vite가 알려 주는 주소를 연다. 개발용 DB는 `apps/server/data/game.db`에 생긴다.

<details>
<summary>서버 환경 변수</summary>

| 이름 | 기본값 | 내용 |
|---|---|---|
| `PORT`, `HOST` | `3000`, `0.0.0.0` | 듣는 주소 |
| `DB_PATH` | `./data/game.db` | SQLite 파일. 없으면 만들고 마이그레이션을 적용한다 |
| `WEB_DIST` | `apps/web/dist` | 함께 제공할 웹 빌드 폴더 |
| `PUBLIC_URL` | 요청의 Host | 사이트의 공개 주소 (`https://example.com`). 링크 미리보기 메타 태그(`og:url`, `og:image`)의 절대 주소에 쓴다. 비우면 요청의 프로토콜과 Host로 만든다 |
| `STATS_TIMEZONE` | `Asia/Seoul` | 방문 집계에서 하루의 경계를 정하는 시간대 |
| `TRUST_PROXY` | 꺼짐 | 앞에 있는 리버스 프록시의 단계 수 (`1` 등). 그 단계까지만 `X-Forwarded-For`를 믿는다. 프록시 없이 직접 노출할 때는 켜지 않는다 |

</details>

<details>
<summary>결정론 확인과 난이도 측정</summary>

```sh
# 처음 한 번: 브라우저 세 개를 내려받는다
pnpm --filter @game/core exec playwright install chromium firefox webkit

pnpm --filter @game/core determinism   # Node, Chromium, Firefox, WebKit의 리플레이 결과가 같은지 확인
pnpm --filter @game/core balance       # 전략별(가만히, 빙빙 돌기, 회피 봇) 생존 시간 분포
```

게임 규칙이나 수치(`packages/core/src/config.ts`)를 바꾸면 이전 리플레이가 재현되지 않는다. `RULESET_VERSION`을 올리고 `UPDATE_GOLDEN=1 pnpm --filter @game/core test`로 골든 리플레이를 다시 만든다. 랭킹은 규칙 버전별로 나뉜다.

</details>

## 배포

리버스 프록시(HTTPS 종료)가 이미 있는 Docker 호스트를 기준으로 한다. 컨테이너는 호스트 포트를 열지 않고, 프록시의 Docker 네트워크에 붙어 `http://midnight-zone:3000`으로 연결된다.

better-sqlite3가 네이티브 모듈이라 **실행할 기기와 같은 CPU 아키텍처에서 이미지를 빌드**한다. 가장 간단한 방법은 배포할 기기에서 직접 빌드하는 것이다.

```sh
# 배포할 기기에서, 저장소 폴더 안
echo "PROXY_NETWORK=<리버스 프록시 컨테이너가 속한 Docker 네트워크 이름>" > .env
mkdir -p data
docker compose up -d --build
```

- 기록은 `./data/game.db`에 남는다 (`.env`의 `DATA_DIR`로 바꿀 수 있다). 컨테이너 안의 사용자는 uid 1000이므로 이 폴더를 uid 1000이 쓸 수 있어야 한다.
- 리버스 프록시에서 도메인을 `midnight-zone:3000`(HTTP)으로 넘기고 HTTPS를 강제한다. 프록시가 한 단계라는 전제로 `TRUST_PROXY=1`이 설정되어 있다. 프록시가 더 있으면 `compose.yml`의 값을 단계 수에 맞춘다.
- 새 버전은 소스를 갱신한 뒤 같은 명령(`docker compose up -d --build`)으로 올린다. `restart: unless-stopped`라 재부팅 뒤에도 다시 뜬다.

### 자동 배포

`main`에 머지되어 CI가 통과하면 [`deploy.yml`](.github/workflows/deploy.yml)이 배포 기기의 self-hosted 러너(라벨 `nas`)에서 그 커밋을 빌드해 띄우고, 컨테이너가 healthy가 될 때까지 기다린다. 빌드가 실패하면 돌고 있던 컨테이너는 그대로 둔다. Actions 탭에서 "Run workflow"로 수동 재배포도 할 수 있다.

- 배포 기기에만 있는 값(`PROXY_NETWORK`, `DATA_DIR`의 절대 경로)은 그 기기의 env 파일에 두고, 파일 경로를 저장소 시크릿 `NAS_ENV_FILE`로 넘긴다.
- 공개 저장소라 self-hosted 러너에 아무 코드나 올라가면 안 된다. 배포 워크플로는 `workflow_run`으로만 돌아 항상 `main`의 파일이 실행되고, 포크에서 온 PR의 워크플로는 승인해야 돌도록 저장소 설정(Actions → Fork pull request workflows)을 해 두었다. **포크 PR의 실행을 승인하기 전에 `.github/workflows` 변경이 없는지 확인한다.**

### 수동 배포

개발 기기에서 스크립트로 직접 올릴 수도 있다. 커밋된 소스(HEAD)를 서버 폴더에 맞추고 서버에서 빌드해 띄운 다음, 컨테이너가 healthy가 될 때까지 기다린다. 서버의 `.env`와 `data/`는 건드리지 않고, 올라간 커밋은 서버 폴더의 `.deployed`에 남는다.

```sh
tools/deploy.sh <ssh 호스트> <서버의 프로젝트 폴더> --dry-run   # 서버에서 바뀔 파일만 확인
tools/deploy.sh <ssh 호스트> <서버의 프로젝트 폴더>
```

### 기록 관리

욕설, 비하·혐오 표현, 선정적인 말이 들어간 닉네임은 등록할 때 거절한다. 그래도 통과한 부적절한 닉네임이나 부정 기록은 컨테이너 안의 관리 CLI로 숨긴다. 숨긴 기록은 랭킹과 리플레이에서 빠진다.

```sh
docker exec midnight-zone node dist/cli.js list                  # 기록 목록 (--limit N, --nickname 이름, --mode item, --hidden)
docker exec midnight-zone node dist/cli.js hide 12 15            # 기록 숨김
docker exec midnight-zone node dist/cli.js unhide 12             # 숨김 해제
docker exec midnight-zone node dist/cli.js hide-nickname 이름    # 닉네임 단위 일괄 숨김 (unhide-nickname으로 해제)
docker exec midnight-zone node dist/cli.js banned-nicknames      # 금칙어에 걸리는 기존 닉네임 찾기 (숨기지는 않는다)
```

### 방문과 플레이 집계

외부 분석 도구 없이 서버가 직접 센다. 브라우저에 쿠키나 스크립트를 심지 않는다.

```sh
docker exec midnight-zone node dist/cli.js stats             # 최근 14일
docker exec midnight-zone node dist/cli.js stats --days 30
```

날짜별로 방문 수, 방문자 수, 플레이한 사람, 시작한 판과 끝낸 판(완주율), 그중 아이템전의 판 수, 한 사람이 한 판 수, 모바일 비율을 보여 주고, 기간 전체의 유입 경로(인스타그램, 카카오톡 같은 앱 안 브라우저 포함)와 접속 주소별 방문 수를 낸다.

- IP와 User-Agent는 저장하지 않는다. 방문자는 그 둘을 그날의 무작위 값과 함께 해시한 값으로만 구분하고, 무작위 값은 날이 지나면 지운다. 그래서 해시에서 IP를 되찾을 수 없고 다른 날의 같은 사람과 이을 수도 없다
- 검색 엔진과 링크 미리보기 크롤러는 봇으로 따로 센다
- 조회는 이 CLI로만 한다. 집계를 내주는 공개 API는 없다

## 저장소 구성

```
packages/core/         게임 시뮬레이션, 골든 리플레이, 결정론 확인과 난이도 측정 스크립트
apps/web/              클라이언트
apps/server/           API 서버와 관리 CLI
docs/design.md         설계 문서
docs/design-item-mode.md  아이템전 모드 설계 문서
docs/images/           이 README의 이미지
Dockerfile, compose.yml  배포용 이미지와 실행 설정
.github/workflows/     CI와 자동 배포
assets/sprites/        도트 스프라이트 (PNG)
assets/fonts/          한글 도트 글꼴 Galmuri11
assets/music/          배경음악 (Suno AI 생성)
tools/deploy.sh        수동 배포 스크립트
tools/gen_sprites.py   스프라이트 생성 스크립트
tools/gen_sub_poses.py 잠수정 자세 시트(sub_poses.png) 생성 스크립트
tools/gen_og.py        링크 미리보기 이미지(og.png), 홈 화면 아이콘, favicon.ico 생성 스크립트
```

화면 디자인 시안 9장은 [디자인 캔버스](https://claude.ai/artifact/Lhs3LLrTRLSGMkskCfEQ7p)에 있다 (공개 링크).

<details>
<summary>스프라이트 목록</summary>

애니메이션은 프레임을 가로로 이어 붙인 스트립이다.

| 파일 | 내용 | 크기 |
|---|---|---|
| `sub_poses.png` | 잠수정 (플레이어). 몸을 돌린 정도 5단계 × 기울기 5단계. 가운데 흰 점이 피격 판정. 게임이 불러오는 시트이고 `tools/gen_sub_poses.py`가 아래 두 장으로 만든다 | 25×25, 5열×10행 |
| `sub_directions.png` | 원본: 이동 방향 8종. 측면 그림을 가져다 쓴다 | 25×25, 8열×2행 |
| `sub_turn.png` | 원본: 좌우 전환 (측면, ¾, 정면, ¾, 측면) | 25×25, 5열×2행 |
| `sub.png` | 잠수정 초기 그림. 지금은 쓰지 않는다 | 16×16, 2프레임 |
| `plankton.png` | 발광 플랑크톤 (조준탄) | 8×8, 2프레임 |
| `urchin.png` | 가시 성게 (빠른탄) | 12×12, 2프레임 |
| `burst.png` | 피격 연출. 맞은 자리에서 한 번 재생한다 | 32×32, 6프레임 |
| `bubble.png` | 공기 방울 장식. 타이틀과 랭킹 배경, 피격 뒤에 떠오른다 (플레이 중에는 탄과 헷갈리지 않게 그리지 않는다) | 8×8, 3종 |
| `items.png` | 아이템전 획득물. 왼쪽부터 버블 실드, 소형화, 소나 펄스, 해일, 한류, 먹물, 미끼, 부스터 | 16×16, 8열×2행 (행마다 한 프레임) |
| `hud_effects.png` | HUD 상태 표시등. 왼쪽부터 실드, 소형화, 한류, 먹물, 미끼, 부스터 | 12×12, 6열×1행 |
| `item_pickup.png` | 아이템 획득 위치에서 캡슐 테가 열리고 금빛 입자가 떠오른다. 왼쪽부터 한 번 재생 | 32×32, 6프레임 |
| `shield_aura.png` | 잠수정의 공기 방울 보호막. 위에서부터 실드 1개, 2개, 3개 | 32×32, 2열×3행 (열마다 한 프레임) |
| `decoy.png` | 설치한 미끼를 가리키는 조준 표식 | 16×16, 2프레임 |
| `bg.png` | 심해 배경 | 640×480 |
| `joy_base.png`, `joy_knob.png` | 모바일 조이스틱 | 64×64, 28×28 |
| `icon_pause.png`, `icon_play.png` | HUD 버튼, 계속하기와 리플레이 표시 아이콘 | 12×12 |
| `app_icon.png` | 앱 아이콘 | 32×32 |

`tools/gen_sprites.py` 안의 문자 그림이나 팔레트를 고치고 실행하면 `assets/sprites/`에 덮어쓴다.

```sh
pip install pillow
python3 tools/gen_sprites.py
```

</details>

<details>
<summary>색과 글꼴</summary>

| 용도 | 값 |
|---|---|
| 바탕 (심연) | `#050b14` |
| 패널 | `#0a1e2f` |
| 선 | `#2f5a74` |
| 보조 글자 | `#7fa3b8` |
| 글자 | `#dff6ff` |
| 불빛, 강조 | `#ffe27a` |
| 플랑크톤 | `#b6ff5c` |
| 성게 | `#ff5a4d` |

글꼴은 Galmuri11(SIL Open Font License 1.1, [`assets/fonts/Galmuri-LICENSE.txt`](assets/fonts/Galmuri-LICENSE.txt))이고 크기는 12의 배수만 쓴다. 게임 영역 너비가 840px 미만이면 12px, 그 이상이면 24px을 기준 크기로 삼는다 (`apps/web/src/style.css`).

</details>

## 남은 일

- 배경음악을 실제 휴대폰(특히 iOS)에서 들어 보고, 반복 이음매와 곡 배정이 어울리는지 확인 ([`assets/music/README.md`](assets/music/README.md))
- 실제 휴대폰에서 조이스틱 조작감과 작은 탄의 가독성 확인 (지금까지는 모바일 에뮬레이션으로만 확인했다)
- 사람이 플레이해 보고 난이도 수치 조정 (지금 수치는 봇 측정으로만 확인했다)

## 라이선스

코드와 도트 이미지는 [MIT](LICENSE)다.

글꼴 Galmuri11은 별도 라이선스(SIL Open Font License 1.1)를 따른다. 전문은 [`assets/fonts/Galmuri-LICENSE.txt`](assets/fonts/Galmuri-LICENSE.txt)에 있다.

배경음악(`assets/music/`)은 Suno AI(Pro 요금제)로 만든 곡이라 MIT의 대상이 아니고 Suno 이용 약관을 따른다. 자세한 내용은 [`assets/music/README.md`](assets/music/README.md)에 있다.
