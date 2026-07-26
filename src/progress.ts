import * as vscode from 'vscode';

/**
 * progress.ts — per-file page progress, persisted in `Memento`.
 *
 * Stored under the single key `readInVscode.progress` as a map from a stable
 * file key to a {@link ProgressEntry}. The key is the workspace-relative path
 * when the file lives in a workspace folder, otherwise the full Uri string so
 * that opening a loose file still remembers progress across sessions.
 */

export interface ProgressEntry {
  /** 0-based last read page index. */
  page: number;
  /** Unix ms when the entry was last written. */
  updatedAt: number;
}

interface ProgressMap {
  [key: string]: ProgressEntry;
}

const STORAGE_KEY = 'readInVscode.progress';

export class ProgressStore {
  constructor(private readonly memento: vscode.Memento) {}

  /**
   * Stable, machine-independent key:
   *  - in-workspace: `vscode.workspace.asRelativePath(uri)`
   *  - outside-workspace: `uri.toString()`
   */
  private keyFor(uri: vscode.Uri): string {
    let rel: string;
    try {
      rel = vscode.workspace.asRelativePath(uri, false);
    } catch {
      rel = uri.fsPath;
    }
    if (rel && rel !== uri.fsPath && !rel.startsWith('..')) {
      return rel;
    }
    return uri.toString();
  }

  private readMap(): ProgressMap {
    return this.memento.get<ProgressMap>(STORAGE_KEY, {});
  }

  get(uri: vscode.Uri): ProgressEntry | undefined {
    const map = this.readMap();
    return map[this.keyFor(uri)];
  }

  async set(uri: vscode.Uri, entry: ProgressEntry): Promise<void> {
    const map = this.readMap();
    map[this.keyFor(uri)] = entry;
    await this.memento.update(STORAGE_KEY, map);
  }

  async clear(uri: vscode.Uri): Promise<void> {
    const map = this.readMap();
    const key = this.keyFor(uri);
    if (!(key in map)) return;
    delete map[key];
    await this.memento.update(STORAGE_KEY, map);
  }

  async clearAll(): Promise<void> {
    await this.memento.update(STORAGE_KEY, {});
  }
}
