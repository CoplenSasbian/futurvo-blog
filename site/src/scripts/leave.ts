import { siteConfig } from '../config';

export {};

function readTarget(): string | null {
  const raw = new URLSearchParams(window.location.search).get('url');
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function reportExternalClick(targetUrl: string): void {
  try {
    void fetch(`${siteConfig.apiBase}/api/v1/link-clicks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // 上报失败不阻塞跳转
  }
}

const message = document.getElementById('leave-message');
const targetElement = document.getElementById('leave-target');
const continueLink = document.getElementById('leave-continue');
const closeButton = document.getElementById('leave-close');
const target = readTarget();

closeButton?.addEventListener('click', () => window.close());

if (message && targetElement && continueLink instanceof HTMLAnchorElement) {
  if (target) {
    targetElement.textContent = target;
    targetElement.hidden = false;
    continueLink.href = target;
    continueLink.hidden = false;
    continueLink.addEventListener('click', () => reportExternalClick(target));
  } else {
    message.textContent = '链接地址无效或已失效，请返回文章重新打开。';
  }
}
