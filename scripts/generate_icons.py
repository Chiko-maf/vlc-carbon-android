import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "app" / "src" / "main" / "res"


LEGACY_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

ADAPTIVE_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}

BANNER_SIZES = {
    "mipmap-mdpi": (160, 90),
    "mipmap-hdpi": (240, 135),
    "mipmap-xhdpi": (320, 180),
    "mipmap-xxhdpi": (480, 270),
    "mipmap-xxxhdpi": (640, 360),
}

DEFAULT_BG = (12, 12, 14)  # #0C0C0E
ACCENT = (255, 34, 27)     # #FF221B


def find_source_icon() -> Path | None:
    for name in ("app-icon.png", "app-icon.jpg", "app-icon.jpeg", "src/app-icon.png"):
        p = ROOT / name
        if p.exists():
            return p
    return None


def make_fallback_icon(size: int = 1024) -> Image.Image:
    img = Image.new("RGBA", (size, size), (*DEFAULT_BG, 255))
    draw = ImageDraw.Draw(img)
    pad = int(size * 0.24)
    pts = [(size // 2, pad), (size - pad, size - pad), (pad, size - pad)]
    draw.polygon(pts, fill=(*ACCENT, 255))
    return img


def center_crop_square(img: Image.Image) -> Image.Image:
    img = img.convert("RGBA")
    w, h = img.size
    m = min(w, h)
    left = (w - m) // 2
    top = (h - m) // 2
    return img.crop((left, top, left + m, top + m))


def sample_bg_color(square: Image.Image) -> tuple[int, int, int]:
    w, h = square.size
    inset = max(1, min(w, h) // 32)
    corners = [
        square.getpixel((inset, inset)),
        square.getpixel((w - 1 - inset, inset)),
        square.getpixel((inset, h - 1 - inset)),
        square.getpixel((w - 1 - inset, h - 1 - inset)),
    ]
    if any(c[3] < 200 for c in corners):
        return DEFAULT_BG
    r = sum(c[0] for c in corners) // 4
    g = sum(c[1] for c in corners) // 4
    b = sum(c[2] for c in corners) // 4
    return (r, g, b)


def make_round_icon(square: Image.Image, size: int) -> Image.Image:
    base = square.resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    mask = mask.resize((size, size), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)
    return out


def make_adaptive_foreground(square: Image.Image, canvas_size: int) -> Image.Image:
    # Inner 66dp of 108dp canvas (~61%) prevents circle/squircle clipping on launchers.
    inner = int(round(canvas_size * 0.61))
    icon = square.resize((inner, inner), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    offset = (canvas_size - inner) // 2
    canvas.paste(icon, (offset, offset), icon)
    return canvas


def load_bold_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def make_tv_banner_master(square: Image.Image) -> Image.Image:
    w, h = 1280, 720
    banner = Image.new("RGBA", (w, h), (*DEFAULT_BG, 255))

    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((70, 120, 630, 600), fill=(*ACCENT, 58))
    glow = glow.filter(ImageFilter.GaussianBlur(110))
    banner = Image.alpha_composite(banner, glow)

    icon_size = 340
    icon = square.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (icon_size * 4, icon_size * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, icon_size * 4 - 1, icon_size * 4 - 1),
        radius=int(icon_size * 4 * 0.22),
        fill=255,
    )
    mask = mask.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
    ix = 165
    iy = (h - icon_size) // 2
    banner.paste(icon, (ix, iy), mask)

    draw = ImageDraw.Draw(banner)
    title_font = load_bold_font(112)
    sub_font = load_bold_font(42)
    tx = ix + icon_size + 72
    draw.text((tx, h // 2 - 92), "VLC Carbon", font=title_font, fill=(245, 245, 247, 255))
    draw.text((tx + 4, h // 2 + 38), "DIRECT PLAY · JELLYFIN", font=sub_font, fill=(255, 80, 72, 235))
    return banner.convert("RGB")


def write_xml_resources(bg_rgb: tuple[int, int, int]) -> None:
    hex_color = f"#{bg_rgb[0]:02X}{bg_rgb[1]:02X}{bg_rgb[2]:02X}"
    values_dir = RES / "values"
    values_dir.mkdir(parents=True, exist_ok=True)
    (values_dir / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{hex_color}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )

    anydpi = RES / "mipmap-anydpi-v26"
    anydpi.mkdir(parents=True, exist_ok=True)
    adaptive_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
        "</adaptive-icon>\n"
    )
    (anydpi / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
    (anydpi / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")


def main() -> None:
    src = find_source_icon()
    if src:
        print(f"Using source icon: {src}")
        square = center_crop_square(Image.open(src))
    else:
        print("No app-icon.png/jpg found; generating fallback icon.")
        square = make_fallback_icon()

    bg_rgb = sample_bg_color(square)
    write_xml_resources(bg_rgb)

    for folder, size in LEGACY_SIZES.items():
        out_dir = RES / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        square.resize((size, size), Image.Resampling.LANCZOS).save(out_dir / "ic_launcher.png")
        make_round_icon(square, size).save(out_dir / "ic_launcher_round.png")

    for folder, size in ADAPTIVE_SIZES.items():
        out_dir = RES / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        make_adaptive_foreground(square, size).save(out_dir / "ic_launcher_foreground.png")

    banner_master = make_tv_banner_master(square)
    for folder, dims in BANNER_SIZES.items():
        out_dir = RES / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        banner_master.resize(dims, Image.Resampling.LANCZOS).save(out_dir / "tv_banner.png")

    print("Generated all phone & Android TV icons and banners.")


if __name__ == "__main__":
    main()
