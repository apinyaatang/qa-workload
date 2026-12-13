import { useEffect, useMemo, useState } from 'react'
import { Loader2, AlertCircle } from 'lucide-react'
import { epicDb } from '../../lib/epicDb'
import { isDeployedTabEpic } from '../../utils/epicMapping'
import type { Epic } from '../../types/epic'
import GoliveMonthly from './GoliveMonthly'
import { useOnEpicsSynced } from '../../lib/syncEvents'
import ReadyBeforeTarget from './ReadyBeforeTarget'

type Tab = 'golive' | 'ready'

const TABS: { key: Tab; label: string }[] = [
  { key: 'golive', label: 'Go-live รายเดือน' },
  { key: 'ready',  label: 'พร้อม Deploy ก่อนกำหนด' },
]

export default function SummaryReport() {
  const [all, setAll] = useState<Epic[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('golive')
  const [reloadKey, setReloadKey] = useState(0)
  useOnEpicsSynced(() => setReloadKey(k => k + 1))

  useEffect(() => {
    let cancelled = false
    epicDb.getAll()
      .then(list => { if (!cancelled) setAll(list) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'โหลดข้อมูลไม่สำเร็จ') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [reloadKey])

  const deployed = useMemo(() => all.filter(isDeployedTabEpic), [all])

  if (loading) return (
    <div className="flex items-center justify-center py-24 gap-3 text-gray-400 dark:text-slate-500">
      <Loader2 size={22} className="animate-spin text-indigo-500" /><span className="text-sm">กำลังโหลด...</span>
    </div>
  )
  if (error) return (
    <div className="flex items-start gap-2 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-300 text-sm">
      <AlertCircle size={16} className="shrink-0 mt-0.5" />{error}
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-gray-200 dark:border-slate-700">
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.key
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300'
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-slate-400 dark:hover:text-slate-200'
            }`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'golive' ? <GoliveMonthly all={deployed} /> : <ReadyBeforeTarget all={all} />}
    </div>
  )
}
