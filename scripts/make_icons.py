# Genera los iconos de la app (icons/*.png):  python scripts/make_icons.py
# Icono "Dardos": diana con dardo clavado, dibujada con PIL a 4x y reducida (antialias).
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

S = 2048
BG_TOP, BG_BOT = (24, 39, 31), (10, 18, 14)
BLACK, CREAM = (22, 22, 22), (236, 224, 196)
RED, GREEN = (200, 38, 36), (22, 128, 74)
WIRE = (190, 190, 182)

def board(size, full_bleed=True):
    img = Image.new("RGB", (size, size))
    d = ImageDraw.Draw(img)
    for y in range(size):  # degradado de fondo
        t = y / size
        d.line([(0, y), (size, y)], fill=tuple(int(BG_TOP[i] * (1 - t) + BG_BOT[i] * t) for i in range(3)))
    cx = cy = size / 2
    R = size * (0.365 if full_bleed else 0.33)   # radio del anillo de dobles exterior
    # sombra
    sh = Image.new("L", (size, size), 0)
    ImageDraw.Draw(sh).ellipse([cx - R * 1.2, cy - R * 1.2 + size * .02, cx + R * 1.2, cy + R * 1.2 + size * .02], fill=150)
    sh = sh.filter(ImageFilter.GaussianBlur(size * .025))
    img.paste((0, 0, 0), mask=sh)
    d = ImageDraw.Draw(img)
    # aro negro exterior (zona de números)
    d.ellipse([cx - R * 1.18, cy - R * 1.18, cx + R * 1.18, cy + R * 1.18], fill=(16, 16, 16))
    # radios relativos de una diana real (doble exterior = 170 mm)
    r = {"d_out": 1.0, "d_in": 162 / 170, "t_out": 107 / 170, "t_in": 99 / 170, "ob": 16 / 170, "ib": 6.35 / 170}
    def wedge(r_out, colour_fn):
        for k in range(20):
            a0 = -90 - 9 + k * 18
            d.pieslice([cx - R * r_out, cy - R * r_out, cx + R * r_out, cy + R * r_out], a0, a0 + 18, fill=colour_fn(k))
    wedge(r["d_out"], lambda k: RED if k % 2 == 0 else GREEN)
    wedge(r["d_in"], lambda k: BLACK if k % 2 == 0 else CREAM)
    wedge(r["t_out"], lambda k: RED if k % 2 == 0 else GREEN)
    wedge(r["t_in"], lambda k: BLACK if k % 2 == 0 else CREAM)
    d.ellipse([cx - R * r["ob"], cy - R * r["ob"], cx + R * r["ob"], cy + R * r["ob"]], fill=GREEN)
    d.ellipse([cx - R * r["ib"], cy - R * r["ib"], cx + R * r["ib"], cy + R * r["ib"]], fill=RED)
    # alambres
    w = max(2, int(size * .0022))
    for k in range(20):
        a = math.radians(-90 - 9 + k * 18)
        d.line([(cx + math.cos(a) * R * r["ob"], cy + math.sin(a) * R * r["ob"]), (cx + math.cos(a) * R, cy + math.sin(a) * R)], fill=WIRE, width=w)
    for key in ("d_out", "d_in", "t_out", "t_in", "ob", "ib"):
        rr = R * r[key]
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=WIRE, width=w)
    # números
    nums = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
    try:
        from PIL import ImageFont
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", int(R * .11))
        for k, n in enumerate(nums):
            a = math.radians(-90 + k * 18)
            x, y = cx + math.cos(a) * R * 1.09, cy + math.sin(a) * R * 1.09
            d.text((x, y), str(n), fill=(235, 235, 228), font=font, anchor="mm")
    except Exception:
        pass
    # dardo clavado en el triple 20, entrando en diagonal
    tip = (cx + math.cos(math.radians(-90)) * R * 0.0, cy - R * (r["t_in"] + r["t_out"]) / 2)
    ang = math.radians(-58)  # dirección hacia la cola (arriba-derecha)
    ux, uy = math.cos(ang), math.sin(ang)
    px, py = -uy, ux
    L = R * 0.86
    def pt(t, off=0):
        return (tip[0] + ux * L * t + px * off, tip[1] + uy * L * t + py * off)
    # sombra del dardo
    sh = Image.new("L", (size, size), 0)
    sd = ImageDraw.Draw(sh)
    sd.line([pt(0.02), pt(0.75)], fill=170, width=int(R * .05))
    sh = sh.filter(ImageFilter.GaussianBlur(size * .01))
    img.paste((0, 0, 0), (int(size * .012), int(size * .02)), mask=sh)
    d = ImageDraw.Draw(img)
    # punta
    d.polygon([pt(0), pt(0.10, R * .012), pt(0.10, -R * .012)], fill=(205, 208, 212))
    # barril (tungsteno) con estrías
    bw = R * .042
    d.polygon([pt(0.10, bw * .7), pt(0.10, -bw * .7), pt(0.36, -bw), pt(0.36, bw)], fill=(120, 126, 134))
    for t in [0.14 + i * 0.03 for i in range(7)]:
        d.line([pt(t, bw * .95), pt(t, -bw * .95)], fill=(80, 85, 92), width=max(2, int(size * .004)))
    # vástago
    d.polygon([pt(0.36, bw * .45), pt(0.36, -bw * .45), pt(0.62, -bw * .38), pt(0.62, bw * .38)], fill=(30, 30, 30))
    # plumas (rojo y verde, como la diana)
    fl = R * .17
    d.polygon([pt(0.58, 0), pt(0.66, fl), pt(0.86, fl * 1.05), pt(0.86, 0)], fill=RED)
    d.polygon([pt(0.58, 0), pt(0.66, -fl), pt(0.86, -fl * 1.05), pt(0.86, 0)], fill=(178, 30, 30))
    d.line([pt(0.58), pt(0.86)], fill=(245, 245, 240), width=max(2, int(size * .004)))
    return img

OUT = Path(__file__).resolve().parents[1] / "icons"
OUT.mkdir(exist_ok=True)
big = board(S, full_bleed=True)
for n in (512, 192, 180, 32):
    big.resize((n, n), Image.LANCZOS).save(OUT / f"icon-{n}.png", optimize=True)
# versión "maskable" (zona segura: diana más pequeña)
board(S, full_bleed=False).resize((512, 512), Image.LANCZOS).save(str(OUT / "icon-maskable-512.png"), optimize=True)
print("ok")
