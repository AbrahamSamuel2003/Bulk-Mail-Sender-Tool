"use client";

import { useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";

export function PausedCampaignDialog({
  open,
  campaignId,
  onClose,
  onResumedAndRetry,
}: {
  open: boolean;
  campaignId: string;
  onClose: () => void;
  onResumedAndRetry: () => Promise<void> | void;
}) {
  const [resuming, setResuming] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;

  async function handleResumeAndSend() {
    setResuming(true);
    setErr(null);
    try {
      await apiFetch(`/campaigns/${campaignId}/resume`, { method: "POST" });
      onClose();
      await onResumedAndRetry();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to resume campaign.");
    } finally {
      setResuming(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded border border-[#EDEBE9] bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-[#EDEBE9] px-5 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#835B00]">
            <AlertTriangle className="h-4 w-4 text-[#D83B01]" />
            <span>Campaign is Paused</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-[#605E5C] hover:bg-[#F3F2F1] hover:text-[#323130]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5 text-xs text-[#323130]">
          <p className="leading-relaxed">
            This campaign is currently <strong>paused</strong>, so emails cannot be queued or sent.
            Would you like to resume the campaign and send now?
          </p>
          {err && (
            <div className="rounded border border-[#F1707B] bg-[#FDE7E9] p-2.5 text-[#A4262C]">
              {err}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#EDEBE9] bg-[#FAF9F8] px-5 py-3">
          <button
            type="button"
            disabled={resuming}
            onClick={onClose}
            className="rounded border border-[#8A8886] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#323130] hover:bg-[#F3F2F1] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={resuming}
            onClick={handleResumeAndSend}
            className="rounded bg-[#0078D4] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#106EBE] disabled:opacity-50"
          >
            {resuming ? "Resuming..." : "Resume & Send Now"}
          </button>
        </div>
      </div>
    </div>
  );
}

