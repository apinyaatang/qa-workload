// ─── สะพานเชื่อม Epic → PlanningProject ───────────────────────────────────────
//
// เดิมโค้ดชุดนี้อยู่ใน EpicView.tsx และใช้ที่นั่นที่เดียว
// ถูกย้ายมาไว้ตรงกลางเพราะหน้า Monitor and Assign ต้องใช้ตัวเดียวกัน
// ถ้าปล่อยให้ต่างคนต่างแปลง สองหน้าจะคำนวณ workload จากข้อมูลคนละชุดทันที
// ที่มีคนแก้การ map ฝั่งใดฝั่งหนึ่ง

import type { Epic } from '../types/epic'
import type { ExtraTask } from '../types/extraTask'
import type { PlanningProject } from '../types/planning'
import { calcEpicTestDate } from '../lib/epicDb'

export function stripBuzzebees(path: string): string {
  return path.replace(/^Buzzebees\\/i, '').trim()
}

/**
 * แปลง Epic เป็นรูปแบบ PlanningProject
 *
 * ทำให้ Epic ใช้ตรรกะเดิมของ Planning ได้ทั้งหมดโดยไม่ต้องเขียนใหม่ —
 * calcAllTesterWorkloads, TesterGanttView และการคำนวณ workload ทุกตัว
 * รับ PlanningProject เป็น input อยู่แล้ว
 *
 * จุดที่ต้องรู้: `tester` map มาจาก `testOwner` ของ Epic
 * → workload ทั้งหมดคิดตาม Test Owner ไม่ใช่ Test Lead
 */
export function epicToProject(e: Epic): PlanningProject {
  return {
    id: e.id, iteration: stripBuzzebees(e.iteration), projectName: e.feature,
    itemType: e.itemType, feature: stripBuzzebees(e.project), tags: '',
    status: e.state, testLead: e.testLead, priority: '',
    tester: e.testOwner,
    goLiveDate: e.targetDate ?? e.uatDate ?? e.sitDate,
    uatDate: e.uatDate ?? (e.targetDate ? null : e.sitDate),
    testingPercent: e.testingPercent, testerFlag: e.testerFlag,
    testerNote: e.testerNote, testEstimateDay: e.testEstimateDay,
    testDate: e.testDate, remarkToPmos: '', pm: '', baNote: '',
    quotationNo: String(e.epicNo), epicNo: String(e.epicNo),
    createdAt: e.createdAt, updatedAt: e.updatedAt,
  }
}

/**
 * ขยาย Epic เป็นหลาย PlanningProject — 1 row ต่อ 1 คนที่รับผิดชอบ
 *
 * testOwner ได้ row แรกเสมอ
 * buddy1/2/3 ที่ไม่ว่างและไม่ใช่ "Unassigned" จะได้ row เพิ่มเติม
 * ทำให้ Gantt View และ Monitor and Assign เห็น Epic นี้ในชื่อของทุกคนที่เกี่ยวข้อง
 */
export function epicToProjects(e: Epic): PlanningProject[] {
  const base = epicToProject(e)
  const rows: PlanningProject[] = [base]
  for (const buddy of [e.buddy1, e.buddy2, e.buddy3]) {
    if (buddy && buddy !== 'Unassigned') {
      rows.push({ ...base, tester: buddy })
    }
  }
  return rows
}

// ─── Extra Task → Epic shape ──────────────────────────────────────────────────

/**
 * แปลง ExtraTask เป็น Epic shape เพื่อให้แสดงใน Epic Table และ Gantt View
 * epicNo = 0 ใช้เป็น marker ว่าเป็น Extra Task (ไม่ใช่ Epic จาก ADO)
 */
export function extraTaskToEpic(task: ExtraTask, holidays: Set<string> = new Set()): Epic {
  const testDate = calcEpicTestDate(null, task.goLiveDate, task.testEstimateDay, holidays)
  return {
    id:              task.id,
    epicNo:          0,
    itemType:        task.type,
    iteration:       '',
    project:         task.projectName,
    feature:         task.remark || task.projectName,
    state:           task.status,
    pmName:          '',
    baName:          '',
    sitDate:         null,
    uatDate:         null,
    targetDate:      task.goLiveDate,
    testDate,
    testingPercent:  task.testingPercent,
    testerFlag:      task.testerFlag,
    testerNote:      '',
    testEstimateDay: task.testEstimateDay,
    testLead:        task.testLead,
    testOwner:       task.tester ?? '',
    buddy1:          '',
    buddy2:          '',
    buddy3:          '',
    itemsTotal:       null,
    newCount:         null,
    stateCounts:      null,
    devCount:         null,
    baCount:          null,
    qaCount:          null,
    waitConfirmCount: null,
    waitDeployCount:  null,
    archivedCount:          null,
    itemsTotalWithArchived: null,
    archivedPercent:        null,
    itemsSyncedAt:    null,
    devPercent:       null,
    baPercent:        null,
    donePercent:      null,
    createdAt:       task.createdAt,
    updatedAt:       task.updatedAt,
  }
}

// ─── การจัดกลุ่มตาม Status ────────────────────────────────────────────────────

const DEPLOYED_STATES = new Set(['Deployed', 'Go-live Commercial'])

/**
 * Status ที่ถือว่าเป็น "งานที่ยังเดินอยู่"
 *
 * ใช้ทั้งแท็บ Epic Table, Gantt View และหน้า Monitor and Assign
 * Status ที่ไม่อยู่ในลิสต์นี้ (Closed, Removed, On hold, Retired) ไม่ถูกนับ
 *
 * เทียบแบบไม่สนตัวพิมพ์เล็ก-ใหญ่และช่องว่างหัวท้าย เพราะค่าที่ ADO ส่งมาสะกด
 * ไม่ตรงกันเป๊ะเสมอไป — ถ้าเทียบตรงๆ แถวจะหายไปเงียบๆ โดยไม่มีอะไรบอก
 * (ของจริงสะกด "Requirement Gathering" G ตัวใหญ่)
 */
const ACTIVE_STATES = new Set([
  'active',
  'development',
  'new',
  'requirement gathering',
  // ADO ไม่มี state ชื่อ "Test UAT" — ข้อมูลจริงแยกเป็น 'Test' และ 'UAT'
  'test',
  'uat',
  'wait for deploy',
])

export function normalizeState(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function isActiveEpic(e: Epic): boolean {
  return ACTIVE_STATES.has(normalizeState(e.state ?? ''))
}

export function isDeployedEpic(e: Epic): boolean {
  return DEPLOYED_STATES.has(e.state)
}

/** Epic ที่แสดงในแท็บ Deployed — ใช้ร่วมกับเมนู Summary Report */
export function isDeployedTabEpic(e: Epic): boolean {
  return isDeployedEpic(e) || e.testerFlag.includes('Deployed')
}

/** Epic ที่แสดงในแท็บ Epic Table (ไม่รวม Extra Task) — ใช้ร่วมกับหน้า Project Progress */
export function isEpicTableEpic(e: Epic): boolean {
  return !isDeployedEpic(e) &&
    isActiveEpic(e) &&
    !!(e.uatDate || e.targetDate) &&
    e.testOwner !== 'Unassigned' &&
    e.testLead  !== 'Unassigned' &&
    !e.testerFlag.includes('Deployed')
}
