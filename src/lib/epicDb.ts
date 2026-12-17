import { supabase, isConfigured } from './supabase'
import { diffStateHistory, isEpicFinished, addDaysIso, STATE_HISTORY_RETENTION_DAYS, type CurrentItem, type StateRow } from '../utils/stateHistory'
import { subtractWorkingDaysH } from '../utils/workingDayUtils'
import type { ProgressSnapshot } from '../utils/projectProgress'
import type { Epic, AzureDevOpsConfig } from '../types/epic'

export function calcEpicTestDate(
  uatDate: string | null,
  targetDate: string | null,
  estimateDays: number | null,
  holidays: Set<string> = new Set(),
): string | null {
  // กฎ: มี Estimate → UAT/Target − N วันทำการ · ไม่มี → UAT/Target − 1 วัน
  // คำนวณบน UTC ล้วน — เดิมสร้าง Date ตามเวลาท้องถิ่นแล้ว toISOString() ทำให้เบราว์เซอร์ไทย
  // ได้วันที่เร็วไปอีก 1 วัน (UAT − 2 / UAT − 1 − N)
  const base = uatDate || targetDate
  if (!base) return null
  const baseDate = new Date(base + 'T00:00:00Z')
  if (isNaN(baseDate.getTime())) return null
  if (estimateDays != null && estimateDays > 0) {
    return subtractWorkingDaysH(baseDate, estimateDays, holidays).toISOString().slice(0, 10)
  }
  return new Date(baseDate.getTime() - 86_400_000).toISOString().slice(0, 10)
}

export const PROGRESS_RETENTION_DAYS = 30

/**
 * Tester Flag อัตโนมัติจากจำนวน Archieved
 *   Archieved = Total (Total > 0)  → ['Deployed']
 *   0 < Archieved < Total          → ['Recheck']
 *   Archieved = 0 / ไม่มี item     → undefined (ไม่แตะ flag เดิม)
 * Total ในที่นี้ = User Story + Bug ทุก State รวม Archieved ไม่รวม Retired
 */
export function autoTesterFlag(archived: number, totalWithArchived: number): string[] | undefined {
  if (totalWithArchived <= 0 || archived <= 0) return undefined
  return archived >= totalWithArchived ? ['Deployed'] : ['Recheck']
}

function progressPercents(c: { total: number; DEV: number; BA: number; QA: number; WFD: number }) {
  const p = (n: number) => (c.total > 0 ? Math.round((n / c.total) * 100) : null)
  return {
    dev_percent:     p(c.DEV),
    ba_percent:      p(c.BA),
    testing_percent: p(c.QA),
    done_percent:    p(c.WFD),
  }
}

// ─── Row mapper ────────────────────────────────────────────────────────────────

function fromRow(r: any): Epic {
  const rawFlag = r.tester_flag
  const testerFlag: string[] = Array.isArray(rawFlag)
    ? rawFlag
    : typeof rawFlag === 'string'
    ? (() => { try { return JSON.parse(rawFlag) } catch { return [] } })()
    : []
  return {
    id:              r.id,
    epicNo:          r.epic_no,
    itemType:        r.item_type        ?? '',
    iteration:       r.iteration        ?? '',
    project:         r.project          ?? '',
    feature:         r.feature          ?? '',
    state:           r.state            ?? '',
    pmName:          r.pm_name          ?? '',
    baName:          r.ba_name          ?? '',
    sitDate:         r.sit_date         ?? null,
    uatDate:         r.uat_date         ?? null,
    targetDate:      r.target_date      ?? null,
    testDate:        r.test_date        ?? null,
    testingPercent:  r.testing_percent  ?? null,
    testerFlag,
    testerNote:      r.tester_note      ?? '',
    testEstimateDay: r.test_estimate_day ?? null,
    testLead:        r.test_lead        ?? '',
    testOwner:       r.test_owner       ?? '',
    buddy1:          r.buddy1           ?? '',
    buddy2:          r.buddy2           ?? '',
    buddy3:          r.buddy3           ?? '',
    itemsTotal:       r.items_total        ?? null,
    newCount:         r.new_count          ?? null,
    stateCounts:      r.state_counts       ?? null,
    devCount:         r.dev_count          ?? null,
    baCount:          r.ba_count           ?? null,
    qaCount:          r.qa_count           ?? null,
    waitConfirmCount: r.wait_confirm_count ?? null,
    waitDeployCount:  r.wait_deploy_count  ?? null,
    archivedCount:          r.archived_count            ?? null,
    itemsTotalWithArchived: r.items_total_with_archived ?? null,
    archivedPercent: r.archived_count != null && r.items_total_with_archived > 0
      ? Math.round((r.archived_count / r.items_total_with_archived) * 100)
      : null,
    itemsSyncedAt:    r.items_synced_at    ?? null,
    devPercent:       r.dev_percent  != null ? Number(r.dev_percent)  : null,
    baPercent:        r.ba_percent   != null ? Number(r.ba_percent)   : null,
    donePercent:      r.done_percent != null ? Number(r.done_percent) : null,
    createdAt:       r.created_at,
    updatedAt:       r.updated_at,
  }
}

export interface PrevProgress {
  devPercent: number | null
  baPercent: number | null
  testingPercent: number | null
  donePercent: number | null
  itemsTotal: number | null
  waitDeployCount: number | null
  stateCounts: Record<string, number> | null
  syncedAt: string
}

// ─── DB service ────────────────────────────────────────────────────────────────

/**
 * ดึงทุกแถวของ query แบบแบ่งหน้า 1000 แถว โหลดหลายหน้าพร้อมกัน
 * build(ids) ต้องคืน query ที่ select ด้วย { count: 'exact' } และ order ให้ลำดับคงที่
 * ids: แบ่งเป็นชุดละ 150 (กัน URL ยาวเกิน) — null = ไม่กรอง epic_no
 * ผลลัพธ์เรียงตาม order ของ query ภายในแต่ละชุด ids
 */
async function fetchAllParallel(build: (ids: number[] | null) => any, ids: number[] | null): Promise<any[]> {
  const PAGE = 1000
  const chunks: (number[] | null)[] = []
  if (ids) for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150))
  else chunks.push(null)
  const loadChunk = async (c: number[] | null) => {
    const first = await build(c).range(0, PAGE - 1)
    if (first.error) throw new Error(`[epicDb] ${first.error.message}`)
    const pages: any[][] = [first.data ?? []]
    const total: number = first.count ?? pages[0].length
    const offsets: number[] = []
    for (let f = PAGE; f < Math.min(total, 200_000); f += PAGE) offsets.push(f)
    for (let i = 0; i < offsets.length; i += 6) {
      const res = await Promise.all(offsets.slice(i, i + 6).map(f => build(c).range(f, f + PAGE - 1)))
      for (const r of res) {
        if (r.error) throw new Error(`[epicDb] ${r.error.message}`)
        pages.push(r.data ?? [])
      }
    }
    return pages.flat()
  }
  return (await Promise.all(chunks.map(loadChunk))).flat()
}

export const epicDb = {
  async getAll(): Promise<Epic[]> {
    if (!isConfigured) return []
    const { data, error } = await (supabase as any)
      .from('epics')
      .select('*')
      .order('epic_no', { ascending: true })
    if (error) throw new Error(`[epicDb/getAll] ${error.message}`)
    return (data ?? []).map(fromRow)
  },

  /** epic_no ทั้งหมดใน DB (แบ่งหน้า 1000 แถว กันชน max rows ของ Supabase) */
  async getAllEpicNos(): Promise<number[]> {
    if (!isConfigured) return []
    const out: number[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await (supabase as any)
        .from('epics').select('epic_no').order('epic_no', { ascending: true }).range(from, from + 999)
      if (error) throw new Error(`[epicDb/getAllEpicNos] ${error.message}`)
      out.push(...(data ?? []).map((r: any) => Number(r.epic_no)))
      if (!data || data.length < 1000) break
    }
    return out
  },

  /**
   * ลบ Epic ออกจาก DB พร้อมประวัติ % (epic_progress) — คืนจำนวนแถว epics ที่ลบได้จริง
   * งานใน Planning ที่อ้าง epic_no ไม่ถูกลบตาม
   */
  async deleteByEpicNos(epicNos: number[]): Promise<number> {
    if (!isConfigured || epicNos.length === 0) return 0
    let deleted = 0
    for (let i = 0; i < epicNos.length; i += 200) {
      const chunk = epicNos.slice(i, i + 200)
      const { data, error } = await (supabase as any).from('epics').delete().in('epic_no', chunk).select('epic_no')
      if (error) throw new Error(`[epicDb/deleteByEpicNos] ${error.message}`)
      deleted += (data ?? []).length
      const { error: hErr } = await (supabase as any).from('epic_progress').delete().in('epic_no', chunk)
      if (hErr) throw new Error(`[epicDb/deleteByEpicNos] epic_progress: ${hErr.message}`)
    }
    return deleted
  },

  async getByEpicNo(epicNo: number): Promise<Epic | null> {
    if (!isConfigured) return null
    const { data, error } = await (supabase as any).from('epics').select('*').eq('epic_no', epicNo).maybeSingle()
    if (error) throw new Error(`[epicDb/getByEpicNo] ${error.message}`)
    return data ? fromRow(data) : null
  },

  /**
   * ค่า % ล่าสุดของแต่ละ Epic ก่อนวันนี้ (ตามเวลาท้องถิ่น) จาก epic_progress
   * ใช้แสดง Movement ▲▼– เทียบกับวันก่อนหน้า
   * @param onOrBeforeIso ถ้าระบุ (YYYY-MM-DD) ใช้ค่าล่าสุดที่ Sync ภายในวันนั้นหรือก่อนหน้า แทน "ก่อนวันนี้"
   */
  async getPreviousProgress(onOrBeforeIso?: string, epicNos?: number[]): Promise<Map<number, PrevProgress>> {
    const out = new Map<number, PrevProgress>()
    if (!isConfigured) return out
    if (epicNos && epicNos.length === 0) return out
    const now = new Date()
    let cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    if (onOrBeforeIso) {
      const [y, m, d] = onOrBeforeIso.split('-').map(Number)
      cutoff = new Date(y, m - 1, d + 1)   // ก่อนเที่ยงคืนของวันถัดไป (เวลาท้องถิ่น)
    }
    const num = (v: unknown) => (v != null ? Number(v) : null)
    const COLS = 'epic_no, dev_percent, ba_percent, testing_percent, done_percent, items_total, wait_deploy_count, state_counts, synced_at'
    // ค่าล่าสุดก่อน cutoff ของแต่ละ Epic — ไล่หาจากช่วงสั้นก่อน (ส่วนใหญ่ Sync ทุกวัน)
    // แล้วค่อยขยายช่วงเฉพาะ Epic ที่ยังไม่เจอ แทนการไล่อ่านประวัติทั้ง 30 วัน
    let pending: number[] | null = epicNos ? [...new Set(epicNos)] : null
    for (const days of [1, 7, 31]) {
      const from = new Date(cutoff.getTime() - days * 86_400_000).toISOString()
      const rows = await fetchAllParallel(ids => {
        let q = (supabase as any).from('epic_progress').select(COLS, { count: 'exact' })
          .gte('synced_at', from).lt('synced_at', cutoff.toISOString())
        if (ids) q = q.in('epic_no', ids)
        return q.order('synced_at', { ascending: false }).order('epic_no', { ascending: true })
      }, pending)
      for (const r of rows) {
        if (out.has(r.epic_no)) continue
        out.set(r.epic_no, {
          devPercent: num(r.dev_percent), baPercent: num(r.ba_percent),
          testingPercent: num(r.testing_percent), donePercent: num(r.done_percent),
          itemsTotal: num(r.items_total), waitDeployCount: num(r.wait_deploy_count), stateCounts: r.state_counts ?? null,
          syncedAt: r.synced_at,
        })
      }
      if (!pending) break   // ไม่รู้รายการ Epic ล่วงหน้า → ใช้ช่วง 1 วันพอ ถ้าว่างค่อยขยาย
      pending = pending.filter(n => !out.has(n))
      if (pending.length === 0) break
    }
    if (!epicNos && out.size === 0) {
      // ไม่มี Sync ในวันนั้นเลย → ขยายเป็น 31 วัน
      const from = new Date(cutoff.getTime() - 31 * 86_400_000).toISOString()
      const rows = await fetchAllParallel(() => (supabase as any).from('epic_progress').select(COLS, { count: 'exact' })
        .gte('synced_at', from).lt('synced_at', cutoff.toISOString())
        .order('synced_at', { ascending: false }).order('epic_no', { ascending: true }), null)
      for (const r of rows) {
        if (out.has(r.epic_no)) continue
        out.set(r.epic_no, {
          devPercent: num(r.dev_percent), baPercent: num(r.ba_percent),
          testingPercent: num(r.testing_percent), donePercent: num(r.done_percent),
          itemsTotal: num(r.items_total), waitDeployCount: num(r.wait_deploy_count), stateCounts: r.state_counts ?? null,
          syncedAt: r.synced_at,
        })
      }
    }
    return out
  },

  /** Epic Insight: ประวัติ State ของงานทุกใบใน Epic (โหลดเมื่อกดปุ่ม Insight) */
  async getItemStateHistory(epicNo: number): Promise<StateRow[]> {
    if (!isConfigured) return []
    const out: StateRow[] = []
    for (let from = 0; from < 100_000; from += 1000) {
      const { data, error } = await (supabase as any).from('epic_item_state_history')
        .select('*').eq('epic_no', epicNo).order('id').range(from, from + 999)
      if (error) throw new Error(`[epicDb/getItemStateHistory] ${error.message}`)
      out.push(...(data ?? []))
      if (!data || data.length < 1000) break
    }
    return out
  },

  /** ประวัติจำนวนงานต่อ Stage ทุก Sync (เก็บ 30 วัน) — ใช้เช็ก Progress ไม่ขยับ */
  /**
   * ประวัติ % ของ Epic (epic_progress) — ส่ง epicNos เพื่อดึงเฉพาะ Epic ที่ต้องใช้
   * ดึงเฉพาะคอลัมน์ที่ใช้ และโหลดหลายหน้าพร้อมกัน (ข้อมูลมีหลายหมื่นแถว)
   */
  async getProgressHistory(epicNos?: number[]): Promise<ProgressSnapshot[]> {
    if (!isConfigured) return []
    if (epicNos && epicNos.length === 0) return []
    const COLS = 'epic_no,synced_at,items_total,new_count,dev_count,ba_count,qa_count,wait_confirm_count,wait_deploy_count,state_counts'
    const num = (v: unknown) => (v != null ? Number(v) : null)
    const toSnap = (r: any): ProgressSnapshot => ({
      epicNo: Number(r.epic_no), syncedAt: r.synced_at,
      itemsTotal: num(r.items_total), newCount: num(r.new_count), devCount: num(r.dev_count),
      baCount: num(r.ba_count), qaCount: num(r.qa_count),
      waitConfirmCount: num(r.wait_confirm_count), waitDeployCount: num(r.wait_deploy_count),
      stateCounts: r.state_counts ?? null,
    })
    const rows = await fetchAllParallel(ids => {
      let q = (supabase as any).from('epic_progress').select(COLS, { count: 'exact' })
      if (ids) q = q.in('epic_no', ids)
      return q.order('synced_at', { ascending: false }).order('epic_no', { ascending: true })
    }, epicNos ?? null)
    return rows.map(toSnap)
  },

  async updateFieldsChecked(
    id: string,
    fields: Record<string, unknown>,
    knownUpdatedAt?: string,
  ): Promise<{ ok: true; updatedAt: string } | { ok: false; reason: 'conflict' | 'error' }> {
    if (!isConfigured) return { ok: true, updatedAt: new Date().toISOString() }
    try {
      let q = (supabase as any).from('epics').update(fields).eq('id', id)
      if (knownUpdatedAt) q = q.eq('updated_at', knownUpdatedAt)
      const { data, error } = await q.select('updated_at')
      if (error) return { ok: false, reason: 'error' }
      if (!data || data.length === 0) return { ok: false, reason: 'conflict' }
      return { ok: true, updatedAt: data[0].updated_at as string }
    } catch {
      return { ok: false, reason: 'error' }
    }
  },
}

// ─── Azure DevOps sync ─────────────────────────────────────────────────────────

function getIterationNumber(path: string): number {
  const match = path.match(/(\d+)\s*$/)
  return match ? parseInt(match[1], 10) : 0
}

// ADO ส่งวันที่เป็น UTC (เช่น "2026-08-19T17:00:00Z" = เที่ยงคืน 20/08 เวลาไทย)
// บวก 7 ชม. ให้ชัดเจนแล้วค่อยตัดเป็นวันที่ — ไม่พึ่ง timezone ของเครื่องที่รัน
// (scripts/sync-ado.mjs ใช้ตรรกะเดียวกัน แก้ต้องแก้ทั้งสองที่)
const BKK_OFFSET_MS = 7 * 3_600_000
function adoDateToIso(raw: string | null | undefined): string | null {
  if (!raw) return null
  const t = Date.parse(raw)
  if (isNaN(t)) return null
  return new Date(t + BKK_OFFSET_MS).toISOString().slice(0, 10)
}

// Custom.PMName มาเป็น string แต่ถ้าวันหนึ่งถูกเปลี่ยนเป็น Identity field จะมาเป็น object
function adoPersonName(v: unknown): string {
  if (!v) return ''
  if (typeof v === 'string') return v.trim()
  return String((v as { displayName?: string }).displayName ?? '').trim()
}

const ADO_FIELDS = [
  'System.Id',
  'System.Title',
  'System.State',
  'System.AreaPath',
  'System.IterationPath',
  'System.WorkItemType',
  'Microsoft.VSTS.Scheduling.TargetDate',
  'Custom.SITDate',
  'Custom.UATDate',
  'Custom.TypeofEpic',
  'Custom.TestEstimate',
  'Custom.PMName',
  'System.AssignedTo',
].join(',')

export interface SyncResult {
  inserted:       number
  updated:        number
  skipped:        number
  total:          number
  totalFromAdo:   number   // all epics before iteration filter
  errors:         string[]
  samplePaths:    string[] // first 3 IterationPath values (for debugging)
  itemsTotal:     number   // total User Story/Bug items fetched
  itemsUpdated:   number   // epics whose item counts were saved
  deleted:        number   // epics removed from DB because they no longer exist in ADO
  deletedEpicNos: number[]
  finishedSkipped: number  // Epic ที่จบแล้ว — ไม่ได้ดึงใบงาน
}

/** WIQL คืนได้สูงสุด 20,000 รายการ — ถ้าชนเพดาน ผลอาจไม่ครบ ห้ามใช้ตัดสินว่า Epic ถูกลบ */
const WIQL_MAX = 20_000

/**
 * @param onlyEpicNo ถ้าระบุ จะ Sync เฉพาะ Epic นั้น (ปุ่ม ↻ รายแถว) — ใช้ตรรกะเดียวกันทุกขั้น
 *                   และไม่กรองด้วย IterationPath เพราะ Epic อยู่ในตารางอยู่แล้ว
 */
// ─── Epic Insight: บันทึกประวัติ State (เก็บเฉพาะตอนเปลี่ยน) ───────────────────
const bkkTodayIso = () => new Date(Date.now() + BKK_OFFSET_MS).toISOString().slice(0, 10)
const STATE_HISTORY_COLS = 'id, item_id, epic_no, item_type, title, state, start_date, end_date'

async function saveStateHistory(current: CurrentItem[], scope: Set<number>, errors: string[]): Promise<void> {
  const today = bkkTodayIso()
  const open: StateRow[] = []
  for (let from = 0; from < 500_000; from += 1000) {
    const { data, error } = await (supabase as any).from('epic_item_state_history')
      .select(STATE_HISTORY_COLS).is('end_date', null).order('id').range(from, from + 999)
    if (error) { errors.push(`state history read: ${error.message}`); return }
    open.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  const { inserts, closes } = diffStateHistory(current, open, scope, today)
  for (let i = 0; i < closes.length; i += 500) {
    const { error } = await (supabase as any).from('epic_item_state_history').upsert(closes.slice(i, i + 500), { onConflict: 'id' })
    if (error) errors.push(`state history close: ${error.message}`)
  }
  for (let i = 0; i < inserts.length; i += 500) {
    const { error } = await (supabase as any).from('epic_item_state_history').insert(inserts.slice(i, i + 500))
    if (error) errors.push(`state history insert: ${error.message}`)
  }
  const cutoff = addDaysIso(today, -STATE_HISTORY_RETENTION_DAYS)
  const { error: purgeErr } = await (supabase as any).from('epic_item_state_history').delete().lt('end_date', cutoff)
  if (purgeErr) errors.push(`state history purge: ${purgeErr.message}`)
}

export async function syncEpicsFromAdo(
  config: AzureDevOpsConfig,
  holidays: Set<string> = new Set(),
  onlyEpicNo?: number,
): Promise<SyncResult> {
  const { orgUrl, project, pat } = config
  const base64Pat = btoa(`:${pat}`)
  const authHeader = `Basic ${base64Pat}`
  const apiBase    = `${orgUrl.replace(/\/$/, '')}/${encodeURIComponent(project)}/_apis`

  const result: SyncResult = { inserted: 0, updated: 0, skipped: 0, total: 0, totalFromAdo: 0, errors: [], samplePaths: [], itemsTotal: 0, itemsUpdated: 0, deleted: 0, deletedEpicNos: [], finishedSkipped: 0 }

  // ── Item bucket definitions ──────────────────────────────────────────────────
  const ITEM_BUCKET: Record<string, string> = {
    'Ready': 'DEV', 'Development Doing': 'DEV', 'Edit': 'DEV', 'Reject': 'DEV',
    'Development Done': 'BA', 'BA Check Doing': 'BA', 'Development Reject': 'BA',
    'BA Check Done': 'QA', 'Testing': 'QA', 'Wait for test STG': 'QA',
    'Pending': 'WC', 'Waiting confirm': 'WC',
    'Wait for deploy': 'WFD',
  }

  // ── Step 1: WIQL — get all Epic IDs ─────────────────────────────────────────
  let allIds: number[]
  if (onlyEpicNo) {
    // เช็กก่อนว่ายังมี Epic นี้ใน ADO ไหม (ถูก delete แล้ว WIQL จะไม่คืนมา) → ลบออกจาก DB
    const chkRes = await fetch(`${apiBase}/wit/wiql?api-version=7.0`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader },
      body: JSON.stringify({ query: `SELECT [System.Id] FROM WorkItems WHERE [System.Id] = ${onlyEpicNo} AND [System.WorkItemType] = 'Epic'` }),
    })
    if (!chkRes.ok) throw new Error(`WIQL failed: ${chkRes.status} ${await chkRes.text()}`)
    const chk = await chkRes.json()
    if ((chk.workItems ?? []).length === 0) {
      result.deleted = await epicDb.deleteByEpicNos([onlyEpicNo])
      result.deletedEpicNos = result.deleted ? [onlyEpicNo] : []
      return result
    }
    allIds = [onlyEpicNo]
  } else {
  const wiqlRes = await fetch(`${apiBase}/wit/wiql?api-version=7.0`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authHeader },
    body: JSON.stringify({
      query: "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'Epic' ORDER BY [System.ChangedDate] DESC",
    }),
  })
  if (!wiqlRes.ok) throw new Error(`WIQL failed: ${wiqlRes.status} ${await wiqlRes.text()}`)
  const wiqlData = await wiqlRes.json()
  allIds = (wiqlData.workItems ?? wiqlData.workItemRelations ?? []).map((w: any) => w.id ?? w.target?.id).filter(Boolean)
  }
  result.totalFromAdo = allIds.length
  if (allIds.length === 0) return result

  // ── Step 1b: ลบ Epic ใน DB ที่ไม่มีใน ADO แล้ว (ถูก delete) ───────────────────
  // ลบเฉพาะที่หายจาก ADO — Epic ที่ยังอยู่แต่ไม่ผ่าน filter Iteration / State Removed เก็บไว้
  // ข้ามถ้า WIQL ชนเพดาน (ผลอาจไม่ครบ)
  if (!onlyEpicNo && allIds.length < WIQL_MAX && isConfigured) {
    try {
      const adoSet = new Set(allIds)
      const gone = (await epicDb.getAllEpicNos()).filter(n => n > 0 && !adoSet.has(n))
      if (gone.length) {
        result.deleted = await epicDb.deleteByEpicNos(gone)
        result.deletedEpicNos = gone
      }
    } catch (e: any) {
      result.errors.push(`Cleanup deleted epics: ${e.message}`)
    }
  }

  // ── Step 2: Batch fetch details (max 200 per request) ────────────────────────
  const BATCH = 200
  const allItems: any[] = []
  for (let i = 0; i < allIds.length; i += BATCH) {
    const batchIds = allIds.slice(i, i + BATCH).join(',')
    const wiRes = await fetch(
      `${apiBase}/wit/workitems?ids=${batchIds}&fields=${ADO_FIELDS}&api-version=7.0`,
      { headers: { Authorization: authHeader } },
    )
    if (!wiRes.ok) {
      if (onlyEpicNo) throw new Error(`Fetch epic ${onlyEpicNo} failed: ${wiRes.status} ${await wiRes.text()}`)
      result.errors.push(`Batch ${i / BATCH + 1} failed: ${wiRes.status}`)
      continue
    }
    const wiData = await wiRes.json()
    allItems.push(...(wiData.value ?? []))
  }

  // ── Step 3: Filter IterationPath trailing number > 230 ───────────────────────
  result.samplePaths = allItems.slice(0, 5).map(item => item.fields?.['System.IterationPath'] ?? '(no path)')
  const filtered = allItems.filter(item => {
    const path = item.fields?.['System.IterationPath'] ?? ''
    return onlyEpicNo ? true : getIterationNumber(path) > 230
  })
  result.total = filtered.length

  if (filtered.length === 0) return result

  // ── Step 4: Fetch existing epics (to decide insert vs update) ────────────────
  if (!isConfigured) throw new Error('Supabase not configured')
  const { data: existing } = await (supabase as any)
    .from('epics')
    .select('id, epic_no, test_estimate_day, uat_date, target_date, testing_percent, tester_flag, tester_note, test_lead, test_owner, updated_at')
  const existingMap = new Map<number, any>((existing ?? []).map((r: any) => [r.epic_no, r]))

  // ── Step 5: Upsert ───────────────────────────────────────────────────────────
  for (const item of filtered) {
    const f = item.fields ?? {}
    const epicNo: number = f['System.Id']
    const uatDate    = adoDateToIso(f['Custom.UATDate'])
    const targetDate = adoDateToIso(f['Microsoft.VSTS.Scheduling.TargetDate'])
    const sitDate    = adoDateToIso(f['Custom.SITDate'])

    const existing = existingMap.get(epicNo)
    // ถ้า ADO มีค่า Custom.TestEstimate ให้ใช้ค่านั้น ถ้าไม่มีให้คงค่าเดิมใน DB
    const adoEstRaw = f['Custom.TestEstimate']
    const estDay    = adoEstRaw != null ? Number(adoEstRaw) || null : (existing?.test_estimate_day ?? null)
    const testDate  = calcEpicTestDate(uatDate, targetDate, estDay, holidays)

    const adoFields = {
      epic_no:          epicNo,
      item_type:        f['Custom.TypeofEpic'] ?? f['System.WorkItemType'] ?? '',
      iteration:        f['System.IterationPath'] ?? '',
      project:          f['System.AreaPath']     ?? '',
      feature:          f['System.Title']        ?? '',
      state:            f['System.State']        ?? '',
      pm_name:          adoPersonName(f['Custom.PMName']),
      ba_name:          adoPersonName(f['System.AssignedTo']),
      sit_date:         sitDate,
      uat_date:         uatDate,
      target_date:      targetDate,
      test_estimate_day: estDay,
      test_date:        testDate,
    }

    try {
      if (existing) {
        // Update only Azure DevOps fields + recalculate test_date
        const { error } = await (supabase as any)
          .from('epics')
          .update(adoFields)
          .eq('id', existing.id)
        if (error) { result.errors.push(`Update epic ${epicNo}: ${error.message}`); continue }
        result.updated++
      } else {
        // Insert with null defaults for QA fields
        const { error } = await (supabase as any)
          .from('epics')
          .insert({ ...adoFields, testing_percent: null, tester_flag: null, tester_note: '', test_lead: '', test_owner: '', buddy1: '', buddy2: '', buddy3: '' })
        if (error) { result.errors.push(`Insert epic ${epicNo}: ${error.message}`); continue }
        result.inserted++
      }
    } catch (e: any) {
      result.errors.push(`Epic ${epicNo}: ${e.message}`)
    }
  }

  result.skipped = result.total - result.inserted - result.updated - result.errors.length

  // ── Step 6: Fetch and sync User Story / Bug counts ───────────────────────────
  const allEpicNos = filtered.map(item => item.fields?.['System.Id'] as number).filter(Boolean)
  // Epic ที่จบแล้วไม่ต้องดึงใบงาน (↻ รายแถว = onlyEpicNo ดึงเสมอ)
  const finished = new Set<number>()
  if (onlyEpicNo == null) {
    const archivedInfo = new Map<number, { a: number | null; t: number | null }>()
    for (let from = 0; from < 50_000; from += 1000) {
      const { data, error } = await (supabase as any).from('epics')
        .select('epic_no, archived_count, items_total_with_archived').order('epic_no').range(from, from + 999)
      if (error || !data) break
      for (const r of data) archivedInfo.set(Number(r.epic_no), { a: r.archived_count, t: r.items_total_with_archived })
      if (data.length < 1000) break
    }
    for (const item of filtered) {
      const no = item.fields?.['System.Id'] as number
      const ai = archivedInfo.get(no)
      if (isEpicFinished(item.fields?.['System.State'], ai?.a, ai?.t)) finished.add(no)
    }
  }
  result.finishedSkipped = finished.size
  const epicNos = allEpicNos.filter(n => !finished.has(n))
  if (epicNos.length > 0) {
    try {
      // 6a. Get features under these epics
      const featureWiqlRes = await fetch(`${apiBase}/wit/wiql?api-version=7.0`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader },
        body: JSON.stringify({
          query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject]='Buzzebees' AND [System.WorkItemType]='Feature' AND [System.Parent] IN (${epicNos.join(',')})`,
        }),
      })
      const featureData = featureWiqlRes.ok ? await featureWiqlRes.json() : { workItems: [] }
      const featureIds: number[] = (featureData.workItems ?? []).map((w: any) => w.id).filter(Boolean)

      // 6b. Build feature→epic map (batch fetch feature details)
      const featureParentMap = new Map<number, number>()
      if (featureIds.length > 0) {
        for (let i = 0; i < featureIds.length; i += BATCH) {
          const batchIds = featureIds.slice(i, i + BATCH).join(',')
          const r = await fetch(
            `${apiBase}/wit/workitems?ids=${batchIds}&fields=System.Id,System.Parent&api-version=7.0`,
            { headers: { Authorization: authHeader } },
          )
          if (r.ok) {
            for (const feat of (await r.json()).value ?? []) {
              featureParentMap.set(feat.fields?.['System.Id'], feat.fields?.['System.Parent'])
            }
          }
        }
      }

      // 6c. Bulk WIQL for all User Story/Bug under epics + features
      const parentIds = [...epicNos, ...featureIds]
      const itemWiqlRes = await fetch(`${apiBase}/wit/wiql?api-version=7.0`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader },
        body: JSON.stringify({
          query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject]='Buzzebees' AND [System.WorkItemType] IN ('User Story','Bug') AND [System.Parent] IN (${parentIds.join(',')}) AND [System.State] <> 'Retired'`,
        }),
      })
      const itemIds: number[] = itemWiqlRes.ok
        ? ((await itemWiqlRes.json()).workItems ?? []).map((w: any) => w.id).filter(Boolean)
        : []

      // 6d. Batch fetch item details (State + Parent)
      const allItemDetails: any[] = []
      for (let i = 0; i < itemIds.length; i += BATCH) {
        const batchIds = itemIds.slice(i, i + BATCH).join(',')
        const r = await fetch(
          `${apiBase}/wit/workitems?ids=${batchIds}&fields=System.State,System.Parent,System.Title,System.WorkItemType,Microsoft.VSTS.Common.StateChangeDate&api-version=7.0`,
          { headers: { Authorization: authHeader } },
        )
        if (r.ok) allItemDetails.push(...((await r.json()).value ?? []))
      }
      result.itemsTotal = allItemDetails.length

      // 6e. Count per epic
      type Counts = { states: Record<string, number>; total: number; NEW: number; DEV: number; BA: number; QA: number; WC: number; WFD: number; archived: number; totalAll: number }
      const epicNosSet = new Set(epicNos)
      const currentItems: CurrentItem[] = []
      const counts = new Map<number, Counts>()
      for (const epicNo of epicNos) counts.set(epicNo, { states: {}, total: 0, NEW: 0, DEV: 0, BA: 0, QA: 0, WC: 0, WFD: 0, archived: 0, totalAll: 0 })

      for (const item of allItemDetails) {
        const f = item.fields ?? {}
        const state: string = f['System.State'] ?? ''
        const parent: number = f['System.Parent']
        const epicNo: number | undefined = epicNosSet.has(parent) ? parent : featureParentMap.get(parent)
        if (!epicNo || !counts.has(epicNo)) continue
        currentItems.push({
          itemId: Number(item.id ?? f['System.Id']), epicNo, state,
          since: adoDateToIso(f['Microsoft.VSTS.Common.StateChangeDate']),
          type: f['System.WorkItemType'] ?? null, title: f['System.Title'] ?? null,
        })
        const c = counts.get(epicNo)!
        c.totalAll++
        c.states[state] = (c.states[state] ?? 0) + 1
        // Archieved นับแยก — ไม่รวมใน total ที่ใช้คิด Dev/BA/Testing/Done %
        if (state === 'Archieved') { c.archived++; continue }
        c.total++
        const bucket = ITEM_BUCKET[state]
        if (state === 'New') c.NEW++
        if (bucket === 'DEV') c.DEV++
        else if (bucket === 'BA') c.BA++
        else if (bucket === 'QA') c.QA++
        else if (bucket === 'WC') c.WC++
        else if (bucket === 'WFD') c.WFD++
      }

      // 6f. Fetch DB id map (covers newly inserted epics too) and update counts
      const { data: epicRows } = await (supabase as any)
        .from('epics').select('id, epic_no').in('epic_no', epicNos)
      const epicNoToId = new Map<number, string>((epicRows ?? []).map((r: any) => [r.epic_no, r.id]))
      const syncedAt = new Date().toISOString()
      const history: Record<string, unknown>[] = []

      for (const [epicNo, c] of counts) {
        const dbId = epicNoToId.get(epicNo)
        if (!dbId) continue
        const pct = progressPercents(c)
        const flag = autoTesterFlag(c.archived, c.totalAll)
        const { error } = await (supabase as any).from('epics').update({
          archived_count:            c.archived,
          items_total_with_archived: c.totalAll,
          ...(flag ? { tester_flag: flag } : {}),
          items_total:        c.total,
          new_count:          c.NEW,
          state_counts:       c.states,
          dev_count:          c.DEV,
          ba_count:           c.BA,
          qa_count:           c.QA,
          wait_confirm_count: c.WC,
          wait_deploy_count:  c.WFD,
          items_synced_at:    syncedAt,
          ...pct,
        }).eq('id', dbId)
        if (!error) result.itemsUpdated++
        history.push({
          epic_no: epicNo, items_total: c.total, new_count: c.NEW, state_counts: c.states, dev_count: c.DEV, ba_count: c.BA,
          qa_count: c.QA, wait_confirm_count: c.WC, wait_deploy_count: c.WFD,
          synced_at: syncedAt, ...pct,
        })
      }

      // 6g. บันทึกประวัติ แล้วลบของที่เก่ากว่า 30 วัน
      for (let i = 0; i < history.length; i += 500) {
        const { error } = await (supabase as any).from('epic_progress').insert(history.slice(i, i + 500))
        if (error) result.errors.push(`epic_progress insert: ${error.message}`)
      }
      const cutoff = new Date(Date.now() - PROGRESS_RETENTION_DAYS * 86_400_000).toISOString()
      const { error: purgeErr } = await (supabase as any).from('epic_progress').delete().lt('synced_at', cutoff)
      if (purgeErr) result.errors.push(`epic_progress purge: ${purgeErr.message}`)

      // 6h. Epic Insight: ประวัติ State ของแต่ละงาน
      // รวม Epic ที่จบแล้วใน scope → ช่วง State ที่ยังเปิดค้างจะถูกปิด
      await saveStateHistory(currentItems, new Set([...epicNos, ...finished]), result.errors)
    } catch (e: any) {
      result.errors.push(`Item counts sync: ${e.message}`)
    }
  }

  return result
}
