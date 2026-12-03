"""링크 미리보기 이미지와 홈 화면 아이콘 생성기.

실행: python3 tools/gen_og.py   (Pillow, fonttools, brotli 필요. woff2 글꼴을 풀어 쓴다)
출력 (apps/web/public): og.png (1200x630), apple-touch-icon.png (180x180),
     icon-192.png, icon-512.png (웹 앱 매니페스트용), favicon.ico (32x32)

스프라이트(assets/sprites)를 다시 만들었으면 이 스크립트도 다시 실행한다.
"""
import io
import os
import random

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..")
SPRITES = os.path.join(ROOT, "assets", "sprites")
FONTS = os.path.join(ROOT, "assets", "fonts")
OUT = os.path.join(ROOT, "apps", "web", "public")

W, H = 1200, 630
TEXT = (223, 246, 255, 255)
ACCENT = (255, 226, 122, 255)
DIM = (127, 163, 184, 255)
SHADOW = (5, 11, 20, 255)
ICON_BG = (5, 11, 20, 255)


def sprite(name):
    return Image.open(os.path.join(SPRITES, name)).convert("RGBA")


def frame(name, index, width):
    """가로로 이어 붙인 스트립에서 index번째 프레임."""
    img = sprite(name)
    return img.crop((index * width, 0, (index + 1) * width, img.height))


def scaled(img, factor):
    return img.resize((img.width * factor, img.height * factor), Image.NEAREST)


def font(name, size):
    """Pillow는 woff2를 못 읽으므로 메모리에서 TTF로 풀어 쓴다. size는 11의 배수여야 또렷하다."""
    woff = TTFont(os.path.join(FONTS, name))
    woff.flavor = None
    data = io.BytesIO()
    woff.save(data)
    data.seek(0)
    return ImageFont.truetype(data, size)


def text(draw, xy, value, face, fill, offset):
    """도트 글꼴에 맞춘 딱딱한 그림자."""
    x, y = xy
    draw.text((x + offset, y + offset), value, font=face, fill=SHADOW)
    draw.text((x, y), value, font=face, fill=fill)


def og():
    # 배경 640x480을 2배로 키워 가운데를 잘라 낸다.
    bg = scaled(sprite("bg.png"), 2)
    left, top = (bg.width - W) // 2, (bg.height - H) // 2
    img = bg.crop((left, top, left + W, top + H))

    # 오른쪽에 몰려오는 생물들. 글자 영역(왼쪽)은 비워 둔다.
    rng = random.Random(7)
    plankton = scaled(frame("plankton.png", 0, 8), 5)
    urchin = scaled(frame("urchin.png", 0, 12), 5)
    for _ in range(26):
        x, y = rng.randrange(730, W - 60), rng.randrange(30, H - 60)
        if 760 < x < 1080 and 200 < y < 430:
            continue  # 잠수정 주변은 비운다
        shot = urchin if rng.random() < 0.3 else plankton
        img.alpha_composite(shot, (x, y))

    sub = scaled(frame("sub.png", 0, 16), 14)
    img.alpha_composite(sub, (920 - sub.width // 2, 315 - sub.height // 2))

    draw = ImageDraw.Draw(img)
    text(draw, (80, 170), "MIDNIGHT", font("Galmuri11-Bold.woff2", 110), TEXT, 6)
    text(draw, (80, 285), "ZONE", font("Galmuri11-Bold.woff2", 110), TEXT, 6)
    text(draw, (84, 415), "심연", font("Galmuri11-Bold.woff2", 55), ACCENT, 4)
    text(draw, (84, 500), "한 번 닿으면 끝. 얼마나 버틸 수 있을까?", font("Galmuri11.woff2", 33), DIM, 2)
    return img.convert("RGB")


def app_icon(size, factor):
    """배경색을 깐 정사각형 아이콘. iOS는 투명 배경을 검게 채우고, 안드로이드는 가장자리를 잘라 내므로
    그림(32px의 factor배)을 가운데에 두고 둘레에 여백을 남긴다."""
    img = Image.new("RGBA", (size, size), ICON_BG)
    icon = scaled(sprite("app_icon.png"), factor)
    img.alpha_composite(icon, ((size - icon.width) // 2, (size - icon.height) // 2))
    return img.convert("RGB")


def main():
    os.makedirs(OUT, exist_ok=True)
    og().save(os.path.join(OUT, "og.png"), optimize=True)
    app_icon(180, 5).save(os.path.join(OUT, "apple-touch-icon.png"), optimize=True)
    app_icon(192, 5).save(os.path.join(OUT, "icon-192.png"), optimize=True)
    app_icon(512, 13).save(os.path.join(OUT, "icon-512.png"), optimize=True)
    # 링크 태그를 읽지 않고 /favicon.ico만 찾는 클라이언트용.
    sprite("app_icon.png").save(os.path.join(OUT, "favicon.ico"), sizes=[(32, 32)])


if __name__ == "__main__":
    main()
