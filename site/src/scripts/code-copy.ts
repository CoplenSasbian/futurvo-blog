const COPY_LABEL = '复制';
const COPIED_LABEL = '已复制';
const FAILED_LABEL = '复制失败';
const RESET_DELAY_MS = 1800;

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
    button.className = 'code-copy-button';
    button.textContent = COPY_LABEL;
    button.title = '复制代码';
    button.setAttribute('aria-label', '复制代码');
    let resetTimer: number | undefined;

    const resetButton = (): void => {
      button.textContent = COPY_LABEL;
      button.title = '复制代码';
      button.setAttribute('aria-label', '复制代码');
      button.classList.remove('is-copied', 'is-error');
    };
    const showResult = (copied: boolean): void => {
      button.textContent = copied ? COPIED_LABEL : FAILED_LABEL;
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
