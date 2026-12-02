# Midnight Zone (심연)

사방에서 몰려오는 심해 생물을 피해 오래 버티는 웹 게임. 작은 잠수정을 8방향으로 움직이고, 한 번 닿으면 끝난다. 점수는 버틴 시간이다.

고전 탄막 회피 게임의 장르와 핵심 규칙만 따르는 오리지널 게임이다. 이름과 그래픽은 새로 만들었다.

> **현재 상태: 구현 중.** 설계 문서, 화면 디자인, 도트 이미지가 있고 `packages/core`, `apps/web`, `apps/server`를 만들고 있다. 아직 도트 이미지가 게임에 연결되지 않았고 Dockerfile도 없다.

## 특징 (계획)

- 브라우저에서 바로 플레이. PC는 방향키, 모바일은 가상 조이스틱
- 공개 온라인 랭킹. 서버가 리플레이를 다시 돌려 검증하므로 점수 숫자를 조작해 올릴 수 없다
- 랭킹에 오른 기록은 누구나 다시 볼 수 있다
- 일시정지 지원 (시간과 횟수에 상한이 있고, 넘기면 그 판은 기록을 올릴 수 없다)

## 문서와 디자인

| 자료 | 위치 |
|---|---|
| 설계 문서 (규칙, 구조, 검증 흐름, API) | [`docs/design.md`](docs/design.md) |
| 화면 디자인 8장 (타이틀, 플레이, 일시정지, 게임오버, 랭킹, 리플레이, 스프라이트, 모바일) | [디자인 캔버스](https://claude.ai/artifact/Lhs3LLrTRLSGMkskCfEQ7p) (비공개 링크, 공유받은 사람만 열 수 있다) |

## 기술 구성

pnpm 워크스페이스 모노레포다.

```
packages/core   순수 TypeScript 게임 시뮬레이션. 같은 시드와 입력이면 어디서나 같은 결과
apps/web        Phaser 4 + Vite. core 상태를 그리고 입력을 모은다
apps/server     Fastify + SQLite(Drizzle). 세션 발급, 리플레이 검증, 랭킹 API
```

배포는 Docker 컨테이너 하나로 할 계획이다. 서버가 웹 빌드 결과물도 함께 제공한다.

## 실행

Node 22 이상과 pnpm이 필요하다.

```sh
pnpm install
pnpm dev        # 서버와 웹을 함께 띄운다
pnpm test       # 전체 테스트
pnpm typecheck
pnpm build
```

## 그 밖의 폴더

```
docs/design.md         설계 문서
assets/sprites/        도트 스프라이트 (PNG)
assets/fonts/          한글 도트 글꼴 Galmuri11
tools/gen_sprites.py   스프라이트 생성 스크립트
```

### 스프라이트

애니메이션은 프레임을 가로로 이어 붙인 스트립이다.

| 파일 | 내용 | 크기 |
|---|---|---|
| `sub.png` | 잠수정 (플레이어). 조종석의 흰 점이 피격 판정 | 16×16, 2프레임 |
| `plankton.png` | 발광 플랑크톤 (조준탄) | 8×8, 2프레임 |
| `urchin.png` | 가시 성게 (빠른탄) | 12×12, 2프레임 |
| `burst.png` | 피격 연출 | 32×32, 6프레임 |
| `bubble.png` | 공기 방울 장식 | 8×8, 3종 |
| `bg.png` | 심해 배경 | 640×480 |
| `joy_base.png`, `joy_knob.png` | 모바일 조이스틱 | 64×64, 28×28 |
| `icon_pause.png`, `icon_play.png` | 아이콘 | 12×12 |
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

글꼴은 Galmuri11(SIL Open Font License 1.1, [`assets/fonts/Galmuri-LICENSE.txt`](assets/fonts/Galmuri-LICENSE.txt))이고 크기는 12의 배수만 쓴다.

## 남은 일

- 구현 마무리, 도트 이미지와 글꼴을 게임에 연결
- Dockerfile 작성
- 배포할 NAS의 CPU 아키텍처 확인

## 라이선스

코드와 도트 이미지는 [MIT](LICENSE)다.

글꼴 Galmuri11은 별도 라이선스(SIL Open Font License 1.1)를 따른다. 전문은 [`assets/fonts/Galmuri-LICENSE.txt`](assets/fonts/Galmuri-LICENSE.txt)에 있다.
