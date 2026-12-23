const RESET_DELAY_MS = 1800;

const ICONS = {
  copy: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>',
  copied: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"></path></svg>',
  failed: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"></path></svg>',
} as const;

export function codeBlockText(code: Element): string {
  return (code.textContent ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
}

function fallbackCopyText(text: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.focus({ preventScroll: true });
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    textarea.remove();
  }
  return copied;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 权限被拒绝时继续尝试兼容回退。
    }
  }
  return fallbackCopyText(text);
}

export function initCodeCopyButtons(root: ParentNode = document): void {
  const blocks = root.querySelectorAll<HTMLPreElement>('.article-content pre');
  for (const pre of blocks) {
    if (pre.closest('.code-block')) continue;
    const code = pre.querySelector('code');
    if (!code) continue;

    const wrapper = document.createElement('div');
    wrapper.className = 'code-block';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'code-copy-button is-icon-only';
    button.innerHTML = ICONS.copy;
    button.title = '复制代码';
    button.setAttribute('aria-label', '复制代码');
    let resetTimer: number | undefined;

    const resetButton = (): void => {
      button.innerHTML = ICONS.copy;
      button.title = '复制代码';
      button.setAttribute('aria-label', '复制代码');
      button.classList.remove('is-copied', 'is-error');
    };
    const showResult = (copied: boolean): void => {
      button.innerHTML = copied ? ICONS.copied : ICONS.failed;
      button.title = copied ? '已复制代码' : '复制失败，请手动选择代码';
      button.setAttribute('aria-label', button.title);
      button.classList.toggle('is-copied', copied);
      button.classList.toggle('is-error', !copied);
      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(resetButton, RESET_DELAY_MS);
    };

    button.addEventListener('click', () => {
      void copyTextToClipboard(codeBlockText(code)).then(showResult);
    });

    pre.replaceWith(wrapper);
    wrapper.append(button, pre);
  }
}
