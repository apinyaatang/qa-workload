export default function Card({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="rounded-xl border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 shadow-sm min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-slate-400 truncate">
        {color && <i className="inline-block w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: color }} />}{label}
      </div>
      <div className="mt-0.5 text-2xl font-semibold tabular-nums text-gray-900 dark:text-white">{value}</div>
    </div>
  )
}
