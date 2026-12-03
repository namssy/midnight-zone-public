# Midnight Zone (심연)

사방에서 몰려오는 심해 생물을 피해 오래 버티는 웹 게임. 작은 잠수정을 8방향으로 움직이고, 한 번 닿으면 끝난다. 점수는 버틴 시간이다.

고전 탄막 회피 게임의 장르와 핵심 규칙만 따르는 오리지널 게임이다. 이름과 그래픽은 새로 만들었다.

> **현재 상태: 플레이 가능.** 플레이, 기록 제출과 서버 검증, 랭킹, 리플레이, 일시정지, 모바일 조이스틱, 배경음악이 동작하고 Docker로 배포할 수 있다. 실제 휴대폰에서의 확인이 남아 있다 (아래 "남은 일").

## 특징

- 브라우저에서 바로 플레이. PC는 방향키나 WASD, 모바일은 화면 아래 가운데에 고정된 가상 조이스틱
- 공개 온라인 랭킹. 서버가 리플레이를 다시 돌려 검증하므로 점수 숫자를 조작해 올릴 수 없다
- 랭킹에 오른 기록은 누구나 다시 볼 수 있다
- 일시정지 지원 (시간과 횟수에 상한이 있고, 넘기면 그 판은 기록을 올릴 수 없다)
- 레트로 칩튠 풍 배경음악. 잔잔한 곡으로 시작해 판이 60초를 넘기면 빠른 곡으로 넘어간다. 음악만 따로 끌 수 있다

## 조작

| 동작 | PC | 모바일 |
|---|---|---|
| 이동 (8방향) | 방향키 또는 WASD | 조이스틱 |
| 시작, 다시 하기 | Enter 또는 Space (게임오버에서는 R도 가능) | 화면의 버튼 |
| 일시정지, 재개 | Esc 또는 P (재개는 Enter, Space도 가능) | 오른쪽 위 버튼 |
| 배경음악 끄기, 켜기 | M | 타이틀과 일시정지 화면의 버튼 |
| 랭킹, 리플레이에서 나가기 | Esc | 화면의 버튼 |

## 문서와 디자인

| 자료 | 위치 |
|---|---|
| 설계 문서 (규칙, 구조, 검증 흐름, API) | [`docs/design.md`](docs/design.md) |
| 화면 디자인 9장 (타이틀, 플레이, 일시정지, 게임오버, 랭킹, 리플레이, 스프라이트, 모바일, 잠수정 회전과 소리) | [디자인 캔버스](https://claude.ai/artifact/Lhs3LLrTRLSGMkskCfEQ7p) (공개 링크, 누구나 열 수 있다) |

## 기술 구성

pnpm 워크스페이스 모노레포다.

```
packages/core   순수 TypeScript 게임 시뮬레이션. 같은 시드와 입력이면 어디서나 같은 결과
apps/web        Phaser 4 + Vite. core 상태를 그리고 입력을 모은다
apps/server     Fastify + SQLite(Drizzle). 세션 발급, 리플레이 검증, 랭킹 API
```

배포는 Docker 컨테이너 하나로 한다. 서버가 웹 빌드 결과물도 함께 제공한다.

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

### 서버 환경 변수

| 이름 | 기본값 | 내용 |
|---|---|---|
| `PORT`, `HOST` | `3000`, `0.0.0.0` | 듣는 주소 |
| `DB_PATH` | `./data/game.db` | SQLite 파일. 없으면 만들고 마이그레이션을 적용한다 |
| `WEB_DIST` | `apps/web/dist` | 함께 제공할 웹 빌드 폴더 |
| `PUBLIC_URL` | 요청의 Host | 사이트의 공개 주소 (`https://example.com`). 링크 미리보기 메타 태그(`og:url`, `og:image`)의 절대 주소에 쓴다. 비우면 요청의 프로토콜과 Host로 만든다 |
| `TRUST_PROXY` | 꺼짐 | 앞에 있는 리버스 프록시의 단계 수 (`1` 등). 그 단계까지만 `X-Forwarded-For`를 믿는다. 프록시 없이 직접 노출할 때는 켜지 않는다 |

### 결정론 확인과 난이도 측정

```sh
# 처음 한 번: 브라우저 세 개를 내려받는다
pnpm --filter @game/core exec playwright install chromium firefox webkit

pnpm --filter @game/core determinism   # Node, Chromium, Firefox, WebKit의 리플레이 결과가 같은지 확인
pnpm --filter @game/core balance       # 전략별(가만히, 빙빙 돌기, 회피 봇) 생존 시간 분포
```

게임 규칙이나 수치(`packages/core/src/config.ts`)를 바꾸면 이전 리플레이가 재현되지 않는다. `RULESET_VERSION`을 올리고 `UPDATE_GOLDEN=1 pnpm --filter @game/core test`로 골든 리플레이를 다시 만든다. 랭킹은 규칙 버전별로 나뉜다.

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

부적절한 닉네임이나 부정 기록은 컨테이너 안의 관리 CLI로 숨긴다. 숨긴 기록은 랭킹과 리플레이에서 빠진다.

```sh
docker exec midnight-zone node dist/cli.js list                  # 기록 목록 (--limit N, --nickname 이름, --hidden)
docker exec midnight-zone node dist/cli.js hide 12 15            # 기록 숨김
docker exec midnight-zone node dist/cli.js unhide 12             # 숨김 해제
docker exec midnight-zone node dist/cli.js hide-nickname 이름    # 닉네임 단위 일괄 숨김 (unhide-nickname으로 해제)
```

## 그 밖의 폴더

```
docs/design.md         설계 문서
Dockerfile, compose.yml  배포용 이미지와 실행 설정
assets/sprites/        도트 스프라이트 (PNG)
assets/fonts/          한글 도트 글꼴 Galmuri11
assets/music/          배경음악 (Suno AI 생성)
tools/deploy.sh        배포 스크립트
tools/gen_sprites.py   스프라이트 생성 스크립트
tools/gen_sub_poses.py 잠수정 자세 시트(sub_poses.png) 생성 스크립트
tools/gen_og.py        링크 미리보기 이미지(og.png), 홈 화면 아이콘, favicon.ico 생성 스크립트
```

### 스프라이트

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
| `bg.png` | 심해 배경 | 640×480 |
| `joy_base.png`, `joy_knob.png` | 모바일 조이스틱 | 64×64, 28×28 |
| `icon_pause.png`, `icon_play.png` | HUD 버튼, 계속하기와 리플레이 표시 아이콘 | 12×12 |
| `app_icon.png` | 앱 아이콘 | 32×32 |

### 스프라이트 다시 만들기

`tools/gen_sprites.py` 안의 문자 그림이나 팔레트를 고치고 실행한다.

```sh
pip install pillow
python3 tools/gen_sprites.py
```

결과는 `assets/sprites/`에 덮어쓴다.

## 색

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

## 남은 일

- 배경음악을 실제 휴대폰(특히 iOS)에서 들어 보고, 반복 이음매와 곡 배정이 어울리는지 확인 ([`assets/music/README.md`](assets/music/README.md))
- 실제 휴대폰에서 조이스틱 조작감과 작은 탄의 가독성 확인 (지금까지는 모바일 에뮬레이션으로만 확인했다)
- 사람이 플레이해 보고 난이도 수치 조정 (지금 수치는 봇 측정으로만 확인했다)

## 라이선스

코드와 도트 이미지는 [MIT](LICENSE)다.

글꼴 Galmuri11은 별도 라이선스(SIL Open Font License 1.1)를 따른다. 전문은 [`assets/fonts/Galmuri-LICENSE.txt`](assets/fonts/Galmuri-LICENSE.txt)에 있다.

배경음악(`assets/music/`)은 Suno AI(Pro 요금제)로 만든 곡이라 MIT의 대상이 아니고 Suno 이용 약관을 따른다. 자세한 내용은 [`assets/music/README.md`](assets/music/README.md)에 있다.
