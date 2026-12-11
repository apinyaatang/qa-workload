import { ADO_CONFIG_KEY, type AzureDevOpsConfig } from '../../types/epic'

// สีต่อ Type of Epic — คงที่ เพื่อให้กราฟ / ตาราง / ป้ายตรงกัน
const TYPE_COLORS: Record<string, string> = {
  'CR': '#f59e0b',
  'Product Internal': '#8b5cf6',
  'Product Development': '#6366f1',
  'Internal Request': '#14b8a6',
  'Tech Improvement': '#06b6d4',
  'New Project': '#10b981',
  'Epic': '#64748b',
  '(ว่าง)': '#cbd5e1',
}
const FALLBACK = ['#ec4899', '#84cc16', '#f97316', '#0ea5e9']
export function typeColor(t: string, i: number) { return TYPE_COLORS[t] ?? FALLBACK[i % FALLBACK.length] }

export function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export function adoItemUrl(epicNo: number): string | null {
  try {
    const cfg: AzureDevOpsConfig = JSON.parse(localStorage.getItem(ADO_CONFIG_KEY) ?? 'null')
    if (!cfg?.orgUrl || !cfg?.project) return null
    return `${cfg.orgUrl.replace(/\/$/, '')}/${encodeURIComponent(cfg.project)}/_workitems/edit/${epicNo}`
  } catch { return null }
}

export const inputCls = 'px-2 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 text-sm [color-scheme:light] dark:[color-scheme:dark]'

