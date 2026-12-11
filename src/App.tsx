import { AuthProvider, useAuth } from './context/AuthContext'
import { AppProvider, useApp } from './context/AppContext'
import AuthGate from './components/auth/AuthGate'
import { canView } from './lib/permissions'
import Sidebar from './components/layout/Sidebar'
import Header from './components/layout/Header'
import DbStatusBar from './components/layout/DbStatusBar'
import TeamDashboard from './components/dashboard/TeamDashboard'
import EmployeesView from './components/employees/EmployeesView'
import TasksView from './components/tasks/TasksView'
import AdhocReport from './components/adhoc/AdhocReport'
import IndividualReport from './components/individual/IndividualReport'
import SettingsView from './components/settings/SettingsView'
import ImportView from './components/import/ImportView'
import ExtraTaskView from './components/extratask/ExtraTaskView'
import EpicView from './components/epic/EpicView'
import ProjectProgressBoard from './components/myprojects/ProjectProgressBoard'
import SummaryReport from './components/summary/SummaryReport'
import ProjectProgressView from './components/progress/ProjectProgressView'
import { Loader2, ShieldOff } from 'lucide-react'
import './index.css'

function AppContent() {
  const { activeView, isLoading, isDarkMode, selectedProjectId } = useApp()
  const { role } = useAuth()

  function renderView() {
    // กั้นที่ switch ด้วย ไม่ใช่แค่ซ่อนเมนูใน Sidebar
    // เพราะการซ่อนปุ่มไม่ได้หยุดคนที่เปิด devtools เรียก setActiveView() เอง
    if (!canView(role, activeView)) return <NoAccess />

    switch (activeView) {
      case 'dashboard':        return <TeamDashboard />
      case 'employees':        return <EmployeesView />
      case 'tasks':            return <TasksView />
      case 'adhoc-report':     return <AdhocReport />
      case 'individual':       return <IndividualReport />
      case 'settings':         return <SettingsView />
      case 'import':           return <ImportView />
      case 'extra-tasks':      return <ExtraTaskView />
      case 'epics':            return <EpicView />
      case 'my-projects':      return <ProjectProgressBoard />
      case 'summary-report':   return <SummaryReport />
      case 'project-progress': return <ProjectProgressView projectId={selectedProjectId ?? ''} />
      default:                 return <TeamDashboard />
    }
  }

  return (
    <div className={`flex flex-col min-h-screen bg-slate-50 dark:bg-slate-950${isDarkMode ? ' dark' : ''}`}>
      <DbStatusBar />
      <div className="flex flex-1 min-h-0">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <Header />
          <main className="flex-1 p-6 overflow-auto relative">
            {isLoading ? (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-50/80 dark:bg-slate-950/80 z-10">
                <div className="flex flex-col items-center gap-3">
                  <Loader2 size={36} className="animate-spin text-indigo-600" />
                  <p className="text-sm text-gray-500 dark:text-slate-400 font-medium">กำลังโหลดข้อมูลจาก Supabase...</p>
                </div>
              </div>
            ) : renderView()}
          </main>
        </div>
      </div>
    </div>
  )
}

function NoAccess() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <div className="w-12 h-12 rounded-xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center">
        <ShieldOff size={22} className="text-gray-400 dark:text-slate-500" />
      </div>
      <p className="text-sm font-semibold text-gray-700 dark:text-slate-200">
        คุณไม่มีสิทธิ์เข้าถึงหน้านี้
      </p>
      <p className="text-xs text-gray-400 dark:text-slate-500">
        หากต้องการสิทธิ์เพิ่ม กรุณาติดต่อ Admin
      </p>
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate>
        <AppProvider>
          <AppContent />
        </AppProvider>
      </AuthGate>
    </AuthProvider>
  )
}
