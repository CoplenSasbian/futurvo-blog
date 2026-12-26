const RESET_DELAY_MS = 1800;
const COLLAPSE_LINE_THRESHOLD = 3;
export const CODE_PREVIEW_LINES = 3;
export const CODE_PREVIEW_OVERFLOW = 0.5;

const ICONS = {
  copy: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>',
  copied: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"></path></svg>',
  failed: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"></path></svg>',
} as const;

const LANGUAGE_LABELS: Record<string, string> = {
  bash: 'Bash',
  sh: 'Shell',
  shell: 'Shell',
  zsh: 'Zsh',
  rust: 'Rust',
  rs: 'Rust',
  cpp: 'C++',
  'c++': 'C++',
  cxx: 'C++',
  cc: 'C++',
  c: 'C',
  cmake: 'CMake',
  toml: 'TOML',
  json: 'JSON',
  jsonc: 'JSONC',
  yaml: 'YAML',
  yml: 'YAML',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  python: 'Python',
  py: 'Python',
  go: 'Go',
  java: 'Java',
  kotlin: 'Kotlin',
  swift: 'Swift',
  sql: 'SQL',
  md: 'Markdown',
  markdown: 'Markdown',
  xml: 'XML',
  ini: 'INI',
  diff: 'Diff',
  dockerfile: 'Dockerfile',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  bat: 'Batch',
  text: 'Text',
  txt: 'Text',
  plaintext: 'Text',
};

export function languageLabel(language: string | null | undefined): string {
  const key = (language ?? '').trim().toLowerCase();
  if (!key) return 'CODE';
  return LANGUAGE_LABELS[key] ?? key.toUpperCase();
}

export function codeBlockText(code: Element): string {
  return (code.textContent ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
}

export function codeBlockLineCount(text: string): number {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (!normalized) return 0;
  return normalized.split('\n').length;
}

export function shouldCollapseCodeBlock(lineCount: number): boolean {
  return lineCount > COLLAPSE_LINE_THRESHOLD;
}

export function shouldShowCodeToggle(lineCount: number): boolean {
  return lineCount > CODE_PREVIEW_LINES;
}

export function collapsedCodeHeight(lineCount: number, lineHeight: number, paddingTop: number): number {
  if (lineCount <= CODE_PREVIEW_LINES) return 0;
  const lh = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 24;
  const pt = Number.isFinite(paddingTop) ? paddingTop : 0;
  return Math.round(pt + lh * (CODE_PREVIEW_LINES + CODE_PREVIEW_OVERFLOW));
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
  let blockIndex = 0;
  for (const pre of blocks) {
    if (pre.closest('.code-block')) continue;
    const code = pre.querySelector('code');
    if (!code) continue;

    const text = codeBlockText(code);
    const lineCount = codeBlockLineCount(text);
    const language = languageLabel(pre.dataset.language);

    const wrapper = document.createElement('div');
    wrapper.className = 'code-block';
    wrapper.dataset.language = pre.dataset.language ?? '';
    wrapper.dataset.codeLines = String(lineCount);

    const header = document.createElement('div');
    header.className = 'code-block-header';
    const lang = document.createElement('span');
    lang.className = 'code-block-lang';
    lang.textContent = language;
    const lines = document.createElement('span');
    lines.className = 'code-block-lines';
    lines.textContent = `${lineCount} 行`;
    const actions = document.createElement('div');
    actions.className = 'code-block-actions';

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'code-toggle-button';

    const body = document.createElement('div');
    body.className = 'code-block-body';
    body.id = `code-block-body-${blockIndex++}`;
    toggle.setAttribute('aria-controls', body.id);

    const fade = document.createElement('button');
    fade.type = 'button';
    fade.className = 'code-block-fade';
    fade.tabIndex = -1;
    fade.setAttribute('aria-hidden', 'true');
    const fadeHint = document.createElement('span');
    fadeHint.className = 'code-block-fade-hint';
    fadeHint.innerHTML = '展开<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
    fade.append(fadeHint);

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
      void copyTextToClipboard(text).then(showResult);
    });

    pre.replaceWith(wrapper);
    body.append(pre, fade);
    const showToggle = shouldShowCodeToggle(lineCount);
    if (showToggle) {
      actions.append(toggle, button);
    } else {
      actions.append(button);
    }
    header.append(lang, lines, actions);
    wrapper.append(header, body);

    if (showToggle) {
      const preStyle = getComputedStyle(pre);
      const lineHeight = parseFloat(preStyle.lineHeight);
      const paddingTop = parseFloat(preStyle.paddingTop);
      const collapsedHeight = collapsedCodeHeight(lineCount, lineHeight, paddingTop);
      wrapper.style.setProperty('--code-collapsed-height', `${collapsedHeight}px`);
      const fadeHeight = Number.isFinite(lineHeight) && lineHeight > 0 ? Math.round(lineHeight * CODE_PREVIEW_OVERFLOW) : 12;
      wrapper.style.setProperty('--code-fade-height', `${fadeHeight}px`);

      const setCollapsed = (collapsed: boolean): void => {
        wrapper.classList.toggle('is-collapsed', collapsed);
        toggle.textContent = collapsed ? '展开全部' : '收起';
        toggle.title = collapsed ? '展开代码' : '收起代码';
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.setAttribute('aria-label', collapsed ? `展开全部代码，共 ${lineCount} 行` : '收起代码');
      };
      setCollapsed(shouldCollapseCodeBlock(lineCount));
      toggle.addEventListener('click', () => {
        setCollapsed(!wrapper.classList.contains('is-collapsed'));
      });
      fade.addEventListener('click', () => {
        setCollapsed(false);
      });
    }
  }
}
