import type { MainsEvaluationResult } from "./mainsEvaluation";

export interface ExportMainsEvaluationInput {
  question: string;
  studentAnswer: string;
  attachedImages?: Array<{ mimeType: string; data: string; name: string }>;
  evaluation: MainsEvaluationResult;
  paperType: string;
  optionalSubject?: string;
  maxMarks: number;
  targetWords: number;
  attemptNumber?: number;
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatRichParagraphs(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/\r?\n/g, "<br/>");
}

function listHtml(items?: string[]): string {
  if (!items || items.length === 0) return "";
  return `<ul>${items.map((item) => `<li>${formatRichParagraphs(item)}</li>`).join("")}</ul>`;
}

/**
 * Generates a print-ready Mains Evaluation report containing:
 * - Header & marks awarded
 * - Question text
 * - Student's answer in its ORIGINAL format (exact typed text and/or uploaded page images)
 * - Complete examiner feedback (verdict, directive analysis, dimensions, weaknesses, missing dimensions, roadmap, marked copy, approach breakdown, model answer)
 */
export function exportMainsEvaluationAsPrintPDF(
  input: ExportMainsEvaluationInput,
): void {
  const {
    question,
    studentAnswer,
    attachedImages = [],
    evaluation,
    paperType,
    optionalSubject,
    maxMarks,
    targetWords,
    attemptNumber,
  } = input;

  const displayPaper =
    paperType === "Optional" && optionalSubject
      ? `Optional (${optionalSubject})`
      : paperType;

  const dateLabel = evaluation.evaluatedAt
    ? new Date(evaluation.evaluatedAt).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  const originalAnswerText =
    studentAnswer?.trim() || evaluation.studentAnswer?.trim() || "";

  const imageBlocksHtml =
    attachedImages.length > 0
      ? `<div class="img-grid">${attachedImages
          .map((img, i) => {
            const src = img.data.startsWith("data:")
              ? img.data
              : `data:${img.mimeType || "image/jpeg"};base64,${img.data}`;
            return `<figure class="img-card">
              <figcaption>Uploaded Page ${i + 1}${img.name ? ` — ${escapeHtml(img.name)}` : ""}</figcaption>
              <img src="${src}" alt="Uploaded answer page ${i + 1}" />
            </figure>`;
          })
          .join("")}</div>`
      : "";

  const dimensions = evaluation.dimensions;
  const dimRows = dimensions
    ? (
        [
          ["Demand & Directive", dimensions.demand],
          ["Content & Depth", dimensions.content],
          ["Structure & Flow", dimensions.structure],
          ["Presentation", dimensions.presentation],
        ] as const
      )
        .filter(([, d]) => Boolean(d))
        .map(
          ([label, d]) => `<div class="dim-card">
            <div class="dim-head">
              <span class="dim-title">${label}</span>
              <span class="dim-score">${d.score}%</span>
            </div>
            <p class="dim-comment">${formatRichParagraphs(d.comment)}</p>
          </div>`,
        )
        .join("")
    : "";

  const markedCopyHtml =
    evaluation.markedCopy && evaluation.markedCopy.length > 0
      ? `<section class="card">
          <h2>Line-by-Line Marked Copy</h2>
          <div class="stack">
            ${evaluation.markedCopy
              .map(
                (item) => `<div class="mark-item">
                  <div class="mark-quote">&ldquo;${escapeHtml(item.quote)}&rdquo;</div>
                  <div class="mark-note">${item.type ? `<span class="mark-type">${escapeHtml(item.type)}</span> ` : ""}${formatRichParagraphs(item.note)}</div>
                </div>`,
              )
              .join("")}
          </div>
        </section>`
      : "";

  const ab = evaluation.approachBreakdown;
  const approachHtml = ab
    ? `<section class="card">
        <h2>Approach Breakdown</h2>
        ${ab.whatEarnsMarks?.length ? `<h3>What Earns Marks</h3>${listHtml(ab.whatEarnsMarks)}` : ""}
        ${
          ab.structuralApproach
            ? `<div class="stack">
                ${ab.structuralApproach.demandDeconstruction ? `<div><h3>Demand Deconstruction</h3><p>${formatRichParagraphs(ab.structuralApproach.demandDeconstruction)}</p></div>` : ""}
                ${ab.structuralApproach.introductionStrategy ? `<div><h3>Introduction Strategy</h3><p>${formatRichParagraphs(ab.structuralApproach.introductionStrategy)}</p></div>` : ""}
                ${
                  ab.structuralApproach.bodyDimensions?.length
                    ? `<div><h3>Body Dimensions</h3>${ab.structuralApproach.bodyDimensions
                        .map(
                          (bd) => `<div class="sub-box">
                            <div class="sub-title">${escapeHtml(bd.dimension)}</div>
                            ${listHtml(bd.samplePoints)}
                          </div>`,
                        )
                        .join("")}</div>`
                    : ""
                }
                ${ab.structuralApproach.counterviewStrategy ? `<div><h3>Counterview Strategy</h3><p>${formatRichParagraphs(ab.structuralApproach.counterviewStrategy)}</p></div>` : ""}
                ${ab.structuralApproach.conclusionStrategy ? `<div><h3>Conclusion Strategy</h3><p>${formatRichParagraphs(ab.structuralApproach.conclusionStrategy)}</p></div>` : ""}
              </div>`
            : ""
        }
        ${
          ab.sampleValueAdditions?.length
            ? `<h3>Value Additions</h3>${ab.sampleValueAdditions
                .map(
                  (va) => `<div class="sub-box">
                    <div class="sub-title">${escapeHtml(va.type)}</div>
                    <p>${formatRichParagraphs(va.content)}</p>
                    <p class="muted">${formatRichParagraphs(va.whyItEarnsMarks)}</p>
                  </div>`,
                )
                .join("")}`
            : ""
        }
      </section>`
    : "";

  const title = `${displayPaper} Mains Evaluation${attemptNumber ? ` — Attempt ${attemptNumber}` : ""}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #0f172a; background: #fff; font-size: 12.5px; line-height: 1.6; padding: 10mm; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .eyebrow { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: #475569; }
    h1 { font-size: 18px; font-weight: 700; margin-top: 2px; }
    .meta { font-size: 11px; color: #475569; margin-top: 4px; }
    .score-box { border: 1.5px solid #cbd5e1; border-radius: 10px; padding: 8px 14px; text-align: center; background: #f8fafc; min-width: 120px; flex-shrink: 0; }
    .score-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; }
    .score-val { font-size: 20px; font-weight: 800; color: #1d4ed8; font-family: monospace; line-height: 1.25; white-space: nowrap; }
    .score-pct { font-size: 11px; font-weight: 600; color: #047857; }
    .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; break-inside: avoid; page-break-inside: avoid; }
    .card-answer { break-inside: auto; page-break-inside: auto; }
    .card-question { background: #f8fafc; border-left: 4px solid #1d4ed8; }
    .card-answer { border-left: 4px solid #0f766e; }
    .card-verdict { background: #fffbeb; border-color: #fde68a; border-left: 4px solid #d97706; }
    .card-model { background: #f8fafc; border-left: 4px solid #6366f1; }
    h2 { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #334155; margin-bottom: 7px; break-after: avoid; page-break-after: avoid; }
    h3 { font-size: 12px; font-weight: 700; color: #0f172a; margin: 8px 0 3px; break-after: avoid; page-break-after: avoid; }
    .q-text { font-size: 14px; font-weight: 600; color: #0f172a; line-height: 1.5; }
    .answer-raw { white-space: pre-wrap; font-size: 12.5px; line-height: 1.68; color: #1e293b; }
    .verdict { font-size: 13px; font-weight: 600; color: #78350f; margin-bottom: 5px; }
    .dim-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .dim-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .dim-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
    .dim-title { font-size: 11.5px; font-weight: 700; color: #0f172a; }
    .dim-score { font-family: monospace; font-weight: 700; color: #1d4ed8; }
    .dim-comment { font-size: 11.5px; color: #334155; line-height: 1.5; }
    ul { padding-left: 18px; margin: 4px 0; }
    li { margin-bottom: 3px; font-size: 12px; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .stack { display: flex; flex-direction: column; gap: 8px; }
    .mark-item { border: 1px solid #e2e8f0; border-radius: 7px; padding: 7px 10px; background: #f8fafc; }
    .mark-quote { font-style: italic; color: #334155; margin-bottom: 3px; font-size: 11.5px; }
    .mark-note { font-size: 11.5px; color: #0f172a; }
    .mark-type { display: inline-block; font-size: 9px; font-weight: 700; text-transform: uppercase; background: #e2e8f0; color: #334155; padding: 1px 5px; border-radius: 4px; }
    .sub-box { border: 1px solid #e2e8f0; border-radius: 7px; padding: 7px 10px; background: #f8fafc; margin-top: 5px; }
    .sub-title { font-size: 11.5px; font-weight: 700; color: #0f172a; margin-bottom: 2px; }
    .muted { color: #64748b; font-size: 11px; margin-top: 2px; }
    .img-grid { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
    .img-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px; background: #fff; break-inside: avoid; page-break-inside: avoid; text-align: center; }
    .img-card figcaption { font-size: 10px; font-weight: 600; color: #475569; margin-bottom: 4px; text-align: left; }
    .img-card img { max-width: 100%; max-height: 195mm; width: auto; height: auto; object-fit: contain; border-radius: 4px; display: block; margin: 0 auto; }
    .dim-card, .mark-item, .sub-box { break-inside: avoid; page-break-inside: avoid; }
    @page { size: A4; margin: 0; }
    @media print {
      body { padding: 10mm 12mm; margin: 0; }
    }
  </style>
</head>
<body>
  <header class="header">
    <div>
      <div class="eyebrow">UPSC Mains Evaluation Report</div>
      <h1>${escapeHtml(displayPaper)}${attemptNumber ? ` · Attempt ${attemptNumber}` : ""}</h1>
      <div class="meta">
        ${maxMarks} Marks · ${targetWords} Word Limit · Attempted: ${evaluation.actualWordCount || 0} words
        ${evaluation.directive ? ` · Directive: ${escapeHtml(evaluation.directive)}` : ""}
        ${evaluation.evaluatedByProvider ? ` · Evaluator: ${escapeHtml(evaluation.evaluatedByProvider)}` : ""}
        ${dateLabel ? ` · ${escapeHtml(dateLabel)}` : ""}
      </div>
    </div>
    <div class="score-box">
      <div class="score-label">Marks Awarded</div>
      <div class="score-val">${evaluation.marksAwarded} / ${maxMarks}</div>
      <div class="score-pct">${evaluation.percentage}%</div>
    </div>
  </header>

  <section class="card card-question">
    <h2>Question</h2>
    <div class="q-text">${escapeHtml(question || evaluation.question).replace(/\r?\n/g, "<br/>")}</div>
  </section>

  <section class="card card-verdict">
    <h2>Evaluation Summary</h2>
    ${evaluation.verdict ? `<p class="verdict">&ldquo;${escapeHtml(evaluation.verdict)}&rdquo;</p>` : ""}
    ${evaluation.directiveAnalysis ? `<p>${formatRichParagraphs(evaluation.directiveAnalysis)}</p>` : ""}
    ${dimRows ? `<div class="dim-grid" style="margin-top:10px;">${dimRows}</div>` : ""}
  </section>

  ${
    evaluation.weaknesses?.length ||
    evaluation.missingDimensions?.length ||
    evaluation.strengths?.length ||
    evaluation.actionableRoadmap?.length
      ? `<section class="card">
          <h2>Feedback</h2>
          <div class="two-col">
            ${evaluation.weaknesses?.length ? `<div><h3>Weaknesses</h3>${listHtml(evaluation.weaknesses)}</div>` : ""}
            ${evaluation.missingDimensions?.length ? `<div><h3>Missing Dimensions</h3>${listHtml(evaluation.missingDimensions)}</div>` : ""}
          </div>
          ${evaluation.strengths?.length ? `<h3>Strengths</h3>${listHtml(evaluation.strengths)}` : ""}
          ${evaluation.actionableRoadmap?.length ? `<h3>Actionable Improvement Roadmap</h3>${listHtml(evaluation.actionableRoadmap)}` : ""}
        </section>`
      : ""
  }

  ${markedCopyHtml}
  ${approachHtml}

  ${
    evaluation.diagramIdea
      ? `<section class="card"><h2>Suggested Diagram / Visual</h2><p>${formatRichParagraphs(evaluation.diagramIdea)}</p></section>`
      : ""
  }

  <section class="card card-answer">
    <h2>Original Answer${attachedImages.length > 0 && evaluation.transcribedAnswer ? " &amp; OCR Reference" : ""}</h2>
    ${attachedImages.length > 0 ? imageBlocksHtml : ""}
    ${
      attachedImages.length === 0 && originalAnswerText
        ? `<div class="answer-raw">${escapeHtml(originalAnswerText)}</div>`
        : ""
    }
    ${
      attachedImages.length > 0 && evaluation.transcribedAnswer
        ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1;">
            <h3>OCR Reference</h3>
            <div class="answer-raw muted">${escapeHtml(evaluation.transcribedAnswer)}</div>
          </div>`
        : ""
    }
    ${!originalAnswerText && attachedImages.length === 0 ? `<p class="muted">No answer content recorded.</p>` : ""}
  </section>

  ${
    evaluation.modelAnswer
      ? `<section class="card card-model"><h2>Model Answer</h2><div class="answer-raw">${formatRichParagraphs(evaluation.modelAnswer)}</div></section>`
      : ""
  }

  <script>
    (function() {
      var done = false;
      function trigger() {
        if (done) return;
        done = true;
        try { window.focus(); window.print(); } catch (e) {}
      }
      if (document.readyState === "complete") {
        setTimeout(trigger, 300);
      } else {
        window.addEventListener("load", function() { setTimeout(trigger, 300); });
        setTimeout(trigger, 1200);
      }
    })();
  </script>
</body>
</html>`;

  const win = window.open("", "_blank");
  if (win && !win.closed) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    return;
  }

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${displayPaper.replace(/[^a-zA-Z0-9_-]/g, "_")}_Mains_Evaluation.html`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}
