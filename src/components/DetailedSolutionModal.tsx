"use client";

import { BookOpen, X } from "lucide-react";
import { PdfViewer } from "./PdfViewer";
import { ModalShell } from "./ModalShell";

interface DetailedSolutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  pdfUrl?: string;
  pageUrls?: string[];
  paperTitle: string;
}

export function DetailedSolutionModal({
  isOpen,
  onClose,
  pdfUrl,
  pageUrls,
  paperTitle,
}: DetailedSolutionModalProps) {
  const effectivePages =
    pageUrls && pageUrls.length > 0 ? pageUrls : pdfUrl ? [pdfUrl] : [];
  if (effectivePages.length === 0) return null;

  const isImageUrl = (url: string) =>
    /\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(url) ||
    url.startsWith("data:image/");
  const allImages = effectivePages.every(isImageUrl);
  const primaryUrl = effectivePages[0];

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="solution-modal-title"
      describedBy="solution-modal-description"
      showCloseButton={false}
      className="flex h-[92vh] max-h-[calc(100dvh-2rem)] w-full max-w-6xl flex-col overflow-hidden p-0"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <BookOpen aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2
              id="solution-modal-title"
              data-modal-initial-focus
              tabIndex={-1}
              className="text-sm font-semibold text-slate-900"
            >
              Solution booklet
            </h2>
            <p
              id="solution-modal-description"
              className="truncate text-xs text-slate-500"
            >
              {paperTitle}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close solution booklet"
          className="modal-close-static"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>
      {allImages ? (
        <div className="flex-1 min-h-0 w-full overflow-auto bg-slate-100 p-4 flex flex-col items-center gap-4">
          {effectivePages.map((url, idx) => (
            <div key={`${url}-${idx}`} className="w-full max-w-4xl space-y-1.5">
              {effectivePages.length > 1 && (
                <p className="text-[11px] font-mono font-semibold text-slate-500 text-center">
                  Page {idx + 1} of {effectivePages.length}
                </p>
              )}
              <img
                src={url}
                alt={`${paperTitle || "Uploaded Answer Copy"} — Page ${idx + 1}`}
                className="w-full h-auto rounded-lg shadow-sm border border-slate-200 bg-white"
              />
            </div>
          ))}
        </div>
      ) : (
        <PdfViewer
          url={primaryUrl}
          title={paperTitle || "Detailed Solution"}
          showToolbar
          className="h-full min-h-0 w-full flex-1 bg-slate-100"
        />
      )}
    </ModalShell>
  );
}
