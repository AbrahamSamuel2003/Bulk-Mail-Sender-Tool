"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { SenderAccount } from "@/lib/types";

interface AppSettingsState {
  fu1_interval_days: number;
  fu2_interval_days: number;
  fu3_interval_days: number;
  use_business_days: boolean;
  batch_size: number;
  delay_between_emails_sec: number;
  delay_between_batches_sec: number;
  daily_sending_limit: number;
  default_timezone: string;
  ai_prompt_config: {
    provider?: string;
    tone?: string;
    length?: string;
    style?: string;
    restrictions?: string;
    signature_footer?: string;
    ai_quota_exhausted?: boolean;
    ai_quota_error?: string | null;
  };
}

interface SenderStatus {
  connected: boolean;
  email: string | null;
  mode: string | null;
  smtp_host?: string | null;
  smtp_port?: number | null;
  accounts?: SenderAccount[];
}

export default function SettingsPage() {
  const [senderStatus, setSenderStatus] = useState<SenderStatus>({
    connected: false,
    email: null,
    mode: null,
    accounts: [],
  });
  const [smtpEmail, setSmtpEmail] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [selectedTestAccountId, setSelectedTestAccountId] = useState<string>("");
  const [testEmail, setTestEmail] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [settings, setSettings] = useState<AppSettingsState | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const loadSenderStatus = useCallback(() => {
    apiFetch<SenderStatus>("/auth/gmail/status")
      .then((data) => {
        setSenderStatus(data);
        if (data.accounts && data.accounts.length > 0) {
          setSelectedTestAccountId((prev) =>
            prev && data.accounts?.some((a) => a.id === prev)
              ? prev
              : data.accounts![0].id
          );
        } else {
          setSelectedTestAccountId("");
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadSenderStatus();
    apiFetch<AppSettingsState>("/settings")
      .then(setSettings)
      .catch(() => {});
  }, [loadSenderStatus]);

  async function handleConnectSmtp(e: React.FormEvent) {
    e.preventDefault();
    setConnecting(true);
    setConnectError(null);
    try {
      await apiFetch("/auth/smtp/connect", {
        method: "POST",
        body: JSON.stringify({ email: smtpEmail, password: smtpPassword }),
      });
      setSmtpEmail("");
      setSmtpPassword("");
      loadSenderStatus();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Failed to connect account.";
      try {
        const parsed = JSON.parse(raw) as { detail?: string };
        setConnectError(parsed?.detail || raw);
      } catch {
        setConnectError(raw);
      }
    } finally {
      setConnecting(false);
    }
  }

  async function handleDeleteAccount(accountId: string) {
    await apiFetch(`/auth/accounts/${accountId}`, { method: "DELETE" });
    loadSenderStatus();
  }

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    setTestResult(null);
    try {
      const res = await apiFetch<{ sent: boolean; message_id: string }>("/auth/test-email", {
        method: "POST",
        body: JSON.stringify({
          to_email: testEmail,
          account_id: selectedTestAccountId || null,
        }),
      });
      setTestResult({ ok: true, msg: `Test email sent (${res.message_id})` });
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Failed to send test email";
      try {
        const parsed = JSON.parse(raw) as { detail?: string };
        setTestResult({ ok: false, msg: parsed?.detail || raw });
      } catch {
        setTestResult({ ok: false, msg: raw });
      }
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    await apiFetch("/settings", {
      method: "PATCH",
      body: JSON.stringify(settings),
    });
    setSavedMsg("Settings saved.");
    setTimeout(() => setSavedMsg(null), 3000);
  }

  async function handleClearAiAlert() {
    await apiFetch("/settings/clear-ai-alert", { method: "POST" });
    if (settings) {
      setSettings({
        ...settings,
        ai_prompt_config: {
          ...settings.ai_prompt_config,
          ai_quota_exhausted: false,
          ai_quota_error: null,
        },
      });
    }
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl font-semibold text-[#323130]">Settings</h1>
        <p className="text-xs text-[#605E5C]">
          Configure sending email account, AI provider (Groq, Gemini, OpenAI), intervals, and sending limits
        </p>
      </div>

      {settings?.ai_prompt_config?.ai_quota_exhausted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#F1707B] bg-[#FDE7E9] p-4 text-xs text-[#A4262C]">
          <div>
            <p className="font-semibold">All AI API Keys Exhausted or Rate-Limited</p>
            <p className="mt-0.5">
              {settings.ai_prompt_config.ai_quota_error ||
                "Primary and fallback Groq keys reached their token limit. Switch to Gemini in AI Provider below or update keys in .env."}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClearAiAlert}
            className="rounded border border-[#A4262C] bg-white px-3 py-1 font-semibold text-[#A4262C] hover:bg-[#FAF9F8]"
          >
            Clear Alert
          </button>
        </div>
      )}

      <div className="rounded border border-[#EDEBE9] bg-white p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#323130]">Sending Email Accounts</h2>
          <p className="text-xs text-[#605E5C]">
            Connect multiple Zoho, Gmail, or Outlook accounts and choose which sender each campaign uses.
          </p>
        </div>

        {(senderStatus.accounts?.length ?? 0) > 0 && (
          <div className="space-y-3">
            <div className="divide-y divide-[#EDEBE9] rounded border border-[#EDEBE9] bg-[#FAF9F8]">
              {senderStatus.accounts!.map((acc) => (
                <div
                  key={acc.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#107C10]">{acc.email}</span>
                    <span className="ml-2 text-[#605E5C]">
                      ({acc.mode === "smtp" ? `${acc.smtp_host}:${acc.smtp_port}` : "Gmail OAuth"})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAccount(acc.id)}
                    className="rounded border border-[#F1707B] bg-[#FDE7E9] px-2.5 py-1 text-[11px] font-semibold text-[#A4262C] hover:bg-[#FBD0D4]"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleSendTest} className="flex flex-wrap items-center gap-2 border-t border-[#EDEBE9] pt-3">
              <select
                value={selectedTestAccountId}
                onChange={(e) => setSelectedTestAccountId(e.target.value)}
                className="w-full rounded border border-[#8A8886] bg-white px-2.5 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none sm:w-56 sm:py-1"
              >
                {senderStatus.accounts!.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    From: {acc.email}
                  </option>
                ))}
              </select>
              <input
                required
                type="email"
                placeholder="Send test email to..."
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none sm:w-56 sm:py-1"
              />
              <button
                type="submit"
                className="rounded bg-[#0078D4] px-3 py-1 text-xs font-semibold text-white hover:bg-[#106EBE]"
              >
                Send Test Email
              </button>
              {testResult && (
                <span
                  className={`text-xs font-semibold ${
                    testResult.ok ? "text-[#107C10]" : "text-[#A4262C]"
                  }`}
                >
                  {testResult.msg}
                </span>
              )}
            </form>
          </div>
        )}

        <form onSubmit={handleConnectSmtp} className="space-y-3 border-t border-[#EDEBE9] pt-3">
          <p className="text-xs font-semibold text-[#323130]">
            Add Sending Account (credentials are verified &amp; encrypted at rest)
          </p>
          {connectError && (
            <div className="rounded border border-[#F1707B] bg-[#FDE7E9] p-2.5 text-xs text-[#A4262C]">
              {connectError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              required
              type="email"
              placeholder="Email (e.g. name@gmail.com or founder@ss40network.com)"
              value={smtpEmail}
              onChange={(e) => setSmtpEmail(e.target.value)}
              className="rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
            />
            <input
              required
              type="password"
              placeholder="Password / 16-char Gmail App Password"
              value={smtpPassword}
              onChange={(e) => setSmtpPassword(e.target.value)}
              className="rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={connecting}
            className="rounded bg-[#0078D4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#106EBE] disabled:opacity-50"
          >
            {connecting ? "Verifying & Saving..." : "Add Sending Account"}
          </button>
        </form>
      </div>

      {settings && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded border border-[#EDEBE9] bg-white p-5 space-y-5"
        >
          <h2 className="text-sm font-semibold text-[#323130]">AI &amp; Scheduling Configuration</h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">AI Provider</label>
              <select
                value={settings.ai_prompt_config?.provider || "groq"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    ai_prompt_config: { ...settings.ai_prompt_config, provider: e.target.value },
                  })
                }
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              >
                <option value="groq">Groq (Free Tier — Llama 3.3 70B)</option>
                <option value="gemini">Google Gemini (Free Tier — Gemini 2.0 Flash)</option>
                <option value="openai">OpenAI (GPT-4o-mini)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">
                Default Timezone
              </label>
              <input
                value={settings.default_timezone}
                onChange={(e) => setSettings({ ...settings, default_timezone: e.target.value })}
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">FU1 Days</label>
              <input
                type="number"
                value={settings.fu1_interval_days}
                onChange={(e) =>
                  setSettings({ ...settings, fu1_interval_days: Number(e.target.value) })
                }
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">FU2 Days</label>
              <input
                type="number"
                value={settings.fu2_interval_days}
                onChange={(e) =>
                  setSettings({ ...settings, fu2_interval_days: Number(e.target.value) })
                }
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">FU3 Days</label>
              <input
                type="number"
                value={settings.fu3_interval_days}
                onChange={(e) =>
                  setSettings({ ...settings, fu3_interval_days: Number(e.target.value) })
                }
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-[#323130]">
            <input
              type="checkbox"
              checked={settings.use_business_days}
              onChange={(e) => setSettings({ ...settings, use_business_days: e.target.checked })}
            />
            Use Business Days (exclude Saturdays &amp; Sundays)
          </label>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">Batch Size</label>
              <input
                type="number"
                value={settings.batch_size}
                onChange={(e) => setSettings({ ...settings, batch_size: Number(e.target.value) })}
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">
                Email Delay (s)
              </label>
              <input
                type="number"
                value={settings.delay_between_emails_sec}
                onChange={(e) =>
                  setSettings({ ...settings, delay_between_emails_sec: Number(e.target.value) })
                }
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">
                Batch Delay (s)
              </label>
              <input
                type="number"
                value={settings.delay_between_batches_sec}
                onChange={(e) =>
                  setSettings({ ...settings, delay_between_batches_sec: Number(e.target.value) })
                }
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#323130] mb-1">Daily Limit</label>
              <input
                type="number"
                value={settings.daily_sending_limit}
                onChange={(e) =>
                  setSettings({ ...settings, daily_sending_limit: Number(e.target.value) })
                }
                className="w-full rounded border border-[#8A8886] px-3 py-1.5 text-xs text-[#323130] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs font-semibold text-[#107C10]">{savedMsg}</span>
            <button
              type="submit"
              className="rounded bg-[#0078D4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#106EBE]"
            >
              Save Settings
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
