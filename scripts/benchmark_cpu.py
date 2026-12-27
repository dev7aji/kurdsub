"""Run the real offline worker queue and exports against the bundled speech clips.

Requires httpx for FastAPI's in-process TestClient. Uses an isolated job store.
"""
import json
import os
from pathlib import Path
import sys
import tempfile
import time

import psutil
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def run_clip(client, path):
    start = time.perf_counter()
    with path.open("rb") as audio:
        response = client.post("/api/jobs", files={"file": (path.name, audio, "audio/mpeg")})
    response.raise_for_status()
    url = response.headers["location"]
    progress = -1
    while True:
        response = client.get(url)
        response.raise_for_status()
        job = response.json()
        assert progress <= job["progress"] <= 100, job
        progress = job["progress"]
        if job["status"] == "completed":
            break
        if job["status"] in ("failed", "cancelled") or time.perf_counter() - start > 180:
            raise RuntimeError(job.get("error") or job["stage"])
        time.sleep(.1)
    elapsed = time.perf_counter() - start
    assert progress == 100 and job["segments"]
    print(f"{path.name}: {job['duration_sec']:.2f}s audio in {elapsed:.2f}s")
    last = 0
    for cue in job["segments"]:
        assert last <= cue["start"] < cue["end"] <= job["duration_sec"], cue
        assert cue["en"] and any("\u0621" <= c <= "\u06ff" for c in cue["ckb"]), cue
        last = cue["end"]
        print(f"  {cue['start']:.3f}–{last:.3f}  {cue['en']}  →  {cue['ckb']}")
    for fmt in ("srt", "vtt", "txt", "json"):
        response = client.get(f"{url}/export/{fmt}")
        response.raise_for_status()
        text = response.content.decode("utf-8-sig")
        if fmt == "json":
            data = json.loads(text)
            assert data["targetLanguage"] == "ckb_Arab"
            assert len(data["segments"]) == len(job["segments"])
        for cue in job["segments"]:
            assert "\u2067" + cue["ckb"] + "\u2069" in text
    return job["duration_sec"], elapsed


def main():
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(WORKER_DATA_DIR=tmp, WORKER_API_TOKEN="", CUDA_VISIBLE_DEVICES="",
                          HF_HUB_OFFLINE="1", WHISPER_LOCAL_ONLY="true", NLLB_LOCAL_ONLY="true",
                          NLLB_ALLOW_TRANSFORMERS_FALLBACK="false", WORKER_LOG_LEVEL="WARNING")
        from app.worker import app, registry
        start = time.perf_counter()
        with TestClient(app) as client:
            print(f"Worker startup: {time.perf_counter() - start:.2f}s")
            assert registry.ready, registry.status()
            for model in (registry.whisper.model.model, registry.translation.ct2):
                print(model.device, model.compute_type)
                assert model.device == "cpu" and model.compute_type.startswith("int8")
            print(registry.whisper.display_name, registry.translation.hf_model_id)
            results = [run_clip(client, ROOT / "assets" / (name + ".mp3"))
                       for name in ("summit", "podcast", "interview", "keynote")]
            audio, elapsed = map(sum, zip(*results))
            print(f"{audio:.2f}s in {elapsed:.2f}s ({audio/elapsed:.2f}x real time); 16 exports OK")
            memory = psutil.Process().memory_info()
            if hasattr(memory, "peak_wset"):
                print(f"Peak working set: {memory.peak_wset / 2**30:.2f} GiB")
            else:
                print(f"Current RSS: {memory.rss / 2**30:.2f} GiB")


if __name__ == "__main__":
    main()
