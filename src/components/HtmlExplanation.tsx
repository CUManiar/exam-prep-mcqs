"use client";

import { useMemo } from "react";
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

function hasMarkdownFormatting(text: string): boolean {
  return (
    /\*\*[^*]+\*\*/.test(text) ||
    /`[^`]+`/.test(text) ||
    /^\s*[-*•]\s+/m.test(text) ||
    /^\s*\d+[.)]\s+/m.test(text) ||
    /^\s*#{1,3}\s+/m.test(text)
  );
}

/**
 * Converts lightweight Markdown (bullets, numbered steps, nested steps, bold, italic, code)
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
 * and clean plain text fallback.
 */
export function HtmlExplanation({
  text,
  className = "",
}: HtmlExplanationProps) {
  const safeText = text || "";

  const renderedHtml = useMemo(() => {
    if (!safeText) return "";
    if (isHtmlContent(safeText)) {
      return sanitizeExplanationHtml(safeText);
    }
    if (hasMarkdownFormatting(safeText)) {
      return sanitizeExplanationHtml(convertMarkdownToHtml(safeText));
    }
    return "";
  }, [safeText]);

  if (!text) return null;

  if (renderedHtml) {
    return (
      <div
        className={`html-explanation text-slate-800 dark:text-slate-200 text-xs sm:text-sm leading-relaxed space-y-1.5 break-words select-text [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1.5 [&_li]:my-0.5 [&_strong]:font-bold [&_strong]:text-slate-900 dark:[&_strong]:text-slate-100 [&_b]:font-bold [&_b]:text-slate-900 dark:[&_b]:text-slate-100 [&_em]:italic [&_i]:italic [&_table]:w-full [&_table]:border-collapse [&_table]:border [&_table]:border-slate-200 dark:[&_table]:border-slate-700 [&_table]:my-2 [&_table]:text-xs [&_th]:border [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_th]:p-1.5 [&_th]:bg-slate-50 dark:[&_th]:bg-slate-800 [&_th]:font-bold [&_th]:text-slate-900 dark:[&_th]:text-slate-100 [&_th]:text-left [&_td]:border [&_td]:border-slate-200 dark:[&_td]:border-slate-700 [&_td]:p-1.5 [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-300 dark:[&_blockquote]:border-indigo-500 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-slate-600 dark:[&_blockquote]:text-slate-400 [&_code]:bg-slate-100 dark:[&_code]:bg-slate-800 [&_code]:text-indigo-800 dark:[&_code]:text-indigo-300 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:font-mono [&_a]:text-indigo-600 dark:[&_a]:text-indigo-400 [&_a]:underline [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-xs [&_h3]:font-bold ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  return (
    <p
      className={`text-slate-800 dark:text-slate-200 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap font-normal select-text break-words ${className}`}
    >
      {text}
    </p>
  );
}
