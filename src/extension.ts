import * as vscode from 'vscode';
import { Reader } from './reader';
import { ProgressStore } from './progress';
import { StatusBarController } from './statusBar';

/**
 * extension.ts — extension activation entry. Wires the singleton {@link Reader}
 * to commands and the {@link StatusBarController}. Reads configuration from
 * `readInVscode.*` on each render so users see updates without a reload.
 */

interface ReadConfig {
  charsPerPage: number;
  pageStep: number;
  stripMarkdown: boolean;
  trimWhitespace: boolean;
  rememberProgress: boolean;
  statusBarPrefix: string;
}

function getConfig(): ReadConfig {
  const c = vscode.workspace.getConfiguration('readInVscode');
  return {
    charsPerPage: c.get<number>('charsPerPage') ?? 30,
    pageStep: c.get<number>('pageStep') ?? 1,
    stripMarkdown: c.get<boolean>('stripMarkdown') ?? true,
    trimWhitespace: c.get<boolean>('trimWhitespace') ?? true,
    rememberProgress: c.get<boolean>('rememberProgress') ?? true,
    statusBarPrefix: c.get<string>('statusBarPrefix') ?? '📖 ',
  };
}

let reader: Reader | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const progressStore = new ProgressStore(context.workspaceState);
  const statusBar = new StatusBarController();
  statusBar.mount();

  reader = new Reader(
    {
      onStateChange: (state) => {
        const cfg = getConfig();
        statusBar.render(state, {
          charsPerPage: cfg.charsPerPage,
          statusBarPrefix: cfg.statusBarPrefix,
        });
      },
    },
    progressStore,
  );

  context.subscriptions.push(
    statusBar,
    reader,
    vscode.commands.registerCommand('readInVscode.open', () => reader!.openViaDialog()),
    vscode.commands.registerCommand('readInVscode.next', () => reader!.next()),
    vscode.commands.registerCommand('readInVscode.prev', () => reader!.prev()),
    vscode.commands.registerCommand('readInVscode.nextBig', () => reader!.nextBig()),
    vscode.commands.registerCommand('readInVscode.prevBig', () => reader!.prevBig()),
    vscode.commands.registerCommand('readInVscode.restart', () => reader!.restart()),
    vscode.commands.registerCommand('readInVscode.stop', () => reader!.stop()),
    vscode.commands.registerCommand('readInVscode.jumpTo', async () => {
      const input = await vscode.window.showInputBox({
        prompt: '跳转到第几页?',
        placeHolder: '例如 5',
        validateInput: (v) => (/^\d+$/.test(v) ? null : '请输入正整数'),
      });
      if (input) {
        reader!.jumpTo(parseInt(input, 10) - 1);
      }
    }),
  );

  // React to configuration changes while the extension is alive so the user
  // can tweak `charsPerPage` / `statusBarPrefix` and see it on the next event.
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!reader) return;
      const touched = [
        'charsPerPage',
        'pageStep',
        'stripMarkdown',
        'trimWhitespace',
        'rememberProgress',
        'statusBarPrefix',
      ];
      if (touched.some((k) => e.affectsConfiguration(`readInVscode.${k}`))) {
        const cfg = getConfig();
        statusBar.render(reader.state ?? null, {
          charsPerPage: cfg.charsPerPage,
          statusBarPrefix: cfg.statusBarPrefix,
        });
      }
    }),
  );
}

export function deactivate(): void {
  reader?.dispose();
  reader = undefined;
}
