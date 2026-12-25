"""Thread-safe, JSON-backed job store with single-process FIFO semantics."""

from __future__ import annotations

import copy
import json
import logging
import os
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

LOG = logging.getLogger(__name__)

TERMINAL_STATUSES = {"completed", "failed"}
MAX_LOG_LINES = 200


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def make_job_record(
    job_id: str,
    filename: str,
    extension: str,
    content_type: str,
    size_bytes: int,
    work_dir: Path,
    input_path: Path,
) -> Dict[str, Any]:
    now = utc_now()
    return {
        "id": job_id,
        "status": "queued",
        "progress": 0,
        "stage": "queued",
        "filename": filename,
        "extension": extension,
        "content_type": content_type or "application/octet-stream",
        "size_bytes": int(size_bytes),
        "segments": [],
        "error": None,
        "language": None,
        "duration_sec": None,
        "created_at": now,
        "updated_at": now,
        "started_at": None,
        "finished_at": None,
        "logs": [],
        "_work_dir": str(work_dir),
        "_input_path": str(input_path),
    }


def public_job(job: Dict[str, Any], queue_position: Optional[int] = None) -> Dict[str, Any]:
    """Return JSON-safe job data without internal filesystem paths."""
    data = {key: copy.deepcopy(value) for key, value in job.items() if not key.startswith("_")}
    data["logs"] = list(data.get("logs", []))[-40:]
    if data.get("status") == "queued":
        data["queue_position"] = queue_position
    elif data.get("status") == "processing":
        data["queue_position"] = 0
    else:
        data["queue_position"] = None
    return data


class JobCapacityError(Exception):
    pass


class JobStore:
    def __init__(self, jobs_file: Path, upload_dir: Path, max_jobs: int = 200) -> None:
        self.jobs_file = Path(jobs_file)
        self.upload_dir = Path(upload_dir)
        self.max_jobs = max(10, int(max_jobs))
        self._lock = threading.RLock()
        self._jobs: Dict[str, Dict[str, Any]] = {}
        self.jobs_file.parent.mkdir(parents=True, exist_ok=True)
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        self.load()

    # ------------------------------------------------------------------ disk
    def load(self) -> None:
        with self._lock:
            if not self.jobs_file.exists():
                self._jobs = {}
                self._cleanup_storage()
                return
            try:
                raw = self.jobs_file.read_text(encoding="utf-8")
                payload = json.loads(raw) if raw.strip() else {}
                jobs = payload.get("jobs") if isinstance(payload, dict) else None
                if not isinstance(jobs, dict):
                    raise ValueError("jobs.json does not contain a jobs object")
                self._jobs = {
                    str(job_id): job
                    for job_id, job in jobs.items()
                    if isinstance(job, dict) and job.get("id")
                }
                LOG.info("Loaded %d job record(s) from %s", len(self._jobs), self.jobs_file)
            except Exception as exc:  # corrupt or unreadable state must not stop the worker
                backup = self.jobs_file.with_suffix(f".corrupt-{int(datetime.now().timestamp())}.json")
                try:
                    shutil.copy2(self.jobs_file, backup)
                except OSError:
                    backup = None
                LOG.error("Could not read %s (%s). Leaving uploads intact.", self.jobs_file, exc)
                if backup:
                    LOG.error("Corrupt job store copied to %s", backup)
                raise RuntimeError("Could not read worker job database") from exc
            self._recover_interrupted()
            self._cleanup_storage()

    def save(self) -> None:
        """Atomic write: temp file + os.replace so a crash cannot truncate jobs."""
        with self._lock:
            payload = {
                "version": 1,
                "updated_at": utc_now(),
                "jobs": self._jobs,
            }
            tmp = self.jobs_file.with_suffix(f".tmp-{os.getpid()}")
            tmp.write_text(
                json.dumps(payload, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            os.replace(tmp, self.jobs_file)

    # ------------------------------------------------------------------- jobs
    def create(self, job: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            if len(self._jobs) >= self.max_jobs:
                raise JobCapacityError("Job storage is full. Delete an old job before uploading another recording.")
            self._jobs[job["id"]] = job
            self.save()
            return copy.deepcopy(job)

    def get(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            job = self._jobs.get(job_id)
            return copy.deepcopy(job) if job else None

    def pending_ids(self) -> List[str]:
        with self._lock:
            return [job["id"] for job in self._jobs.values() if job["status"] == "queued"]

    def update(self, job_id: str, **fields: Any) -> Optional[Dict[str, Any]]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            if job.get("status") == "cancelled":
                return copy.deepcopy(job)
            job.update(fields)
            job["updated_at"] = utc_now()
            self.save()
            return copy.deepcopy(job)

    def append_log(self, job_id: str, message: str) -> None:
        line = f"{utc_now()}  {message}"
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            logs = job.setdefault("logs", [])
            logs.append(line)
            if len(logs) > MAX_LOG_LINES:
                del logs[: len(logs) - MAX_LOG_LINES]
            job["updated_at"] = utc_now()
            self.save()

    def fail(self, job_id: str, code: str, message: str, stage: Optional[str] = None) -> None:
        current = self.get(job_id) or {}
        self.update(
            job_id,
            status="failed",
            stage=stage or current.get("stage") or "failed",
            error={"code": code, "message": message, "stage": stage or current.get("stage")},
            finished_at=utc_now(),
        )
        self.append_log(job_id, f"FAILED [{code}]: {message}")

    def counts(self) -> Dict[str, int]:
        with self._lock:
            counts = {"queued": 0, "processing": 0, "completed": 0, "failed": 0, "total": len(self._jobs)}
            for job in self._jobs.values():
                status = str(job.get("status"))
                if status in counts:
                    counts[status] += 1
            return counts

    def list_jobs(self, status: Optional[str] = None, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            jobs = list(self._jobs.values())
        if status:
            jobs = [job for job in jobs if job.get("status") == status]
        jobs.sort(key=lambda job: str(job.get("created_at", "")), reverse=True)
        return [copy.deepcopy(job) for job in jobs[: max(1, min(200, int(limit)))]]

    def queue_position(self, job_id: str) -> Optional[int]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            if job.get("status") == "processing":
                return 0
            if job.get("status") != "queued":
                return None
            queued = sorted(
                (j for j in self._jobs.values() if j.get("status") == "queued"),
                key=lambda j: str(j.get("created_at", "")),
            )
            for index, queued_job in enumerate(queued, start=1):
                if queued_job.get("id") == job_id:
                    return index
            return None

    # -------------------------------------------------------------- lifecycle
    def cleanup_normalized(self, job: Dict[str, Any]) -> None:
        """Delete temporary normalized WAV files while keeping the original upload."""
        raw = job.get("_work_dir")
        if not raw:
            return
        try:
            work_dir = Path(raw).resolve()
            upload_root = self.upload_dir.resolve()
            if not work_dir.is_relative_to(upload_root):
                return
            for name in ("normalized.wav", "temp.wav", "normalized.tmp.wav"):
                target = work_dir / name
                if target.is_file():
                    target.unlink(missing_ok=True)
        except (OSError, ValueError):
            LOG.warning("Could not clean temporary audio in %s", raw)

    def cleanup_work_dir(self, job: Dict[str, Any]) -> None:
        raw = job.get("_work_dir")
        if not raw:
            return
        try:
            path = Path(raw).resolve()
            upload_root = self.upload_dir.resolve()
            if path.is_relative_to(upload_root) and path != upload_root:
                shutil.rmtree(path, ignore_errors=True)
        except (OSError, ValueError):
            LOG.warning("Could not clean work dir %s", raw)

    def delete(self, job_id: str) -> bool:
        """Remove a job record and its uploaded file directory."""
        with self._lock:
            job = self._jobs.pop(job_id, None)
            if not job:
                return False
            self.cleanup_work_dir(job)
            self.save()
            return True

    def cancel(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            if job.get("status") == "processing":
                job.update(
                    status="cancelled",
                    stage="cancelled",
                    finished_at=utc_now(),
                    updated_at=utc_now(),
                    error={"code": "CANCELLED", "message": "Cancelled by administrator.", "stage": "cancelled"},
                )
                logs = job.setdefault("logs", [])
                logs.append(f"{utc_now()}  CANCELLED: job cancelled before completion.")
                self.cleanup_normalized(job)
                self.save()
            return copy.deepcopy(job)

    def retry(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            if job.get("status") not in TERMINAL_STATUSES | {"cancelled"}:
                return None
            input_path = Path(str(job.get("_input_path") or ""))
            if not input_path.is_file():
                return None
            job.update(
                status="queued",
                progress=0,
                stage="queued",
                segments=[],
                error=None,
                duration_sec=None,
                started_at=None,
                finished_at=None,
                updated_at=utc_now(),
            )
            logs = job.setdefault("logs", [])
            logs.append(f"{utc_now()}  Re-queued for processing by administrator.")
            self.cleanup_normalized(job)
            self.save()
            return copy.deepcopy(job)

    def _recover_interrupted(self) -> None:
        changed = False
        for job in self._jobs.values():
            if job.get("status") in {"queued", "processing"}:
                # A previous worker process stopped mid-job. Fail safely instead of
                # trying to resume a missing temp file or double-processing.
                job.update(
                    {
                        "status": "failed",
                        "stage": "failed",
                        "error": {
                            "code": "WORKER_RESTARTED",
                            "message": "Worker restarted before this job finished. Please retry or upload the file again.",
                            "stage": job.get("stage"),
                        },
                        "finished_at": utc_now(),
                        "updated_at": utc_now(),
                    }
                )
                logs = job.setdefault("logs", [])
                logs.append(f"{utc_now()}  FAILED [WORKER_RESTARTED]: worker restarted during job processing.")
                self.cleanup_normalized(job)
                changed = True
        if changed:
            self.save()

    def _cleanup_storage(self) -> None:
        """Remove temporary files for terminal jobs and orphan upload directories."""
        for job in list(self._jobs.values()):
            if job.get("status") in TERMINAL_STATUSES or job.get("status") == "cancelled":
                self.cleanup_normalized(job)
        try:
            for entry in self.upload_dir.iterdir():
                if entry.is_dir() and entry.name not in self._jobs:
                    shutil.rmtree(entry, ignore_errors=True)
                elif entry.is_file():
                    entry.unlink(missing_ok=True)
        except OSError as exc:
            LOG.warning("Could not clean upload directory %s: %s", self.upload_dir, exc)

