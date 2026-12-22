#!/usr/bin/env node
// 一条命令启动本地开发环境：Cloudflare Worker（本地 D1）+ Astro dev。
// 用法：npm run dev    Ctrl+C 同时退出两个进程。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const workerDir = path.join(root, 'worker');
const astroBin = path.join(root, 'node_modules', 'astro', 'bin', 'astro.mjs');
const wranglerBin = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

function readPort(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : fallback;
}

const sitePort = readPort(process.env.SITE_PORT, 4321);
const workerPort = readPort(process.env.WORKER_PORT, 8787);
const workerOrigin = `http://127.0.0.1:${workerPort}`;

for (const [name, bin] of [['astro', astroBin], ['wrangler', wranglerBin]]) {
  if (!existsSync(bin)) {
    console.error(`找不到 ${name}，请先在项目根目录执行 npm ci。`);
    process.exit(1);
  }
}

let workerChild = null;
let siteChild = null;
let shuttingDown = false;

function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  stopChild(siteChild);
  stopChild(workerChild);
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// 每次启动先尝试应用本地 D1 迁移，保证新建/修改的迁移生效。
console.log('▸ 应用本地 D1 迁移…');
const migration = spawnSync(process.execPath, [wranglerBin, 'd1', 'migrations', 'apply', 'DB', '--local'], {
  cwd: workerDir,
  stdio: 'inherit',
});
if (migration.status !== 0) {
  console.warn('本地 D1 迁移未成功（可稍后手动执行 npx wrangler d1 migrations apply DB --local），继续启动…');
}

console.log(`▸ 启动本地 Worker：${workerOrigin}`);
workerChild = spawn(process.execPath, [wranglerBin, 'dev', '--ip', '127.0.0.1', '--port', String(workerPort)], {
  cwd: workerDir,
  stdio: 'inherit',
  env: process.env,
});
workerChild.on('exit', (code, signal) => {
  if (!shuttingDown) {
    console.error(`本地 Worker 已退出（${code ?? signal}）`);
    shutdown(code ?? 1);
  }
});

async function waitForWorker() {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (workerChild.exitCode !== null) throw new Error('本地 Worker 启动失败');
    try {
      const response = await fetch(`${workerOrigin}/api/v1/health`);
      if (response.ok) return;
    } catch {
      // Worker 仍在启动，继续等待
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('等待本地 Worker 启动超时');
}

try {
  await waitForWorker();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  shutdown(1);
}

console.log(`▸ 启动 Astro dev：http://localhost:${sitePort}（/api、/go 代理到 ${workerOrigin}）`);
siteChild = spawn(process.execPath, [astroBin, 'dev', '--host', '127.0.0.1', '--port', String(sitePort)], {
  cwd: siteDir,
  stdio: 'inherit',
  env: { ...process.env, WORKER_ORIGIN: workerOrigin },
});
siteChild.on('exit', (code, signal) => {
  if (!shuttingDown) {
    console.error(`Astro dev 已退出（${code ?? signal}）`);
    shutdown(code ?? 1);
  }
});
