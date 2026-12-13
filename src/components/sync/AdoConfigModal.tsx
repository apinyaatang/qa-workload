import { useState } from 'react'
import { CloudDownload, Loader2, AlertCircle, X } from 'lucide-react'
import { ADO_CONFIG_KEY, type AzureDevOpsConfig } from '../../types/epic'

// ─── Azure DevOps Config Modal ────────────────────────────────────────────────

export default function AdoConfigModal({ onSync, onClose, initialError }: {
  onSync: (cfg: AzureDevOpsConfig) => void
  onClose: () => void
  initialError?: string
}) {
  const saved: AzureDevOpsConfig = (() => {
    try { return JSON.parse(localStorage.getItem(ADO_CONFIG_KEY) ?? '{}') } catch { return {} }
  })()
  const [orgUrl,   setOrgUrl]   = useState(saved.orgUrl   ?? '')
  const [project,  setProject]  = useState(saved.project  ?? '')
  const [pat,      setPat]      = useState(saved.pat       ?? '')
  const [syncing,  setSyncing]  = useState(false)
  const [result,   setResult]   = useState<string | null>(null)
  const [err,      setErr]      = useState<string | null>(initialError ?? null)

  async function handleSync() {
    if (!orgUrl.trim() || !project.trim() || !pat.trim()) {
      setErr('กรุณากรอกข้อมูลให้ครบ'); return
    }
    const cfg: AzureDevOpsConfig = { orgUrl: orgUrl.trim(), project: project.trim(), pat: pat.trim() }
    localStorage.setItem(ADO_CONFIG_KEY, JSON.stringify(cfg))
    setSyncing(true); setErr(null); setResult(null)
    try {
      onSync(cfg)
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Sync ล้มเหลว')
      setSyncing(false)
    }
  }

  const ic = 'w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-gray-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-400'
  const lc = 'block text-xs font-medium text-gray-600 dark:text-slate-300 mb-1'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-700">
          <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <CloudDownload size={16} className="text-indigo-500" /> Sync จาก Azure DevOps
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-4">
          {err && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 text-red-600 text-xs">
              <AlertCircle size={13} />{err}
            </div>
          )}
          {result && (
            <div className="px-3 py-2 rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 text-green-700 dark:text-green-300 text-xs">{result}</div>
          )}
          <div>
            <label className={lc}>Organization URL</label>
            <input type="text" value={orgUrl} onChange={e => setOrgUrl(e.target.value)}
              placeholder="https://dev.azure.com/your-org" className={ic} />
          </div>
          <div>
            <label className={lc}>Project Name</label>
            <input type="text" value={project} onChange={e => setProject(e.target.value)}
              placeholder="ProjectName" className={ic} />
          </div>
          <div>
            <label className={lc}>Personal Access Token (PAT)</label>
            <input type="password" value={pat} onChange={e => setPat(e.target.value)}
              placeholder="xxxx..." className={ic} />
            <p className="text-[10px] text-gray-400 mt-1">Scope ที่ต้องการ: Work Items (Read)</p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm border border-gray-200 dark:border-slate-600 text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700">ยกเลิก</button>
            <button onClick={handleSync} disabled={syncing}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60">
              {syncing ? <Loader2 size={14} className="animate-spin" /> : <CloudDownload size={14} />}
              Sync Epic
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

