"""잠수정 자세 시트 생성기 (설계 7.3절 "잠수정 방향 전환 연출").

실행: python3 tools/gen_sub_poses.py   (Pillow 필요)
입력: assets/sprites/sub_turn.png        좌우 전환 5열 (왼쪽 측면, 왼쪽 ¾, 정면, 오른쪽 ¾, 오른쪽 측면)
      assets/sprites/sub_directions.png  이동 방향 8열. 측면 그림(→ 열 0, ← 열 4)만 가져다 쓴다
출력: assets/sprites/sub_poses.png

전환 5열을 기울기 5단계(-90°, -45°, 0°, +45°, +90°, 화면 시계 방향)로 돌려 한 장에 모은다.
어느 방향 축에서든 "측면 → ¾ → 정면 → ¾ → 반대쪽 측면"으로 몸을 돌릴 수 있게 하기 위해서다.

  열 0~4: 몸을 돌린 정도 (0 = 왼쪽을 보는 측면, 2 = 정면, 4 = 오른쪽을 보는 측면)
  행: 기울기 5단계 × 프로펠러 2프레임 = 10행. 행 번호 = 기울기 순번 × 2 + 프로펠러 프레임

프레임은 25×25이고 가운데 픽셀 (12, 12)를 축으로 돌리므로 흰 조종석 점(피격 중심)은 제자리에 남는다.
기울기 0°의 측면이 아닌 그림은 도트를 그대로 돌린 것이라, 손으로 다듬으려면 이 스크립트 대신 결과물을 직접 고친다.
"""
import os

from PIL import Image

SPRITES = os.path.join(os.path.dirname(__file__), "..", "assets", "sprites")
FRAME = 25
TILTS = (-90, -45, 0, 45, 90)
PROPELLER_FRAMES = 2
LEFT, RIGHT = 0, 4
# 이동 방향 시트에서 측면 그림이 있는 열.
DIRECTION_RIGHT, DIRECTION_LEFT = 0, 4


def frame(sheet, column, row):
    return sheet.crop((column * FRAME, row * FRAME, (column + 1) * FRAME, (row + 1) * FRAME))


def main():
    turn = Image.open(os.path.join(SPRITES, "sub_turn.png")).convert("RGBA")
    directions = Image.open(os.path.join(SPRITES, "sub_directions.png")).convert("RGBA")
    out = Image.new("RGBA", (5 * FRAME, len(TILTS) * PROPELLER_FRAMES * FRAME))
    for tilt_index, tilt in enumerate(TILTS):
        for propeller in range(PROPELLER_FRAMES):
            row = tilt_index * PROPELLER_FRAMES + propeller
            for column in range(5):
                # 측면은 이동 방향 시트의 그림을 쓴다 (전환이 끝난 뒤의 모습과 같아야 한다).
                if column == LEFT:
                    source = frame(directions, DIRECTION_LEFT, propeller)
                elif column == RIGHT:
                    source = frame(directions, DIRECTION_RIGHT, propeller)
                else:
                    source = frame(turn, column, propeller)
                # Pillow의 rotate는 반시계 방향이 양수다.
                out.paste(source.rotate(-tilt, resample=Image.NEAREST), (column * FRAME, row * FRAME))
    out.save(os.path.join(SPRITES, "sub_poses.png"), optimize=True)


if __name__ == "__main__":
    main()
