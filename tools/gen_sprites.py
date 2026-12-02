"""심해 컨셉 도트 스프라이트 생성기.

실행: python3 tools/gen_sprites.py   (Pillow 필요)
출력: assets/sprites/*.png

스프라이트를 고치려면 아래 문자 그림이나 팔레트를 바꾸고 다시 실행한다.
애니메이션은 프레임을 가로로 이어 붙인 스트립이다.
"""
import math
import os
import random

from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "sprites")

PAL = {
    ".": (0, 0, 0, 0),
    # 잠수정
    "o": (12, 37, 48, 255),      # 외곽선
    "h": (216, 238, 240, 255),   # 선체 밝음
    "m": (143, 184, 192, 255),   # 선체 중간
    "d": (79, 127, 140, 255),    # 선체 어두움
    "y": (255, 226, 122, 255),   # 조종석 불빛
    "w": (255, 255, 255, 255),   # 불빛 중심 (피격 판정)
    "p": (127, 163, 184, 255),   # 프로펠러
    # 조준탄: 발광 플랑크톤
    "G": (31, 122, 58, 255),
    "g": (79, 207, 58, 255),
    "l": (182, 255, 92, 255),
    "W": (244, 255, 216, 255),
    # 빠른탄: 가시 성게
    "R": (163, 32, 46, 255),
    "r": (255, 90, 77, 255),
    "t": (255, 194, 176, 255),
    "c": (255, 240, 232, 255),
    # UI
    "u": (223, 246, 255, 255),
}

SUB = [
    "................",
    "................",
    "......oooo......",
    "......ohmo......",
    "...oooohmooo....",
    "..oohhhhhhhhhoo.",
    "pooohhhhhhyyyhmo",
    "ppodhhhhhhywyhmo",
    "pooommmmmmyyymmo",
    "..oodmmmmmmmmdo.",
    "...ooddddddddo..",
    ".....oooooooo...",
    ".......odo......",
    ".......ooo......",
    "................",
    "................",
]

PLANKTON = [
    "..GggG..",
    ".GgllgG.",
    "GgllllgG",
    "gllWWllg",
    "gllWWllg",
    "GgllllgG",
    ".GgllgG.",
    "..GggG..",
]

URCHIN = [
    ".....tt.....",
    ".t...rr...t.",
    "..r..rr..r..",
    "...rRrrRr...",
    "...RrrrrR...",
    "trrrrccrrrrt",
    "trrrrccrrrrt",
    "...RrrrrR...",
    "...rRrrRr...",
    "..r..rr..r..",
    ".t...rr...t.",
    ".....tt.....",
]

ICON_PAUSE = [
    "............",
    "............",
    "..uuu..uuu..",
    "..uuu..uuu..",
    "..uuu..uuu..",
    "..uuu..uuu..",
    "..uuu..uuu..",
    "..uuu..uuu..",
    "..uuu..uuu..",
    "..uuu..uuu..",
    "............",
    "............",
]

ICON_PLAY = [
    "............",
    "...u........",
    "...uuu......",
    "...uuuuu....",
    "...uuuuuuu..",
    "...uuuuuuuu.",
    "...uuuuuuuu.",
    "...uuuuuuu..",
    "...uuuuu....",
    "...uuu......",
    "...u........",
    "............",
]


def grid(rows, swap=None):
    w = len(rows[0])
    img = Image.new("RGBA", (w, len(rows)))
    for y, row in enumerate(rows):
        assert len(row) == w, (y, row)
        for x, ch in enumerate(row):
            if swap:
                ch = swap.get(ch, ch)
            img.putpixel((x, y), PAL[ch])
    return img


def strip(frames):
    w, h = frames[0].size
    out = Image.new("RGBA", (w * len(frames), h))
    for i, f in enumerate(frames):
        out.paste(f, (i * w, 0))
    return out


def save(img, name):
    img.save(os.path.join(OUT, name))
    print(name, img.size)


def sub_frames():
    a = grid(SUB)
    rows = list(SUB)
    rows[6] = "." + rows[6][1:]
    rows[7] = ".p" + rows[7][2:]
    rows[8] = "." + rows[8][1:]
    return [a, grid(rows)]


BUBBLE_SHAPES = {
    1: [".#.", "#.#", ".#."],
    2: [".###.", "#...#", "#...#", "#...#", ".###."],
    3: ["..###..", ".#...#.", "#.....#", "#.....#", "#.....#", ".#...#.", "..###.."],
}


def ring(img, cx, cy, r, color):
    """공기 방울(원 테두리)을 찍는다. r은 1~3, 그보다 크면 계산해서 그린다."""
    shape = BUBBLE_SHAPES.get(int(r))
    if shape is None:
        pts = set()
        for i in range(int(r * 16)):
            a = 2 * math.pi * i / (r * 16)
            pts.add((int(round(cx + math.cos(a) * r)), int(round(cy + math.sin(a) * r))))
    else:
        n = len(shape)
        ox, oy = int(round(cx)) - n // 2, int(round(cy)) - n // 2
        pts = {(ox + x, oy + y) for y, row in enumerate(shape) for x, ch in enumerate(row) if ch == "#"}
    for x, y in pts:
        if 0 <= x < img.width and 0 <= y < img.height:
            img.putpixel((x, y), color)


def disc(img, cx, cy, r, color):
    for y in range(img.height):
        for x in range(img.width):
            if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
                img.putpixel((x, y), color)


def burst_frames():
    """피격 연출: 섬광 뒤에 공기 방울이 퍼진다. 32x32, 6프레임."""
    rnd = random.Random(7)
    bubbles = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.6, 1.0), rnd.choice([1, 1, 2, 2, 3])) for _ in range(11)]
    white, pale, cyan, deep = (255, 255, 255, 255), (200, 240, 255, 255), (110, 200, 230, 255), (47, 90, 116, 255)
    frames = []
    for i in range(6):
        img = Image.new("RGBA", (32, 32))
        c = 15.5
        if i == 0:
            disc(img, c, c, 5, white)
        elif i == 1:
            disc(img, c, c, 7, pale)
            disc(img, c, c, 4, white)
        elif i == 2:
            ring(img, c, c, 8, pale)
            disc(img, c, c, 2, white)
        reach = [0, 5, 8, 11, 13, 14.5][i]
        col = [white, white, pale, cyan, cyan, deep][i]
        for a, k, r in bubbles:
            if i == 0:
                break
            rr = r if i < 4 else max(1, r - (i - 3))
            if i == 5 and r == 1:
                continue
            bx = min(27, max(4, c + math.cos(a) * reach * k))
            by = min(27, max(4, c + math.sin(a) * reach * k - (i - 1) * 0.6))
            ring(img, bx, by, rr, col)
        frames.append(img)
    return frames


def bubble_strip():
    """장식용 공기 방울 3종 (잠수정 뒤 흔적, 배경)."""
    col, hi = (110, 200, 230, 255), (223, 246, 255, 255)
    frames = []
    for r in (1, 2, 3):
        img = Image.new("RGBA", (8, 8))
        ring(img, 4, 4, r, col)
        if r > 1:
            img.putpixel((4 - r + 1, 4 - r + 1), hi)
        frames.append(img)
    return frames


def background():
    """640x480 심해 배경. 위에서 아래로 어두워지는 띠 + 바다 눈(marine snow)."""
    w, h = 640, 480
    bands = [(13, 38, 58), (10, 30, 47), (8, 24, 38), (6, 18, 30), (5, 13, 22), (4, 9, 16)]
    img = Image.new("RGBA", (w, h))
    bh = h // len(bands)
    px = img.load()
    for y in range(h):
        b = min(y // bh, len(bands) - 1)
        into = y - b * bh
        for x in range(w):
            c = bands[b]
            # 띠 경계 8px은 체크무늬 디더링으로 섞는다
            if b + 1 < len(bands) and into >= bh - 8 and (x + y) % 2 == 0:
                c = bands[b + 1]
            px[x, y] = c + (255,)
    rnd = random.Random(42)
    snow = [(28, 58, 80), (47, 90, 116), (80, 130, 150)]
    for _ in range(420):
        x, y = rnd.randrange(w), rnd.randrange(h)
        px[x, y] = snow[0] + (255,)
    for _ in range(140):
        x, y = rnd.randrange(w), rnd.randrange(h)
        px[x, y] = snow[1] + (255,)
    for _ in range(26):
        x, y = rnd.randrange(1, w - 1), rnd.randrange(1, h - 1)
        px[x, y] = snow[2] + (255,)
        px[x + 1, y] = snow[0] + (255,)
    return img


def joystick():
    base = Image.new("RGBA", (64, 64))
    line = (127, 163, 184, 150)
    ring(base, 31.5, 31.5, 30, line)
    ring(base, 31.5, 31.5, 29, (127, 163, 184, 70))
    for i in range(8):
        a = math.pi / 4 * i
        for r in (24, 25, 26):
            base.putpixel((int(round(31.5 + math.cos(a) * r)), int(round(31.5 + math.sin(a) * r))), line)
    knob = Image.new("RGBA", (28, 28))
    disc(knob, 13.5, 13.5, 13, (12, 37, 48, 200))
    disc(knob, 13.5, 13.5, 11.5, (143, 184, 192, 190))
    disc(knob, 11.5, 11.5, 8, (216, 238, 240, 200))
    return base, knob


def main():
    os.makedirs(OUT, exist_ok=True)
    subs = sub_frames()
    save(strip(subs), "sub.png")
    save(strip([grid(PLANKTON), grid(PLANKTON, {"W": "l"})]), "plankton.png")
    save(strip([grid(URCHIN), grid(URCHIN, {"t": "r", "c": "t"})]), "urchin.png")
    save(strip(burst_frames()), "burst.png")
    save(strip(bubble_strip()), "bubble.png")
    save(background(), "bg.png")
    base, knob = joystick()
    save(base, "joy_base.png")
    save(knob, "joy_knob.png")
    save(grid(ICON_PAUSE), "icon_pause.png")
    save(grid(ICON_PLAY), "icon_play.png")
    icon = Image.new("RGBA", (32, 32), (10, 30, 47, 255))
    big = subs[0].resize((32, 32), Image.NEAREST)
    icon.alpha_composite(big)
    save(icon, "app_icon.png")


if __name__ == "__main__":
    main()
