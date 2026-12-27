"""Admin-managed local AI model catalog, downloads, and RAM lifecycle.

This module is intentionally self-contained and thread-safe. It owns:
- the supported model catalog shown in /admin/settings
- background download jobs (one per model, non-blocking)
- load/unload into the live worker engines used by the pipeline
- deletion of cached model files from disk

No network calls happen at import time. Downloads/conversions run only when an
admin explicitly requests them.
"""

from __future__ import annotations

import gc
import json
import logging
import os
import shutil
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import settings

LOG = logging.getLogger(__name__)


class ModelManagerError(RuntimeError):
    def __init__(self, message: str, code: str = "MODEL_MANAGER_ERROR", status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass(frozen=True)
class ModelSpec:
    id: str
    name: str
    size_label: str
    type: str  # stt | translation | optional
    engine: str  # whisper | nllb | vekol
    repo_id: str
    whisper_name: str = ""
    nllb_hf_model: str = ""


MODEL_CATALOG: List[ModelSpec] = [
    ModelSpec("whisper-tiny", "faster-whisper tiny (INT8)", "~75 MB", "stt", "whisper", "Systran/faster-whisper-tiny", whisper_name="tiny"),
    ModelSpec("whisper-base", "faster-whisper base (INT8)", "~145 MB", "stt", "whisper", "Systran/faster-whisper-base", whisper_name="base"),
    ModelSpec("whisper-small-en", "faster-whisper small.en (English INT8)", "~465 MB", "stt", "whisper", "Systran/faster-whisper-small.en", whisper_name="small.en"),
    ModelSpec("whisper-small", "faster-whisper small (INT8)", "~465 MB", "stt", "whisper", "Systran/faster-whisper-small", whisper_name="small"),
    ModelSpec("nllb-600m", "NLLB-200 Distilled 600M (INT8 CT2)", "~670 MB", "translation", "nllb", "facebook/nllb-200-distilled-600M", nllb_hf_model="facebook/nllb-200-distilled-600M"),
    ModelSpec("nllb-1.3b", "NLLB-200 Distilled 1.3B (INT8 CT2)", "~1.4 GB", "translation", "nllb", "facebook/nllb-200-distilled-1.3B", nllb_hf_model="facebook/nllb-200-distilled-1.3B"),
    ModelSpec("vekol-ckb", "RevgeAI/vekol-stt-ckb-tiny (ONNX)", "~45 MB", "optional", "vekol", "RevgeAI/vekol-stt-ckb-tiny"),
]
MODEL_BY_ID: Dict[str, ModelSpec] = {spec.id: spec for spec in MODEL_CATALOG}


def download_quantized_nllb(target: Path, force: bool = False) -> None:
    """Install the tested OpenNMT conversion without loading 1.3B FP32 weights."""
    from huggingface_hub import snapshot_download

    snapshot_download(
        "OpenNMT/nllb-200-distilled-1.3B-ct2-int8",
        revision="70f572adafa4794890ce7826156a4209717855af",
        allow_patterns=["*.json", "model.bin"],
        local_dir=target,
        force_download=force,
    )


def _now() -> float:
    return time.time()


def _safe_rmtree(path: Path) -> None:
    root = settings.models_dir.resolve()
    target = path.resolve()
    if target == root or root not in target.parents:
        raise ModelManagerError(f"Refusing to delete outside models directory: {target}", "UNSAFE_DELETE", 500)
    if target.exists():
        shutil.rmtree(target, ignore_errors=False)


def _dir_size_bytes(path: Path) -> int:
    total = 0
    if not path.exists():
        return 0
    for entry in path.rglob("*"):
        try:
            if entry.is_file():
                total += entry.stat().st_size
        except OSError:
            pass
    return total


def _looks_like_whisper_model_dir(path: Path) -> bool:
    return path.is_dir() and (path / "model.bin").is_file() and (path / "config.json").is_file()


def _looks_like_ct2_nllb_dir(path: Path) -> bool:
    if not path.is_dir():
        return False
    model_bin = path / "model.bin"
    if not model_bin.is_file():
        return False
    try:
        if model_bin.stat().st_size < 50 * 1024 * 1024:
            return False
    except OSError:
        return False
    return (path / "sentencepiece.bpe.model").is_file() or (path / "tokenizer.json").is_file() or (path / "shared_vocabulary.txt").is_file()


def _looks_like_vekol_dir(path: Path) -> bool:
    if not path.is_dir():
        return False
    has_onnx = any(p.suffix.lower() == ".onnx" for p in path.iterdir() if p.is_file())
    has_meta = (path / "config.json").is_file() or (path / "preprocessor_config.json").is_file()
    return has_onnx and has_meta


class ModelManager:
    """Catalog + background downloader/loader for local admin-managed models."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._jobs: Dict[str, Dict[str, Any]] = {}
        self._active_state_file = settings.data_dir / "model-manager-state.json"
        self._active: Dict[str, Optional[str]] = {"whisper": None, "nllb": None, "vekol": None}
        self._vekol_session: Any = None
        self._vekol_loaded_id: Optional[str] = None
        self._load_active_state()

    # ------------------------------------------------------------------ paths
    def spec(self, model_id: str) -> ModelSpec:
        spec = MODEL_BY_ID.get(str(model_id or "").strip())
        if not spec:
            raise ModelManagerError(f"Unknown model id '{model_id}'.", "UNKNOWN_MODEL", 404)
        return spec

    def whisper_model_dir(self, spec: ModelSpec) -> Path:
        return settings.models_dir / "whisper" / spec.whisper_name

    def legacy_whisper_cache_dir(self, spec: ModelSpec) -> Optional[Path]:
        name = f"models--Systran--faster-whisper-{spec.whisper_name}"
        candidate = settings.whisper_download_root / name
        return candidate if candidate.exists() else None

    def nllb_model_dir(self, spec: ModelSpec) -> Path:
        return settings.nllb_dir(spec.id.removeprefix("nllb-"))

    def vekol_model_dir(self, spec: ModelSpec) -> Path:
        return settings.models_dir / "vekol-stt-ckb-tiny"

    def model_dir(self, spec: ModelSpec) -> Path:
        if spec.engine == "whisper":
            return self.whisper_model_dir(spec)
        if spec.engine == "nllb":
            return self.nllb_model_dir(spec)
        return self.vekol_model_dir(spec)

    # --------------------------------------------------------------- state
    def _load_active_state(self) -> None:
        try:
            if self._active_state_file.is_file():
                raw = json.loads(self._active_state_file.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    for key in ("whisper", "nllb", "vekol"):
                        value = raw.get(key)
                        if value is None or isinstance(value, str):
                            self._active[key] = value
        except Exception as exc:
            LOG.warning("Could not read model-manager state: %s", exc)

    def _save_active_state(self) -> None:
        try:
            self._active_state_file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self._active_state_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(self._active, ensure_ascii=False, indent=2), encoding="utf-8")
            os.replace(tmp, self._active_state_file)
        except Exception as exc:
            LOG.warning("Could not persist model-manager state: %s", exc)

    def _job_snapshot(self, model_id: str) -> Dict[str, Any]:
        job = self._jobs.get(model_id)
        if not job:
            return {"downloading": False, "progress": 0, "error": None, "message": None}
        return {
            "downloading": job.get("status") == "running",
            "progress": max(0, min(100, int(job.get("progress") or 0))),
            "error": job.get("error"),
            "message": job.get("message"),
            "started_at": job.get("started_at"),
            "finished_at": job.get("finished_at"),
        }

    def _is_downloaded(self, spec: ModelSpec) -> bool:
        if spec.engine == "whisper":
            if _looks_like_whisper_model_dir(self.whisper_model_dir(spec)):
                return True
            legacy = self.legacy_whisper_cache_dir(spec)
            if legacy and legacy.is_dir() and any(legacy.rglob("model.bin")):
                return True
            direct = settings.whisper_download_root / spec.whisper_name
            if _looks_like_whisper_model_dir(direct):
                return True
            return False
        if spec.engine == "nllb":
            return _looks_like_ct2_nllb_dir(self.nllb_model_dir(spec))
        if spec.engine == "vekol":
            return _looks_like_vekol_dir(self.vekol_model_dir(spec))
        return False

    def _is_loaded(self, spec: ModelSpec, registry: Any) -> bool:
        if spec.engine == "whisper":
            whisper = registry.whisper
            display = str(getattr(whisper, "display_name", "") or "")
            name = str(getattr(whisper, "model_name", "") or "")
            model_path = str(getattr(whisper, "model_path", "") or "")
            active = bool(getattr(whisper, "loaded", False) and getattr(whisper, "model", None) is not None)
            if not active:
                return False
            if display == spec.whisper_name or name == spec.whisper_name:
                return True
            try:
                managed = str(self.whisper_model_dir(spec).resolve())
                if model_path and str(Path(model_path).resolve()) == managed:
                    return True
            except Exception:
                pass
            return False
        if spec.engine == "nllb":
            if not getattr(registry.translation, "loaded", False):
                return False
            try:
                active_dir = Path(getattr(registry.translation, "ct2_dir", self.nllb_model_dir(spec))).resolve()
                return active_dir == self.nllb_model_dir(spec).resolve()
            except Exception:
                return False
        if spec.engine == "vekol":
            return bool(self._vekol_session is not None and self._vekol_loaded_id == spec.id)
        return False

    def _disk_info(self, spec: ModelSpec) -> Dict[str, Any]:
        path = self.model_dir(spec)
        size = _dir_size_bytes(path) if path.exists() else 0
        return {"path": str(path), "sizeBytes": size}

    def status(self, registry: Any) -> Dict[str, Any]:
        with self._lock:
            models: List[Dict[str, Any]] = []
            for spec in MODEL_CATALOG:
                job = self._job_snapshot(spec.id)
                downloaded = self._is_downloaded(spec)
                loaded = self._is_loaded(spec, registry)
                if loaded:
                    self._active[spec.engine] = spec.id
                elif self._active.get(spec.engine) == spec.id:
                    self._active[spec.engine] = None
                error = job.get("error")
                if not error and self._active.get(spec.engine) == spec.id and not loaded:
                    if spec.engine == "whisper":
                        error = getattr(registry.whisper, "error", None)
                    elif spec.engine == "nllb":
                        error = getattr(registry.translation, "error", None)
                progress = int(job.get("progress") or 0)
                if not job.get("downloading") and downloaded and progress == 0:
                    progress = 100
                models.append({
                    "id": spec.id,
                    "name": spec.name,
                    "sizeLabel": spec.size_label,
                    "type": spec.type,
                    "engine": spec.engine,
                    "downloaded": bool(downloaded),
                    "loaded": bool(loaded),
                    "downloading": bool(job.get("downloading")),
                    "progress": progress,
                    "error": error,
                    "message": job.get("message"),
                    "disk": self._disk_info(spec),
                })
            return {
                "models": models,
                "active": dict(self._active),
                "busy": any(m["downloading"] for m in models),
                "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }

    # ----------------------------------------------------------- downloads
    def _set_job(self, model_id: str, **fields: Any) -> None:
        job = self._jobs.setdefault(model_id, {
            "status": "idle",
            "progress": 0,
            "error": None,
            "message": None,
            "started_at": None,
            "finished_at": None,
        })
        job.update(fields)

    def _start_download(self, spec: ModelSpec) -> Dict[str, Any]:
        existing = self._jobs.get(spec.id)
        if existing and existing.get("status") == "running":
            raise ModelManagerError(f"{spec.name} is already downloading.", "DOWNLOAD_IN_PROGRESS", 409)
        if self._is_downloaded(spec):
            return {"ok": True, "alreadyDownloaded": True, "modelId": spec.id}
        self._set_job(spec.id, status="running", progress=1, error=None, message="Starting download...", started_at=_now(), finished_at=None)
        thread = threading.Thread(target=self._download_worker, args=(spec.id,), name=f"model-download-{spec.id}", daemon=True)
        thread.start()
        return {"ok": True, "started": True, "modelId": spec.id}

    def start_download(self, model_id: str) -> Dict[str, Any]:
        with self._lock:
            spec = self.spec(model_id)
            return self._start_download(spec)

    def _progress(self, model_id: str, progress: int, message: str) -> None:
        with self._lock:
            self._set_job(model_id, status="running", progress=max(1, min(99, int(progress))), message=message, error=None)

    def _download_worker(self, model_id: str) -> None:
        spec = MODEL_BY_ID[model_id]
        try:
            if spec.engine == "whisper":
                self._download_whisper(spec)
            elif spec.engine == "nllb":
                self._download_nllb_ct2(spec)
            elif spec.engine == "vekol":
                self._download_hf_snapshot(spec, self.vekol_model_dir(spec))
            else:
                raise ModelManagerError(f"Unsupported engine '{spec.engine}'.", "UNSUPPORTED_ENGINE", 500)
            with self._lock:
                self._set_job(spec.id, status="completed", progress=100, error=None, message="Download complete.", finished_at=_now())
            LOG.info("Model download complete: %s", spec.id)
        except Exception as exc:
            message = str(exc).strip() or exc.__class__.__name__
            LOG.exception("Model download failed for %s", spec.id)
            with self._lock:
                self._set_job(spec.id, status="failed", progress=0, error=message[:500], message="Download failed.", finished_at=_now())
            self._cleanup_partial(spec)

    def _cleanup_partial(self, spec: ModelSpec) -> None:
        try:
            partial = self.model_dir(spec)
            if not partial.exists() or self._is_downloaded(spec):
                return
            if spec.engine == "nllb":
                model_bin = partial / "model.bin"
                if model_bin.exists():
                    try:
                        if model_bin.stat().st_size < 50 * 1024 * 1024:
                            shutil.rmtree(partial, ignore_errors=True)
                    except OSError:
                        shutil.rmtree(partial, ignore_errors=True)
                else:
                    shutil.rmtree(partial, ignore_errors=True)
            elif spec.engine == "whisper":
                if not _looks_like_whisper_model_dir(partial):
                    shutil.rmtree(partial, ignore_errors=True)
            elif spec.engine == "vekol":
                if not _looks_like_vekol_dir(partial):
                    shutil.rmtree(partial, ignore_errors=True)
        except Exception:
            pass

    def _download_hf_snapshot(self, spec: ModelSpec, target_dir: Path) -> None:
        from huggingface_hub import HfApi, hf_hub_download

        target_dir.mkdir(parents=True, exist_ok=True)
        self._progress(spec.id, 2, f"Contacting Hugging Face ({spec.repo_id})...")
        api = HfApi()
        info = api.model_info(spec.repo_id, files_metadata=True)
        siblings = list(getattr(info, "siblings", []) or [])
        files: List[tuple[str, int]] = []
        for s in siblings:
            name = getattr(s, "rfilename", None)
            if not name:
                continue
            size = int(getattr(s, "size", 0) or 0)
            files.append((name, size))
        if not files:
            self._progress(spec.id, 10, "Downloading model snapshot...")
            from huggingface_hub import snapshot_download

            snapshot_download(
                repo_id=spec.repo_id,
                local_dir=str(target_dir),
                local_dir_use_symlinks=False,
                resume_download=True,
            )
            return

        total = sum(size for _, size in files) or len(files)
        done = 0
        for index, (name, size) in enumerate(files, start=1):
            self._progress(spec.id, 2 + int((done * 90) / max(1, total)), f"Downloading {name} ({index}/{len(files)})...")
            hf_hub_download(
                repo_id=spec.repo_id,
                filename=name,
                local_dir=str(target_dir),
                local_dir_use_symlinks=False,
                resume_download=True,
            )
            done += size or 1
        self._progress(spec.id, 95, "Finalizing downloaded files...")

    def _download_whisper(self, spec: ModelSpec) -> None:
        target_dir = self.whisper_model_dir(spec)
        if _looks_like_whisper_model_dir(target_dir):
            return
        if target_dir.exists() and not _looks_like_whisper_model_dir(target_dir):
            shutil.rmtree(target_dir, ignore_errors=True)
        self._download_hf_snapshot(spec, target_dir)
        if not _looks_like_whisper_model_dir(target_dir):
            # Flatten nested snapshot layouts if needed.
            for candidate in target_dir.rglob("model.bin"):
                parent = candidate.parent
                if _looks_like_whisper_model_dir(parent) and parent != target_dir:
                    for item in parent.iterdir():
                        dest = target_dir / item.name
                        if not dest.exists():
                            shutil.move(str(item), str(dest))
                    break
        if not _looks_like_whisper_model_dir(target_dir):
            raise ModelManagerError(
                f"Downloaded files for {spec.name} are incomplete (model.bin/config.json missing).",
                "DOWNLOAD_INCOMPLETE",
                500,
            )

    def _download_nllb_ct2(self, spec: ModelSpec) -> None:
        output_dir = self.nllb_model_dir(spec)
        if _looks_like_ct2_nllb_dir(output_dir):
            return
        if spec.id == "nllb-1.3b":
            self._progress(spec.id, 5, "Downloading NLLB-200 1.3B INT8...")
            download_quantized_nllb(output_dir)
            return
        from ctranslate2.converters import TransformersConverter
        from transformers import AutoTokenizer
        if output_dir.exists() and not _looks_like_ct2_nllb_dir(output_dir):
            shutil.rmtree(output_dir, ignore_errors=True)
        output_dir.mkdir(parents=True, exist_ok=True)

        self._progress(spec.id, 5, f"Downloading {spec.nllb_hf_model} and converting to CTranslate2 INT8...")
        converter = TransformersConverter(spec.nllb_hf_model, low_cpu_mem_usage=True)
        self._progress(spec.id, 20, "Converting model weights to INT8 (this can take several minutes)...")
        converter.convert(str(output_dir), quantization="int8", force=True)
        self._progress(spec.id, 92, "Saving tokenizer files...")
        tokenizer = AutoTokenizer.from_pretrained(
            spec.nllb_hf_model,
            src_lang=settings.source_lang,
            tgt_lang=settings.target_lang,
        )
        tokenizer.save_pretrained(str(output_dir))
        if not _looks_like_ct2_nllb_dir(output_dir):
            raise ModelManagerError(
                f"CT2 conversion for {spec.name} did not produce a valid model.bin.",
                "CONVERSION_INCOMPLETE",
                500,
            )

    # ----------------------------------------------------------- load/unload
    def restore(self, registry: Any) -> None:
        for model_id in (self._active["whisper"], self._active["nllb"]):
            if model_id:
                try:
                    self.load(model_id, registry)
                except ModelManagerError as exc:
                    LOG.warning("Could not restore %s; using the configured default: %s", model_id, exc)

    def load(self, model_id: str, registry: Any) -> Dict[str, Any]:
        with self._lock:
            spec = self.spec(model_id)
            job = self._jobs.get(spec.id)
            if job and job.get("status") == "running":
                raise ModelManagerError("Cannot load a model while it is downloading.", "DOWNLOAD_IN_PROGRESS", 409)
            if not self._is_downloaded(spec):
                raise ModelManagerError(f"{spec.name} is not downloaded yet.", "MODEL_NOT_DOWNLOADED", 409)

            if spec.engine == "whisper":
                return self._load_whisper(spec, registry)
            if spec.engine == "nllb":
                return self._load_nllb(spec, registry)
            if spec.engine == "vekol":
                return self._load_vekol(spec)
            raise ModelManagerError(f"Unsupported engine '{spec.engine}'.", "UNSUPPORTED_ENGINE", 500)

    def _load_whisper(self, spec: ModelSpec, registry: Any) -> Dict[str, Any]:
        model_dir = self.whisper_model_dir(spec)
        if not _looks_like_whisper_model_dir(model_dir):
            legacy = self.legacy_whisper_cache_dir(spec)
            if legacy and legacy.is_dir():
                candidates = [p.parent for p in legacy.rglob("model.bin") if _looks_like_whisper_model_dir(p.parent)]
                if candidates:
                    model_dir = candidates[0]
            direct = settings.whisper_download_root / spec.whisper_name
            if not _looks_like_whisper_model_dir(model_dir) and _looks_like_whisper_model_dir(direct):
                model_dir = direct
        if not _looks_like_whisper_model_dir(model_dir):
            raise ModelManagerError(
                f"Local files for {spec.name} are missing or incomplete. Download the model again.",
                "MODEL_FILES_MISSING",
                409,
            )

        if getattr(registry.whisper, "loaded", False) and getattr(registry.whisper, "model_name", None) != spec.whisper_name:
            registry.whisper.unload()
            gc.collect()

        ok = registry.whisper.load(model_name=str(model_dir), display_name=spec.whisper_name, local_files_only=True)
        if not ok:
            err = getattr(registry.whisper, "error", None) or "Whisper model failed to load."
            raise ModelManagerError(err, "MODEL_LOAD_FAILED", 500)
        self._active["whisper"] = spec.id
        self._save_active_state()
        gc.collect()
        return {"ok": True, "modelId": spec.id, "loaded": True}

    def _load_nllb(self, spec: ModelSpec, registry: Any) -> Dict[str, Any]:
        model_dir = self.nllb_model_dir(spec)
        if not _looks_like_ct2_nllb_dir(model_dir):
            raise ModelManagerError(
                f"Local files for {spec.name} are missing or incomplete. Download the model again.",
                "MODEL_FILES_MISSING",
                409,
            )

        current_dir = Path(getattr(registry.translation, "ct2_dir", "")) if getattr(registry.translation, "ct2_dir", None) else None
        if getattr(registry.translation, "loaded", False) and current_dir and current_dir.resolve() != model_dir.resolve():
            registry.translation.unload()
            gc.collect()

        ok = registry.translation.load(ct2_dir=model_dir, hf_model=spec.nllb_hf_model, local_only=True)
        if not ok:
            err = getattr(registry.translation, "error", None) or "NLLB model failed to load."
            raise ModelManagerError(err, "MODEL_LOAD_FAILED", 500)
        self._active["nllb"] = spec.id
        self._save_active_state()
        gc.collect()
        return {"ok": True, "modelId": spec.id, "loaded": True}

    def _load_vekol(self, spec: ModelSpec) -> Dict[str, Any]:
        model_dir = self.vekol_model_dir(spec)
        if not _looks_like_vekol_dir(model_dir):
            raise ModelManagerError(
                f"Local files for {spec.name} are missing or incomplete. Download the model again.",
                "MODEL_FILES_MISSING",
                409,
            )
        if self._vekol_session is not None and self._vekol_loaded_id == spec.id:
            return {"ok": True, "modelId": spec.id, "loaded": True}
        self._unload_vekol_locked()
        try:
            import onnxruntime as ort  # type: ignore
        except Exception as exc:
            raise ModelManagerError(
                "onnxruntime is not installed on this worker. Install it to load the Vekol ONNX model.",
                "ONNXRUNTIME_MISSING",
                500,
            ) from exc

        onnx_files = sorted([p for p in model_dir.rglob("*.onnx") if p.is_file()])
        if not onnx_files:
            raise ModelManagerError("No .onnx file found in the Vekol model directory.", "MODEL_FILES_MISSING", 409)
        preferred = None
        for name in ("model.onnx", "vekol.onnx", "whisper.onnx"):
            for p in onnx_files:
                if p.name.lower() == name:
                    preferred = p
                    break
            if preferred:
                break
        model_path = preferred or onnx_files[0]

        try:
            sess_options = ort.SessionOptions()
            sess_options.intra_op_num_threads = max(1, min(4, os.cpu_count() or 1))
            sess_options.inter_op_num_threads = 1
            self._vekol_session = ort.InferenceSession(str(model_path), sess_options=sess_options, providers=["CPUExecutionProvider"])
            self._vekol_loaded_id = spec.id
            self._active["vekol"] = spec.id
            self._save_active_state()
        except Exception as exc:
            self._vekol_session = None
            self._vekol_loaded_id = None
            raise ModelManagerError(f"Could not load Vekol ONNX model: {exc}", "MODEL_LOAD_FAILED", 500) from exc
        gc.collect()
        return {"ok": True, "modelId": spec.id, "loaded": True}

    def unload(self, model_id: str, registry: Any) -> Dict[str, Any]:
        with self._lock:
            spec = self.spec(model_id)
            if spec.engine == "whisper":
                was_loaded = self._is_loaded(spec, registry)
                if was_loaded:
                    registry.whisper.unload()
                if self._active.get("whisper") == spec.id or was_loaded:
                    self._active["whisper"] = None
            elif spec.engine == "nllb":
                current_dir = Path(getattr(registry.translation, "ct2_dir", "")) if getattr(registry.translation, "ct2_dir", None) else None
                was_loaded = bool(getattr(registry.translation, "loaded", False) and current_dir and current_dir.resolve() == self.nllb_model_dir(spec).resolve())
                if was_loaded or self._active.get("nllb") == spec.id:
                    registry.translation.unload()
                    self._active["nllb"] = None
            elif spec.engine == "vekol":
                self._unload_vekol_locked()
                self._active["vekol"] = None
            else:
                raise ModelManagerError(f"Unsupported engine '{spec.engine}'.", "UNSUPPORTED_ENGINE", 500)
            self._save_active_state()
        gc.collect()
        return {"ok": True, "modelId": spec.id, "loaded": False}

    def _unload_vekol_locked(self) -> None:
        self._vekol_session = None
        self._vekol_loaded_id = None

    def delete(self, model_id: str, registry: Any) -> Dict[str, Any]:
        with self._lock:
            spec = self.spec(model_id)
            job = self._jobs.get(spec.id)
            if job and job.get("status") == "running":
                raise ModelManagerError("Cannot delete a model while it is downloading.", "DOWNLOAD_IN_PROGRESS", 409)
            try:
                self.unload(spec.id, registry)
            except Exception:
                pass

            target = self.model_dir(spec)
            deleted = False
            if target.exists():
                resolved = target.resolve()
                if settings.models_dir.resolve() not in resolved.parents and resolved != settings.models_dir.resolve():
                    raise ModelManagerError("Refusing to delete an unmanaged path.", "UNSAFE_DELETE", 500)
                if resolved == (settings.models_dir / "whisper").resolve():
                    raise ModelManagerError("Refusing to delete the shared whisper models directory.", "UNSAFE_DELETE", 500)
                _safe_rmtree(target)
                deleted = True

            if spec.engine == "whisper":
                legacy = self.legacy_whisper_cache_dir(spec)
                if legacy and legacy.exists():
                    try:
                        _safe_rmtree(legacy)
                        deleted = True
                    except Exception:
                        LOG.warning("Could not delete legacy whisper cache %s", legacy)

            self._jobs.pop(spec.id, None)
            if self._active.get(spec.engine) == spec.id:
                self._active[spec.engine] = None
            self._save_active_state()
        gc.collect()
        return {"ok": True, "modelId": spec.id, "deleted": deleted}


model_manager = ModelManager()
