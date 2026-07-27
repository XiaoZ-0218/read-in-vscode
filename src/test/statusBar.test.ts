/**
 * statusBar.test.ts — status bar formatting + security guards.
 *
 * The status bar is the single user-facing surface, so its formatting rules
 * are a contract:
 *   - preview truncates at 25 chars with `…`
 *   - whitespace inside the current page collapses for the preview only
 *   - render(null) hides the item
 *   - tooltip MUST NOT set `isTrusted = true` (file content is user-controlled)
 *   - tooltip fence length scales with the longest backtick run in the page
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

interface FakeItem {
  text: string;
  tooltip: { value: string; isTrusted?: boolean } | undefined;
  command: string | undefined;
  visibility: boolean;
  show: ReturnType<typeof vi.fn>;
  hide: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
}

let lastItem: FakeItem | undefined;

vi.mock('vscode', () => ({
  window: {
    createStatusBarItem: () => {
      const item: FakeItem = {
        text: '',
        tooltip: undefined,
        command: undefined,
        visibility: false,
        show: vi.fn(function (this: FakeItem) {
          this.visibility = true;
        }) as unknown as FakeItem['show'],
        hide: vi.fn(function (this: FakeItem) {
          this.visibility = false;
        }) as unknown as FakeItem['hide'],
        dispose: vi.fn() as unknown as FakeItem['dispose'],
      };
      lastItem = item;
      return item;
    },
  },
  StatusBarAlignment: { Left: 1 },
  MarkdownString: class {
    constructor(public value: string, public isTrusted?: boolean) {}
  },
}));

import { StatusBarController } from '../statusBar';
import type { ReaderState } from '../reader';

const stateOf = (current: string, totalPages = 1): ReaderState =>
  ({
    fileUri: 'file:///x/a.txt',
    filePath: '/x/a.txt',
    fileName: 'a.txt',
    pages: Array.from({ length: totalPages }, (_, i) => (i === 0 ? current : 'unused')),
    currentPage: 0,
    totalPages,
    totalChars: current.length,
    encoding: 'utf-8',
    openedAt: 0,
  } as ReaderState);

beforeEach(() => {
  lastItem = undefined;
});

describe('StatusBarController.render()', () => {
  it('mount() creates the item with the next-page command', () => {
    const sb = new StatusBarController();
    sb.mount();
    expect(lastItem?.command).toBe('readInVscode.next');
  });

  it('preview truncates at 25 chars with …', () => {
    const sb = new StatusBarController();
    sb.mount();
    const long = 'x'.repeat(200);
    sb.render(stateOf(long), { charsPerPage: 30, statusBarPrefix: '' });
    expect(lastItem!.text).toContain('x'.repeat(25) + '…');
    expect(lastItem!.text).toContain('[1/1]');
    expect(lastItem!.show).toHaveBeenCalled();
  });

  it('does NOT truncate when ≤ 25 chars', () => {
    const sb = new StatusBarController();
    sb.mount();
    sb.render(stateOf('hello world'), { charsPerPage: 30, statusBarPrefix: '' });
    expect(lastItem!.text).toContain('hello world');
    expect(lastItem!.text).not.toContain('…');
  });

  it('collapses whitespace in the preview', () => {
    const sb = new StatusBarController();
    sb.mount();
    sb.render(stateOf('foo\t\n  bar   baz'), {
      charsPerPage: 30,
      statusBarPrefix: '',
    });
    expect(lastItem!.text).toContain('foo bar baz');
  });

  it('render(null) hides the item', () => {
    const sb = new StatusBarController();
    sb.mount();
    sb.render(null, { charsPerPage: 30, statusBarPrefix: '' });
    expect(lastItem!.hide).toHaveBeenCalled();
    expect(lastItem!.visibility).toBe(false);
  });

  it('statusBarPrefix is prepended to the text', () => {
    const sb = new StatusBarController();
    sb.mount();
    sb.render(stateOf('hi'), { charsPerPage: 30, statusBarPrefix: '📖 ' });
    expect(lastItem!.text.startsWith('📖 ')).toBe(true);
  });

  it('shows [N/M] with 1-based page number', () => {
    const sb = new StatusBarController();
    sb.mount();
    const s = stateOf('page one', 5);
    s.currentPage = 2;
    sb.render(s, { charsPerPage: 30, statusBarPrefix: '' });
    expect(lastItem!.text).toContain('[3/5]');
  });
});

describe('StatusBarController security guards', () => {
  it('tooltip is NEVER marked isTrusted (file content is user-controlled)', () => {
    const sb = new StatusBarController();
    sb.mount();
    sb.render(stateOf('safe content'), {
      charsPerPage: 30,
      statusBarPrefix: '',
    });
    // MarkdownString ctor was called with (value) only — no second arg.
    expect(lastItem!.tooltip?.isTrusted).toBeUndefined();
  });

  it('uses a longer fence when page content contains triple backticks', () => {
    const sb = new StatusBarController();
    sb.mount();
    const sneaky = 'normal\n```\ninjected\n```\nmore';
    sb.render(stateOf(sneaky), { charsPerPage: 30, statusBarPrefix: '' });
    const value = lastItem!.tooltip!.value;
    // The longest run of backticks in the input is 3; the fence should be
    // at least 4 to prevent premature closure.
    expect(value).toMatch(/^````/m);
    expect(value).toMatch(/````$/m);
  });

  it('uses a 3-backtick fence for content with no backticks', () => {
    const sb = new StatusBarController();
    sb.mount();
    sb.render(stateOf('plain text'), {
      charsPerPage: 30,
      statusBarPrefix: '',
    });
    expect(lastItem!.tooltip!.value.startsWith('```')).toBe(true);
  });
});

describe('StatusBarController.render() before mount()', () => {
  it('is a safe no-op (does not throw on null state)', () => {
    const sb = new StatusBarController();
    expect(() => sb.render(null, { charsPerPage: 30, statusBarPrefix: '' })).not.toThrow();
  });
});