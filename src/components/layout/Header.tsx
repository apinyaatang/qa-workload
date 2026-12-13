import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { canView } from '../../lib/permissions'
import HeaderSyncButton from '../sync/HeaderSyncButton'

const viewTitles: Record<string, string> = {
  dashboard:          'Team Dashboard',
  employees:          'Monitor and Assign',
  tasks:              'รายการ Tasks',
  'adhoc-report':     'Adhoc Report',
  individual:         'รายงานรายบุคคล',
  settings:           'Master Data Settings',
  import:             'Import File',
  'my-projects':      'Project Progress',
  'summary-report':   'Summary Report',
  'project-progress': 'Project Progress',
}

export default function Header() {
  const { activeView } = useApp()
  const { role } = useAuth()

  return (
    <header className="bg-white dark:bg-slate-800 border-b border-gray-100 dark:border-slate-700 px-6 py-3 shadow-sm flex items-center justify-between gap-4">
      <h1 className="text-xl font-bold text-gray-900 dark:text-white">{viewTitles[activeView] ?? activeView}</h1>
      {/* ปุ่ม Sync ADO อยู่ทุกเมนู — ทำงานต่อแม้เปลี่ยนเมนู */}
      {canView(role, 'epics') && <HeaderSyncButton />}
    </header>
  )
}
