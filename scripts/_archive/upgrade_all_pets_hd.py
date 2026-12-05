#!/usr/bin/env python3
"""
upgrade_all_pets_hd.py
Installs & upgrades ALL sharpest Pet Splashes into sumi-profile-backend/assets/pets/:
1. 70 Ver 1.7 HD transparent PNGs (1397..1641px) from D:\Files\Botghost - Nhiem Nhiem\Full AI Gen\SuMi_v1_7_Full_310_PNG_WebP\PNG\pets -> 1254x1254 RGBA WebP (q=92, method=4).
2. 160 Ver 2.0 Codex HD Pet Splashes (155x 1254x1254, 5x 1024x1024) + 30 _hon_nguyen_icon.webp (256x256).
3. Fuyumi cuu_vi_hong_ho_hon_nguyen.webp (1024x1024 RGBA WebP) from approved 1024x1024 source.
4. Cleans duplicate lower-res .png when an HD .webp of the same stem exists (preserving cuu_vi_hong_ho_transparent.png & fallback assets).
"""
import json
import os
import shutil
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageOps

BACKEND_ROOT = Path(__file__).resolve().parents[1]
PETS_DIR = BACKEND_ROOT / "assets" / "pets"
V17_HD_DIR = Path(r"D:\Files\Botghost - Nhiem Nhiem\Full AI Gen\SuMi_v1_7_Full_310_PNG_WebP\PNG\pets")
CODEX_PETS_DIR = BACKEND_ROOT.parent / "Ver2_0_Codex_Art_Pack" / "output" / "pets"
FUYUMI_HN_SRC = Path(r"C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\brain\6c4e030b-fb59-4575-8414-9779337f61d9\.user_uploaded\media_1796146190343_6713988d.jpg")
AUDIT_IDS_PATH = BACKEND_ROOT / "tmp" / "pet_ids_audit.json"


def save_atomic_webp(im: Image.Image, dest: Path, quality: int = 92, method: int = 4):
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".webp.tmp")
    im.save(tmp, "WEBP", quality=quality, method=method)
    os.replace(tmp, dest)


def prepare_fuyumi_hn_1024(src: Path) -> Image.Image:
    im = Image.open(src).convert("RGBA")
    ar = np.asarray(im)
    # Chroma-key #000000 backdrop via floodfill from corners
    black = np.max(ar[:, :, :3], axis=2) <= 10
    mask = Image.fromarray(black.astype("uint8") * 255)
    expanded = ImageOps.expand(mask, 1, 255)
    ImageDraw.floodfill(expanded, (0, 0), 127)
    im.putalpha(Image.fromarray(np.where(np.asarray(expanded)[1:-1, 1:-1] == 127, 0, 255).astype("uint8")))
    alpha = im.getchannel("A")
    box = alpha.point(lambda a: 255 if a > 8 else 0).getbbox()
    if not box:
        raise ValueError("Empty Fuyumi HN cutout")
    cropped = im.crop((max(0, box[0] - 4), max(0, box[1] - 4), min(im.width, box[2] + 4), min(im.height, box[3] + 4)))
    inner = ImageOps.contain(cropped, (778, 778), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (1024, 1024))
    canvas.alpha_composite(inner, ((1024 - inner.width) // 2, (1024 - inner.height) // 2))
    arr = np.asarray(canvas)
    al = arr[:, :, 3]
    rim = np.concatenate([al[:2, :].ravel(), al[-2:, :].ravel(), al[:, :2].ravel(), al[:, -2:].ravel()])
    edge_px = int((rim > 8).sum())
    if edge_px > 8:
        raise RuntimeError(f"Fuyumi HN outer rim bleed edge_px={edge_px}")
    return canvas


def main():
    PETS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Upgrade 70 Ver 1.7 HD PNGs (>512px) -> 1254x1254 RGBA WebP
    v17_upgraded = 0
    v17_stems = set()
    if V17_HD_DIR.exists():
        for png_path in sorted(V17_HD_DIR.glob("*.png")):
            with Image.open(png_path) as im:
                w, h = im.size
                if max(w, h) <= 512:
                    continue
                rgba = im.convert("RGBA").resize((1254, 1254), Image.Resampling.LANCZOS)
            out_webp = PETS_DIR / f"{png_path.stem}.webp"
            save_atomic_webp(rgba, out_webp, quality=92, method=4)
            v17_upgraded += 1
            v17_stems.add(png_path.stem)
            stale_png = PETS_DIR / f"{png_path.stem}.png"
            if stale_png.exists():
                stale_png.unlink()

    # 2. Install 160 Ver 2.0 Pet Splashes + 30 icons from Codex Art Pack
    codex_copied = 0
    if CODEX_PETS_DIR.exists():
        for wp in sorted(CODEX_PETS_DIR.glob("*.webp")):
            dest = PETS_DIR / wp.name
            shutil.copy2(wp, dest)
            codex_copied += 1
            if not wp.stem.endswith("_icon"):
                stale_png = PETS_DIR / f"{wp.stem}.png"
                if stale_png.exists():
                    stale_png.unlink()

    # 3. Export Fuyumi cuu_vi_hong_ho_hon_nguyen.webp (1024x1024)
    fuyumi_hn_exported = False
    if FUYUMI_HN_SRC.exists():
        f_canvas = prepare_fuyumi_hn_1024(FUYUMI_HN_SRC)
        save_atomic_webp(f_canvas, PETS_DIR / "cuu_vi_hong_ho_hon_nguyen.webp", quality=92, method=4)
        if CODEX_PETS_DIR.exists():
            save_atomic_webp(f_canvas, CODEX_PETS_DIR / "cuu_vi_hong_ho_hon_nguyen.webp", quality=92, method=4)
        fuyumi_hn_exported = True

    # 4. Audit assets/pets dimensions & verify 0 missing across 231 base + 90 evo + 31 HN
    by_dim = {}
    for f in PETS_DIR.iterdir():
        if f.suffix.lower() not in (".png", ".webp"):
            continue
        with Image.open(f) as im:
            k = f"{im.width}x{im.height}"
            by_dim[k] = by_dim.get(k, 0) + 1

    missing_ids = []
    if AUDIT_IDS_PATH.exists():
        raw = AUDIT_IDS_PATH.read_bytes()
        txt = raw.decode("utf-16") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else raw.decode("utf-8-sig")
        txt = txt[txt.index("{"):]
        data = json.loads(txt)
        expected = set(data["pets"]) | {f"{x}_evo" for x in data["evos"]} | {f"{x}_hon_nguyen" for x in data["hns"]}
        present = {f.stem for f in PETS_DIR.iterdir() if f.suffix.lower() in (".png", ".webp")}
        missing_ids = sorted(expected - present)

    print(json.dumps({
        "ok": len(missing_ids) == 0,
        "v17_hd_upgraded_1254": v17_upgraded,
        "codex_copied_total": codex_copied,
        "fuyumi_hn_1024_exported": fuyumi_hn_exported,
        "assets_pets_by_dim": by_dim,
        "missing_count": len(missing_ids),
        "missing_ids": missing_ids,
    }, indent=2, ensure_ascii=False))
    if missing_ids:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
