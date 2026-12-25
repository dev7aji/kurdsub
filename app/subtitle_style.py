"""Shared subtitle layout for positionable, timed libass overlays."""
from __future__ import annotations

import json
import math
import re
import unicodedata
from pathlib import Path

SCHEMA = json.loads((Path(__file__).resolve().parents[1] / "assets" / "subtitle-style.json").read_text(encoding="utf-8"))


def normalize_style(raw: dict) -> dict:
    result = {}
    raw = raw if isinstance(raw, dict) else {}
    for key, rule in SCHEMA.items():
        value = raw.get(key)
        if isinstance(rule, bool):
            result[key] = value if isinstance(value, bool) else rule
        elif isinstance(rule, str):
            result[key] = value if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value) else rule
        elif isinstance(rule[0], str):
            result[key] = value if value in rule else rule[0]
        else:
            start, minimum, maximum, _ = rule
            result[key] = min(maximum, max(minimum, value)) if type(value) in (int, float) and math.isfinite(value) else start
    return result


def line_units(text: str) -> float:
    return sum(0 if unicodedata.category(char).startswith("M") else
               .34 if char == " " else .65 if ord(char) >= 0x600 else .58 for char in text)


def layout_lines(text: str, size: float, spacing: float, limit: float) -> list:
    lines = []
    for paragraph in text.strip().splitlines():
        line = ""
        for word in paragraph.split():
            candidate = f"{line} {word}" if line else word
            if line and line_units(candidate) * size + len(candidate) * spacing > limit:
                lines.append(line)
                line = word
            else:
                line = candidate
        if line:
            lines.append(line)
    return lines


def ass_color(hex_color: str, alpha: int = 0) -> str:
    return f"&H{alpha:02X}{hex_color[5:7]}{hex_color[3:5]}{hex_color[1:3]}".upper()


def _placement(style: dict, x: float, y: float, duration_ms: int) -> str:
    effect = style["effect"]
    transition = min(220, duration_ms // 2)
    if effect == "slide":
        return rf"\move({x:.2f},{y + 28:.2f},{x:.2f},{y:.2f},0,{transition})"
    pos = rf"\pos({x:.2f},{y:.2f})"
    if effect == "fade":
        fade = min(200, duration_ms // 2)
        return pos + rf"\fad({fade},{fade})"
    if effect == "pop":
        return pos + rf"\fscx88\fscy88\t(0,{transition},\fscx100\fscy100)"
    return pos


def _rounded_box(width: float, height: float, radius: float) -> str:
    w, h = round(width), round(height)
    r = min(round(radius), w // 2, h // 2)
    if r == 0:
        return f"m 0 0 l {w} 0 {w} {h} 0 {h} 0 0"
    q = round(r * .55228475)
    return (f"m {r} 0 l {w-r} 0 b {w-r+q} 0 {w} {r-q} {w} {r} "
            f"l {w} {h-r} b {w} {h-r+q} {w-r+q} {h} {w-r} {h} "
            f"l {r} {h} b {r-q} {h} 0 {h-r+q} 0 {h-r} "
            f"l 0 {r} b 0 {r-q} {r-q} 0 {r} 0")


def _timed_text(text, effect, duration_ms, offset, word_count, highlight, escape):
    if effect not in ("reveal", "karaoke"):
        return escape(text)
    parts = []
    for index, word in enumerate(text.split()):
        at = round((offset + index) / word_count * duration_ms * (.65 if effect == "reveal" else 1))
        if effect == "reveal":
            tag = rf"\alpha&HFF&\t({at},{at+1},\alpha&H00&)" if at else r"\alpha&H00&"
        else:
            tag = rf"\t({at},{at+1},\1c{highlight}&)" if at else rf"\1c{highlight}&"
        parts.append("{" + tag + "}" + escape(word))
    return " ".join(parts)


def styled_ass(segments, raw_style, width, height, timestamp, escape) -> str:
    style = normalize_style(raw_style)
    style_name = "Caption"
    color = ass_color(style["color"])
    outline = ass_color(style["outlineColor"])
    shadow = ass_color(style["shadowColor"])
    highlight = ass_color(style["highlight"])[4:]
    highlight = "&H" + highlight
    box_color = ass_color(style["boxColor"], round(255 * (1 - style["opacity"] / 100)))
    bold = -1 if style["weight"] == "700" else 0
    x, y = width * style["x"] / 100, height * style["y"] / 100
    header = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {width}", f"PlayResY: {height}",
        "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: {style_name},{style['font']},{style['size']},{color},{color},{outline},{shadow},{bold},0,0,0,100,100,{style['spacing']},0,1,{style['outline']},0,8,0,0,0,1",
        "", "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    for cue in segments:
        selected = []
        if style["language"] != "english":
            selected.append((cue.get("ckb", ""), style["size"], "\u200f"))
        if style["language"] != "sorani":
            selected.append((cue.get("en", ""), style["size"] * (.72 if style["language"] == "both" else 1), "\u200e"))
        limit = width * .82 - 2 * style["padding"]
        lines = [(line, size, direction) for text, size, direction in selected
                 for line in layout_lines(str(text or ""), size, style["spacing"], limit)]
        if not lines:
            continue
        start = max(0, float(cue["start"]))
        end = max(start + .01, float(cue["end"]))
        duration = max(10, round((end - start) * 1000))
        cue_times = f"{timestamp(start)},{timestamp(end)},{style_name},,0,0,0,,"
        content_height = sum(size * style["lineHeight"] for _, size, _ in lines)
        if style["box"] and style["opacity"]:
            box_width = min(width * .92, max(line_units(line) * size + len(line) * style["spacing"]
                                           for line, size, _ in lines) + style["padding"] * 2)
            drawing = _rounded_box(box_width, content_height + style["padding"] * 2, style["radius"])
            box_tags = _placement(style, x, y, duration) + rf"\an5\bord0\shad0\1c&H{box_color[4:]}&\1a&H{box_color[2:4]}&\p1"
            header.append(f"Dialogue: 0,{cue_times}{{{box_tags}}}{drawing}")
        line_y = y - content_height / 2
        total_words = sum(len(line.split()) for line, _, _ in lines)
        offset = 0
        for line, size, direction in lines:
            row_height = size * style["lineHeight"]
            anchor_y = line_y + (row_height - size) / 2
            tag = _placement(style, x, anchor_y, duration) + rf"\an8\fs{size:.1f}"
            text = direction + _timed_text(line, style["effect"], duration, offset, total_words, highlight, escape)
            if style["shadow"]:
                shadow_pos = _placement(style, x, anchor_y + style["shadow"], duration)
                shadow_tag = shadow_pos + rf"\an8\fs{size:.1f}\bord0\1c&H{shadow[4:]}&\blur{style['blur']}"
                shadow_text = direction + _timed_text(line, "reveal" if style["effect"] == "reveal" else "none",
                                                      duration, offset, total_words, highlight, escape)
                header.append(f"Dialogue: 1,{cue_times}{{{shadow_tag}}}{shadow_text}")
            header.append(f"Dialogue: 2,{cue_times}{{{tag}}}{text}")
            offset += len(line.split())
            line_y += row_height
    return "\n".join(header) + "\n"
