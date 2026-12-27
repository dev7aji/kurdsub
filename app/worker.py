"""KurdSub CPU-only AI worker.

Single process, single queue thread: uploads are validated and queued, then
processed one at a time to protect RAM on 4GB-8GB VPS instances. Models are
loaded once at startup and reused. Endpoints:

    POST /api/jobs                  upload audio/video & enqueue
    GET  /api/jobs/{job_id}         status / progress / stage / segments / error
    GET  /api/jobs/{job_id}/export/{format}
    GET  /api/jobs/{job_id}/audio   stream the original audio or video (Range)
    POST /api/jobs/{job_id}/export-video  burn Sorani subtitles into MP4
    GET  /api/health                models, CPU/RAM, queue, FFmpeg
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
import re
import shutil
import tempfile
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from queue import Empty, Queue
from threading import Event, Lock, Thread
from typing import Any, Dict, List, Optional

from fastapi import Body, Depends, FastAPI, File, Form, Header, Request, Response, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from starlette.background import BackgroundTask

from .config import settings
from .jobs import JobCapacityError, JobStore, make_job_record, public_job, utc_now
from .models import ModelError, registry
from .model_manager import ModelManagerError, model_manager
from .sorani_postprocess import merge_sentence_fragments, translate_with_glossary
from .pipeline import (
    PipelineError,
    burn_subtitles_into_video,
    export_media_type,
    export_subtitles,
    ffmpeg_status,
    is_video_extension,
    merge_transcript_translations,
    normalize_audio_with_ffmpeg,
    transcribe_english_whisper,
    translate_en_to_ckb_nllb,
)

logging.basicConfig(
    level=getattr(logging, settings.log_level, logging.INFO),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
LOG = logging.getLogger("undertone.worker")

EXPORT_FORMATS = ("srt", "vtt", "txt", "json")

settings.ensure_directories()
store = JobStore(settings.jobs_file, settings.upload_dir, settings.max_jobs_retained)
STARTED_AT = time.time()


class ApiError(Exception):
    """Clean JSON API error, handled below."""

    def __init__(self, status_code: int, message: str, code: str = "ERROR", details: Any = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.code = code
        self.details = details


# --------------------------------------------------------------- file safety
_FILENAME_SAFE_RE = re.compile(r"[^0-9A-Za-z\u0600-\u06FF ._-]+")


def sanitize_filename(filename: str) -> str:
    """Strip directories/control characters and keep a short safe basename."""
    raw = str(filename or "").replace("\\", "/").split("/")[-1].strip()
    raw = re.sub(r"[\x00-\x1f\x7f]", "", raw)
    stem, extension = os.path.splitext(raw)
    extension = extension.lower().lstrip(".")
    safe_stem = _FILENAME_SAFE_RE.sub("_", stem).strip(" ._-")[:80]
    safe_stem = safe_stem or "audio"
    return f"{safe_stem}.{extension}" if extension else safe_stem


def file_extension(filename: str) -> str:
    raw = str(filename or "").replace("\\", "/").split("/")[-1]
    return os.path.splitext(raw)[1].lower().lstrip(".")


# ---------------------------------------------------------------- job queue
class JobQueue:
    """FIFO queue with exactly one processing thread (prevents RAM spikes)."""

    def __init__(self) -> None:
        self._queue: "Queue[str]" = Queue()
        self._thread: Optional[Thread] = None
        self._stop_event = Event()
        self._lock = Lock()
        self.active_job_id: Optional[str] = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = Thread(target=self._run, name="undertone-job-worker", daemon=True)
        self._thread.start()
        LOG.info("FIFO job worker thread started (concurrency=1).")

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=10)

    def enqueue(self, job_id: str) -> None:
        self._queue.put(job_id)

    def qsize(self) -> int:
        return self._queue.qsize()

    @property
    def running(self) -> bool:
        return bool(self._thread and self._thread.is_alive() and not self._stop_event.is_set())

    def _run(self) -> None:
        while not self._stop_event.is_set():
            try:
                job_id = self._queue.get(timeout=0.5)
            except Empty:
                continue
            with self._lock:
                self.active_job_id = job_id
            try:
                job = store.get(job_id)
                if not job or job.get("status") != "queued":
                    continue
                process_job(job)
            except Exception:  # never let a bad job kill the queue thread
                LOG.exception("Unhandled error while processing job %s", job_id)
                try:
                    store.fail(job_id, "UNEXPECTED_ERROR", "Unhandled worker error. See server logs.")
                except Exception:
                    LOG.exception("Could not record failure for job %s", job_id)
            finally:
                with self._lock:
                    self.active_job_id = None
                self._queue.task_done()


job_queue = JobQueue()


# ------------------------------------------------------------- single job run
class JobCancelled(Exception):
    """Raised at a stage boundary when an administrator cancels a job."""


def _ensure_not_cancelled(job_id: str) -> None:
    current = store.get(job_id)
    if not current or current.get("status") == "cancelled":
        raise JobCancelled()


def process_job(job: Dict[str, Any]) -> None:
    job_id = str(job["id"])
    work_dir = Path(job.get("_work_dir", ""))
    input_path = Path(job.get("_input_path", ""))
    last_progress = {"value": 2}

    store.update(
        job_id,
        status="processing",
        progress=2,
        stage="normalizing",
        whisper_model=Path(registry.whisper.display_name).name,
        translation_model=registry.translation.ct2_dir.name if registry.translation.ct2 else registry.translation.hf_model_id,
        started_at=utc_now(),
        error=None,
    )
    store.append_log(job_id, "Job started. CPU worker processes one job at a time.")

    def set_progress(value: float, stage: str, message: Optional[str] = None) -> None:
        _ensure_not_cancelled(job_id)
        percent = max(last_progress["value"], min(99, int(round(value))))
        if percent == last_progress["value"] and message is None:
            return
        store.update(job_id, progress=percent, stage=stage)
        last_progress["value"] = percent
        if message:
            store.append_log(job_id, message)

    try:
        if not input_path.is_file():
            raise PipelineError("The uploaded audio/video file is missing on disk.", "INPUT_MISSING", "normalizing")
        if not registry.whisper.loaded:
            raise PipelineError(
                f"Whisper model unavailable: {registry.whisper.error}",
                "MODEL_NOT_LOADED",
                "transcribing",
            )
        if not registry.translation.loaded:
            raise PipelineError(
                f"NLLB-200 translation model unavailable: {registry.translation.error}",
                "MODEL_NOT_LOADED",
                "translating",
            )

        _ensure_not_cancelled(job_id)
        set_progress(5, "normalizing", "Normalizing audio with FFmpeg to 16 kHz mono PCM WAV.")
        normalized_path = normalize_audio_with_ffmpeg(input_path, work_dir / "normalized.wav")

        _ensure_not_cancelled(job_id)
        set_progress(18, "transcribing", "Transcribing English and aligning words on CPU.")
        transcript = transcribe_english_whisper(
            normalized_path,
            registry.whisper,
            progress_cb=lambda fraction: set_progress(20 + fraction * 48, "transcribing"),
        )
        transcript = merge_sentence_fragments(transcript)
        source_segments = transcript["segments"]
        source_texts = [str(segment.get("text", "")).strip() for segment in source_segments]

        _ensure_not_cancelled(job_id)
        set_progress(
            70,
            "translating",
            f"Translating {len(source_texts)} segment(s) to Kurdish Sorani (ckb_Arab) with NLLB-200 INT8.",
        )
        translations = translate_with_glossary(
            source_texts,
            job.get("_glossary", []),
            lambda texts, progress: translate_en_to_ckb_nllb(texts, registry.translation, progress_cb=progress),
            progress=lambda fraction: set_progress(72 + fraction * 22, "translating"),
        )
        # Do not keep the uploaded glossary attached to the stored job record.
        if job.get("_glossary"):
            store.update(job_id, _glossary=[])

        _ensure_not_cancelled(job_id)
        set_progress(96, "finalizing", "Building synchronized Sorani segments and RTL-safe exports.")
        segments = merge_transcript_translations(transcript, translations)

        store.update(
            job_id,
            status="completed",
            progress=100,
            stage="completed",
            segments=segments,
            language=transcript.get("language", "en"),
            duration_sec=transcript.get("duration"),
            finished_at=utc_now(),
            error=None,
        )
        store.append_log(
            job_id,
            f"Completed. {len(segments)} subtitle segment(s) ready for SRT/VTT/TXT/JSON or MP4 burn-in export.",
        )
        LOG.info("Job %s completed (%d segments).", job_id, len(segments))

    except JobCancelled:
        LOG.info("Job %s cancelled by administrator.", job_id)
        store.append_log(job_id, "Processing stopped: cancelled by administrator.")
    except PipelineError as exc:
        if (store.get(job_id) or {}).get("status") == "cancelled":
            LOG.info("Job %s cancelled during %s.", job_id, exc.stage)
        else:
            LOG.error("Job %s failed [%s]: %s", job_id, exc.code, exc)
            store.fail(job_id, exc.code, str(exc), stage=exc.stage)
    except ModelError as exc:
        if (store.get(job_id) or {}).get("status") == "cancelled":
            LOG.info("Job %s cancelled.", job_id)
        else:
            LOG.error("Job %s model failure [%s]: %s", job_id, exc.code, exc)
            store.fail(job_id, exc.code, str(exc), stage="failed")
    except Exception as exc:
        if (store.get(job_id) or {}).get("status") != "cancelled":
            LOG.exception("Job %s crashed unexpectedly", job_id)
            store.fail(
                job_id,
                "UNEXPECTED_ERROR",
                f"Unexpected worker error: {type(exc).__name__}: {exc}",
                stage="failed",
            )
    finally:
        # Only temporary normalized WAVs are deleted here; the original upload
        # stays available for the owner's workspace playback and admin retries.
        # Whole upload folders are removed when the job itself is deleted/trimmed.
        store.cleanup_normalized(store.get(job_id) or job)


# ---------------------------------------------------------------------- app
@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.ensure_directories()
    LOG.info("Starting %s v%s (CPU only).", settings.app_name, settings.version)
    LOG.info("Data dir: %s | Models dir: %s", settings.data_dir, settings.models_dir)
    # Loading runs in a thread so logs/loop stay responsive; startup still waits
    # for completion so the first job always finds warmed singletons.
    await asyncio.to_thread(model_manager.restore, registry)
    await asyncio.to_thread(registry.load_all)
    for job_id in store.pending_ids():
        job_queue.enqueue(job_id)
    job_queue.start()
    try:
        yield
    finally:
        LOG.info("Stopping job queue...")
        job_queue.stop()


app = FastAPI(
    title=settings.app_name,
    version=settings.version,
    description="100% local CPU-only English audio/video to Kurdish Sorani (ckb_Arab) worker.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Token"],
    expose_headers=["Content-Disposition"],
)


@app.exception_handler(ApiError)
async def api_error_handler(_: Request, exc: ApiError) -> JSONResponse:
    payload: Dict[str, Any] = {"error": exc.message, "code": exc.code}
    if exc.details is not None:
        payload["details"] = exc.details
    return JSONResponse(status_code=exc.status_code, content=payload)


@app.exception_handler(ModelManagerError)
async def model_manager_error_handler(_: Request, exc: ModelManagerError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": str(exc), "code": exc.code},
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "error": "The request is invalid. Check the uploaded file and parameters.",
            "code": "VALIDATION_ERROR",
            "details": jsonable_encoder(exc.errors()),
        },
    )


@app.exception_handler(Exception)
async def unhandled_error_handler(_: Request, exc: Exception) -> JSONResponse:
    LOG.exception("Unhandled API error")
    return JSONResponse(
        status_code=500,
        content={"error": "Internal worker error. Check server logs for details.", "code": "INTERNAL_ERROR"},
    )


async def verify_api_token(x_api_token: Optional[str] = Header(default=None, alias="X-API-Token")) -> None:
    if not settings.api_token:
        return
    if not x_api_token or not hmac.compare_digest(str(x_api_token), settings.api_token):
        raise ApiError(401, "Invalid or missing X-API-Token header.", "UNAUTHORIZED")


def job_response(job: Dict[str, Any]) -> Dict[str, Any]:
    data = public_job(job, store.queue_position(str(job["id"])))
    if job.get("status") == "completed":
        data["export_urls"] = {
            fmt: f"/api/jobs/{job['id']}/export/{fmt}" for fmt in EXPORT_FORMATS
        }
    else:
        data["export_urls"] = {}
    return data


def ffmpeg_info(force: bool = False) -> Dict[str, Any]:
    global _FFMPEG_CACHE
    now = time.time()
    if force or not _FFMPEG_CACHE or now - float(_FFMPEG_CACHE.get("checked_at", 0)) > 300:
        info = ffmpeg_status(settings.ffmpeg_bin)
        info["checked_at"] = now
        _FFMPEG_CACHE = info
    return {key: value for key, value in _FFMPEG_CACHE.items() if key != "checked_at"}


_FFMPEG_CACHE: Dict[str, Any] = {}


# ------------------------------------------------------------------ endpoints
@app.get("/")
def root() -> Dict[str, Any]:
    return {
        "service": settings.app_name,
        "version": settings.version,
        "status": "ok" if registry.ready else "degraded",
        "docs": "/docs",
        "endpoints": {
            "create_job": "POST /api/jobs",
            "job_status": "GET /api/jobs/{job_id}",
            "job_export": "GET /api/jobs/{job_id}/export/{srt|vtt|txt|json}",
            "video_export": "POST /api/jobs/{job_id}/export-video",
            "health": "GET /api/health",
        },
    }


@app.get("/health")
@app.get("/healthz")
def public_health() -> Dict[str, Any]:
    """Minimal unauthenticated liveness probe for local monitors/proxies.

    The detailed, token-protected readiness report (models, disk, queue,
    FFmpeg) lives at /api/health. This intentionally exposes no internals.
    """
    return {"status": "ok"}


@app.post("/api/jobs", status_code=202, dependencies=[Depends(verify_api_token)])
async def create_job(
    request: Request,
    response: Response,
    file: UploadFile = File(...),
    kurdsub_glossary: str = Form(default="[]", max_length=250000),
) -> Dict[str, Any]:
    try:
        glossary = json.loads(kurdsub_glossary)
        if not isinstance(glossary, list) or len(glossary) > 1000:
            raise ValueError
        glossary = [row for row in glossary if isinstance(row, dict)
                    and all(isinstance(row.get(k), str) and len(row[k]) <= 160 for k in ("en", "ckb"))]
    except ValueError as exc:
        raise ApiError(400, "Invalid translation glossary.", "INVALID_GLOSSARY") from exc
    original_name = file.filename or "audio"
    extension = file_extension(original_name)
    allowed = request.headers.get("x-allowed-extensions", ",".join(settings.allowed_extensions)).split(",")
    limit_mb = min(settings.max_upload_mb, int(request.headers.get("x-upload-limit-mb", settings.max_upload_mb)))
    if extension not in settings.allowed_extensions or extension not in allowed:
        raise ApiError(
            415,
            f"Unsupported audio/video format '.{extension or 'unknown'}'. Allowed: {', '.join('.' + ext for ext in settings.allowed_extensions)}.",
            "UNSUPPORTED_FORMAT",
            {"allowed_extensions": list(settings.allowed_extensions)},
        )

    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > limit_mb * 1024 * 1024 + 1024 * 1024:
                raise ApiError(
                    413,
                    f"Uploaded file exceeds the {limit_mb} MB limit.",
                    "FILE_TOO_LARGE",
                    {"max_upload_mb": limit_mb},
                )
        except ValueError:
            pass

    job_id = uuid.uuid4().hex
    work_dir = settings.upload_dir / job_id
    work_dir.mkdir(parents=True, exist_ok=False)
    safe_name = sanitize_filename(original_name)
    destination = work_dir / f"original.{extension}"
    size = 0

    try:
        with destination.open("wb") as output:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > limit_mb * 1024 * 1024:
                    raise ApiError(
                        413,
                        f"Uploaded file exceeds the {limit_mb} MB limit.",
                        "FILE_TOO_LARGE",
                        {"max_upload_mb": settings.max_upload_mb},
                    )
                output.write(chunk)

        if size == 0:
            raise ApiError(400, "The uploaded file is empty.", "EMPTY_FILE")

        job = make_job_record(
            job_id=job_id,
            filename=safe_name,
            extension=extension,
            content_type=file.content_type or "application/octet-stream",
            size_bytes=size,
            work_dir=work_dir,
            input_path=destination,
        )
        job["_glossary"] = glossary
        try:
            store.create(job)
        except JobCapacityError as exc:
            raise ApiError(503, str(exc), "JOB_STORAGE_FULL") from exc
        job_queue.enqueue(job_id)
        LOG.info(
            "Queued job %s (%s, %.2f MB, queue=%d).",
            job_id,
            safe_name,
            size / (1024 * 1024),
            job_queue.qsize(),
        )
        payload = job_response(store.get(job_id) or job)
        response.headers["Location"] = f"/api/jobs/{job_id}"
        return payload
    except ApiError:
        shutil.rmtree(work_dir, ignore_errors=True)
        raise
    except Exception as exc:
        shutil.rmtree(work_dir, ignore_errors=True)
        LOG.exception("Could not save uploaded file for job %s", job_id)
        raise ApiError(500, f"Could not save the uploaded file: {exc}", "UPLOAD_FAILED") from exc
    finally:
        await file.close()


@app.get("/api/jobs", dependencies=[Depends(verify_api_token)])
def list_jobs(status: Optional[str] = None, limit: int = 50) -> Dict[str, Any]:
    jobs = store.list_jobs(status=status, limit=limit)
    return {
        "jobs": [job_response(job) for job in jobs],
        "counts": store.counts(),
        "queue_length": job_queue.qsize(),
    }


@app.get("/api/jobs/{job_id}", dependencies=[Depends(verify_api_token)])
def get_job(job_id: str) -> Dict[str, Any]:
    job = store.get(job_id)
    if not job:
        raise ApiError(404, "Job not found.", "JOB_NOT_FOUND")
    return job_response(job)


@app.get("/api/jobs/{job_id}/export/{format}", dependencies=[Depends(verify_api_token)])
def export_job(job_id: str, format: str) -> Response:
    fmt = str(format).lower().lstrip(".")
    if fmt not in EXPORT_FORMATS:
        raise ApiError(400, f"Unsupported export format '{format}'.", "UNSUPPORTED_EXPORT_FORMAT")
    job = store.get(job_id)
    if not job:
        raise ApiError(404, "Job not found.", "JOB_NOT_FOUND")
    if job.get("status") != "completed":
        raise ApiError(
            409,
            f"Job is '{job.get('status')}', not completed. Wait for completion before exporting.",
            "JOB_NOT_COMPLETED",
        )
    segments = job.get("segments") or []
    try:
        payload = export_subtitles(fmt, segments, title=job.get("filename"), audio_name=job.get("filename"))
    except Exception as exc:
        raise ApiError(500, f"Could not build {fmt.upper()} export: {exc}", "EXPORT_FAILED") from exc

    safe_stem = sanitize_filename(job.get("filename") or "subtitles").rsplit(".", 1)[0]
    # HTTP headers must stay ASCII; use a safe fallback for download filenames.
    ascii_stem = re.sub(r"[^0-9A-Za-z._-]+", "_", safe_stem).strip("._-")[:80] or "subtitles"
    download_name = f"{ascii_stem}.{fmt}"
    headers = {
        "Content-Disposition": f'attachment; filename="{download_name}"',
        "Cache-Control": "no-store",
        "Content-Length": str(len(payload)),
    }
    return Response(content=payload, media_type=export_media_type(fmt), headers=headers)


@app.get("/api/jobs/{job_id}/audio", dependencies=[Depends(verify_api_token)])
def stream_job_audio(job_id: str) -> FileResponse:
    job = store.get(job_id)
    if not job:
        raise ApiError(404, "Job not found.", "JOB_NOT_FOUND")
    raw_path = str(job.get("_input_path") or "")
    if not raw_path:
        raise ApiError(404, "Original audio/video file is no longer available.", "AUDIO_NOT_FOUND")
    path = Path(raw_path).resolve()
    upload_root = settings.upload_dir.resolve()
    if not path.is_relative_to(upload_root) or not path.is_file():
        raise ApiError(404, "Original audio/video file is no longer available.", "AUDIO_NOT_FOUND")
    media_types = {
        "mp3": "audio/mpeg",
        "wav": "audio/wav",
        "m4a": "audio/mp4",
        "aac": "audio/aac",
        "flac": "audio/flac",
        "ogg": "audio/ogg",
        "mp4": "video/mp4",
        "mkv": "video/x-matroska",
        "mov": "video/quicktime",
        "webm": "video/webm",
    }
    media_type = media_types.get(str(job.get("extension") or "").lower(), "application/octet-stream")
    return FileResponse(path, media_type=media_type, filename=str(job.get("filename") or path.name))


# One FFmpeg burn-in at a time keeps RAM bounded on small CPU-only hosts.
video_export_lock = Lock()


def _cleanup_video_export(tmp_dir: str) -> None:
    try:
        shutil.rmtree(tmp_dir, ignore_errors=True)
    finally:
        try:
            video_export_lock.release()
        except RuntimeError:
            pass


@app.post("/api/jobs/{job_id}/export-video", dependencies=[Depends(verify_api_token)])
def export_job_video(
    job_id: str,
    payload: Optional[Dict[str, Any]] = Body(default=None),
) -> FileResponse:
    """Burn edited Kurdish Sorani subtitles into the original video as MP4."""
    job = store.get(job_id)
    if not job:
        raise ApiError(404, "Job not found.", "JOB_NOT_FOUND")
    if job.get("status") != "completed":
        raise ApiError(
            409,
            f"Job is '{job.get('status')}', not completed. Wait for completion before exporting.",
            "JOB_NOT_COMPLETED",
        )
    extension = str(job.get("extension") or "").lower().lstrip(".")
    if not is_video_extension(extension):
        raise ApiError(
            400,
            "Burned-in MP4 export is only available for video uploads (MP4, MKV, MOV, WEBM).",
            "NOT_A_VIDEO",
        )
    raw_path = str(job.get("_input_path") or "")
    source = Path(raw_path).resolve() if raw_path else None
    upload_root = settings.upload_dir.resolve()
    if not source or not source.is_relative_to(upload_root) or not source.is_file():
        raise ApiError(404, "The original video file is no longer available.", "MEDIA_NOT_FOUND")

    if not video_export_lock.acquire(blocking=False):
        raise ApiError(
            409,
            "An MP4 export is already running. Wait for it to finish and try again.",
            "EXPORT_BUSY",
        )

    tmp_dir = ""
    handed_off = False
    try:
        settings.export_tmp_dir.mkdir(parents=True, exist_ok=True)
        tmp_dir = tempfile.mkdtemp(prefix="kurdsub-export-", dir=str(settings.export_tmp_dir))
        work_path = Path(tmp_dir)
        output_path = work_path / "export.mp4"

        request_payload = payload if isinstance(payload, dict) else {}
        request_segments = request_payload.get("segments")
        segments = request_segments if isinstance(request_segments, list) and request_segments else (job.get("segments") or [])
        title = str(request_payload.get("title") or job.get("filename") or "KurdSub subtitles").strip()
        burn_subtitles_into_video(
            source,
            output_path,
            segments,
            title=title,
            fonts_dir=settings.fonts_dir,
            ffmpeg_bin=settings.ffmpeg_bin,
            timeout_sec=settings.ffmpeg_burn_timeout_sec,
            subtitle_style=request_payload.get("subtitleStyle") if isinstance(request_payload.get("subtitleStyle"), dict) else None,
        )

        safe_stem = sanitize_filename(title).rsplit(".", 1)[0]
        ascii_stem = re.sub(r"[^0-9A-Za-z._-]+", "_", safe_stem).strip("._-")[:80] or "kurdsub-video"
        download_name = f"{ascii_stem}.mp4"
        response = FileResponse(
            path=str(output_path),
            media_type="video/mp4",
            filename=download_name,
            headers={"Cache-Control": "no-store"},
            background=BackgroundTask(_cleanup_video_export, tmp_dir),
        )
        handed_off = True
        LOG.info("Burned-in MP4 export ready for job %s (%s).", job_id, download_name)
        return response
    finally:
        if not handed_off:
            if tmp_dir:
                shutil.rmtree(tmp_dir, ignore_errors=True)
            try:
                video_export_lock.release()
            except RuntimeError:
                pass


@app.post("/api/jobs/{job_id}/cancel", dependencies=[Depends(verify_api_token)])
def cancel_job(job_id: str) -> Dict[str, Any]:
    job = store.cancel(job_id)
    if not job:
        raise ApiError(404, "Job not found.", "JOB_NOT_FOUND")
    if job.get("status") != "cancelled":
        raise ApiError(409, f"Job is already '{job.get('status')}' and cannot be cancelled.", "JOB_NOT_CANCELLABLE")
    return job_response(job)


@app.post("/api/jobs/{job_id}/retry", dependencies=[Depends(verify_api_token)])
def retry_job(job_id: str) -> Dict[str, Any]:
    if job_queue.active_job_id == job_id:
        raise ApiError(409, "Wait for current processing to stop before retrying.", "WORKER_BUSY")
    existing = store.get(job_id)
    if not existing:
        raise ApiError(404, "Job not found.", "JOB_NOT_FOUND")
    if existing.get("status") not in {"failed", "cancelled"}:
        raise ApiError(400, "Only failed or cancelled jobs can be retried.", "JOB_NOT_RETRYABLE")
    if not Path(str(existing.get("_input_path") or "")).is_file():
        raise ApiError(409, "The original upload is no longer available; upload the file again.", "AUDIO_NOT_FOUND")
    job = store.retry(job_id)
    if not job:
        raise ApiError(409, "Could not queue this job for retry.", "JOB_NOT_RETRYABLE")
    job_queue.enqueue(job_id)
    LOG.info("Re-queued job %s for processing.", job_id)
    return job_response(job)


@app.delete("/api/jobs/{job_id}", dependencies=[Depends(verify_api_token)])
def delete_job(job_id: str) -> Dict[str, Any]:
    existing = store.get(job_id)
    if not existing:
        raise ApiError(404, "Job not found.", "JOB_NOT_FOUND")
    store.cancel(job_id)
    removed = store.delete(job_id)
    LOG.info("Deleted job %s and its uploaded files.", job_id)
    return {"ok": bool(removed), "id": job_id}


def _build_health_payload() -> Dict[str, Any]:
    system: Dict[str, Any] = {}
    try:
        import psutil

        memory = psutil.virtual_memory()
        swap = psutil.swap_memory()
        system = {
            "cpu_percent": psutil.cpu_percent(interval=None),
            "cpu_count": psutil.cpu_count(logical=True),
            "load_average": list(os.getloadavg()) if hasattr(os, "getloadavg") else None,
            "memory": {
                "total_mb": round(memory.total / (1024 * 1024), 1),
                "available_mb": round(memory.available / (1024 * 1024), 1),
                "used_mb": round(memory.used / (1024 * 1024), 1),
                "percent": memory.percent,
            },
            "swap": {
                "total_mb": round(swap.total / (1024 * 1024), 1),
                "used_mb": round(swap.used / (1024 * 1024), 1),
                "percent": swap.percent,
            },
        }
    except Exception as exc:
        system = {"error": f"{type(exc).__name__}: {exc}"}

    try:
        disk = shutil.disk_usage(settings.data_dir)
        system["disk"] = {
            "total_gb": round(disk.total / (1024 ** 3), 2),
            "used_gb": round(disk.used / (1024 ** 3), 2),
            "free_gb": round(disk.free / (1024 ** 3), 2),
        }
    except OSError:
        pass

    ffmpeg = ffmpeg_info()
    models = registry.status()
    counts = store.counts()
    ready = bool(models.get("ready") and ffmpeg.get("available") and job_queue.running)
    return {
        "status": "ok" if ready else "degraded",
        "service": settings.app_name,
        "version": settings.version,
        "uptime_sec": round(time.time() - STARTED_AT, 1),
        "pid": os.getpid(),
        "queue": {
            "length": job_queue.qsize(),
            "active_job_id": job_queue.active_job_id,
            "worker_running": job_queue.running,
            "counts": counts,
        },
        "models": models,
        "ffmpeg": ffmpeg,
        "system": system,
        "config": settings.public_summary(),
        "timestamp": utc_now(),
    }


@app.get("/api/health", dependencies=[Depends(verify_api_token)])
def health() -> Dict[str, Any]:
    return _build_health_payload()


# ------------------------------------------------------------ admin models
def _admin_model_status_payload() -> Dict[str, Any]:
    payload = model_manager.status(registry)
    # Attach lightweight worker context the admin UI can show if needed.
    payload["worker"] = {
        "activeJobId": job_queue.active_job_id,
        "queueLength": job_queue.qsize(),
        "modelsReady": bool(registry.ready),
    }
    return payload


@app.get("/api/admin/models", dependencies=[Depends(verify_api_token)])
def admin_list_models() -> Dict[str, Any]:
    return _admin_model_status_payload()


@app.post("/api/admin/models/{model_id}/download", dependencies=[Depends(verify_api_token)])
def admin_download_model(model_id: str) -> Dict[str, Any]:
    result = model_manager.start_download(model_id)
    return {"ok": True, "action": "download", **result, "models": model_manager.status(registry)["models"]}


@app.post("/api/admin/models/{model_id}/load", dependencies=[Depends(verify_api_token)])
def admin_load_model(model_id: str) -> Dict[str, Any]:
    # Never load while a job is actively processing to avoid RAM spikes/races.
    if job_queue.active_job_id:
        raise ApiError(409, "Cannot load a model while a job is processing. Wait for the queue to finish.", "WORKER_BUSY")
    result = model_manager.load(model_id, registry)
    return {"ok": True, "action": "load", **result, "models": model_manager.status(registry)["models"]}


@app.post("/api/admin/models/{model_id}/unload", dependencies=[Depends(verify_api_token)])
def admin_unload_model(model_id: str) -> Dict[str, Any]:
    if job_queue.active_job_id:
        raise ApiError(409, "Cannot unload a model while a job is processing.", "WORKER_BUSY")
    result = model_manager.unload(model_id, registry)
    return {"ok": True, "action": "unload", **result, "models": model_manager.status(registry)["models"]}


@app.delete("/api/admin/models/{model_id}", dependencies=[Depends(verify_api_token)])
def admin_delete_model(model_id: str) -> Dict[str, Any]:
    if job_queue.active_job_id:
        raise ApiError(409, "Cannot delete a model while a job is processing.", "WORKER_BUSY")
    result = model_manager.delete(model_id, registry)
    return {"ok": True, "action": "delete", **result, "models": model_manager.status(registry)["models"]}


if __name__ == "__main__":  # local development convenience
    import uvicorn

    uvicorn.run(
        "app.worker:app",
        host=os.getenv("WORKER_HOST", "127.0.0.1"),
        port=int(os.getenv("WORKER_PORT", "8000")),
        workers=1,
    )
