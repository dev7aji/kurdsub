#!/usr/bin/env bash
set -Eeuo pipefail
systemctl start undertone-worker undertone-web
# EnvironmentFile is root-readable only; avoid putting credentials in curl's argv.
python3 - <<'PY'
import json, time, urllib.request
from pathlib import Path
env = dict(line.split("=", 1) for line in Path("/opt/undertone/.env").read_text().splitlines() if "=" in line and not line.startswith("#"))
worker = urllib.request.Request("http://127.0.0.1:8000/api/health", headers={"X-API-Token": env["WORKER_API_TOKEN"]})
web = "http://127.0.0.1:" + env.get("PORT", "4173") + "/api/public/config"
for _ in range(120):
    try:
        with urllib.request.urlopen(worker, timeout=5) as response:
            ready = json.load(response)["status"] == "ok"
        with urllib.request.urlopen(web, timeout=5) as response:
            if ready and "plans" in json.load(response):
                print("KurdSub is ready on port", env.get("PORT", "4173"))
                break
    except OSError:
        pass
    time.sleep(2)
else:
    raise SystemExit("Startup failed. Check journalctl -u undertone-worker -u undertone-web")
PY
