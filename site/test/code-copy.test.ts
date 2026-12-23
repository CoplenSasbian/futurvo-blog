import { describe, expect, it } from 'vitest';
import { codeBlockText } from '../src/scripts/code-copy';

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
