import * as vscode from 'vscode';
import { stripMarkdown } from './markdownStripper';
import { normalizeWhitespace } from './paginator';

export const SUPPORTED_EXTENSIONS = ['.md', '.markdown', '.txt'] as const;
export type SupportedExt = typeof SUPPORTED_EXTENSIONS[number];

export function isSupported(uri: vscode.Uri): boolean {
    const lower = uri.fsPath.toLowerCase();
    return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export interface LoadedFile {
    uri: vscode.Uri;
    text: string;
    size: number;
    encoding: 'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be' | 'gb18030';
}

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;
const UTF16_LE_BOM = [0xff, 0xfe] as const;
const UTF16_BE_BOM = [0xfe, 0xff] as const;

function startsWith(bytes: Uint8Array, sig: readonly number[]): boolean {
    if (bytes.length < sig.length) return false;
    for (let i = 0; i < sig.length; i++) {
        if (bytes[i] !== sig[i]) return false;
    }
    return true;
}

interface DecodeResult {
    text: string;
    encoding: LoadedFile['encoding'];
}

/**
 * 检测 BOM 并解码. 无 BOM 先试 UTF-8 (fatal), 失败兜底 GB18030.
 */
function detectAndDecode(bytes: Uint8Array): DecodeResult {
    if (startsWith(bytes, UTF8_BOM)) {
        // 去掉 BOM, 用 UTF-8 解码剩余字节.
        const slice = bytes.subarray(UTF8_BOM.length);
        // TextDecoder 'utf-8' 默认会处理 BOM, 但我们已经剥掉了, 所以用 fatal=false 也无所谓.
        const text = new TextDecoder('utf-8').decode(slice);
        return { text, encoding: 'utf-8-bom' };
    }
    if (startsWith(bytes, UTF16_LE_BOM)) {
        const slice = bytes.subarray(UTF16_LE_BOM.length);
        const text = new TextDecoder('utf-16le').decode(slice);
        return { text, encoding: 'utf-16le' };
    }
    if (startsWith(bytes, UTF16_BE_BOM)) {
        const slice = bytes.subarray(UTF16_BE_BOM.length);
        const text = new TextDecoder('utf-16be').decode(slice);
        return { text, encoding: 'utf-16be' };
    }

    // 无 BOM: 先尝试 UTF-8 (fatal=true, 非法序列抛错).
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return { text, encoding: 'utf-8' };
    } catch {
        // 兜底 GB18030 (向上兼容 GBK / GB2312).
        const text = new TextDecoder('gb18030').decode(bytes);
        return { text, encoding: 'gb18030' };
    }
}

/**
 * 加载文件并按选项处理.
 *
 * 流程:
 *   1. vscode.workspace.fs.readFile 拿字节
 *   2. BOM 检测 -> 解码
 *   3. trimWhitespace -> normalizeWhitespace
 *   4. .md/.markdown && stripMarkdown -> stripMarkdown
 */
export async function loadFile(
    uri: vscode.Uri,
    opts: { stripMarkdown: boolean; trimWhitespace: boolean },
): Promise<LoadedFile> {
    const bytes = await vscode.workspace.fs.readFile(uri);
    const { text, encoding } = detectAndDecode(bytes);

    const lower = uri.fsPath.toLowerCase();
    const isMarkdown = lower.endsWith('.md') || lower.endsWith('.markdown');

    let processed = text;

    // trim / 统一空白在前 — markdown 结构保留期更稳定.
    if (opts.trimWhitespace) {
        processed = normalizeWhitespace(processed);
    }

    if (opts.stripMarkdown && isMarkdown) {
        processed = stripMarkdown(processed);
        if (opts.trimWhitespace) {
            processed = normalizeWhitespace(processed);
        }
    }

    return {
        uri,
        text: processed,
        size: bytes.byteLength,
        encoding,
    };
}