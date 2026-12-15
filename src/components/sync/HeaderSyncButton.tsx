import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { CloudDownload, Loader2, AlertCircle, X, CheckCircle2 } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { syncEpicsFromAdo } from '../../lib/epicDb'
import { emitEpicsSynced } from '../../lib/syncEvents'
import { ADO_CONFIG_KEY, type AzureDevOpsConfig } from '../../types/epic'
import AdoConfigModal from './AdoConfigModal'

function savedConfig(): AzureDevOpsConfig | null {
  try {
    const c: AzureDevOpsConfig = JSON.parse(localStorage.getItem(ADO_CONFIG_KEY) ?? 'null')
    return c?.orgUrl && c?.project && c?.pat ? c : null
  } catch { return null }
}

/**
 * ปุ่ม Sync ADO ที่แถบหัว — อยู่ทุกเมนู ทำงานเหมือนปุ่มเดิมในหน้า Epic
 * Sync ต่อเนื่องแม้เปลี่ยนเมนู (Header ไม่ถูก unmount) เสร็จแล้วแจ้งผล + ให้หน้าที่เปิดอยู่โหลดข้อมูลใหม่
 */
export default function HeaderSyncButton() {
  const { publicHolidays } = useApp()
  const holidaySet = useMemo(() => new Set<string>(publicHolidays.map(h => h.date)), [publicHolidays])
  const [syncing, setSyncing] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const [authErr, setAuthErr] = useState<string | undefined>(undefined)
  const [msg, setMsg] = useState<string | null>(null)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  async function doSync(cfg: AzureDevOpsConfig) {
    setSyncing(true); setMsg(null); setErrMsg(null)
    try {
      const result = await syncEpicsFromAdo(cfg, holidaySet)
      const debugPaths = result.samplePaths.length
        ? ` | ตัวอย่าง IterationPath: ${result.samplePaths.slice(0, 3).join(' / ')}`
        : ''
      const filterNote = result.totalFromAdo > 0 && result.total === 0
        ? ` ⚠️ พบ ${result.totalFromAdo} Epics แต่ถูก filter ออกทั้งหมด (IterationPath ≤ 230)${debugPaths}`
        : result.totalFromAdo === 0
        ? ' ⚠️ ไม่พบ Epic ใน Azure DevOps (ตรวจ Project Name และ PAT)'
        : ` (พบทั้งหมด ${result.totalFromAdo}, ผ่าน filter ${result.total})`
      const delNote = result.deleted ? ` | ลบ ${result.deleted} Epic ที่ไม่มีใน ADO แล้ว (${result.deletedEpicNos.join(', ')})` : ''
      setMsg(`Sync เสร็จ: เพิ่ม ${result.inserted} แถว, อัปเดต ${result.updated} แถว${delNote} | Item counts: ${result.itemsUpdated} Epics (${result.itemsTotal} items)${result.finishedSkipped ? ` | ข้าม ${result.finishedSkipped} Epic ที่จบแล้ว` : ''}${filterNote}${result.errors.length ? ` | error ${result.errors.length}: ${result.errors[0]}` : ''}`)
      emitEpicsSynced()
    } catch (e: unknown) {
      const m = e instanceof Error ? e.message : String(e ?? '')
      setErrMsg(/401|403|unauthorized/i.test(m) ? 'PAT หมดอายุหรือไม่ถูกต้อง — กรุณาอัปเดต PAT ใหม่' : `Sync ล้มเหลว: ${m}`)
    } finally {
      setSyncing(false)
    }
  }

  function handleClick() {
    const cfg = savedConfig()
    if (cfg) { doSync(cfg); return }
    setAuthErr(undefined); setShowModal(true)
  }

  return (
    <>
      <button onClick={handleClick} disabled={syncing} title="ดึงข้อมูล Epic ล่าสุดจาก Azure DevOps"
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition-colors disabled:opacity-60 disabled:cursor-wait">
        {syncing ? <Loader2 size={14} className="animate-spin" /> : <CloudDownload size={14} />}
        {syncing ? 'กำลัง Sync…' : 'Sync ADO'}
      </button>

      {/* ผลการ Sync — มุมขวาบน เห็นได้ทุกเมนู */}
      {(msg || errMsg) && createPortal(
        <div className="fixed top-16 right-4 z-[60] w-[min(560px,calc(100vw-2rem))]">
          {msg && (
            <div className="flex items-start gap-2 px-4 py-3 rounded-lg shadow-lg bg-green-50 dark:bg-green-900/80 border border-green-300 dark:border-green-700 text-green-800 dark:text-green-100 text-sm">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              <span className="flex-1">{msg}</span>
              <button onClick={() => setMsg(null)} title="ปิด"><X size={15} /></button>
            </div>
          )}
          {errMsg && (
            <div className="flex items-start gap-2 px-4 py-3 rounded-lg shadow-lg bg-red-50 dark:bg-red-900/80 border border-red-300 dark:border-red-700 text-red-700 dark:text-red-100 text-sm">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span className="flex-1">{errMsg}</span>
              <button onClick={() => { setAuthErr(errMsg ?? undefined); setErrMsg(null); setShowModal(true) }}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-white whitespace-nowrap">
                <CloudDownload size={12} /> Update PAT
              </button>
              <button onClick={() => setErrMsg(null)} title="ปิด"><X size={15} /></button>
            </div>
          )}
        </div>,
        document.body,
      )}

      {showModal && (
        <AdoConfigModal
          onSync={cfg => { setShowModal(false); setAuthErr(undefined); doSync(cfg) }}
          onClose={() => { setShowModal(false); setAuthErr(undefined) }}
          initialError={authErr}
        />
      )}
    </>
  )
}
