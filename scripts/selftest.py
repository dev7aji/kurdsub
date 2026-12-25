#!/usr/bin/env python3
"""One-time model smoke test used by install.sh before services start.

Verifies:
- faster-whisper loads on CPU and can run on a synthetic WAV (silence may yield no speech).
- NLLB-200 loads and translates a short English sentence to ckb_Arab.
- All four subtitle exporters include a UTF-8 BOM and RTL isolation.
- Bundled Noto Sans Arabic / Vazirmatn fonts exist and the ASS burn-in script is valid.
- Sorani normalization, sentence-fragment merging, glossary enforcement, and styled
  ASS burn-in (position, font, box, karaoke, fade, clamping) behave as expected.
"""

from __future__ import annotations

import argparse
import logging
import math
import struct
import sys
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.config import settings  # noqa: E402
from app.models import ModelError, TranslationEngine, WhisperEngine  # noqa: E402
from app.pipeline import build_ass_subtitles, export_subtitles  # noqa: E402
from app.sorani_postprocess import (  # noqa: E402
    merge_sentence_fragments,
    normalize_sorani,
    translate_with_glossary,
)

LOG = logging.getLogger("undertone.selftest")
BOM = b"\xef\xbb\xbf"


def make_test_wav(path: Path) -> None:
    sample_rate = 16000
    seconds = 2
    samples = []
    for index in range(sample_rate * seconds):
        value = int(1200 * math.sin(2 * math.pi * 220 * index / sample_rate))
        samples.append(struct.pack("<h", value))
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(b"".join(samples))


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify KurdSub CPU models and RTL exports")
    parser.add_argument("--skip-whisper", action="store_true", help="Skip Whisper load/transcription test")
    parser.add_argument("--skip-translation", action="store_true", help="Skip NLLB translation test")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings.ensure_directories()
    failures = []

    if not args.skip_whisper:
        LOG.info("Testing faster-whisper '%s' on CPU...", settings.whisper_model)
        whisper = WhisperEngine()
        if not whisper.load():
            failures.append(f"Whisper failed to load: {whisper.error}")
        else:
            tone_path = settings.data_dir / "selftest-tone.wav"
            try:
                make_test_wav(tone_path)
                result = whisper.transcribe(str(tone_path))
                LOG.info("Whisper produced %d segment(s) on the synthetic tone.", len(result.get("segments", [])))
            except ModelError as exc:
                if exc.code == "NO_SPEECH":
                    LOG.info("Whisper loaded correctly; synthetic tone contained no speech (expected).")
                else:
                    failures.append(f"Whisper inference failed: {exc}")
            except Exception as exc:
                failures.append(f"Whisper inference crashed: {exc}")
            finally:
                tone_path.unlink(missing_ok=True)

    if not args.skip_translation:
        LOG.info("Testing NLLB-200 translation (eng_Latn -> ckb_Arab)...")
        translation = TranslationEngine()
        if not translation.load():
            failures.append(f"NLLB failed to load: {translation.error}")
        else:
            try:
                outputs = translation.translate(["Hello, welcome to KurdSub. This is a local translation test."])
                sample = (outputs[0] if outputs else "").strip()
                if not any("\u0600" <= char <= "\u06ff" and char.isalpha() for char in sample):
                    failures.append("NLLB did not produce Arabic-script Kurdish for the English test sentence.")
                else:
                    LOG.info("NLLB sample: %s", sample[:180])
            except Exception as exc:
                failures.append(f"NLLB translation failed: {exc}")

    LOG.info("Testing UTF-8 BOM + RTL subtitle exports...")
    segments = [
        {"start": 0.0, "end": 1.5, "en": "Hello world.", "ckb": "سڵاو جیهان."},
        {"start": 1.5, "end": 3.0, "en": "Welcome to KurdSub.", "ckb": "بەخێربێن بۆ کوردسەب."},
    ]

    LOG.info("Checking bundled Noto Sans Arabic / Vazirmatn burn-in fonts and ASS script...")
    for font_name in (
        "NotoSansArabic-Regular.ttf",
        "NotoSansArabic-Bold.ttf",
        "Vazirmatn-Regular.ttf",
        "Vazirmatn-Bold.ttf",
    ):
        if not (settings.fonts_dir / font_name).is_file():
            failures.append(f"Bundled burn-in font is missing: {settings.fonts_dir / font_name}")
    ass_sample = build_ass_subtitles(segments)
    if "Dialogue:" not in ass_sample or "Noto Sans Arabic" not in ass_sample:
        failures.append("ASS burn-in script is missing Kurdish dialogue or the Noto Sans Arabic style.")

    LOG.info("Checking Sorani normalization, sentence merging, and glossary enforcement...")
    normalized = normalize_sorani("  سڵاو ي كة \u200f ")
    if normalized != "سڵاو ی کە" or "\u200f" in normalized:
        failures.append(f"Sorani normalization produced unexpected text: {normalized!r}")
    cleanup_cases = {
        "شكراً جزيلاً، كيف حالك؟": "زۆر سوپاس، چۆنی؟",
        "زۆر سوپاس زۆر سوپاس بۆ هەموو <unk>": "زۆر سوپاس بۆ هەموو",
        "سڵاو. سڵاو. بەخێر بێن": "سڵاو. بەخێربێن",
        "سڵاو\u064b\u0640 چۆنی !!": "سڵاو چۆنی!",
        "بەیانیت باش، 1,000 دینار؟": "بەیانیت باش، 1,000 دینار؟",
        "بە شێوەیەکی زۆر باشە": "زۆر باشە",
        "eng_Latn سڵاو ckb_Arab": "سڵاو",
        "\ufedb \ufef1": "ک ی",
    }
    for raw_text, expected in cleanup_cases.items():
        cleaned = normalize_sorani(raw_text)
        if cleaned != expected:
            failures.append(f"Sorani cleanup for {raw_text!r} produced {cleaned!r}, expected {expected!r}")
    transcript = merge_sentence_fragments({"segments": [
        {"start": 0.0, "end": 1.2, "text": "KurdSub translates"},
        {"start": 1.5, "end": 2.4, "text": "this full sentence."},
        {"start": 3.0, "end": 4.0, "text": "A new sentence starts here."},
    ]})
    merged_texts = [cue["text"] for cue in transcript["segments"]]
    if merged_texts != ["KurdSub translates this full sentence.", "A new sentence starts here."]:
        failures.append(f"Sentence fragment merging produced unexpected cues: {merged_texts!r}")

    def fake_translate(texts, _progress=None):
        return ["كوردسەب وزەی خۆر بەكاردەهێنێت." for _ in texts]

    glossary = [
        {"en": "KurdSub", "ckb": "كوردسەب"},
        {"en": "solar power", "ckb": "وزەی خۆر"},
    ]
    glossed = translate_with_glossary(["KurdSub uses solar power."], glossary, fake_translate)[0]
    if "کوردسەب" not in glossed or "وزەی خۆر" not in glossed or "ك" in glossed or "ي" in glossed:
        failures.append(f"Glossary/normalization post-processing failed: {glossed!r}")
    overridden = translate_with_glossary(
        ["what is"], [{"en": "what is", "ckb": "چیە"}],
        lambda texts, _progress=None: ["چیە"],
    )[0]
    if overridden != "چیە":
        failures.append(f"Glossary must override built-in phrase fixes: {overridden!r}")

    LOG.info("Checking styled ASS burn-in (position, font, box, karaoke, shadow, clamping)...")
    styled = build_ass_subtitles(
        segments,
        subtitle_style={
            "x": 30, "y": 70, "font": "Vazirmatn", "size": 48, "weight": "700",
            "color": "#ffeeaa", "highlight": "#00ff88", "box": True, "boxColor": "#102030",
            "opacity": 55, "radius": 12, "padding": 10, "outline": 2, "outlineColor": "#101010",
            "shadow": 3, "shadowColor": "#000000", "blur": 2, "language": "both",
            "effect": "karaoke",
        },
    )
    for needle in (
        "PlayResX: 1280", "PlayResY: 720", "Caption,Vazirmatn,48,&H00AAEEFF",
        r"\pos(384.00,504.00)", r"\p1", r"\t(", r"\1c&H88FF00&", r"\1c&H302010&",
        r"\1a&H73&", r"\blur2", "Hello world.",
    ):
        if needle not in styled:
            failures.append(f"Styled ASS burn-in is missing expected output: {needle!r}")
    clamped = build_ass_subtitles(
        segments,
        subtitle_style={"x": -5, "y": 200, "size": 500, "font": "Unknown", "effect": "bogus"},
    )
    if "Caption,Noto Sans Arabic,64," not in clamped or r"\pos(0.00,688.00)" not in clamped:
        failures.append("Subtitle style clamping/fallback failed in styled ASS output.")
    for fmt in ("srt", "vtt", "txt", "json"):
        try:
            payload = export_subtitles(fmt, segments, title="KurdSub self-test", audio_name="selftest.wav")
            if not payload.startswith(BOM):
                failures.append(f"{fmt.upper()} export is missing a UTF-8 BOM.")
            if any(mark.encode() not in payload for mark in ("\u2067", "\u2069")):
                failures.append(f"{fmt.upper()} export is missing RTL isolation characters.")
            if fmt == "json" and '"ckb_Arab"' not in payload.decode("utf-8"):
                failures.append("JSON export is missing the ckb_Arab target language.")
            LOG.info("%s export OK (%d bytes).", fmt.upper(), len(payload))
        except Exception as exc:
            failures.append(f"{fmt.upper()} export failed: {exc}")

    if failures:
        LOG.error("Self-test failed with %d issue(s):", len(failures))
        for failure in failures:
            LOG.error(" - %s", failure)
        return 1

    LOG.info("Self-test passed: models load, translate, and export RTL-safe subtitles.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
