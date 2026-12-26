import { describe, expect, it } from 'vitest';
import {
  codeBlockLineCount,
  codeBlockText,
  collapsedCodeHeight,
  languageLabel,
  shouldCollapseCodeBlock,
  shouldShowCodeToggle,
} from '../src/scripts/code-copy';

function codeElement(textContent: string | null): Element {
  return { textContent } as Element;
}

describe('codeBlockText', () => {
  it('removes the trailing newline and normalizes CRLF for clipboard copy', () => {
    expect(codeBlockText(codeElement('line 1\r\nline 2\r\n'))).toBe('line 1\nline 2');
  });

  it('keeps inner blank lines and handles empty or missing text', () => {
    expect(codeBlockText(codeElement('a\n\nb\n'))).toBe('a\n\nb');
    expect(codeBlockText(codeElement(''))).toBe('');
    expect(codeBlockText(codeElement(null))).toBe('');
  });
});

describe('languageLabel', () => {
  it('maps common code block languages to readable labels', () => {
    expect(languageLabel('rust')).toBe('Rust');
    expect(languageLabel('cpp')).toBe('C++');
    expect(languageLabel('c++')).toBe('C++');
    expect(languageLabel('toml')).toBe('TOML');
    expect(languageLabel('cmake')).toBe('CMake');
    expect(languageLabel('bash')).toBe('Bash');
    expect(languageLabel('sh')).toBe('Shell');
  });

  it('falls back to CODE or the uppercased language name', () => {
    expect(languageLabel(undefined)).toBe('CODE');
    expect(languageLabel('  ')).toBe('CODE');
    expect(languageLabel('zig')).toBe('ZIG');
  });
});

describe('code block folding', () => {
  it('counts lines after normalizing line endings and the trailing newline', () => {
    expect(codeBlockLineCount('a\nb\n')).toBe(2);
    expect(codeBlockLineCount('a\r\nb')).toBe(2);
    expect(codeBlockLineCount('a\n\nb\n')).toBe(3);
    expect(codeBlockLineCount('')).toBe(0);
  });

  it('collapses every block longer than 3 lines by default', () => {
    expect(shouldCollapseCodeBlock(3)).toBe(false);
    expect(shouldCollapseCodeBlock(4)).toBe(true);
    expect(shouldCollapseCodeBlock(52)).toBe(true);
  });

  it('only shows the toggle for blocks longer than 3 lines', () => {
    expect(shouldShowCodeToggle(3)).toBe(false);
    expect(shouldShowCodeToggle(4)).toBe(true);
  });

  it('shows 3 full lines plus half of the next line when collapsed', () => {
    expect(collapsedCodeHeight(52, 23.8, 16)).toBe(99);
    expect(collapsedCodeHeight(4, 23.8, 16)).toBe(99);
    expect(collapsedCodeHeight(3, 23.8, 16)).toBe(0);
    expect(collapsedCodeHeight(52, Number.NaN, 16)).toBe(100);
    expect(collapsedCodeHeight(52, 23.8, 12)).toBe(95);
  });
});
