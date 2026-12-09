"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Sparkles, Upload } from "lucide-react";
import { API_BASE, apiFetch } from "@/lib/api-client";
import { Campaign } from "@/lib/types";

interface ParsedLeadItem {
  row_number: number;
  practice_name: string;
  contact_name: string;
  email: string;
  subject: string;
  body: string;
  valid: boolean;
  reasons: string[];
}

interface AIParseResponse {
  model: string;
  total: number;
  valid_count: number;
  invalid_count: number;
  items: ParsedLeadItem[];
}

export default function LeadBuilderPage() {
  const [rawText, setRawText] = useState("");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [checkDns, setCheckDns] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState<"xlsx" | "csv" | null>(null);
  const [parsed, setParsed] = useState<AIParseResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Campaign[]>("/campaigns")
      .then((list) => {
        setCampaigns(list);
        const active = list.find((c) => c.status === "active") || list[0];
        if (active) setSelectedCampaignId(active.id);
      })
      .catch(() => {});
  }, []);

  async function handleParse() {
    if (!rawText.trim()) return;
    setParsing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<AIParseResponse>("/imports/ai-parse", {
        method: "POST",
        body: JSON.stringify({
          raw_text: rawText,
          campaign_id: selectedCampaignId || null,
          check_dns: checkDns,
        }),
      });
      setParsed(res);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Failed to parse content.";
      try {
        const j = JSON.parse(raw) as { detail?: string };
        setErrorMsg(j?.detail || raw);
      } catch {
        setErrorMsg(raw);
      }
    } finally {
      setParsing(false);
    }
  }

  async function handleDownload(format: "xlsx" | "csv", validOnly = true) {
    if (!parsed) return;
    const rows = (validOnly ? parsed.items.filter((i) => i.valid) : parsed.items).map((i) => ({
      practice_name: i.practice_name,
      contact_name: i.contact_name,
      email: i.email,
      subject: i.subject,
      body: i.body,
    }));
    if (rows.length === 0) {
      setErrorMsg("No valid rows available to download.");
      return;
    }

    setExporting(format);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/imports/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, rows }),
      });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = format === "csv" ? "outreach_leads.csv" : "outreach_leads.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setExporting(null);
    }
  }

  async function handleDirectImport() {
    if (!parsed || !selectedCampaignId) return;
    const validRows = parsed.items
      .filter((i) => i.valid)
      .map((i) => ({
        practice_name: i.practice_name,
        contact_name: i.contact_name,
        email: i.email,
        subject: i.subject,
        body: i.body,
      }));
    if (validRows.length === 0) {
      setErrorMsg("No valid rows to import.");
      return;
    }

    setImporting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{
        imported_count: number;
        total_rows: number;
        invalid_count: number;
      }>("/imports/ai-commit", {
        method: "POST",
        body: JSON.stringify({
          campaign_id: selectedCampaignId,
          rows: validRows,
        }),
      });
      setStatusMsg(
        `Imported ${res.imported_count} of ${res.total_rows} valid lead(s) directly into the selected campaign.`
      );
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Import failed.";
      try {
        const j = JSON.parse(raw) as { detail?: string };
        setErrorMsg(j?.detail || raw);
      } catch {
        setErrorMsg(raw);
      }
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-[#323130]">AI Lead Builder</h1>
        <p className="text-xs text-[#605E5C]">
          Paste raw email drafts or lead text — Gemini AI extracts structured fields, validates emails &amp; DNS MX records, and lets you download Excel/CSV or import directly.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded border border-[#F1707B] bg-[#FDE7E9] p-3 text-xs font-semibold text-[#A4262C]">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="rounded border border-[#107C10]/30 bg-[#DFF6DD] p-3 text-xs font-semibold text-[#107C10]">
          {statusMsg}
        </div>
      )}

      <div className="rounded border border-[#EDEBE9] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="text-xs font-semibold text-[#323130]">
            Paste Raw Email Content / Lead List
          </label>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-1.5 text-[#323130]">
              <input
                type="checkbox"
                checked={checkDns}
                onChange={(e) => setCheckDns(e.target.checked)}
              />
              Verify Domain DNS (MX check)
            </label>
            <div className="flex items-center gap-2">
              <span className="text-[#605E5C]">Target Campaign:</span>
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="rounded border border-[#8A8886] bg-white px-2.5 py-1 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              >
                <option value="">-- Optional (for duplicate check / direct import) --</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <textarea
          rows={10}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Paste your raw email drafts here (any format — e.g., Company, Contact, Email, Subject, Body)..."
          className="w-full rounded border border-[#8A8886] p-3 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-[#605E5C]">
            Powered by Gemini (`gemini-3.5-flash-lite`) with automatic Groq fallback.
          </span>
          <button
            type="button"
            disabled={parsing || !rawText.trim()}
            onClick={handleParse}
            className="inline-flex items-center gap-2 rounded bg-[#0078D4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#106EBE] disabled:opacity-50"
          >
            {parsing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {parsing ? "Parsing & Validating..." : "Parse & Validate with AI"}
          </button>
        </div>
      </div>

      {parsed && (
        <div className="rounded border border-[#EDEBE9] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDEBE9] px-4 py-3">
            <div className="text-xs text-[#323130]">
              Extracted <strong>{parsed.total}</strong> lead(s) via{" "}
              <span className="font-semibold text-[#0078D4]">{parsed.model}</span> —{" "}
              <span className="font-semibold text-[#107C10]">{parsed.valid_count} Valid</span>,{" "}
              <span className="font-semibold text-[#A4262C]">{parsed.invalid_count} Invalid</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting !== null || parsed.valid_count === 0}
                onClick={() => handleDownload("xlsx", true)}
                className="inline-flex items-center gap-1.5 rounded border border-[#8A8886] bg-white px-3 py-1 text-xs font-semibold text-[#323130] hover:bg-[#F3F2F1] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting === "xlsx" ? "Exporting..." : `Download Excel (.xlsx)`}
              </button>
              <button
                type="button"
                disabled={exporting !== null || parsed.valid_count === 0}
                onClick={() => handleDownload("csv", true)}
                className="inline-flex items-center gap-1.5 rounded border border-[#8A8886] bg-white px-3 py-1 text-xs font-semibold text-[#323130] hover:bg-[#F3F2F1] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting === "csv" ? "Exporting..." : `Download CSV (.csv)`}
              </button>
              <button
                type="button"
                disabled={importing || !selectedCampaignId || parsed.valid_count === 0}
                onClick={handleDirectImport}
                className="inline-flex items-center gap-1.5 rounded bg-[#107C10] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0B5A0B] disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" />
                {importing ? "Importing..." : `Import Valid (${parsed.valid_count})`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EDEBE9] bg-[#FAF9F8] font-semibold uppercase text-[#605E5C]">
                <tr>
                  <th className="p-3">#</th>
                  <th className="p-3">Practice / Company</th>
                  <th className="p-3">Contact</th>
                  <th className="p-3">Email</th>
                  <th className="p-3">Subject</th>
                  <th className="p-3">Body Preview</th>
                  <th className="p-3">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDEBE9]">
                {parsed.items.map((item) => (
                  <tr key={item.row_number} className="hover:bg-[#FAF9F8]">
                    <td className="p-3 text-[#605E5C]">{item.row_number}</td>
                    <td className="p-3 font-semibold text-[#323130]">
                      {item.practice_name || "—"}
                    </td>
                    <td className="p-3 text-[#605E5C]">{item.contact_name || "—"}</td>
                    <td className="p-3 text-[#323130]">{item.email || "—"}</td>
                    <td className="p-3 text-[#323130] max-w-xs truncate">{item.subject || "—"}</td>
                    <td className="p-3 text-[#605E5C] max-w-xs truncate">{item.body || "—"}</td>
                    <td className="p-3">
                      {item.valid ? (
                        <span className="rounded-sm bg-[#DFF6DD] px-2 py-0.5 text-[11px] font-semibold text-[#107C10]">
                          Valid
                        </span>
                      ) : (
                        <div className="space-y-1">
                          <span className="rounded-sm bg-[#FDE7E9] px-2 py-0.5 text-[11px] font-semibold text-[#A4262C]">
                            Invalid
                          </span>
                          <div className="text-[11px] text-[#A4262C]">
                            {item.reasons.join(", ")}
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

