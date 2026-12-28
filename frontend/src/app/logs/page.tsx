"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Copy, Download, Trash2, Check } from "lucide-react";
import { apiFetch } from "@/lib/api-client";

interface LogEntry {
  id: number;
  timestamp: string;
  level: string;
  logger: string;
  message: string;
}

interface LogsResponse {
  items: LogEntry[];
  counts: {
    total: number;
    error: number;
    warning: number;
    info: number;
  };
  total_buffered: number;
}

type LevelFilter = "ALL" | "ERROR" | "WARNING" | "INFO";
type SourceFilter = "ALL" | "WORKERS" | "HTTP" | "AI";

function levelBadgeStyle(level: string): string {
  if (level === "ERROR" || level === "CRITICAL") {
    return "bg-[#FDE7E9] text-[#A4262C] border-[#F1BBBC]";
  }
  if (level === "WARNING") {
    return "bg-[#FFF4CE] text-[#8A5300] border-[#F5D67B]";
  }
  return "bg-[#EFF6FC] text-[#005A9E] border-[#C7E0F4]";
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export default function ServerLogsPage() {
  const [items, setItems] = useState<LogEntry[]>([]);
  const [counts, setCounts] = useState({ total: 0, error: 0, warning: 0, info: 0 });
  const [totalBuffered, setTotalBuffered] = useState(0);
  const [level, setLevel] = useState<LevelFilter>("ALL");
  const [source, setSource] = useState<SourceFilter>("ALL");
  const [search, setSearch] = useState("");
  const [includePolling, setIncludePolling] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        level,
        source,
        include_polling: String(includePolling),
        limit: "250",
      });
      if (search.trim()) {
        params.set("search", search.trim());
      }
      const data = await apiFetch<LogsResponse>(`/logs?${params.toString()}`, {
        skipCache: true,
      });
      setItems(data.items);
      setCounts(data.counts);
      setTotalBuffered(data.total_buffered);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load server logs.");
    } finally {
      setLoading(false);
    }
  }, [level, source, search, includePolling]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      loadLogs();
    }, 5000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadLogs]);

  async function handleClear() {
    try {
      await apiFetch("/logs", { method: "DELETE" });
      await loadLogs();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to clear logs.");
    }
  }

  function formatLogsText(): string {
    return items
      .map(
        (item) =>
          `[${formatTimestamp(item.timestamp)}] [${item.level}] [${item.logger}] ${item.message}`
      )
      .join("\n");
  }

  async function handleCopy() {
    const text = formatLogsText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  }

  function handleDownload() {
    const text = formatLogsText();
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `server-logs-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const levelTabs: { key: LevelFilter; label: string; count: number }[] = [
    { key: "ALL", label: "All", count: counts.total },
    { key: "ERROR", label: "Errors", count: counts.error },
    { key: "WARNING", label: "Warnings", count: counts.warning },
    { key: "INFO", label: "Info", count: counts.info },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#323130]">Server Logs</h1>
          <p className="mt-0.5 text-xs text-[#605E5C]">
            Live backend, background worker, and HTTP logs from the server ({totalBuffered} buffered).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadLogs()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#EDEBE9] bg-white px-3 py-1.5 text-xs font-medium text-[#323130] hover:bg-[#F3F2F1] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#EDEBE9] bg-white px-3 py-1.5 text-xs font-medium text-[#323130] hover:bg-[#F3F2F1] disabled:opacity-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#107C10]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#EDEBE9] bg-white px-3 py-1.5 text-xs font-medium text-[#323130] hover:bg-[#F3F2F1] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#EDEBE9] bg-white px-3 py-1.5 text-xs font-medium text-[#A4262C] hover:bg-[#FDE7E9]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-[2px] border border-[#F1BBBC] bg-[#FDE7E9] px-3 py-2 text-xs text-[#A4262C]">
          {errorMsg}
        </div>
      )}

      <div className="rounded-[2px] border border-[#EDEBE9] bg-white p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {levelTabs.map((tab) => {
              const active = level === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setLevel(tab.key)}
                  className={`rounded-[2px] border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-[#0078D4] bg-[#EFF6FC] text-[#0078D4]"
                      : "border-[#EDEBE9] bg-[#FAF9F8] text-[#605E5C] hover:bg-[#F3F2F1]"
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#323130]">
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as SourceFilter)}
              aria-label="Filter log source"
              className="rounded-[2px] border border-[#EDEBE9] bg-[#FAF9F8] px-2 py-1 text-xs text-[#323130] focus:border-[#0078D4] focus:bg-white focus:outline-none"
            >
              <option value="ALL">All Sources</option>
              <option value="WORKERS">Sending &amp; Workers</option>
              <option value="HTTP">HTTP Requests</option>
              <option value="AI">AI Calls</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={includePolling}
                onChange={(e) => setIncludePolling(e.target.checked)}
                className="accent-[#0078D4]"
              />
              Show GET /api polling
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-[#0078D4]"
              />
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  autoRefresh ? "bg-[#107C10]" : "bg-[#A19F9D]"
                }`}
              />
              Auto-refresh (5s)
            </label>
          </div>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter logs by email, campaign ID, error, endpoint..."
          className="w-full rounded-[2px] border border-[#EDEBE9] bg-[#FAF9F8] px-3 py-1.5 text-xs text-[#323130] placeholder:text-[#A19F9D] focus:border-[#0078D4] focus:bg-white focus:outline-none"
        />
      </div>

      <div className="rounded-[2px] border border-[#EDEBE9] bg-white overflow-hidden">
        {items.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[#605E5C]">
            No matching log entries yet. Actions like sending emails, AI generation, and errors will appear here.
          </div>
        ) : (
          <div className="divide-y divide-[#EDEBE9] max-h-[68vh] overflow-y-auto">
            {items.map((item) => (
              <div
                key={item.id}
                className="px-3 py-2 text-xs hover:bg-[#FAF9F8] transition-colors"
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span
                    className={`inline-block rounded-[2px] border px-1.5 py-0.5 text-[10px] font-semibold ${levelBadgeStyle(
                      item.level
                    )}`}
                  >
                    {item.level}
                  </span>
                  <span className="font-mono text-[11px] text-[#605E5C]">
                    {formatTimestamp(item.timestamp)}
                  </span>
                  <span className="rounded-[2px] bg-[#F3F2F1] px-1.5 py-0.5 font-mono text-[11px] text-[#323130]">
                    {item.logger}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-[#323130]">
                  {item.message}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

