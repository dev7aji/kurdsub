"""Model singletons for CPU-only transcription and translation.

Models are loaded exactly once per worker process and reused for every job.
CTranslate2 is the primary NLLB backend (INT8, low RAM); Transformers is an
optional CPU fallback when the CT2 model directory is unavailable or a batch
fails. No network calls are made at runtime by default (``*_LOCAL_ONLY=true``).
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence

from .config import settings
from .sorani_postprocess import timed_cues

LOG = logging.getLogger(__name__)

ProgressCallback = Optional[Callable[[float], None]]


class ModelError(RuntimeError):
    """Raised when a model is missing, cannot load, or fails inference."""

    def __init__(self, message: str, code: str = "MODEL_ERROR") -> None:
        super().__init__(message)
        self.code = code


class WhisperEngine:
    """faster-whisper English STT on CPU (INT8 + Silero VAD)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.model = None
        self.loaded = False
        self.error: Optional[str] = None
        self.model_name = settings.whisper_model
        self.display_name = settings.whisper_model
        self.model_path: Optional[str] = None
        self.device = settings.whisper_device
        self.compute_type = settings.whisper_compute_type

    def load(
        self,
        model_name: Optional[str] = None,
        display_name: Optional[str] = None,
        local_files_only: Optional[bool] = None,
    ) -> bool:
        """Load a faster-whisper model into RAM.

        Args:
            model_name: Model size name ("tiny"/"base"/"small") or a local path.
                        Defaults to the configured WHISPER_MODEL.
            display_name: Friendly name stored for status/UI.
            local_files_only: Override local-only behavior (defaults to config).
        """
        requested = str(model_name or settings.whisper_model).strip() or settings.whisper_model
        requested_display = str(display_name or requested).strip() or requested
        local_only = settings.whisper_local_only if local_files_only is None else bool(local_files_only)
        with self._lock:
            if self.loaded and self.model is not None and self.model_name == requested and self.display_name == requested_display:
                return True
            if self.model is not None:
                self._unload_locked()
            try:
                from faster_whisper import WhisperModel

                LOG.info(
                    "Loading faster-whisper model '%s' (device=%s, compute_type=%s, threads=%s, local_only=%s)",
                    requested,
                    self.device,
                    self.compute_type,
                    settings.whisper_cpu_threads,
                    local_only,
                )
                self.model = WhisperModel(
                    requested,
                    device=self.device,
                    compute_type=self.compute_type,
                    cpu_threads=settings.whisper_cpu_threads,
                    download_root=str(settings.whisper_download_root),
                    local_files_only=local_only,
                )
                self.model_name = requested
                self.display_name = requested_display
                self.model_path = requested
                self.loaded = True
                self.error = None
                LOG.info("faster-whisper model ready: %s", requested_display)
                return True
            except Exception as exc:  # keep API up; health/job errors will explain
                self.model = None
                self.loaded = False
                self.error = f"{type(exc).__name__}: {exc}"
                self.model_name = requested
                self.display_name = requested_display
                self.model_path = requested
                LOG.exception("Could not load faster-whisper model '%s'", requested)
                return False

    def _unload_locked(self) -> None:
        model = self.model
        self.model = None
        self.loaded = False
        # Drop reference; actual memory is freed when GC collects.
        del model

    def unload(self) -> None:
        """Unload the model from RAM (safe to call when idle)."""
        with self._lock:
            if self.model is None and not self.loaded:
                self.error = None
                return
            LOG.info("Unloading faster-whisper model '%s' from RAM.", self.display_name)
            try:
                self._unload_locked()
            except Exception:
                self.model = None
                self.loaded = False
            self.error = None

    def transcribe(self, audio_path: str, progress_cb: ProgressCallback = None) -> Dict[str, Any]:
        if not self.loaded and not self.load():
            raise ModelError(
                f"Whisper model is not available: {self.error}. Run scripts/download_models.py on the server.",
                "MODEL_NOT_LOADED",
            )

        vad_parameters = {"min_silence_duration_ms": 500, "speech_pad_ms": 200} if settings.whisper_vad_filter else None
        try:
            import numpy as np
            import wave

            # Whisper otherwise decodes the entire recording into RAM before VAD.
            def transcribe_window(samples):
                return self.model.transcribe(
                    samples,
                    language="en",
                    task="transcribe",
                    beam_size=settings.whisper_beam_size,
                    temperature=0.0,
                    vad_filter=settings.whisper_vad_filter,
                    vad_parameters=vad_parameters,
                    condition_on_previous_text=False,
                    word_timestamps=True,
                    without_timestamps=False,
                )

            language = "en"
            segments: List[Dict[str, Any]] = []
            with wave.open(audio_path, "rb") as recording:
                rate = recording.getframerate()
                duration = recording.getnframes() / rate
                while True:
                    offset = recording.tell() / rate
                    raw = recording.readframes(rate * 120)
                    if not raw:
                        break
                    samples = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
                    # Cut near a pause rather than through a word at exactly 120s.
                    # Seek back the unused tail so every input sample is consumed once.
                    if recording.tell() < recording.getnframes():
                        block = rate // 5
                        tail = samples[-50 * block:].reshape(50, block)
                        quiet = int(np.argmin(np.mean(tail * tail, axis=1)))
                        unused = (50 - quiet) * block - block // 2
                        recording.setpos(recording.tell() - unused)
                        samples = samples[:-unused]
                    window_end = round(recording.tell() / rate, 3)
                    window, _ = transcribe_window(samples)
                    for segment in window:
                        cues = timed_cues(segment.words or [], offset, window_end)
                        if not cues and segment.text.strip():
                            start = max(offset, round(offset + segment.start, 3))
                            end = min(window_end, round(offset + segment.end, 3))
                            if end > start:
                                cues = [{"start": start, "end": end, "text": segment.text.strip()}]
                        segments.extend(cues)
                        if progress_cb and duration and cues:
                            progress_cb(min(1.0, cues[-1]["end"] / duration))
                    if progress_cb and duration:
                        progress_cb(min(1.0, recording.tell() / rate / duration))

            if not segments:
                raise ModelError(
                    "No speech was detected in this audio file. Check that the recording contains English speech.",
                    "NO_SPEECH",
                )

            detected_duration = duration if duration > 0 else max(seg["end"] for seg in segments)
            LOG.info(
                "Whisper transcription complete: %d segment(s), %.1fs audio, language=%s",
                len(segments),
                detected_duration,
                language,
            )
            return {
                "segments": segments,
                "language": str(language),
                "duration": round(float(detected_duration), 3),
                "model": self.model_name,
            }
        except ModelError:
            raise
        except Exception as exc:
            raise ModelError(f"English transcription failed: {exc}", "TRANSCRIPTION_FAILED") from exc

    def status(self) -> Dict[str, Any]:
        return {
            "loaded": self.loaded,
            "model": self.display_name or self.model_name,
            "model_name": self.model_name,
            "model_path": self.model_path,
            "device": self.device,
            "compute_type": self.compute_type,
            "vad_filter": settings.whisper_vad_filter,
            "error": self.error,
        }


class TranslationEngine:
    """English -> Kurdish Sorani (ckb_Arab) NLLB-200 translation on CPU."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.loaded = False
        self.backend: Optional[str] = None
        self.error: Optional[str] = None
        self.ct2_error: Optional[str] = None
        self.hf_error: Optional[str] = None
        self.ct2 = None
        self.hf_model = None
        self.tokenizer = None
        self.hf_tokenizer = None
        self.ct2_dir = settings.nllb_ct2_dir
        self.hf_model_id = settings.nllb_hf_model

    # ------------------------------------------------------------------ load
    def load(self, ct2_dir: Optional[Path | str] = None, hf_model: Optional[str] = None, local_only: Optional[bool] = None) -> bool:
        requested_ct2_dir = Path(ct2_dir) if ct2_dir else settings.nllb_ct2_dir
        requested_hf = str(hf_model or settings.nllb_hf_model).strip() or settings.nllb_hf_model
        local = settings.nllb_local_only if local_only is None else bool(local_only)
        with self._lock:
            if self.loaded and self.ct2_dir.resolve() == requested_ct2_dir.resolve():
                return True
            if self.loaded or self.ct2 is not None or self.hf_model is not None:
                self._unload_locked()

            self.ct2_dir = requested_ct2_dir
            self.hf_model_id = requested_hf
            try:
                self._load_ctranslate2(requested_ct2_dir, requested_hf, local)
                self.backend = "ctranslate2"
                self.loaded = True
                self.error = None
                LOG.info("NLLB-200 CTranslate2 INT8 model ready at %s", requested_ct2_dir)
                return True
            except Exception as exc:
                self.ct2_error = f"{type(exc).__name__}: {exc}"
                self.ct2 = None
                LOG.warning("CTranslate2 NLLB model unavailable: %s", self.ct2_error)

            if settings.allow_transformers_fallback:
                try:
                    self._load_transformers(requested_hf, local)
                    self.backend = "transformers"
                    self.loaded = True
                    self.error = None
                    LOG.info("NLLB-200 Transformers CPU fallback ready (%s)", requested_hf)
                    return True
                except Exception as exc:
                    self.hf_error = f"{type(exc).__name__}: {exc}"
                    self.hf_model = None
                    LOG.error("Transformers NLLB fallback unavailable: %s", self.hf_error)

            self.loaded = False
            self.backend = None
            self.error = (
                "NLLB-200 translation model is not available. "
                f"CT2: {self.ct2_error or 'not configured'}. "
                f"Transformers fallback: {self.hf_error or 'disabled'}."
            )
            return False

    def _unload_locked(self) -> None:
        self.ct2 = None
        self.hf_model = None
        self.tokenizer = None
        self.hf_tokenizer = None
        self.loaded = False
        self.backend = None
        self.error = None
        self.ct2_error = None
        self.hf_error = None

    def unload(self) -> None:
        """Unload the translation model from RAM (safe to call when idle)."""
        with self._lock:
            if not self.loaded and self.ct2 is None and self.hf_model is None:
                self.error = None
                return
            LOG.info("Unloading NLLB translation model from RAM (%s).", self.ct2_dir)
            self._unload_locked()

    def _load_ctranslate2(self, model_dir: Path, hf_model: str, local_only: bool) -> None:
        import ctranslate2
        from tokenizers import Tokenizer

        model_file = model_dir / "model.bin"
        if not model_file.is_file():
            raise ModelError(
                f"CTranslate2 NLLB model not found at {model_dir}. "
                "Download it from Admin -> Settings (AI Model Manager) or run scripts/download_models.py.",
                "NLLB_CT2_MISSING",
            )

        translator = ctranslate2.Translator(
            str(model_dir),
            device="cpu",
            compute_type="int8",
            inter_threads=1,
            intra_threads=settings.translation_threads,
        )
        # Load the local fast tokenizer directly. No Transformers model or
        # Python copy of the 256k-entry vocabulary is needed for CT2.
        path = model_dir / "tokenizer.json"
        if path.is_file():
            tokenizer = Tokenizer.from_file(str(path))
        else:
            from transformers import AutoTokenizer
            tokenizer = AutoTokenizer.from_pretrained(
                str(model_dir) if (model_dir / "sentencepiece.bpe.model").exists() else hf_model,
                src_lang=settings.source_lang,
                tgt_lang=settings.target_lang,
                local_files_only=local_only,
            ).backend_tokenizer

        tokenizer.no_padding()
        tokenizer.no_truncation()
        for token in (settings.source_lang, settings.target_lang, "</s>"):
            if tokenizer.token_to_id(token) is None:
                raise ModelError(f"NLLB tokenizer is missing {token}.", "INVALID_TOKENIZER")
        self.ct2 = translator
        self.tokenizer = tokenizer

    def _load_transformers(self, hf_model: str, local_only: bool) -> None:
        if self.hf_model is not None:
            return
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

        torch.set_num_threads(settings.translation_threads)
        tokenizer = AutoTokenizer.from_pretrained(
            hf_model,
            src_lang=settings.source_lang,
            tgt_lang=settings.target_lang,
            local_files_only=local_only,
        )
        model = AutoModelForSeq2SeqLM.from_pretrained(
            hf_model,
            local_files_only=local_only,
        )
        model.to("cpu")
        model.eval()
        self.hf_model = model
        self.hf_tokenizer = tokenizer

    def _ensure_hf_fallback(self) -> bool:
        if self.hf_model is not None:
            return True
        if not settings.allow_transformers_fallback:
            return False
        try:
            self._load_transformers(self.hf_model_id, settings.nllb_local_only)
            LOG.warning("Activated Transformers NLLB fallback for this batch.")
            return True
        except Exception as exc:
            self.hf_error = f"{type(exc).__name__}: {exc}"
            LOG.error("Transformers NLLB fallback failed to load: %s", self.hf_error)
            return False

    # ------------------------------------------------------------- inference
    def translate(
        self,
        texts: Sequence[str],
        batch_size: Optional[int] = None,
        progress_cb: ProgressCallback = None,
    ) -> List[str]:
        if not self.loaded and not self.load():
            raise ModelError(self.error or "NLLB translation model is unavailable.", "MODEL_NOT_LOADED")

        cleaned = [str(text or "").strip() for text in texts]
        if not cleaned:
            return []

        size = max(1, int(batch_size or settings.nllb_batch_size))
        outputs: List[str] = []
        total_batches = max(1, (len(cleaned) + size - 1) // size)

        for index in range(0, len(cleaned), size):
            batch = cleaned[index : index + size]
            try:
                if self.ct2 is not None and self.backend == "ctranslate2":
                    translations = self._ct2_batch(batch)
                elif self.hf_model is not None:
                    translations = self._hf_batch(batch)
                else:
                    raise ModelError("No translation backend is loaded.", "MODEL_NOT_LOADED")
            except Exception as batch_exc:
                LOG.warning("NLLB batch %d/%d failed (%s); retrying line by line.", index // size + 1, total_batches, batch_exc)
                translations = []
                for line in batch:
                    translations.append(self._translate_single(line))

            if len(translations) != len(batch) or any(not line.strip() for line in translations):
                raise ModelError("The translation model returned an incomplete batch.", "TRANSLATION_FAILED")
            outputs.extend(translations)

            if callable(progress_cb):
                progress_cb(min(1.0, (index + len(batch)) / max(1, len(cleaned))))

        return outputs

    def _translate_single(self, text: str) -> str:
        errors: List[str] = []
        if self.ct2 is not None:
            try:
                return self._ct2_batch([text])[0]
            except Exception as exc:
                errors.append(f"CT2: {exc}")
                LOG.warning("CT2 single-line translation failed: %s", exc)
        if self._ensure_hf_fallback():
            try:
                return self._hf_batch([text])[0]
            except Exception as exc:
                errors.append(f"Transformers: {exc}")
                LOG.warning("Transformers single-line translation failed: %s", exc)
        raise ModelError(
            "Translating a subtitle line to Kurdish Sorani failed. " + " | ".join(errors),
            "TRANSLATION_FAILED",
        )

    def _ct2_batch(self, texts: Sequence[str]) -> List[str]:
        if self.ct2 is None or self.tokenizer is None:
            raise ModelError("CTranslate2 translator is not loaded.", "MODEL_NOT_LOADED")

        # Different NLLB releases serialize different language defaults. Set
        # the source prefix and EOS explicitly, and never silently cut a cue.
        encoded = self.tokenizer.encode_batch(list(texts), add_special_tokens=False)
        source_tokens = [[settings.source_lang, *line.tokens, "</s>"] for line in encoded]
        if any(len(line) > settings.nllb_max_input_tokens for line in source_tokens):
            raise ModelError("Subtitle exceeds NLLB input length.", "TRANSLATION_INPUT_TOO_LONG")
        target_prefix = [[settings.target_lang] for _ in source_tokens]
        results = self.ct2.translate_batch(
            source_tokens,
            target_prefix=target_prefix,
            beam_size=settings.nllb_beam_size,
            no_repeat_ngram_size=3,
            max_decoding_length=settings.nllb_max_decoding_tokens,
            batch_type="tokens",
            max_batch_size=2048,
            replace_unknowns=False,
            return_scores=False,
        )

        translations: List[str] = []
        for result in results:
            hypothesis = result.hypotheses[0] if getattr(result, "hypotheses", None) else []
            if hypothesis and hypothesis[0] == settings.target_lang:
                hypothesis = hypothesis[1:]
            token_ids = [self.tokenizer.token_to_id(token) for token in hypothesis]
            text = self.tokenizer.decode(token_ids, skip_special_tokens=True)
            translations.append(str(text).strip())
        return translations

    def _hf_batch(self, texts: Sequence[str]) -> List[str]:
        if self.hf_model is None or self.hf_tokenizer is None:
            raise ModelError("Transformers NLLB model is not loaded.", "MODEL_NOT_LOADED")
        import torch

        inputs = self.hf_tokenizer(
            list(texts),
            return_tensors="pt",
            padding=True,
            truncation=True,
            max_length=settings.nllb_max_input_tokens,
        )
        forced_bos_token_id = self.hf_tokenizer.convert_tokens_to_ids(settings.target_lang)
        with torch.inference_mode():
            generated = self.hf_model.generate(
                **inputs,
                forced_bos_token_id=forced_bos_token_id,
                max_length=settings.nllb_max_decoding_tokens,
                num_beams=settings.nllb_beam_size,
                no_repeat_ngram_size=3,
                do_sample=False,
            )
        decoded = self.hf_tokenizer.batch_decode(generated, skip_special_tokens=True)
        return [str(text).strip() for text in decoded]

    def status(self) -> Dict[str, Any]:
        return {
            "loaded": self.loaded,
            "backend": self.backend,
            "model": self.hf_model_id,
            "ct2_dir": str(self.ct2_dir),
            "source_lang": settings.source_lang,
            "target_lang": settings.target_lang,
            "batch_size": settings.nllb_batch_size,
            "threads": settings.translation_threads,
            "error": self.error,
            "ct2_error": self.ct2_error,
            "fallback_error": self.hf_error,
        }


class ModelRegistry:
    """Process-wide model singletons; loaded once at worker startup."""

    def __init__(self) -> None:
        self.whisper = WhisperEngine()
        self.translation = TranslationEngine()
        self._loaded_once = False

    def load_all(self) -> None:
        if self._loaded_once:
            return
        self._loaded_once = True
        LOG.info("Loading CPU model singletons once for this worker process...")
        if not self.whisper.loaded:
            self.whisper.load()
        if not self.translation.loaded:
            self.translation.load()
        if self.ready:
            LOG.info("All model singletons are ready.")
        else:
            LOG.error("One or more models failed to load; check /api/health for details.")

    @property
    def ready(self) -> bool:
        return bool(self.whisper.loaded and self.translation.loaded)

    def status(self) -> Dict[str, Any]:
        return {
            "ready": self.ready,
            "whisper": self.whisper.status(),
            "translation": self.translation.status(),
        }


registry = ModelRegistry()
