import * as vscode from 'vscode';
import type { ReaderState } from './reader';

/**
 * statusBar.ts — single status-bar item that mirrors the current
 * {@link ReaderState}. Click command is `readInVscode.next`.
 *
 * The text is truncated to {@link MAX_PREVIEW} characters after collapsing
 * whitespace so wide CJK pages do not blow out the status bar. The tooltip
 * carries the full current page plus paging hints.
 */

const MAX_PREVIEW = 25;

/** Above built-in status bar items (~100) so paging UI dominates the left rail. */
const STATUS_BAR_PRIORITY = 10000;

/**
 * Cap the tooltip body so a misconfigured (e.g. `charsPerPage=500` × 10k
 * pages) cannot blow up VS Code's hover renderer. The upper bound is a
 * defensive ceiling; the preview itself is already truncated to 25 chars.
 */
export const TOOLTIP_MAX_CHARS = 50_000;
const TOOLTIP_TRUNCATED_SUFFIX = '\n\n…(内容过长已截断)';

/**
 * Pick a Markdown code fence long enough that an attacker-controlled file
 * cannot close it from inside. Looks for the longest run of backticks in
 * `text` and uses one more.
 */
function fenceFor(text: string): string {
  let maxRun = 0;
  const re = /`+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length > maxRun) maxRun = m[0].length;
  }
  return '`'.repeat(Math.max(3, maxRun + 1));
}

export class StatusBarController implements vscode.Disposable {
  private item: vscode.StatusBarItem | undefined;

  /** Build the status bar item (called once at activate). */
  mount(): void {
    this.item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      STATUS_BAR_PRIORITY,
    );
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
    const fence = fenceFor(current);
    // Truncate the tooltip body to avoid DoS via huge MarkdownString rendering.
    // The user still sees the full page count + filename in the footer below.
    const safeContent =
      current.length > TOOLTIP_MAX_CHARS
        ? current.slice(0, TOOLTIP_MAX_CHARS) + TOOLTIP_TRUNCATED_SUFFIX
        : current;
    const tooltip = new vscode.MarkdownString(
      [
        fence,
        safeContent,
        fence,
        '',
        `${pageNum}/${total} · ${state.fileName} · ${state.encoding}` +
          ` · 单击=下一页 · 命令面板 "Read In VSCode: Jump To Page..." 跳转`,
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
