/**
 * 把纯文本切分成长度约 charsPerPage 的页。
 *
 * 计数规则:
 *   - CJK 字符每个算 1 字
 *   - 拉丁/数字 连续的"单词"算 1 字 (一个 token)
 *   - 标点连串算 1 token
 *   - 空白序列 (含换行) 算 1 token
 *
 * 边界优先级:
 *   1. 句末标点 (。 . ! ? ！？)
 *   2. 段落换行 (\n\n)
 *   3. 空格
 *   4. 强制按 token 截断
 *
 * 边界点最多超出目标 charsPerPage * 1.2 倍,
 * 否则强制按 token 数截断。
 *
 * 至少返回 1 页; 空文本返回 [""].
 */

export interface PaginatorStats {
    totalPages: number;
    averagePageLength: number;
}

export interface PaginatorOptions {
    trimWhitespace?: boolean;
}

const SENTENCE_END_PUNCT = new Set(["。", ".", "!", "?", "！", "？"]);

/**
 * 合并多余空白: \s+ -> 单空格; \n{3,} -> \n\n.
 * 行内 \n 视为普通空白.
 */
export function normalizeWhitespace(text: string): string {
    return text
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t\f\v]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/[ \t]+/g, " ");
}

interface Token {
    text: string;
    /** 是否"好边界": 句末标点 / 段落换行 / 空格 */
    isBreak: boolean;
    /** 优先级: 2 = 句末标点, 1 = 段落换行, 0 = 空格, -1 = 普通 */
    breakPriority: number;
}

const CJK_RE = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u;
const WORD_RE = /[A-Za-z0-9]/;

/**
 * 切成 token 列表, 每个 token 算 1 字.
 *
 * 规则:
 *   - 连续的 CJK 字符 各自成 token (便于精确边界)
 *   - 连续的拉丁/数字 (含 _) 合并成 1 token (一个 word)
 *   - 连续的标点 (非空白、非 word) 合并成 1 token
 *   - 连续空白 (\\s+) 合并成 1 token
 *
 * 为何 CJK 不合并: 中文几乎每个字都自成句意, 切短便于精准分页.
 */
export function tokenize(text: string): Token[] {
    const tokens: Token[] = [];

    // Code-point 迭代以正确处理 surrogate pair.
    // 用 Array.from 把 surrogate pair 合并成 code point.
    const chars = Array.from(text);

    for (let idx = 0; idx < chars.length; idx++) {
        const ch = chars[idx];

        if (isWhitespace(ch)) {
            // 合并连续空白.
            let j = idx;
            while (j + 1 < chars.length && isWhitespace(chars[j + 1])) j++;
            const slice = chars.slice(idx, j + 1).join("");
            tokens.push(makeBreakToken(slice, slice.includes("\n\n") ? 1 : 0));
            idx = j;
            continue;
        }

        if (WORD_RE.test(ch)) {
            // 合并连续 word chars (含 _).
            let j = idx;
            while (j + 1 < chars.length && /[A-Za-z0-9_]/.test(chars[j + 1])) j++;
            tokens.push({ text: chars.slice(idx, j + 1).join(""), isBreak: false, breakPriority: -1 });
            idx = j;
            continue;
        }

        if (CJK_RE.test(ch)) {
            tokens.push({ text: ch, isBreak: false, breakPriority: -1 });
            continue;
        }

        // 其余当作"标点" — 连续相同类合并.
        let j = idx;
        while (j + 1 < chars.length
            && !isWhitespace(chars[j + 1])
            && !WORD_RE.test(chars[j + 1])
            && !CJK_RE.test(chars[j + 1])) {
            j++;
        }
        const slice = chars.slice(idx, j + 1).join("");
        const isSentenceEnd = [...slice].some(c => SENTENCE_END_PUNCT.has(c));
        tokens.push(makeBreakToken(slice, isSentenceEnd ? 2 : -1));
        idx = j;
    }

    return tokens;
}

function isWhitespace(ch: string): boolean {
    // \s matches ASCII whitespace plus Unicode whitespace categories.
    return /\s/.test(ch);
}

function makeBreakToken(text: string, priority: number): Token {
    return { text, isBreak: true, breakPriority: priority };
}

/**
 * @internal 供测试使用
 */
export function countTokens(text: string): number {
    if (text.length === 0) return 0;
    const trimmed = text.replace(/^\s+|\s+$/g, "");
    if (trimmed.length === 0) return 0;
    return tokenize(trimmed).length;
}

/**
 * 主入口: 把文本切成若干页.
 *
 * 算法:
 *   - token 化后, 扫描一次.
 *   - 用 pageStart / lastBreakAfter 跟踪当前页起点 / 最近好边界.
 *   - 当 (idx - pageStart + 1) > charsPerPage 时, 在 lastBreakAfter 处切.
 *   - 若 lastBreakAfter <= pageStart (即超长无边界), 强制按 charsPerPage 截断.
 */
export function paginate(
    text: string,
    charsPerPage: number,
    opts?: PaginatorOptions,
): string[] {
    const trim = opts?.trimWhitespace ?? true;
    // NaN / Infinity would silently disable cuts (every comparison returns false)
    // and pin the entire text on one page. Reject up front.
    if (!Number.isFinite(charsPerPage) || charsPerPage <= 0) {
        throw new Error("charsPerPage must be a finite positive number");
    }

    if (text.length === 0) return [""];

    const normalized = trim ? normalizeWhitespace(text) : text;
    if (normalized.length === 0) return [""];

    const tokens = tokenize(normalized);
    if (tokens.length === 0) return [""];

    const pages: string[] = [];
    const hardLimit = Math.max(charsPerPage, Math.ceil(charsPerPage * 1.2));

    let pageStart = 0;
    let lastBreakAfter = -1; // last "good" cut position (exclusive)

    const flushPage = (endExclusive: number) => {
        if (endExclusive > pageStart) {
            const slice = tokens.slice(pageStart, endExclusive).map(t => t.text).join("");
            pages.push(slice);
        }
        // Skip whitespace after the cut.
        let next = endExclusive;
        while (next < tokens.length && tokens[next].isBreak) next++;
        pageStart = next;
        lastBreakAfter = -1;
    };

    for (let idx = 0; idx < tokens.length; idx++) {
        const tok = tokens[idx];
        const inPage = idx - pageStart + 1; // tentative count including this token

        // Record candidate break after this token.
        if (tok.breakPriority >= 0) {
            lastBreakAfter = idx + 1;
        }

        if (inPage > charsPerPage) {
            // Need to cut BEFORE this token (don't include it on the current page).
            if (lastBreakAfter > pageStart && lastBreakAfter <= idx) {
                flushPage(lastBreakAfter);
            } else if (idx - pageStart > hardLimit) {
                // Force cut because page is too long even without a good boundary.
                flushPage(pageStart + charsPerPage);
            } else {
                // Could extend a bit further; but tentative already exceeded.
                // Pick best fallback: cut right before idx to honor the limit.
                flushPage(idx);
            }
        }
    }

    // Flush remainder.
    if (pageStart < tokens.length) {
        flushPage(tokens.length);
    }

    if (pages.length === 0) pages.push("");

    return pages;
}

export function paginateWithStats(
    text: string,
    charsPerPage: number,
    opts?: PaginatorOptions,
): { pages: string[]; stats: PaginatorStats } {
    const pages = paginate(text, charsPerPage, opts);
    const total = pages.length;
    const totalChars = pages.reduce((acc, p) => acc + countTokens(p), 0);
    return {
        pages,
        stats: {
            totalPages: total,
            averagePageLength: total === 0 ? 0 : Math.round((totalChars / total) * 100) / 100,
        },
    };
}