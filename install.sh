#!/usr/bin/env bash
set -Eeuo pipefail
[[ $EUID == 0 ]] || { echo 'Run with sudo bash install.sh' >&2; exit 1; }
src=$(cd -- "$(dirname -- "$0")" && pwd -P)
root=/opt/undertone
. /etc/os-release
[[ $ID == ubuntu && ( $VERSION_ID == 22.04 || $VERSION_ID == 24.04 ) ]] || {
  echo 'Ubuntu 22.04 or 24.04 is required.' >&2; exit 1;
}
export DEBIAN_FRONTEND=noninteractive
for unit in undertone-worker undertone-web; do systemctl stop "$unit" 2>/dev/null || true; done
apt-get update
apt-get install -y ffmpeg curl git python3 python3-venv ca-certificates gnupg openssl libgomp1 util-linux
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null || ! command -v npm >/dev/null; then
  install -d /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key |
    gpg --dearmor --yes -o /etc/apt/keyrings/undertone-node.gpg
  echo 'deb [signed-by=/etc/apt/keyrings/undertone-node.gpg] https://deb.nodesource.com/node_22.x nodistro main' >/etc/apt/sources.list.d/undertone-node.list
  apt-get update
  apt-get install -y nodejs
fi
if (( $(awk '/^MemTotal:/{print $2}' /proc/meminfo) < 8388608 && $(awk '/^SwapTotal:/{print $2}' /proc/meminfo) < 4194304 )); then
  swap=/undertone.swap
  if [[ ! -e $swap ]]; then
    (umask 077; dd if=/dev/zero of="$swap" bs=1M count=4096 status=progress)
    mkswap "$swap"
  fi
  if ! swapon --show=NAME --noheadings | grep -Fxq "$swap"; then swapon "$swap"; fi
  grep -q "^$swap " /etc/fstab || echo "$swap none swap sw 0 0" >>/etc/fstab
fi
id undertone >/dev/null 2>&1 || useradd --system --user-group --home-dir /var/lib/undertone --shell /usr/sbin/nologin undertone
install -d "$root"
install -d -m 0750 -o undertone -g undertone /var/lib/undertone "$root"/{data,models,worker_data}
if [[ $src != "$root" ]]; then
  for entry in app scripts server js css admin assets studio.html package.json package-lock.json requirements.txt site.webmanifest robots.txt sitemap.xml _headers start.sh; do
    cp -R "$src/$entry" "$root/"
  done
fi
cd "$root"
chmod +x start.sh "$src/install.sh" "$src/start.sh"
if [[ ! -e .env ]]; then
  (umask 077; cat >.env.new <<EOF
NODE_ENV=production
HOST=0.0.0.0
PORT=4173
ADMIN_EMAIL=admin@kurdsub.local
ADMIN_PASSWORD=$(openssl rand -hex 24)
SESSION_SECRET=$(openssl rand -hex 32)
WORKER_API_TOKEN=$(openssl rand -hex 32)
WHISPER_MODEL=small.en
NLLB_VARIANT=1.3b
WHISPER_LOCAL_ONLY=true
NLLB_LOCAL_ONLY=true
NLLB_ALLOW_TRANSFORMERS_FALLBACK=false
MAX_UPLOAD_MB=4096
HF_HOME=$root/models/hf-cache
EOF
  mv .env.new .env)
fi
chmod 600 .env
npm install --include=dev
npm run build
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install --no-cache-dir -r requirements.txt
runuser -u undertone -- env HF_HOME="$root/models/hf-cache" "$root/.venv/bin/python" "$root/scripts/download_models.py"
runuser -u undertone -- env HF_HOME="$root/models/hf-cache" HF_HUB_OFFLINE=1 NLLB_ALLOW_TRANSFORMERS_FALLBACK=false "$root/.venv/bin/python" "$root/scripts/selftest.py"
for name in worker web; do
  if [[ $name == worker ]]; then
    exec_start="$root/.venv/bin/python -m uvicorn app.worker:app --host 127.0.0.1 --port 8000 --workers 1"
  else
    exec_start="$(command -v node) scripts/serve.mjs dist"
  fi
  cat >"/etc/systemd/system/undertone-$name.service" <<EOF
[Unit]
Description=KurdSub $name
After=network.target
[Service]
User=undertone
Group=undertone
WorkingDirectory=$root
EnvironmentFile=$root/.env
Environment=UNDERTONE_ENV_LOADED=1
Environment=HF_HUB_OFFLINE=1
Environment=TRANSFORMERS_OFFLINE=1
Environment=CUDA_VISIBLE_DEVICES=
ExecStart=$exec_start
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
UMask=0077
[Install]
WantedBy=multi-user.target
EOF
done
systemctl daemon-reload
systemctl enable undertone-worker undertone-web
systemctl restart undertone-worker undertone-web
bash "$root/start.sh"
