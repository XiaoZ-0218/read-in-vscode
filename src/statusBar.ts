import * as vscode from 'vscode';
import type { ReaderState } from './reader';

/**
 * statusBar.ts — single status-bar item that mirrors the current
 * {@link ReaderState}. Click command is `readInVscode.next`.
 *
 * The text is truncated to {@link MAX_PREVIEW} graphemes after collapsing
 * whitespace so wide CJK pages do not blow out the status bar. The tooltip
 * carries the full current page plus paging hints.
 */

const MAX_PREVIEW = 25;

export class StatusBarController implements vscode.Disposable {
  private item: vscode.StatusBarItem | undefined;

  /** Build the status bar item (called once at activate). */
  mount(): void {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10000);
    this.item.command = 'readInVscode.next';
  }

  /** Update with current state (null = hide). */
  render(
    state: ReaderState | null,
    opts: { charsPerPage: number; statusBarPrefix: string },
  ): void {
    if (!this.item) return;
    if (!state) {
      this.item.hide();
      return;
    }

    const pageNum = state.currentPage + 1;
    const total = state.totalPages;
    const current = state.pages[state.currentPage] ?? '';
    const flat = current.replace(/\s+/g, ' ').trim();
    const preview = flat.length > MAX_PREVIEW ? flat.slice(0, MAX_PREVIEW) + '…' : flat;

    this.item.text = `${opts.statusBarPrefix}${preview}  [${pageNum}/${total}]`;
    const tooltip = new vscode.MarkdownString(
      [
        '```',
        current,
        '```',
        '',
        `${pageNum}/${total} · 单击=下一页 · 命令面板 "Read In VSCode: Jump To Page..." 跳转`,
      ].join('\n'),
    );
    // NOTE: do not enable `isTrusted` — file content is user-controlled and a
    // trusted MarkdownString would let a malicious .md file inject `command:`
    // links or external image tracking in the status-bar hover.
    this.item.tooltip = tooltip;
    this.item.show();
  }

  dispose(): void {
    this.item?.dispose();
    this.item = undefined;
  }
}
