const MetricCard = ({ label, value, caption, tone = 'teal', icon: Icon, onClick, selected = false }) => {
  const tones = {
    teal: 'bg-[#E9F5F3] text-[#159A8A]',
    navy: 'bg-slate-100 text-[#172B4D]',
  }

  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#172B4D]">{value}</p>
          {caption && <p className="mt-1 text-xs text-slate-400">{caption}</p>}
        </div>
        {Icon && (
          <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tones[tone]}`}>
            <Icon size={18} />
          </span>
        )}
      </div>
    </>
  )

  const className = `w-full rounded-xl border bg-white p-5 text-left ${selected ? 'border-[#159A8A] ring-2 ring-[#159A8A]/20' : 'border-slate-200'}`
  return onClick
    ? <button type="button" aria-pressed={selected} onClick={onClick} className={`${className} transition hover:border-[#159A8A] focus:outline-none focus:ring-2 focus:ring-[#159A8A]/30`}>{content}</button>
    : <article className={className}>{content}</article>
}

export default MetricCard
