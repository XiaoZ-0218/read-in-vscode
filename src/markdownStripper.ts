/**
 * 把轻量 markdown 转纯文本 (按行处理, 不解析 HTML, 不处理嵌套)。
 *
 * 处理项:
 *   - 跳过 fenced code block (```...```)
 *   - 去掉行内代码 (`...`)
 *   - 去掉标题前缀 (#, ##, ...)
 *   - 把 [text](url) -> text; ![alt](url) -> alt
 *   - 去掉粗体/斜体/删除线标记 (*, _, **, __, ~~)
 *   - 列表项前导 (- * + 1.) 去掉
 *   - 引用前缀 (> ) 去掉
 *   - 多余空行合并
 */

const FENCE_OPEN = /^\s*```.*$/;
const FENCE_CLOSE = /^\s*```\s*$/;

const HEADING_RE = /^\s{0,3}#{1,6}\s+/;
const BLOCKQUOTE_RE = /^\s{0,3}>\s?/;
const UL_RE = /^\s{0,3}[-*+]\s+/;
const OL_RE = /^\s{0,3}\d+\.\s+/;
const HR_RE = /^\s{0,3}(?:-\s?){3,}$|^\s{0,3}(?:\*\s?){3,}$|^\s{0,3}(?:_\s?){3,}$/;

const INLINE_CODE_RE = /`([^`\n]+)`/g;
const IMAGE_RE = /!\[([^\]]*)\]\([^)]*\)/g;
const LINK_RE = /\[([^\]]+)\]\([^)]*\)/g;
const BOLD_ITAL_RE = /(\*\*|__)(.*?)\1|(\*|_)(?=\S)(.*?)(?<=\S)\3/g;
const STRIKE_RE = /~~(.*?)~~/g;

export function stripMarkdown(input: string): string {
    if (input == null || input.length === 0) return "";

    // 统一换行符.
    const text = input.replace(/\r\n?/g, "\n");
    const lines = text.split("\n");

    const out: string[] = [];
    let inFence = false;

    for (const rawLine of lines) {
        const line = rawLine;

        if (!inFence && FENCE_OPEN.test(line)) {
            inFence = true;
            continue; // 丢弃开头的围栏行
        }
        if (inFence) {
            if (FENCE_CLOSE.test(line)) {
                inFence = false;
            } else {
                out.push(line); // 围栏内行原样保留 (不应用其他 markdown 规则)
            }
            continue;
        }

        // 先做行内处理 (行内代码 / 链接 / 图片 / 强调 / 删除线), 这样列表项里的内联代码也能被剥除.
        let processed = line;
        processed = processed.replace(INLINE_CODE_RE, "$1");
        processed = processed.replace(IMAGE_RE, "$1");
        processed = processed.replace(LINK_RE, "$1");
        processed = processed.replace(STRIKE_RE, "$1");
        processed = processed.replace(BOLD_ITAL_RE, "$2$4");

        // 标题 / 引用 / 列表 / 分隔线 — 整行处理.
        if (HEADING_RE.test(processed)) {
            out.push(processed.replace(HEADING_RE, ""));
            continue;
        }
        if (HR_RE.test(processed)) {
            out.push("");
            continue;
        }
        if (UL_RE.test(processed)) {
            out.push(processed.replace(UL_RE, ""));
            continue;
        }
        if (OL_RE.test(processed)) {
            out.push(processed.replace(OL_RE, ""));
            continue;
        }
        if (BLOCKQUOTE_RE.test(processed)) {
            out.push(processed.replace(BLOCKQUOTE_RE, ""));
            continue;
        }

        out.push(processed);
    }

    // 合并连续空行.
    const merged: string[] = [];
    let prevEmpty = false;
    for (const ln of out) {
        const empty = ln.trim().length === 0;
        if (empty && prevEmpty) continue;
        merged.push(ln);
        prevEmpty = empty;
    }

    // 去掉首尾空行.
    while (merged.length > 0 && merged[0].trim().length === 0) merged.shift();
    while (merged.length > 0 && merged[merged.length - 1].trim().length === 0) merged.pop();

    return merged.join("\n");
}