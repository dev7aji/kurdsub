"""Audio/video normalization, subtitle burn-in, transcription, translation, and exports.

Every function is isolated and raises ``PipelineError`` with a machine-readable
code and pipeline stage so the worker can mark jobs failed cleanly without
crashing the process.
"""

from __future__ import annotations

import json
import logging
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence

from .config import settings
from .models import ModelError, TranslationEngine, WhisperEngine

LOG = logging.getLogger(__name__)
BOM = "\ufeff"
RTL_START = "\u2067"  # RIGHT-TO-LEFT ISOLATE
RTL_END = "\u2069"    # POP DIRECTIONAL ISOLATE
VIDEO_EXTENSIONS = {"mp4", "mkv", "mov", "webm"}
BURN_FONT_FAMILY = "Noto Sans Arabic"

ProgressCallback = Optional[Callable[[float], None]]


def is_video_extension(extension: Optional[str]) -> bool:
    """Return True when the extension is a supported video container."""
    return str(extension or "").strip().lower().lstrip(".") in VIDEO_EXTENSIONS


class PipelineError(RuntimeError):
    def __init__(self, message: str, code: str = "PIPELINE_ERROR", stage: Optional[str] = None) -> None:
        super().__init__(message)
        self.code = code
        self.stage = stage

    def as_dict(self) -> Dict[str, Any]:
        return {"code": self.code, "message": str(self), "stage": self.stage}


# ---------------------------------------------------------------- audio prep
def normalize_audio_with_ffmpeg(
    input_path: str | Path,
    output_path: str | Path,
    ffmpeg_bin: Optional[str] = None,
    timeout_sec: Optional[int] = None,
) -> Path:
    """Convert any supported input to 16 kHz mono PCM s16le WAV with FFmpeg."""
    source = Path(input_path)
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)

    if not source.is_file():
        raise PipelineError(f"Uploaded file was not found on disk: {source.name}", "INPUT_MISSING", "normalizing")

    binary = ffmpeg_bin or settings.ffmpeg_bin
    timeout = int(timeout_sec or settings.ffmpeg_timeout_sec)
    command = [
        binary,
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        str(source),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        "-f",
        "wav",
        str(target),
    ]

    LOG.info("Normalizing audio with FFmpeg: %s -> %s", source.name, target.name)
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise PipelineError(
            f"FFmpeg binary '{binary}' was not found. Install ffmpeg on the server.",
            "FFMPEG_NOT_FOUND",
            "normalizing",
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise PipelineError(
            f"FFmpeg timed out after {timeout}s while normalizing this file.",
            "FFMPEG_TIMEOUT",
            "normalizing",
        ) from exc
    except OSError as exc:
        raise PipelineError(f"Could not run FFmpeg: {exc}", "FFMPEG_FAILED", "normalizing") from exc

    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        if len(detail) > 1500:
            detail = detail[-1500:]
        raise PipelineError(
            "FFmpeg could not read/normalize this audio file. It may be corrupted or use an unsupported codec."
            + (f" Details: {detail}" if detail else ""),
            "AUDIO_NORMALIZATION_FAILED",
            "normalizing",
        )

    if not target.is_file() or target.stat().st_size <= 0:
        raise PipelineError(
            "FFmpeg produced an empty WAV file. The uploaded audio may contain no decodable stream.",
            "AUDIO_NORMALIZATION_FAILED",
            "normalizing",
        )
    return target


def ffmpeg_status(ffmpeg_bin: Optional[str] = None) -> Dict[str, Any]:
    """Return cached-friendly FFmpeg availability/version details for /health."""
    binary = ffmpeg_bin or settings.ffmpeg_bin
    try:
        result = subprocess.run(
            [binary, "-version"],
            capture_output=True,
            text=True,
            timeout=8,
            check=False,
        )
        if result.returncode != 0:
            return {"available": False, "binary": binary, "version": None, "error": (result.stderr or "").strip()[:300]}
        first_line = (result.stdout or "").splitlines()[0] if result.stdout else ""
        return {"available": True, "binary": binary, "version": first_line.strip(), "error": None}
    except Exception as exc:
        return {"available": False, "binary": binary, "version": None, "error": f"{type(exc).__name__}: {exc}"}


# ---------------------------------------------------------------- STT / NLLB
def transcribe_english_whisper(
    audio_path: str | Path,
    whisper_engine: WhisperEngine,
    progress_cb: ProgressCallback = None,
) -> Dict[str, Any]:
    try:
        return whisper_engine.transcribe(str(audio_path), progress_cb=progress_cb)
    except ModelError as exc:
        raise PipelineError(str(exc), exc.code, "transcribing") from exc
    except Exception as exc:
        raise PipelineError(f"English transcription failed: {exc}", "TRANSCRIPTION_FAILED", "transcribing") from exc


def translate_en_to_ckb_nllb(
    texts: Sequence[str],
    translation_engine: TranslationEngine,
    batch_size: Optional[int] = None,
    progress_cb: ProgressCallback = None,
) -> List[str]:
    if not texts:
        return []
    try:
        translations = translation_engine.translate(
            texts,
            batch_size=batch_size,
            progress_cb=progress_cb,
        )
    except ModelError as exc:
        raise PipelineError(str(exc), exc.code, "translating") from exc
    except Exception as exc:
        raise PipelineError(
            f"NLLB-200 translation failed: {exc}",
            "TRANSLATION_FAILED",
            "translating",
        ) from exc

    if len(translations) != len(texts):
        raise PipelineError(
            f"Translation returned {len(translations)} lines for {len(texts)} input lines.",
            "TRANSLATION_COUNT_MISMATCH",
            "translating",
        )
    return translations


def merge_transcript_translations(
    transcript: Dict[str, Any],
    translations: Sequence[str],
) -> List[Dict[str, Any]]:
    source_segments = transcript.get("segments") or []
    merged: List[Dict[str, Any]] = []
    for index, (segment, ckb) in enumerate(zip(source_segments, translations), start=1):
        start = max(0.0, float(segment.get("start", 0.0)))
        end = max(start, float(segment.get("end", start)))
        merged.append(
            {
                "id": index,
                "start": round(start, 3),
                "end": round(end, 3),
                "en": str(segment.get("text", "")).strip(),
                "ckb": str(ckb or "").strip(),
            }
        )
    return merged


# ------------------------------------------------------------------ exports
def wrap_rtl(text: str) -> str:
    """Isolate Sorani text so its punctuation/digits render correctly in players."""
    return f"{RTL_START}{str(text or '').strip()}{RTL_END}"


def format_timestamp(seconds: float, separator: str = ".") -> str:
    milliseconds = max(0, int(round(float(seconds) * 1000)))
    hours, milliseconds = divmod(milliseconds, 3_600_000)
    minutes, milliseconds = divmod(milliseconds, 60_000)
    secs, milliseconds = divmod(milliseconds, 1_000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}{separator}{milliseconds:03d}"


def export_subtitles(
    format: str,
    segments: Sequence[Dict[str, Any]],
    title: Optional[str] = None,
    audio_name: Optional[str] = None,
) -> bytes:
    """Serialize subtitles with UTF-8 BOM and RTL isolation for each format."""
    fmt = str(format or "").lower().lstrip(".")
    if fmt not in {"srt", "vtt", "txt", "json"}:
        raise ValueError(f"Unsupported export format: {format}")
    if not segments:
        raise ValueError("Cannot export subtitles: no segments were produced.")

    if fmt == "srt":
        blocks: List[str] = []
        for index, segment in enumerate(segments, start=1):
            ckb = wrap_rtl(segment.get("ckb") or segment.get("text", ""))
            blocks.append(str(index))
            blocks.append(
                f"{format_timestamp(segment.get('start', 0), ',')} --> "
                f"{format_timestamp(segment.get('end', 0), ',')}"
            )
            blocks.append(ckb)
            blocks.append("")
        content = BOM + "\n".join(blocks).rstrip() + "\n"
        return content.encode("utf-8")

    if fmt == "vtt":
        lines = [BOM + "WEBVTT", ""]
        for segment in segments:
            lines.append(
                f"{format_timestamp(segment.get('start', 0), '.')} --> "
                f"{format_timestamp(segment.get('end', 0), '.')}"
            )
            lines.append(wrap_rtl(segment.get("ckb") or segment.get("text", "")))
            lines.append("")
        return "\n".join(lines).rstrip().encode("utf-8") + b"\n"

    if fmt == "txt":
        lines = [BOM + (f"# {title}" if title else "# KurdSub subtitle transcript"), ""]
        for segment in segments:
            lines.append(
                f"[{format_timestamp(segment.get('start', 0), '.')} - "
                f"{format_timestamp(segment.get('end', 0), '.')}]"
            )
            lines.append(f"EN: {str(segment.get('en', '')).strip()}")
            lines.append(f"CKB: {wrap_rtl(segment.get('ckb') or segment.get('text', ''))}")
            lines.append("")
        return "\n".join(lines).rstrip().encode("utf-8") + b"\n"

    payload = {
        "title": title or "KurdSub subtitles",
        "audioName": audio_name or None,
        "sourceLanguage": "en",
        "targetLanguage": "ckb_Arab",
        "encoding": "UTF-8",
        "rtlIsolated": True,
        "segments": [
            {
                "id": index,
                "start": round(float(segment.get("start", 0)), 3),
                "end": round(float(segment.get("end", 0)), 3),
                "en": str(segment.get("en", "")).strip(),
                "ckb": wrap_rtl(segment.get("ckb") or segment.get("text", "")),
            }
            for index, segment in enumerate(segments, start=1)
        ],
    }
    return (BOM + json.dumps(payload, ensure_ascii=False, indent=2)).encode("utf-8")


def export_media_type(format: str) -> str:
    return {
        "srt": "application/x-subrip; charset=utf-8",
        "vtt": "text/vtt; charset=utf-8",
        "txt": "text/plain; charset=utf-8",
        "json": "application/json; charset=utf-8",
        "mp4": "video/mp4",
    }.get(str(format).lower(), "application/octet-stream")


# ------------------------------------------------- burned-in video subtitles
def _format_ass_timestamp(seconds: Any) -> str:
    """ASS timestamps use centiseconds: H:MM:SS.cc."""
    total_cs = max(0, int(round(float(seconds or 0) * 100)))
    hours, remainder = divmod(total_cs, 360000)
    minutes, remainder = divmod(remainder, 6000)
    secs, centis = divmod(remainder, 100)
    return f"{hours}:{minutes:02d}:{secs:02d}.{centis:02d}"


def _escape_ass_text(text: Any) -> str:
    """Make arbitrary subtitle text safe for an ASS Dialogue line."""
    raw = str(text or "")
    raw = raw.replace(RTL_START, "").replace(RTL_END, "").replace(BOM, "")
    raw = raw.replace("\r\n", "\n").replace("\r", "\n")
    raw = "".join(ch for ch in raw if ch == "\n" or ord(ch) >= 32)
    # Braces start ASS override blocks and backslashes start ASS escapes.
    raw = raw.replace("\\", "\uff3c").replace("{", "\uff5b").replace("}", "\uff5d")
    return raw.replace("\n", "\\N").strip()


def build_ass_subtitles(
    segments: Sequence[Dict[str, Any]],
    *,
    font_family: str = BURN_FONT_FAMILY,
    font_size: int = 46,
    play_res_x: int = 1280,
    play_res_y: int = 720,
    subtitle_style: Optional[Dict[str, Any]] = None,
) -> str:
    """Build a styled ASS script for RTL Kurdish Sorani burned-in captions."""
    if subtitle_style is not None:
        from .subtitle_style import styled_ass

        return styled_ass(segments, subtitle_style, play_res_x, play_res_y, _format_ass_timestamp, _escape_ass_text)
    styles = (
        "Style: Sorani,"
        f"{font_family},{font_size},"
        "&H00FFFFFF,&H000000FF,&H00101010,&H80000000,"
        "0,0,0,0,100,100,0,0,1,3,1,2,60,60,52,1"
    )
    header = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {play_res_x}",
        f"PlayResY: {play_res_y}",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "YCbCr Matrix: TV.709",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
        "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        styles,
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    events = []
    for segment in segments or []:
        text = _escape_ass_text(segment.get("ckb") if isinstance(segment, dict) else "")
        if not text:
            continue
        start = max(0.0, float(segment.get("start", 0) or 0))
        end = max(start, float(segment.get("end", start) or start))
        if end <= start:
            end = start + 0.5
        events.append(
            f"Dialogue: 0,{_format_ass_timestamp(start)},{_format_ass_timestamp(end)},"
            f"Sorani,,0,0,0,,{text}"
        )
    return "\n".join(header + events) + "\n"


def _stage_burn_fonts(work_dir: Path, fonts_dir: Optional[Path]) -> bool:
    """Copy bundled fonts next to the ASS script so libass finds them reliably.

    Using a relative ``fontsdir`` avoids FFmpeg filter escaping issues with
    drive letters, spaces, or quotes in absolute font paths on Windows/Linux.
    """
    source = Path(fonts_dir) if fonts_dir else Path(settings.fonts_dir)
    if not source.is_dir():
        return False
    target = work_dir / "fonts"
    target.mkdir(parents=True, exist_ok=True)
    copied = False
    for entry in source.iterdir():
        if entry.is_file() and entry.suffix.lower() in {".ttf", ".otf", ".ttc"}:
            shutil.copy2(entry, target / entry.name)
            copied = True
    return copied


def _subtitle_play_width(source: Path, ffmpeg_bin: str) -> int:
    ffmpeg_path = Path(shutil.which(ffmpeg_bin) or ffmpeg_bin)
    ffprobe = ffmpeg_path.with_name(f"ffprobe{ffmpeg_path.suffix}")
    try:
        probe = subprocess.run(
            [str(ffprobe), "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=width,height,sample_aspect_ratio:stream_side_data=rotation", "-of", "json", str(source)],
            capture_output=True, text=True, timeout=15, check=True,
        )
        stream = json.loads(probe.stdout)["streams"][0]
        ratio = stream["width"] / stream["height"]
        sar = str(stream.get("sample_aspect_ratio") or "1:1").split(":")
        if len(sar) == 2 and int(sar[0]) > 0 and int(sar[1]) > 0:
            ratio *= int(sar[0]) / int(sar[1])
        if any(abs(item.get("rotation", 0)) % 180 == 90 for item in stream.get("side_data_list", [])):
            ratio = 1 / ratio
        return max(1, round(720 * ratio))
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, IndexError, ZeroDivisionError):
        LOG.warning("Could not probe the source aspect ratio; using the standard 16:9 subtitle canvas.")
        return 1280


def burn_subtitles_into_video(
    input_path: str | Path,
    output_path: str | Path,
    segments: Sequence[Dict[str, Any]],
    *,
    title: Optional[str] = None,
    fonts_dir: Optional[str | Path] = None,
    ffmpeg_bin: Optional[str] = None,
    timeout_sec: Optional[int] = None,
    subtitle_style: Optional[Dict[str, Any]] = None,
) -> Path:
    """Burn Kurdish Sorani subtitles into a video with FFmpeg/libass as H.264/AAC MP4.

    Temporary subtitle/font files live in a per-export directory that is
    always removed before returning or raising.
    """
    source = Path(input_path)
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)

    if not source.is_file():
        raise PipelineError("The original video file was not found on disk.", "INPUT_MISSING", "exporting")

    binary = ffmpeg_bin or settings.ffmpeg_bin
    play_width = _subtitle_play_width(source, binary) if subtitle_style is not None else 1280
    ass_text = build_ass_subtitles(segments, play_res_x=play_width, subtitle_style=subtitle_style)
    if "Dialogue:" not in ass_text:
        raise PipelineError(
            "Add subtitles in the selected language before exporting MP4.",
            "NO_SEGMENTS",
            "exporting",
        )

    timeout = int(timeout_sec or getattr(settings, "ffmpeg_burn_timeout_sec", 1800))
    work_dir = Path(tempfile.mkdtemp(prefix="kurdsub-burn-"))
    try:
        (work_dir / "subtitles.ass").write_text(ass_text, encoding="utf-8")
        video_filter = "ass=subtitles.ass"
        if _stage_burn_fonts(work_dir, Path(fonts_dir) if fonts_dir else None):
            video_filter += ":fontsdir=fonts"

        command = [
            binary,
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(source.resolve()),
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            video_filter,
            "-sn",
            "-dn",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-max_muxing_queue_size",
            "1024",
            "-movflags",
            "+faststart",
            str(target.resolve()),
        ]
        LOG.info("Burning Sorani subtitles into MP4: %s -> %s", source.name, target.name)
        try:
            result = subprocess.run(
                command,
                cwd=str(work_dir),
                capture_output=True,
                text=True,
                timeout=timeout,
                check=False,
            )
        except FileNotFoundError as exc:
            raise PipelineError(
                f"FFmpeg binary '{binary}' was not found. Install ffmpeg on the server.",
                "FFMPEG_NOT_FOUND",
                "exporting",
            ) from exc
        except subprocess.TimeoutExpired as exc:
            raise PipelineError(
                f"FFmpeg timed out after {timeout}s while burning in subtitles.",
                "FFMPEG_TIMEOUT",
                "exporting",
            ) from exc
        except OSError as exc:
            raise PipelineError(f"Could not run FFmpeg: {exc}", "FFMPEG_FAILED", "exporting") from exc

        if result.returncode != 0:
            detail = (result.stderr or result.stdout or "").strip()
            if len(detail) > 1500:
                detail = detail[-1500:]
            raise PipelineError(
                "FFmpeg could not burn subtitles into this video. It may be corrupted or use an unsupported codec."
                + (f" Details: {detail}" if detail else ""),
                "VIDEO_BURN_FAILED",
                "exporting",
            )
        if not target.is_file() or target.stat().st_size <= 0:
            raise PipelineError(
                "FFmpeg produced an empty MP4 file while burning in subtitles.",
                "VIDEO_BURN_FAILED",
                "exporting",
            )
        return target
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
