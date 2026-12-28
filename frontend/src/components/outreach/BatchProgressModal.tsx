"use client";

import { CheckCircle2, Loader2, X } from "lucide-react";

export interface BatchProgressInfo {
  current: number;
  total: number;
  label: string;
  failed?: number;
  remaining?: number;
}

export interface BatchProgressModalState {
  open: boolean;
  title: string;
  running: boolean;
  progress?: BatchProgressInfo | null;
  details: string[];
  errors: string[];
  canSendEarly?: boolean;
  lastSendAll?: boolean;
}

export function BatchProgressModal({
  modal,
  onClose,
  onSendEarly,
}: {
  modal: BatchProgressModalState;
  onClose: () => void;
  onSendEarly?: () => void;
}) {
  if (!modal.open) return null;

  const progress = modal.progress;
  const total = progress?.total ?? 0;
  const current = Math.min(progress?.current ?? 0, total);
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  const hasErrors = modal.errors.length > 0 || (progress?.failed ?? 0) > 0;
  const isComplete = !modal.running && total > 0 && current >= total;

  const barColor = hasErrors && isComplete
    ? "bg-[#C50F1F]"
    : isComplete
      ? "bg-[#107C10]"
      : "bg-[#0078D4]";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md overflow-hidden rounded border border-[#EDEBE9] bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-[#EDEBE9] bg-[#F3F2F1] px-4 py-2.5">
          <h3 className="text-sm font-semibold text-[#323130]">{modal.title}</h3>
          <button
            type="button"
            aria-label="Close popup"
            onClick={onClose}
            className="rounded p-1 text-[#605E5C] hover:bg-[#E1DFDD] hover:text-[#323130]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5 text-xs text-[#323130]">
          {modal.running ? (
            <div className="flex items-center gap-2.5 font-semibold text-[#0078D4]">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>
                {progress ? `${progress.label}: ${current} / ${total} (${pct}%)` : "Processing request..."}
              </span>
            </div>
          ) : isComplete ? (
            <div className="flex items-center gap-2 font-semibold text-[#107C10]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {progress?.label}: {current} / {total} (100%)
              </span>
            </div>
          ) : null}

          {progress && total > 0 && (
            <div className="space-y-1.5">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EDEBE9]">
                <div
                  className={`h-full transition-all duration-300 ${barColor}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between text-[11px] text-[#605E5C]">
                <span>
                  {progress.label}: <strong className="text-[#323130]">{current}</strong> / {total}
                </span>
                <span className="flex items-center gap-3">
                  {typeof progress.remaining === "number" && progress.remaining > 0 && (
                    <span>Remaining: {progress.remaining}</span>
                  )}
                  {typeof progress.failed === "number" && progress.failed > 0 && (
                    <span className="text-[#A4262C]">Failed: {progress.failed}</span>
                  )}
                </span>
              </div>
            </div>
          )}

          {modal.details.length > 0 && (
            <ul className="space-y-1.5">
              {modal.details.map((line, idx) => (
                <li key={idx} className="text-[#323130]">
                  {line}
                </li>
              ))}
            </ul>
          )}

          {modal.errors.length > 0 && (
            <div className="rounded border border-[#F1707B] bg-[#FDE7E9] p-3 text-[#A4262C] space-y-1 max-h-40 overflow-y-auto">
              <p className="font-semibold">Errors:</p>
              {modal.errors.map((err, idx) => (
                <p key={idx}>{err}</p>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#EDEBE9] bg-[#FAF9F8] px-4 py-2.5">
          {modal.canSendEarly && onSendEarly && (
            <button
              type="button"
              onClick={onSendEarly}
              className="rounded border border-[#0078D4] bg-[#EFF6FC] px-3 py-1.5 text-xs font-semibold text-[#0078D4] hover:bg-[#DEECF9]"
            >
              Send Anyway (Include Upcoming)
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-[#0078D4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#106EBE]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

