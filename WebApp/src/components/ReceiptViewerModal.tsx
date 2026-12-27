"use client";

import { useEffect } from "react";
import Image from "next/image";

type Props = {
  open: boolean;
  expenseId: string;
  fileId: string;
  fileName?: string;
  mimeType?: string;
  onClose: () => void;
};

export function ReceiptViewerModal({
  open,
  expenseId,
  fileId,
  fileName = "receipt",
  mimeType = "application/octet-stream",
  onClose,
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const baseUrl = `/api/expenses/${encodeURIComponent(expenseId)}/receipt?fileId=${encodeURIComponent(fileId)}`;
  const downloadUrl = `${baseUrl}&download=1`;
  const isPdf = mimeType === "application/pdf";

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">
              {fileName}
            </h2>
            <p className="text-xs text-slate-500">{mimeType}</p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={downloadUrl}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Download
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-50 p-4">
          {isPdf ? (
            <iframe
              src={baseUrl}
              title={fileName}
              className="h-[70vh] w-full rounded-2xl border border-slate-200 bg-white"
            />
          ) : (
            <div className="relative h-[72vh] w-full">
              <Image
                src={baseUrl}
                alt={fileName}
                fill
                unoptimized
                sizes="(max-width: 768px) 100vw, 896px"
                className="rounded-2xl object-contain"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
