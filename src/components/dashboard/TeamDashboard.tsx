import TeamEpicProgress from './TeamEpicProgress'

// Team Dashboard — Progress รายคน + Workload สัปดาห์นี้ จาก Epic (ADO)
// (ส่วน Workload จาก Iteration Planning ถูกเอาออกแล้ว เพราะไม่ได้ใช้)
export default function TeamDashboard() {
  const todayStr = new Date().toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <p className="text-xs text-gray-400 dark:text-slate-500">{todayStr}</p>
      </div>
      <TeamEpicProgress />
    </div>
  )
}
