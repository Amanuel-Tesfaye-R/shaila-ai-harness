import { useEffect, useState } from 'react'
import {
  Bell,
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCw,
  Square,
  Trash2,
} from 'lucide-react'
import type { BridgeConfigView, BridgeStatus } from '../../shared/types.ts'

export function BridgePanel({
  dark,
  status,
  onStatusChange,
}: {
  dark: boolean
  status: BridgeStatus | null
  onStatusChange: (next: BridgeStatus) => void
}) {
  const [subtab, setSubtab] = useState<'logs' | 'config' | 'reminders'>('logs')
  const [busy, setBusy] = useState(false)
  const [repoInput, setRepoInput] = useState(status?.repoUrl ?? '')
  const [draftCfg, setDraftCfg] = useState<BridgeConfigView | null>(status?.config ?? null)
  const [savedNotice, setSavedNotice] = useState(false)
  const [remTitle, setRemTitle] = useState('')
  const [remTime, setRemTime] = useState('')

  useEffect(() => {
    if (status) {
      if (status.repoUrl && !repoInput) setRepoInput(status.repoUrl)
      setDraftCfg(status.config)
    }
  }, [status])

  const runAction = async (fn: () => Promise<BridgeStatus>) => {
    setBusy(true)
    try {
      const next = await fn()
      onStatusChange(next)
    } finally {
      setBusy(false)
    }
  }

  const handleSaveCfg = async () => {
    if (!draftCfg) return
    await runAction(() => window.shailaDesktop.saveBridgeConfig(draftCfg))
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 1600)
  }

  const handleAddRem = async () => {
    if (!remTitle.trim()) return
    const title = remTitle.trim()
    const time = remTime.trim() || 'today'
    setRemTitle('')
    setRemTime('')
    await runAction(() => window.shailaDesktop.addBridgeReminder(title, time, 'task'))
  }

  if (!status) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-zinc-500">
        Checking Telegram Bridge...
      </div>
    )
  }

  if (!status.installed) {
    return (
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 text-xs select-text">
        <div
          className={`rounded-xl border p-4 ${
            dark ? 'border-[#1E1E22] bg-[#0A0A0C]' : 'border-[#EDE4DC] bg-white'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            <span className="h-2 w-2 rounded-full bg-[#FF5A1F]" />
            <span>Telegram Bridge Not Installed</span>
          </div>
          <p className="mt-1.5 leading-relaxed text-zinc-500">
            Connect Shaila to your phone over Telegram with zero inbound firewall ports. Paste your
            <span className="font-mono"> shaila-telegram </span>
            repository URL to clone it into <span className="font-mono">{status.dir}</span>, or
            select an existing folder.
          </p>

          <div className="mt-3 space-y-2">
            <label className="block text-[11px] text-zinc-500">GitHub Repository URL</label>
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="https://github.com/Amanuel-Tesfaye-R/reach.git"
              className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] focus:outline-none ${
                dark
                  ? 'border-[#1E1E22] bg-black text-zinc-100 focus:border-[#FF5A1F]'
                  : 'border-[#E6DDD4] bg-[#FAF8F6] text-stone-900 focus:border-orange-300'
              }`}
            />
          </div>

          {status.error && (
            <div className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-400">
              {status.error}
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !repoInput.trim()}
              onClick={() =>
                void runAction(() => window.shailaDesktop.installBridgeFromRepo(repoInput))
              }
              className="flex items-center gap-1.5 rounded-lg bg-[#FF5A1F] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#E54B12] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{busy ? 'Installing...' : 'Clone & Install'}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(() => window.shailaDesktop.pickBridgeDir())}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium ${
                dark
                  ? 'border-[#1E1E22] text-zinc-300 hover:bg-zinc-900'
                  : 'border-[#EDE4DC] text-stone-700 hover:bg-orange-50'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Locate Folder</span>
            </button>

            {repoInput.trim() && /^https?:\/\//i.test(repoInput.trim()) && (
              <button
                type="button"
                onClick={() => void window.shailaDesktop.openExternal(repoInput.trim())}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                  dark
                    ? 'border-[#1E1E22] text-zinc-400 hover:text-zinc-200'
                    : 'border-[#EDE4DC] text-stone-600 hover:text-stone-900'
                }`}
              >
                <ExternalLink className="h-3 w-3" />
                <span>Open Repo</span>
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs select-text">
      {/* Status & Lifecycle Controls */}
      <div
        className={`space-y-2.5 border-b p-3 ${
          dark ? 'border-[#18181B]' : 'border-[#EDE4DC]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                status.running
                  ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.65)]'
                  : 'bg-zinc-500'
              }`}
            />
            <div className="min-w-0">
              <div className="font-semibold">
                {status.running ? 'Bridge Active' : 'Bridge Stopped'}
              </div>
              <div className="truncate font-mono text-[10px] text-zinc-500">
                {status.running
                  ? `Sup PID ${status.supervisorPid ?? '-'} / Bot PID ${status.bridgePid ?? '-'}`
                  : status.dir}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction(() => window.shailaDesktop.getBridgeStatus())}
            title="Refresh Bridge Status"
            className={`rounded-md p-1.5 transition ${
              dark ? 'text-zinc-400 hover:bg-zinc-900' : 'text-stone-500 hover:bg-orange-50'
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!status.running ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(() => window.shailaDesktop.startBridge())}
              className="flex items-center gap-1 rounded-md bg-[#FF5A1F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#E54B12] disabled:opacity-40"
            >
              <Play className="h-3 w-3 fill-current" />
              Start
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(() => window.shailaDesktop.stopBridge())}
              className="flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction(() => window.shailaDesktop.restartBridge())}
            className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
              dark
                ? 'border-[#1E1E22] text-zinc-300 hover:bg-zinc-900'
                : 'border-[#EDE4DC] bg-white text-stone-700 hover:bg-orange-50'
            }`}
          >
            <RotateCw className="h-3 w-3" />
            Restart
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction(() =>
                window.shailaDesktop.setBridgeAutoStart(!status.autoStartEnabled),
              )
            }
            className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
              status.autoStartEnabled
                ? dark
                  ? 'border-[#FF5A1F]/40 bg-[#FF5A1F]/15 text-[#FF7A45]'
                  : 'border-orange-200 bg-orange-50 text-orange-700'
                : dark
                  ? 'border-[#1E1E22] text-zinc-400 hover:bg-zinc-900'
                  : 'border-[#EDE4DC] bg-white text-stone-600 hover:bg-orange-50'
            }`}
          >
            <Power className="h-3 w-3" />
            <span>{status.autoStartEnabled ? 'Auto-Start On' : 'Auto-Start Off'}</span>
          </button>
        </div>

        {status.error && (
          <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-400">
            {status.error}
          </div>
        )}

        <div className="grid grid-cols-3 gap-1 pt-1">
          {(['logs', 'config', 'reminders'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubtab(tab)}
              className={`rounded-md py-1 text-[11px] capitalize transition ${
                subtab === tab
                  ? dark
                    ? 'bg-[#18181B] font-medium text-[#FF7A45]'
                    : 'bg-white font-medium text-orange-700 ring-1 ring-orange-200/80'
                  : 'text-zinc-500 hover:text-[#FF7A45]'
              }`}
            >
              {tab === 'reminders' ? `Tasks (${status.reminders.length})` : tab}
            </button>
          ))}
        </div>
      </div>

      {/* Subtab Bodies */}
      {subtab === 'logs' && (
        <div
          className={`flex-1 overflow-y-auto p-3 font-mono text-[10.5px] leading-relaxed ${
            dark ? 'bg-black text-zinc-300' : 'bg-white text-stone-700'
          }`}
        >
          {status.logLines.length === 0 ? (
            <div className="text-zinc-500">No entries in bridge.log yet.</div>
          ) : (
            <div className="space-y-1">
              {status.logLines.map((line, i) => (
                <div
                  key={i}
                  className={`break-words ${
                    /error|fail|crash/i.test(line)
                      ? 'text-rose-400'
                      : /SUPERVISOR|LOCK|READY/i.test(line)
                        ? 'text-[#FF7A45]'
                        : ''
                  }`}
                >
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subtab === 'config' && draftCfg && (
        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          <div>
            <label className="mb-1 block text-[11px] text-zinc-500">Bot Token</label>
            <input
              type="password"
              value={draftCfg.botToken}
              onChange={(e) => setDraftCfg({ ...draftCfg, botToken: e.target.value })}
              placeholder="123456:ABC..."
              className={`w-full rounded-md border px-2.5 py-1.5 font-mono text-[11px] focus:outline-none ${
                dark
                  ? 'border-[#1E1E22] bg-black text-zinc-100 focus:border-[#FF5A1F]'
                  : 'border-[#E6DDD4] bg-white text-stone-900 focus:border-orange-300'
              }`}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-500">Allowed Chat ID</label>
              <input
                type="text"
                value={draftCfg.allowedChatId}
                onChange={(e) => setDraftCfg({ ...draftCfg, allowedChatId: e.target.value })}
                className={`w-full rounded-md border px-2.5 py-1.5 font-mono text-[11px] focus:outline-none ${
                  dark
                    ? 'border-[#1E1E22] bg-black text-zinc-100 focus:border-[#FF5A1F]'
                    : 'border-[#E6DDD4] bg-white text-stone-900 focus:border-orange-300'
                }`}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-zinc-500">Voice Mode</label>
              <select
                value={draftCfg.voiceMode}
                onChange={(e) => setDraftCfg({ ...draftCfg, voiceMode: e.target.value })}
                className={`w-full rounded-md border px-2 py-1.5 font-mono text-[11px] focus:outline-none ${
                  dark
                    ? 'border-[#1E1E22] bg-black text-zinc-100'
                    : 'border-[#E6DDD4] bg-white text-stone-900'
                }`}
              >
                <option value="auto">auto</option>
                <option value="voice">voice</option>
                <option value="text">text</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-500">Engine CLI Path</label>
            <input
              type="text"
              value={draftCfg.agyPath}
              onChange={(e) => setDraftCfg({ ...draftCfg, agyPath: e.target.value })}
              className={`w-full rounded-md border px-2.5 py-1.5 font-mono text-[11px] focus:outline-none ${
                dark
                  ? 'border-[#1E1E22] bg-black text-zinc-100 focus:border-[#FF5A1F]'
                  : 'border-[#E6DDD4] bg-white text-stone-900 focus:border-orange-300'
              }`}
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-[11px]">
              <input
                type="checkbox"
                checked={draftCfg.alertsEnabled}
                onChange={(e) => setDraftCfg({ ...draftCfg, alertsEnabled: e.target.checked })}
                className="accent-[#FF5A1F]"
              />
              <span>Device Health Alerts</span>
            </label>
            <label className="flex items-center gap-2 text-[11px]">
              <input
                type="checkbox"
                checked={draftCfg.briefingEnabled}
                onChange={(e) => setDraftCfg({ ...draftCfg, briefingEnabled: e.target.checked })}
                className="accent-[#FF5A1F]"
              />
              <span>Daily Briefings</span>
            </label>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => void runAction(() => window.shailaDesktop.pickBridgeDir())}
              className="text-[11px] text-zinc-500 underline hover:text-[#FF7A45]"
            >
              Change bridge folder
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveCfg()}
              className="flex items-center gap-1 rounded-md bg-[#FF5A1F] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#E54B12]"
            >
              {savedNotice ? <Check className="h-3.5 w-3.5" /> : null}
              <span>{savedNotice ? 'Saved' : 'Save Config'}</span>
            </button>
          </div>
        </div>
      )}

      {subtab === 'reminders' && (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="New reminder..."
              className={`min-w-0 flex-1 rounded-md border px-2 py-1 text-[11px] focus:outline-none ${
                dark
                  ? 'border-[#1E1E22] bg-black text-zinc-100 focus:border-[#FF5A1F]'
                  : 'border-[#E6DDD4] bg-white text-stone-900'
              }`}
            />
            <input
              type="text"
              value={remTime}
              onChange={(e) => setRemTime(e.target.value)}
              placeholder="Time"
              className={`w-20 rounded-md border px-2 py-1 text-[11px] focus:outline-none ${
                dark
                  ? 'border-[#1E1E22] bg-black text-zinc-100 focus:border-[#FF5A1F]'
                  : 'border-[#E6DDD4] bg-white text-stone-900'
              }`}
            />
            <button
              type="button"
              onClick={() => void handleAddRem()}
              disabled={!remTitle.trim()}
              className="rounded-md bg-[#FF5A1F] px-2 text-white hover:bg-[#E54B12] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            {status.reminders.length === 0 ? (
              <div className="text-[11px] text-zinc-500">No active reminders.</div>
            ) : (
              status.reminders.map((r, i) => (
                <div
                  key={r.id ?? `${r.title}-${i}`}
                  className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 ${
                    dark ? 'border-[#1E1E22] bg-[#0A0A0C]' : 'border-[#EDE4DC] bg-white'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Bell className="h-3 w-3 shrink-0 text-[#FF5A1F]" />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.title}</div>
                      {(r.time || r.dueAt) && (
                        <div className="text-[10px] text-zinc-500">{r.time || r.dueAt}</div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(() => window.shailaDesktop.deleteBridgeReminder(i))
                    }
                    className="text-zinc-500 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
