import { useEffect, useRef } from 'react'

/** ยิงหลัง Sync ADO ทั้งหมดเสร็จ (ปุ่ม Sync ที่แถบหัว) — หน้าที่แสดงข้อมูล Epic ฟังแล้วโหลดใหม่ */
export const EPICS_SYNCED_EVENT = 'wiq:epics-synced'

export function emitEpicsSynced() {
  window.dispatchEvent(new CustomEvent(EPICS_SYNCED_EVENT))
}

export function useOnEpicsSynced(callback: () => void) {
  const ref = useRef(callback)
  useEffect(() => { ref.current = callback })
  useEffect(() => {
    const h = () => ref.current()
    window.addEventListener(EPICS_SYNCED_EVENT, h)
    return () => window.removeEventListener(EPICS_SYNCED_EVENT, h)
  }, [])
}
