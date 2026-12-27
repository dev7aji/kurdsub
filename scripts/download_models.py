#!/usr/bin/env python3
"""Download Whisper and NLLB-200 models once, convert NLLB to CT2 INT8.

Run this during installation (network required once). After it completes the
worker can run fully offline with WHISPER_LOCAL_ONLY=true and
NLLB_LOCAL_ONLY=true.
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.config import settings  # noqa: E402

LOG = logging.getLogger("undertone.models")


def download_whisper(model_name: str) -> None:
    from faster_whisper import WhisperModel

    settings.whisper_download_root.mkdir(parents=True, exist_ok=True)
    LOG.info("Downloading/verifying faster-whisper model '%s' into %s", model_name, settings.whisper_download_root)
    # local_files_only=False is intentional: this is the one-time online install step.
    WhisperModel(
        model_name,
        device="cpu",
        compute_type="int8",
        cpu_threads=1,
        download_root=str(settings.whisper_download_root),
        local_files_only=False,
    )
    LOG.info("faster-whisper model is ready.")


def prepare_nllb(force: bool = False, variant: str = settings.nllb_variant) -> None:
    output_dir = settings.nllb_dir(variant)
    repo = settings.nllb_hf_model if variant == settings.nllb_variant else f"facebook/nllb-200-distilled-{variant.upper()}"
    if repo == "facebook/nllb-200-distilled-1.3B":
        from app.model_manager import download_quantized_nllb
        LOG.info("Installing pre-quantized NLLB-200 1.3B INT8 in %s", output_dir)
        download_quantized_nllb(output_dir, force)
        return
    from ctranslate2.converters import TransformersConverter
    from transformers import AutoTokenizer

    model_bin = output_dir / "model.bin"
    # A complete 600M INT8 CT2 model is hundreds of MB. A tiny model.bin means a
    # previous conversion was interrupted, so force a clean reconversion.
    min_model_bytes = 50 * 1024 * 1024
    if model_bin.is_file() and not force:
        if model_bin.stat().st_size >= min_model_bytes:
            LOG.info("CTranslate2 NLLB model already exists at %s; skipping conversion.", output_dir)
        else:
            LOG.warning("Found an incomplete CT2 model at %s; reconverting.", output_dir)
            force = True
    if force or not model_bin.is_file():
        if force and output_dir.exists():
            LOG.warning("Removing existing CT2 model directory %s before conversion.", output_dir)
            import shutil

            shutil.rmtree(output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        LOG.info("Converting %s to CTranslate2 INT8 at %s", repo, output_dir)
        LOG.info("This step downloads the model weights and may use significant RAM/disk once.")
        converter = TransformersConverter(repo, low_cpu_mem_usage=True)
        converter.convert(str(output_dir), quantization="int8", force=True)

    # Copy tokenizer assets next to model.bin so the worker can load the
    # tokenizer offline from the CT2 directory.
    tokenizer = AutoTokenizer.from_pretrained(
        repo,
        src_lang=settings.source_lang,
        tgt_lang=settings.target_lang,
    )
    tokenizer.save_pretrained(str(output_dir))
    LOG.info("NLLB tokenizer saved. CT2 INT8 model ready at %s", output_dir)


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare KurdSub CPU models")
    parser.add_argument("--whisper-model", default=settings.whisper_model, help="tiny/base/small/small.en (default from env)")
    parser.add_argument("--force", action="store_true", help="Reconvert NLLB even if model.bin exists")
    parser.add_argument("--skip-whisper", action="store_true")
    parser.add_argument("--skip-nllb", action="store_true")
    parser.add_argument("--nllb-model", choices=("600m", "1.3b"), default=settings.nllb_variant)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings.ensure_directories()
    try:
        if not args.skip_whisper:
            download_whisper(args.whisper_model)
        if not args.skip_nllb:
            prepare_nllb(force=args.force, variant=args.nllb_model)
    except Exception as exc:
        LOG.exception("Model preparation failed: %s", exc)
        return 1
    LOG.info("All requested models are ready for offline CPU use.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
