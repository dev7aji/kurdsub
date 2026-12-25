import { execFile, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './load-env.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
const children = new Map();
let stopping = false;
let shutdownTimer;
let webListening = false;
let aiListening = false;

// Closing the control pipe lets Uvicorn run its shutdown hooks on Windows,
// where ChildProcess.kill('SIGTERM') would terminate Python immediately.
const workerMain = `
import asyncio
import sys
import uvicorn

server = uvicorn.Server(uvicorn.Config("app.worker:app", host=sys.argv[1], port=int(sys.argv[2]), workers=1))

if sys.platform == "win32":
    import ctypes
    import msvcrt
    from ctypes import wintypes
    handle = wintypes.HANDLE(msvcrt.get_osfhandle(sys.stdin.fileno()))

    def pipe_closed():
        return not ctypes.windll.kernel32.PeekNamedPipe(handle, None, 0, None, None, None)
else:
    import select

    def pipe_closed():
        return bool(select.select([sys.stdin], [], [], 0)[0])

async def wait_for_shutdown():
    while not pipe_closed():
        await asyncio.sleep(0.2)
    server.should_exit = True

async def run():
    watcher = asyncio.create_task(wait_for_shutdown())
    try:
        await server.serve()
    finally:
        watcher.cancel()

asyncio.run(run())
`;

function findPython() {
  const venvPython = path.join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python');
  for (const executable of [venvPython, 'python3', 'python']) {
    if (executable === venvPython && !existsSync(executable)) continue;
    const probe = spawnSync(executable, ['--version'], { cwd: root, timeout: 5000, windowsHide: true });
    if (probe.status === 0 && /^Python 3\./m.test(`${probe.stdout}${probe.stderr}`)) return executable;
  }
  throw new Error('Python 3 was not found. Create a .venv and install the worker dependencies from requirements.txt.');
}

function signalTree(child, signal) {
  if (!child.pid) return;
  if (!windows) {
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') console.error(`[KurdSub] Could not signal process group ${child.pid}: ${error.message}`);
    }
  } else {
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => {
      if (error && children.has(child)) child.kill();
    });
  }
}

function stop(exitCode) {
  if (stopping) {
    for (const child of children.keys()) signalTree(child, 'SIGKILL');
    return;
  }
  stopping = true;
  process.exitCode = exitCode;
  if (!children.size) return;
  console.log('[KurdSub] Stopping web server and AI worker…');
  for (const [child, label] of children) {
    if (label === 'AI') child.stdin.end();
    else if (child.connected) child.disconnect();
  }
  shutdownTimer = setTimeout(() => {
    for (const child of children.keys()) signalTree(child, 'SIGKILL');
  }, 8000);
}

function launch(label, command, args, onLine) {
  const child = spawn(command, args, {
    cwd: root,
    detached: !windows,
    stdio: label === 'AI' ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  children.set(child, label);
  child.stdin?.on('error', () => {}); // The worker may already have exited.
  for (const [stream, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    createInterface({ input: stream, crlfDelay: Infinity }).on('line', line => {
      if (line) output.write(`[${label}] ${line}\n`);
      onLine(line);
    });
  }
  child.on('error', error => {
    console.error(`[${label}] Could not start: ${error.message}`);
    if (!stopping) stop(1);
  });
  child.once('close', (code, signal) => {
    children.delete(child);
    // Retire any subprocesses still in a POSIX group after its leader exits.
    if (!windows) signalTree(child, 'SIGKILL');
    if (!stopping) {
      console.error(`[${label}] Exited (${signal || code}).${label === 'AI' ? ' Check the Python environment and requirements.txt.' : ''}`);
      stop(code || 1);
    }
    if (!children.size) clearTimeout(shutdownTimer);
  });
}

for (const signal of ['SIGINT', 'SIGTERM', ...(windows ? ['SIGBREAK'] : [])]) {
  process.on(signal, () => stop(0));
}

try {
  await loadEnvFile(root);
  const configuredUrl = process.env.WORKER_URL?.trim();
  const workerUrl = configuredUrl ? new URL(configuredUrl) : null;
  const workerHost = (process.env.WORKER_HOST || workerUrl?.hostname || '127.0.0.1').replace(/^\[|\]$/g, '');
  if (!['127.0.0.1', 'localhost', '::1'].includes(workerHost)
      || (workerUrl && (workerUrl.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(workerUrl.hostname)
        || workerUrl.pathname !== '/' || workerUrl.search || workerUrl.hash || workerUrl.username || workerUrl.password))) {
    throw new Error('The launcher requires a local HTTP WORKER_URL and a loopback WORKER_HOST.');
  }
  const workerPort = Number(process.env.WORKER_PORT || (workerUrl ? workerUrl.port || '80' : '8000'));
  if (!Number.isInteger(workerPort) || workerPort < 1 || workerPort > 65535) {
    throw new Error('WORKER_PORT must be an integer between 1 and 65535.');
  }
  const bindHost = workerHost === 'localhost' ? '127.0.0.1' : workerHost;
  const urlHost = bindHost === '::1' ? '[::1]' : bindHost;
  // Keep both children on the same address, including when only WORKER_PORT is set.
  process.env.WORKER_URL = `http://${urlHost}:${workerPort}`;
  const python = findPython();
  const webPort = Number(process.env.PORT) || 4173;
  const webHost = process.env.HOST;
  const displayHost = !webHost || ['0.0.0.0', '::', '127.0.0.1'].includes(webHost) ? 'localhost' : webHost;
  const webUrl = `http://${displayHost.includes(':') ? `[${displayHost}]` : displayHost}:${webPort}`;

  async function reportReady() {
    if (stopping || !webListening || !aiListening) return;
    try {
      const response = await fetch(`${process.env.WORKER_URL}/api/health`, {
        headers: { 'X-API-Token': process.env.WORKER_API_TOKEN?.trim() || '' },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`health check returned HTTP ${response.status}`);
      const health = await response.json();
      if (stopping) return;
      if (health.status !== 'ok') {
        console.warn('[AI] Worker is online but not ready for jobs. Check its model and FFmpeg status.');
      } else {
        console.log('[AI] Worker ready for jobs.');
      }
      console.log(`KurdSub Studio: ${webUrl}/ | Admin: ${webUrl}/admin`);
    } catch (error) {
      if (!stopping) console.warn(`[AI] Could not verify worker readiness: ${error.message}`);
    }
  }

  launch('AI', python, ['-u', '-c', workerMain, bindHost, String(workerPort)], line => {
    if (aiListening || !line.includes('Uvicorn running on ')) return;
    aiListening = true;
    void reportReady();
  });
  const webRoot = existsSync(path.join(root, 'dist', 'index.html')) ? 'dist' : '.';
  launch('WEB', process.execPath, ['scripts/serve.mjs', webRoot], line => {
    if (webListening || !line.startsWith('[serve] KurdSub ')) return;
    webListening = true;
    void reportReady();
  });
} catch (error) {
  console.error(`[KurdSub] ${error.message}`);
  stop(1);
}
