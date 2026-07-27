import * as vscode from 'vscode';
import { paginate } from './paginator';
import { loadFile, isSupported, LoadedFile } from './fileLoader';
import type { ProgressStore } from './progress';
import type { ProgressEntry } from './progress';
import { getReadConfig } from './config';

/**
 * reader.ts — single reading session state machine.
 *
 * Owns pagination, navigation, and per-file progress. Emits state changes via
 * the {@link ReaderEvents.onStateChange} callback so the host (extension) can
 * re-render the status bar without the reader knowing about that detail.
 */

export interface ReaderState {
  fileUri: string;
  filePath: string;
  fileName: string;
  pages: string[];
  currentPage: number;
  totalPages: number;
  totalChars: number;
  encoding: string;
  openedAt: number;
}

export interface ReaderEvents {
  onStateChange: (state: ReaderState | null) => void;
}

/** Hard-coded "big step" for nextBig/prevBig. */
const BIG_STEP = 10;

export class Reader implements vscode.Disposable {
  private _state: ReaderState | null = null;
  private _currentUri: vscode.Uri | null = null;
  /** Bumped on every `openUri` so concurrent loads can self-cancel. */
  private _openGen = 0;

  constructor(
    private readonly events: ReaderEvents,
    private readonly progressStore?: ProgressStore,
  ) {}

  /** Current state, or null if no file is loaded. */
  get state(): ReaderState | null {
    return this._state;
  }

  // ---------- private helpers ----------

  private fire(): void {
    try {
      this.events.onStateChange(this._state);
    } catch {
      // swallow listener errors so reading state stays consistent
    }
  }

  /** Persist current page to progress store, if enabled. Fire-and-forget. */
  private persistProgress(): void {
    if (!this.progressStore || !this._currentUri || !this._state) return;
    if (!getReadConfig().rememberProgress) return;
    const entry: ProgressEntry = {
      page: this._state.currentPage,
      updatedAt: Date.now(),
    };
    // Log persistence failures — silent loss of "remember progress" is the
    // most-confused report we'd otherwise debug hours later.
    this.progressStore.set(this._currentUri, entry).catch((err) => {
      console.error('readInVscode: failed to persist reading progress', err);
    });
  }

  private basename(uri: vscode.Uri): string {
    const idx = Math.max(uri.fsPath.lastIndexOf('/'), uri.fsPath.lastIndexOf('\\'));
    return idx >= 0 ? uri.fsPath.slice(idx + 1) : uri.fsPath;
  }

  private clampPage(n: number): number {
    if (!this._state) return 0;
    const total = this._state.totalPages;
    if (total <= 0) return 0;
    if (!Number.isFinite(n)) return 0;
    return Math.min(Math.max(Math.trunc(n), 0), total - 1);
  }

  /**
   * Common teardown for `openUri` failure paths. Clears state and emits
   * `null` only if this `myGen` is still the current generation — a newer
   * `openUri` that already won should not have its state wiped by the loser.
   */
  private failOpen(myGen: number): void {
    if (myGen !== this._openGen) return;
    this._state = null;
    this._currentUri = null;
    this.fire();
  }

  private setPage(n: number): void {
    if (!this._state) return;
    const clamped = this.clampPage(n);
    if (clamped === this._state.currentPage) return;
    this._state = { ...this._state, currentPage: clamped };
    this.persistProgress();
    this.fire();
  }

  // ---------- public API ----------

  /** Pick file via `vscode.window.showOpenDialog`, then load. */
  async openViaDialog(): Promise<boolean> {
    const picks = await vscode.window.showOpenDialog({
      filters: { Novels: ['md', 'markdown', 'txt'] },
      canSelectMany: false,
    });
    if (!picks || picks.length === 0) return false;
    const uri = picks[0];
    if (!isSupported(uri)) {
      void vscode.window.showErrorMessage(`不支持的文件: ${uri.fsPath}`);
      return false;
    }
    await this.openUri(uri);
    return this._state !== null;
  }

  /**
   * Load a specific Uri. Resumes from saved progress when `rememberProgress`
   * is enabled and a progress entry exists.
   *
   * Concurrent calls self-cancel: each entry bumps `_openGen`, so a slow load
   * for an older file won't overwrite the state set by a newer load.
   */
  async openUri(uri: vscode.Uri): Promise<void> {
    const myGen = ++this._openGen;
    const cfg = getReadConfig();
    let loaded: LoadedFile;
    try {
      loaded = await loadFile(uri, {
        stripMarkdown: cfg.stripMarkdown,
        trimWhitespace: cfg.trimWhitespace,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(`Read-In-VSCode: 加载失败 (${msg})`);
      this.failOpen(myGen);
      return;
    }
    if (myGen !== this._openGen) return; // a newer openUri won the race

    let pages: string[];
    try {
      // paginate() can throw for non-finite / non-positive charsPerPage.
      // Wrap so a corrupt config can't crash the command handler with an
      // unhandled rejection — the error path mirrors loadFile() above.
      pages = paginate(loaded.text, cfg.charsPerPage, {
        trimWhitespace: cfg.trimWhitespace,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(`Read-In-VSCode: 分页失败 (${msg})`);
      this.failOpen(myGen);
      return;
    }
    const saved = this.progressStore?.get(uri);
    const startPage = saved
      ? Math.min(Math.max(saved.page, 0), Math.max(pages.length - 1, 0))
      : 0;

    this._currentUri = uri;
    this._state = {
      fileUri: uri.toString(),
      filePath: uri.fsPath,
      fileName: this.basename(uri),
      pages,
      currentPage: startPage,
      totalPages: pages.length,
      totalChars: loaded.text.length,
      encoding: loaded.encoding,
      openedAt: Date.now(),
    };
    this.persistProgress();
    this.fire();
  }

  next(): void {
    if (!this._state) return;
    this.setPage(this._state.currentPage + getReadConfig().pageStep);
  }

  prev(): void {
    if (!this._state) return;
    this.setPage(this._state.currentPage - getReadConfig().pageStep);
  }

  nextBig(): void {
    if (!this._state) return;
    this.setPage(this._state.currentPage + BIG_STEP);
  }

  prevBig(): void {
    if (!this._state) return;
    this.setPage(this._state.currentPage - BIG_STEP);
  }

  /** Jump to a 0-based page; out-of-range or non-numeric input is clamped/ignored. */
  jumpTo(n: number): void {
    if (!this._state) return;
    if (!Number.isFinite(n)) return;
    this.setPage(n);
  }

  /** Return to the first page. */
  restart(): void {
    if (!this._state) return;
    this.setPage(0);
  }

  /** Clear the active reading session and hide the status bar. */
  stop(): void {
    if (this._state === null && this._currentUri === null) return;
    this._state = null;
    this._currentUri = null;
    // Route through fire() so listener errors are swallowed consistently with
    // every other state transition (without this, a throwing listener would
    // crash deactivate()).
    this.fire();
  }

  dispose(): void {
    this._state = null;
    this._currentUri = null;
  }
}
