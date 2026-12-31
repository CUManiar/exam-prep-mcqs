"use client";

import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { isHtmlContent, sanitizeExplanationHtml } from "../lib/htmlUtils";

interface HtmlExplanationProps {
  text?: string | null;
  className?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInlineMarkdown(line: string): string {
  let out = escapeHtml(line);
  // Inline code: `...`
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  // Bold: **...** or __...__
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  // Italic: *...*
  out = out.replace(/(^|[^\*])\*([^\*\n]+)\*/g, "$1<em>$2</em>");
  return out;
}

function hasLatexMath(text: string): boolean {
  return (
    /\\\([\s\S]+?\\\)/.test(text) ||
    /\\\[[\s\S]+?\\\]/.test(text) ||
    /\$\$[\s\S]+?\$\$/.test(text) ||
    /(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/.test(text)
  );
}

function hasMarkdownFormatting(text: string): boolean {
  return (
    /\*\*[^*]+\*\*/.test(text) ||
    /`[^`]+`/.test(text) ||
    /^\s*[-*•]\s+/m.test(text) ||
    /^\s*\d+[.)]\s+/m.test(text) ||
    /^\s*#{1,3}\s+/m.test(text)
  );
}

function renderKatexSafe(tex: string, displayMode: boolean): string {
  try {
    const html = katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      trust: false,
      strict: false,
    });
    if (displayMode) {
      return `<div class="my-2 overflow-x-auto">${html}</div>`;
    }
    return html;
  } catch {
    return escapeHtml(tex);
  }
}

/**
 * Extracts LaTeX math blocks (`\[...\]`, `$$...$$`, `\(...\)`, `$...$`) into safe
 * placeholders before HTML sanitization/markdown conversion, so KaTeX markup is
 * preserved intact and markdown regexes never corrupt math symbols like `_` or `*`.
 */
function extractMathToPlaceholders(input: string): {
  text: string;
  blocks: string[];
} {
  const blocks: string[] = [];
  const stash = (tex: string, displayMode: boolean) => {
    const token = `__KATEX_BLOCK_${blocks.length}__`;
    blocks.push(renderKatexSafe(tex, displayMode));
    return displayMode ? `\n${token}\n` : token;
  };

  let text = input;
  // Display math: \[ ... \]
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => stash(tex, true));
  // Display math: $$ ... $$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => stash(tex, true));
  // Inline math: \( ... \)
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => stash(tex, false));
  // Inline math: $ ... $ (avoid matching lone currency symbols or whitespace-padded $)
  text = text.replace(
    /(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/g,
    (full, tex: string) => {
      if (/^\d[\d,.\s]*$/.test(tex)) return full;
      return stash(tex, false);
    },
  );

  return { text, blocks };
}

function restoreMathPlaceholders(html: string, blocks: string[]): string {
  if (blocks.length === 0) return html;
  return html.replace(/__KATEX_BLOCK_(\d+)__/g, (full, idxStr) => {
    const idx = Number(idxStr);
    return Number.isInteger(idx) && blocks[idx] !== undefined
      ? blocks[idx]
      : full;
  });
}

/**
 * Converts lightweight Markdown (bullets, numbered steps, bold, italic, code)
 * into clean HTML so Evaluator Feedback and CSAT solutions render crisply.
 */
function convertMarkdownToHtml(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inOl) {
      out.push("</ol>");
      inOl = false;
    }
    if (inUl) {
      out.push("</ul>");
      inUl = false;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }

    // Standalone display math placeholder line
    if (/^__KATEX_BLOCK_\d+__$/.test(trimmed)) {
      closeLists();
      out.push(trimmed);
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      closeLists();
      const lvl = headingMatch[1].length;
      out.push(`<h${lvl}>${formatInlineMarkdown(headingMatch[2])}</h${lvl}>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (!inOl) {
        if (inUl) {
          out.push("</ul>");
          inUl = false;
        }
        out.push("<ol>");
        inOl = true;
      }
      out.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (!inUl) {
        if (inOl) {
          out.push("</ol>");
          inOl = false;
        }
        out.push("<ul>");
        inUl = true;
      }
      out.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    closeLists();
    out.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
  }

  closeLists();
  return out.join("");
}

/**
 * Renders an answer key explanation or AI evaluator feedback.
 * Supports rich HTML, lightweight Markdown (bullets, numbered steps, bold, code),
 * LaTeX math via KaTeX (`\(...\)`, `\[...\]`, `$...$`, `$$...$$`), and plain text.
 */
export function HtmlExplanation({
  text,
  className = "",
}: HtmlExplanationProps) {
  const safeText = text || "";

  const renderedHtml = useMemo(() => {
    if (!safeText) return "";
    const htmlMode = isHtmlContent(safeText);
    const mdMode = !htmlMode && hasMarkdownFormatting(safeText);
    const mathMode = hasLatexMath(safeText);

    if (!htmlMode && !mdMode && !mathMode) return "";

    const { text: withoutMath, blocks } = mathMode
      ? extractMathToPlaceholders(safeText)
      : { text: safeText, blocks: [] };

    let bodyHtml = "";
    if (htmlMode) {
      bodyHtml = sanitizeExplanationHtml(withoutMath);
    } else if (mdMode) {
      bodyHtml = sanitizeExplanationHtml(convertMarkdownToHtml(withoutMath));
    } else {
      bodyHtml = sanitizeExplanationHtml(
        escapeHtml(withoutMath).replace(/\n/g, "<br/>"),
      );
    }

    return restoreMathPlaceholders(bodyHtml, blocks);
  }, [safeText]);

  if (!text) return null;

  if (renderedHtml) {
    return (
      <div
        className={`html-explanation text-slate-800 dark:text-slate-200 text-[15px] sm:text-[16.5px] leading-[1.7] space-y-2 break-words select-text [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2 [&_li]:my-1 [&_strong]:font-bold [&_strong]:text-slate-900 dark:[&_strong]:text-slate-100 [&_b]:font-bold [&_b]:text-slate-900 dark:[&_b]:text-slate-100 [&_em]:italic [&_i]:italic [&_table]:w-full [&_table]:border-collapse [&_table]:border [&_table]:border-slate-200 dark:[&_table]:border-slate-700 [&_table]:my-2 [&_table]:text-[13px] sm:[&_table]:text-[14.5px] [&_th]:border [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_th]:p-2 [&_th]:bg-slate-50 dark:[&_th]:bg-slate-800 [&_th]:font-bold [&_th]:text-slate-900 dark:[&_th]:text-slate-100 [&_th]:text-left [&_td]:border [&_td]:border-slate-200 dark:[&_td]:border-slate-700 [&_td]:p-2 [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-300 dark:[&_blockquote]:border-indigo-500 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-slate-600 dark:[&_blockquote]:text-slate-400 [&_code]:bg-slate-100 dark:[&_code]:bg-slate-800 [&_code]:text-indigo-800 dark:[&_code]:text-indigo-300 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:font-mono [&_a]:text-indigo-600 dark:[&_a]:text-indigo-400 [&_a]:underline [&_h1]:text-xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-bold [&_h3]:text-base [&_h3]:font-bold [&_.katex-display]:my-1 [&_.katex-display]:overflow-x-auto ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  return (
    <p
      className={`text-slate-800 dark:text-slate-200 text-[15px] sm:text-[16.5px] leading-[1.7] whitespace-pre-wrap font-normal select-text break-words ${className}`}
    >
      {text}
    </p>
  );
}
