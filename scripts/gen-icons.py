#!/usr/bin/env python3
"""从 icons/icon-1024.png 母版生成完整图标梯度。

为什么需要这个脚本
------------------
母版是 1024 的立体渲染（斜面 + 白色光晕 + 投影）。把它直接等比缩到 16–48px，
斜面和光晕会塌成灰雾；而 Windows Shell 在合成任务栏图标时还会再软掉约 1.5px，
结果是「图标看起来糊」，即便采用的就是尺寸完全匹配的那一帧。

因此小尺寸采用「扁平化简化版」：保留母版的 H 轮廓与青色横梁位置，但去掉渐变、
斜面与投影，只留高对比的实色块 —— 经过 Shell 软化后仍然立得住。

尺寸策略::

    16–64   扁平版（任务栏 / 开始菜单 / 小图标视图，Windows 实际按 48/32/24 取）
    128–1024 母版立体版（资源管理器大图标、高分辨率显示）

ICO 编码策略：<=128 用 32bpp DIB（兼容性最好，旧 Shell 与安装器都能读），
256 用 PNG（体积小，Vista 之后标准做法）。

用法::

    python scripts/gen-icons.py
"""

from __future__ import annotations

import struct
from io import BytesIO

import numpy as np
from PIL import Image, ImageFilter

from pathlib import Path

ICON_DIR = Path(__file__).resolve().parent.parent / "src-tauri" / "icons"
MASTER = ICON_DIR / "icon-1024.png"

FLAT_MAX = 64          # 该尺寸及以下用扁平版
ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
PNG_SIZES = {
    "32x32.png": 32,
    "64x64.png": 64,
    "128x128.png": 128,
    "128x128@2x.png": 256,
    "icon.png": 512,
    "StoreLogo.png": 50,
    "Square30x30Logo.png": 30,
    "Square44x44Logo.png": 44,
    "Square71x71Logo.png": 71,
    "Square89x89Logo.png": 89,
    "Square107x107Logo.png": 107,
    "Square142x142Logo.png": 142,
    "Square150x150Logo.png": 150,
    "Square284x284Logo.png": 284,
    "Square310x310Logo.png": 310,
}

TILE_RGB = (40, 45, 50)
WHITE_RGB = (246, 249, 251)
CYAN_RGB = (86, 200, 240)


def _smooth_mask(mask: np.ndarray, radius: float) -> np.ndarray:
    """二值蒙版先高斯平滑再阈值化，去掉斜面边缘留下的锯齿。"""
    img = Image.fromarray((mask * 255).astype("uint8")).filter(
        ImageFilter.GaussianBlur(radius)
    )
    return (np.array(img).astype(np.float32) / 255.0 > 0.5).astype(np.float32)


def _crisp(alpha: np.ndarray, k: float) -> np.ndarray:
    """围绕 0.5 收紧 alpha，让降采样后的软边重新变硬。"""
    return np.clip((alpha - 0.5) * k + 0.5, 0.0, 1.0)


def _over(dst_rgb, dst_a, src_rgb, src_a):
    out_a = src_a + dst_a * (1.0 - src_a)
    safe = np.where(out_a > 0, out_a, 1.0)
    out_rgb = (
        src_rgb * src_a[..., None] + dst_rgb * dst_a[..., None] * (1.0 - src_a[..., None])
    ) / safe[..., None]
    return out_rgb, out_a


def build_masks(master: Image.Image):
    a = np.array(master.convert("RGBA")).astype(np.float32)
    rgb, alpha = a[..., :3], a[..., 3] / 255.0
    lum = rgb.mean(2)
    # 白色 H 笔：够亮、且不是青蓝色
    white = (lum > 150) & (rgb[..., 2] - rgb[..., 0] < 45) & (alpha > 0.4)
    # 青色横梁：只用高饱和核心，避免把光晕一起吞进来
    cyan = (rgb[..., 2] - rgb[..., 0] > 45) & (rgb[..., 2] > 165) & (alpha > 0.4)
    return alpha.astype(np.float32), _smooth_mask(white, 3), _smooth_mask(cyan, 2)


def flat_frame(size: int, alpha, white, cyan) -> Image.Image:
    """生成指定尺寸的扁平版（保留轮廓，去掉斜面/光晕/投影）。"""
    box = (size, size)
    tile_a = _crisp(
        np.array(
            Image.fromarray((alpha * 255).astype("uint8")).resize(box, Image.LANCZOS)
        ).astype(np.float32)
        / 255.0,
        1.2,
    )
    white_a = _crisp(
        np.array(
            Image.fromarray((white * 255).astype("uint8")).resize(box, Image.LANCZOS)
        ).astype(np.float32)
        / 255.0,
        1.8,
    )
    cyan_a = _crisp(
        np.array(
            Image.fromarray((cyan * 255).astype("uint8")).resize(box, Image.LANCZOS)
        ).astype(np.float32)
        / 255.0,
        1.8,
    )

    rgb = np.broadcast_to(np.array(TILE_RGB, np.float32), (size, size, 3)).copy()
    out_a = tile_a.copy()
    rgb, out_a = _over(
        rgb, out_a, np.broadcast_to(np.array(CYAN_RGB, np.float32), (size, size, 3)), cyan_a
    )
    rgb, out_a = _over(
        rgb, out_a, np.broadcast_to(np.array(WHITE_RGB, np.float32), (size, size, 3)), white_a
    )
    arr = np.dstack([np.clip(rgb, 0, 255), out_a * 255]).astype("uint8")
    return Image.fromarray(arr, "RGBA")


def frame_at(size: int, master: Image.Image, flat, alpha) -> Image.Image:
    if size <= FLAT_MAX:
        return flat[size]
    if size <= 1024:
        return master.convert("RGBA").resize((size, size), Image.LANCZOS)
    raise ValueError(f"unsupported size {size}")


def dib_bytes(img: Image.Image) -> bytes:
    """32bpp DIB：BITMAPINFOHEADER + 自下而上的 BGRA + 全零 AND 掩码。"""
    size = img.size[0]
    bgra = img.convert("RGBA").transpose(Image.FLIP_TOP_BOTTOM).tobytes("raw", "BGRA")
    header = struct.pack("<IiiHHIIiiII", 40, size, size * 2, 1, 32, 0, len(bgra), 0, 0, 0, 0)
    and_row = ((size + 31) // 32) * 4
    return header + bgra + b"\x00" * (and_row * size)


def write_ico(path: Path, frames: dict[int, Image.Image]) -> None:
    entries = []
    payload = b""
    offset = 6 + 16 * len(frames)
    for size in sorted(frames):
        img = frames[size]
        if size >= 256:
            buf = BytesIO()
            img.save(buf, "PNG")
            data = buf.getvalue()
        else:
            data = dib_bytes(img)
        w = 0 if size >= 256 else size
        entries.append(struct.pack("<BBBBHHII", w, w, 0, 0, 1, 32, len(data), offset + len(payload)))
        payload += data
    path.write_bytes(struct.pack("<HHH", 0, 1, len(frames)) + b"".join(entries) + payload)


def main() -> None:
    master = Image.open(MASTER).convert("RGBA")
    if master.size != (1024, 1024):
        raise SystemExit(f"母版必须是 1024x1024，实际 {master.size}")

    alpha, white, cyan = build_masks(master)
    flat = {s: flat_frame(s, alpha, white, cyan) for s in range(16, FLAT_MAX + 1, 1)}

    write_ico(ICON_DIR / "icon.ico", {s: frame_at(s, master, flat, alpha) for s in ICO_SIZES})

    for name, size in PNG_SIZES.items():
        frame_at(size, master, flat, alpha).save(ICON_DIR / name)

    print(f"icon.ico -> {len(ICO_SIZES)} 档: {ICO_SIZES}")
    print(f"PNG -> {len(PNG_SIZES)} 个（扁平 <= {FLAT_MAX}px，其余用母版）")


if __name__ == "__main__":
    main()
