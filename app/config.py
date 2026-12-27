"""Runtime configuration for the KurdSub CPU worker.

All values come from environment variables so the same code runs in local
development, systemd, and containers without edits. Paths default to the
worker install directory (the parent of ``app/``).
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import List, Tuple

WORKER_ROOT = Path(__file__).resolve().parent.parent


def _env_str(name: str, default: str) -> str:
    value = os.getenv(name)
    if value is None:
        return default
    value = value.strip()
    return value if value else default


def _env_path(name: str, default: Path) -> Path:
    value = os.getenv(name, "").strip()
    return Path(value).expanduser().resolve() if value else default


def _env_int(name: str, default: int, minimum: int | None = None, maximum: int | None = None) -> int:
    raw = os.getenv(name, "").strip()
    try:
        value = int(raw) if raw else default
    except ValueError:
        value = default
    if minimum is not None:
        value = max(minimum, value)
    if maximum is not None:
        value = min(maximum, value)
    return value


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name, "").strip().lower()
    if not raw:
        return default
    return raw in {"1", "true", "yes", "on"}


def _env_list(name: str, default: str) -> List[str]:
    raw = os.getenv(name, "").strip()
    source = raw if raw else default
    return [item.strip() for item in source.split(",") if item.strip()]


class Settings:
    """Immutable-ish settings object created once at process start."""

    def __init__(self) -> None:
        self.app_name = "KurdSub CPU AI Worker"
        self.version = "1.0.0"
        self.worker_root = WORKER_ROOT

        # Filesystem layout
        self.data_dir = _env_path("WORKER_DATA_DIR", WORKER_ROOT / "worker_data")
        self.upload_dir = self.data_dir / "uploads"
        self.jobs_file = self.data_dir / "jobs.json"
        self.models_dir = _env_path("WORKER_MODELS_DIR", WORKER_ROOT / "models")
        self.whisper_download_root = _env_path("WHISPER_DOWNLOAD_ROOT", self.models_dir / "whisper")
        self.nllb_variant = _env_str("NLLB_VARIANT", "1.3b").lower()
        if self.nllb_variant not in {"600m", "1.3b"}:
            raise ValueError("NLLB_VARIANT must be 600m or 1.3b")
        self.nllb_ct2_dir = self.nllb_dir(self.nllb_variant)
        self.hf_home = _env_path("HF_HOME", self.models_dir / "hf-cache")

        # Hugging Face offline caches. Set before transformers/huggingface_hub import.
        # A blank HF_HOME in .env must still resolve to the local models cache.
        if not os.environ.get("HF_HOME"):
            os.environ["HF_HOME"] = str(self.hf_home)
        os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
        os.environ.setdefault("PYTHONUNBUFFERED", "1")

        # Upload / API security
        self.max_upload_mb = _env_int("MAX_UPLOAD_MB", 100, 1, 4096)
        self.max_upload_bytes = self.max_upload_mb * 1024 * 1024
        self.allowed_extensions: Tuple[str, ...] = tuple(
            ext.lower().lstrip(".") for ext in _env_list(
                "ALLOWED_AUDIO_EXTENSIONS",
                "mp3,wav,m4a,aac,flac,ogg,mp4,mkv,mov,webm",
            )
        )
        self.api_token = os.getenv("WORKER_API_TOKEN", "").strip()
        self.cors_origins: Tuple[str, ...] = tuple(
            _env_list("CORS_ORIGINS", "http://localhost:4173,http://127.0.0.1:4173")
        )
        self.log_level = _env_str("WORKER_LOG_LEVEL", "INFO").upper()
        self.max_jobs_retained = _env_int("MAX_JOBS_RETAINED", 200, 10, 10000)

        # FFmpeg normalization and burned-in subtitle export
        self.ffmpeg_bin = _env_str("FFMPEG_BIN", "ffmpeg")
        self.ffmpeg_timeout_sec = _env_int("FFMPEG_TIMEOUT_SEC", 900, 30, 3600)
        self.ffmpeg_burn_timeout_sec = _env_int("FFMPEG_BURN_TIMEOUT_SEC", 1800, 60, 14400)
        self.fonts_dir = _env_path("SUBTITLE_FONTS_DIR", WORKER_ROOT / "assets" / "fonts")
        self.export_tmp_dir = _env_path("EXPORT_TMP_DIR", Path(tempfile.gettempdir()))

        # faster-whisper (CPU INT8). The worker is intentionally CPU-only:
        # device is always "cpu" even if a GPU is present.
        self.whisper_model = _env_str("WHISPER_MODEL", "small.en")
        self.whisper_device = "cpu"
        self.whisper_compute_type = _env_str("WHISPER_COMPUTE_TYPE", "int8")
        self.whisper_cpu_threads = _env_int(
            "WHISPER_CPU_THREADS",
            max(1, min(4, os.cpu_count() or 2)),
            1,
            32,
        )
        self.whisper_beam_size = _env_int("WHISPER_BEAM_SIZE", 3, 1, 10)
        self.whisper_vad_filter = _env_bool("WHISPER_VAD_FILTER", True)
        self.whisper_local_only = _env_bool("WHISPER_LOCAL_ONLY", True)

        # NLLB-200 translation (CTranslate2 INT8 primary; transformers fallback)
        self.source_lang = "eng_Latn"
        self.target_lang = "ckb_Arab"
        self.nllb_hf_model = _env_str("NLLB_HF_MODEL", f"facebook/nllb-200-distilled-{self.nllb_variant.upper()}")
        self.nllb_local_only = _env_bool("NLLB_LOCAL_ONLY", True)
        self.nllb_batch_size = _env_int("NLLB_BATCH_SIZE", 8, 1, 64)
        self.nllb_max_input_tokens = _env_int("NLLB_MAX_INPUT_TOKENS", 512, 32, 1024)
        self.nllb_max_decoding_tokens = _env_int("NLLB_MAX_DECODING_TOKENS", 512, 32, 1024)
        self.nllb_beam_size = _env_int("NLLB_BEAM_SIZE", 3, 1, 10)
        self.translation_threads = _env_int(
            "TRANSLATION_THREADS",
            max(1, min(4, os.cpu_count() or 2)),
            1,
            32,
        )
        self.allow_transformers_fallback = _env_bool("NLLB_ALLOW_TRANSFORMERS_FALLBACK", False)

        # Keep OpenMP/threads predictable on small VPS instances.
        os.environ.setdefault("OMP_NUM_THREADS", str(self.translation_threads))
        os.environ.setdefault("MKL_NUM_THREADS", str(self.translation_threads))

    def nllb_dir(self, variant: str) -> Path:
        path = self.models_dir / f"nllb-200-distilled-{variant}-int8"
        return _env_path("NLLB_CT2_MODEL_DIR", path) if variant == self.nllb_variant else path

    def ensure_directories(self) -> None:
        for directory in (
            self.data_dir,
            self.upload_dir,
            self.models_dir,
            self.whisper_download_root,
            self.nllb_ct2_dir,
            self.hf_home,
        ):
            directory.mkdir(parents=True, exist_ok=True)

    def public_summary(self) -> dict:
        """Safe settings exposed by /api/health (never includes API token)."""
        return {
            "max_upload_mb": self.max_upload_mb,
            "allowed_extensions": list(self.allowed_extensions),
            "whisper_model": self.whisper_model,
            "whisper_device": self.whisper_device,
            "whisper_compute_type": self.whisper_compute_type,
            "nllb_model": self.nllb_hf_model,
            "source_lang": self.source_lang,
            "target_lang": self.target_lang,
            "nllb_batch_size": self.nllb_batch_size,
            "max_jobs_retained": self.max_jobs_retained,
        }


settings = Settings()
