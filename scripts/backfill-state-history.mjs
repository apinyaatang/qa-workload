#!/usr/bin/env node
/**
 * scripts/backfill-state-history.mjs — ทำครั้งเดียว
 * ดึงประวัติ State ของ User Story / Bug จาก ADO ย้อนหลังถึง SINCE (default 2026-12-01)
 * ของ Epic ที่ยัง Active (Requirement Gathering / Development / Wait for deployment / Test / UAT)
 * แล้วแทนที่ข้อมูลในตาราง epic_item_state_history ของ Epic เหล่านั้น (ใช้ใน Epic Insight)
 * Env: ADO_ORG_URL, ADO_PROJECT, ADO_PAT, SUPABASE_URL, SUPABASE_ANON_KEY, SINCE (optional), DRY_RUN (optional)
 */
import { buildRanges } from './lib/backfillRanges.mjs'

const { ADO_ORG_URL, ADO_PROJECT, ADO_PAT, SUPABASE_ANON_KEY } = process.env
const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
const SINCE = (process.env.SINCE || '2026-12-01').trim()
const DRY_RUN = process.env.DRY_RUN === 'true'
// ระบุ Area Path → ดึงทุก Epic (ทุก State) ใน Area Path นั้นจาก ADO แทนการเลือกตาม State
const AREA_PATH = (process.env.AREA_PATH ?? '').trim()
const EPIC_STATES = ['Requirement Gathering', 'Development', 'Wait for deployment', 'Test', 'UAT']
if (!ADO_ORG_URL || !ADO_PROJECT || !ADO_PAT || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('Missing required env vars'); process.exit(1)
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) { console.error(`Bad SINCE: ${SINCE}`); process.exit(1) }

const authHeader = `Basic ${Buffer.from(`:${ADO_PAT}`).toString('base64')}`
const apiBase = `${ADO_ORG_URL.replace(/\/$/, '')}/${encodeURIComponent(ADO_PROJECT)}/_apis`
async function adoFetch(url, options = {}, tries = 4) {
  for (let i = 1; ; i++) {
    const r = await fetch(url, { ...options, headers: { ...options.headers, Authorization: authHeader } })
    if (r.ok) return r.json()
    if (i >= tries || (r.status !== 429 && r.status < 500)) throw new Error(`ADO ${r.status}: ${url}`)
    await new Promise(res => setTimeout(res, 1500 * i))
  }
}
async function wiql(query) {
  const data = await adoFetch(`${apiBase}/wit/wiql?api-version=7.0`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }),
  })
  return (data.workItems ?? []).map(w => w.id).filter(Boolean)
}
async function fetchItems(ids, fields) {
  const all = []
  for (let i = 0; i < ids.length; i += 200) {
    const data = await adoFetch(`${apiBase}/wit/workitems?ids=${ids.slice(i, i + 200).join(',')}&fields=${fields.join(',')}&api-version=7.0`)
    all.push(...(data.value ?? []))
  }
  return all
}
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

const SB = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }
async function sb(method, path, body) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method, headers: SB, body: body ? JSON.stringify(body) : undefined })
  if (!r.ok) throw new Error(`Supabase ${method} ${r.status}: ${path.slice(0, 120)} ${await r.text()}`)
  return method === 'GET' ? r.json() : null
}

/** ประวัติ State ของงาน 1 ใบ → [{ at, state }] */
async function stateEvents(id) {
  const events = []
  for (let skip = 0; ; skip += 200) {
    const data = await adoFetch(`${apiBase}/wit/workItems/${id}/updates?$top=200&$skip=${skip}&api-version=7.0`)
    const ups = data.value ?? []
    for (const u of ups) {
      const st = u.fields?.['System.State']?.newValue
      if (!st) continue
      const at = u.fields?.['System.ChangedDate']?.newValue ?? u.fields?.['System.AuthorizedDate']?.newValue ?? u.revisedDate
      events.push({ at, state: st })
    }
    if (ups.length < 200) break
  }
  return events
}

async function main() {
  console.log(`Backfill state history since ${SINCE}${AREA_PATH ? ` · Area Path ${AREA_PATH}` : ''}${DRY_RUN ? ' (DRY RUN)' : ''}`)
  let epicNos
  if (AREA_PATH) {
    const area = AREA_PATH.startsWith('Buzzebees\\') ? AREA_PATH : `Buzzebees\\${AREA_PATH}`
    epicNos = await wiql(`SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject]='Buzzebees' AND [System.WorkItemType]='Epic' AND [System.AreaPath] UNDER '${area.replace(/'/g, "''")}'`)
  } else {
    const stateList = EPIC_STATES.map(s => `"${s}"`).join(',')
    const epics = await sb('GET', `epics?select=epic_no&state=in.(${encodeURIComponent(stateList)})&limit=5000`)
    epicNos = epics.map(e => Number(e.epic_no))
  }
  console.log(`Epics: ${epicNos.length}`)
  if (epicNos.length === 0) return

  // Feature → Epic
  const featureIds = []
  for (const part of chunk(epicNos, 150)) {
    featureIds.push(...await wiql(`SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject]='Buzzebees' AND [System.WorkItemType]='Feature' AND [System.Parent] IN (${part.join(',')})`))
  }
  const featureParent = new Map()
  for (const f of await fetchItems(featureIds, ['System.Id', 'System.Parent'])) featureParent.set(f.id, f.fields?.['System.Parent'])
  console.log(`Features: ${featureIds.length}`)

  // User Story / Bug
  const parents = [...epicNos, ...featureIds]
  const itemIds = []
  for (const part of chunk(parents, 150)) {
    itemIds.push(...await wiql(`SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject]='Buzzebees' AND [System.WorkItemType] IN ('User Story','Bug') AND [System.Parent] IN (${part.join(',')}) AND [System.State] <> 'Retired'`))
  }
  const epicSet = new Set(epicNos)
  const items = (await fetchItems([...new Set(itemIds)], ['System.Id', 'System.Parent', 'System.Title', 'System.WorkItemType', 'System.State']))
    .map(w => {
      const p = w.fields?.['System.Parent']
      const epic = epicSet.has(p) ? p : featureParent.get(p)
      return { id: w.id, epic, type: w.fields?.['System.WorkItemType'], title: w.fields?.['System.Title'], state: w.fields?.['System.State'] }
    })
    .filter(x => epicSet.has(x.epic))
  console.log(`Items: ${items.length}`)

  // ประวัติรายใบ (ขนาน 8)
  const rows = []
  let done = 0, mismatch = 0, failed = 0
  const queue = items.slice()
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let it = queue.shift(); it; it = queue.shift()) {
      try {
        const ranges = buildRanges(await stateEvents(it.id), SINCE)
        const last = ranges[ranges.length - 1]
        if (last && last.state !== it.state) mismatch++
        for (const r of ranges) rows.push({
          item_id: it.id, epic_no: it.epic, item_type: it.type, title: it.title, state: r.state,
          start_date: r.start_date, end_date: r.end_date, recorded_at: `${SINCE}T00:00:00+07:00`,
        })
      } catch (e) { failed++; console.error(`item ${it.id}: ${e.message}`) }
      if (++done % 250 === 0) console.log(`  history ${done}/${items.length}`)
    }
  }))
  console.log(`Ranges: ${rows.length} (state mismatch ${mismatch}, failed ${failed})`)
  if (failed > 0) { console.error('Some items failed — not writing anything.'); process.exit(1) }
  if (DRY_RUN) { console.log('Dry run — nothing written.'); return }

  // แทนที่ข้อมูลเดิมของ Epic / งานเหล่านี้
  for (const part of chunk(epicNos, 100)) await sb('DELETE', `epic_item_state_history?epic_no=in.(${part.join(',')})`)
  for (const part of chunk(items.map(i => i.id), 200)) await sb('DELETE', `epic_item_state_history?item_id=in.(${part.join(',')})`)
  for (const part of chunk(rows, 500)) await sb('POST', 'epic_item_state_history', part)
  console.log(`Done: wrote ${rows.length} ranges for ${items.length} items in ${epicNos.length} epics.`)
}
main().catch(e => { console.error(e); process.exit(1) })
