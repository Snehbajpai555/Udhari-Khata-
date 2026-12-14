import { useCallback, useEffect, useState } from 'react'
import { BadgeCheck, CreditCard, RefreshCw } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import Toast from '../Components/Toast'
import { apiGet, apiPost } from '../api/client'
import { useAuth } from '../contexts/auth-context.js'

const money = (paise) => `₹${(paise / 100).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`
const displayDate = (value) => value
  ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value))
  : 'Not set'

export default function Plans() {
  const { updateShop } = useAuth()
  const [plans, setPlans] = useState([])
  const [current, setCurrent] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyPlanId, setBusyPlanId] = useState('')
  const [toast, setToast] = useState('')

  const fetchPlans = useCallback(() => apiGet('/api/plans'), [])

  useEffect(() => {
    let active = true
    fetchPlans()
      .then((result) => {
        if (!active) return
        setPlans(result.data.plans)
        setCurrent(result.data.current)
      })
      .catch((requestError) => {
        if (active) setError(requestError.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [fetchPlans])

  const retryPlans = async () => {
    setLoading(true)
    setError('')
    try {
      const result = await fetchPlans()
      setPlans(result.data.plans)
      setCurrent(result.data.current)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  const enroll = async (plan) => {
    const paymentNote = plan.pricePaise > 0
      ? 'Payment will remain pending until online checkout is added.'
      : 'No payment will be due for this plan.'
    if (!window.confirm(`Activate ${plan.name} now? ${paymentNote}`)) return
    setBusyPlanId(plan._id)
    setError('')
    try {
      const result = await apiPost(`/api/plans/${plan._id}/enroll`, {})
      setCurrent(result.data)
      updateShop({
        subscriptionPlan: result.data.name,
        subscriptionPlanId: result.data.planId,
        subscriptionPricePaise: result.data.pricePaise,
        subscriptionDurationDays: result.data.durationDays,
        subscriptionStartedAt: result.data.startedAt,
        subscriptionExpiresAt: result.data.expiresAt,
        paymentStatus: result.data.paymentStatus,
      })
      setToast(plan.pricePaise > 0
        ? `${plan.name} is active. Payment is pending.`
        : `${plan.name} is active. No payment is due.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusyPlanId('')
    }
  }

  return (
    <AppLayout title="Plans" subtitle="Choose a subscription for your business">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Subscription"
          title="Plans & billing"
          description="Compare the plans configured by your administrator and activate one for your shop."
          actions={<span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-2 text-sm font-semibold text-slate-600 shadow-sm"><CreditCard size={16} /> {current?.name || 'Free'}</span>}
        />

        {current && (
          <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  {current.expiresAt && new Date(current.expiresAt) < new Date() ? 'Expired plan' : 'Current plan'}
                </p>
                <h2 className="mt-1 text-lg font-extrabold text-[#172B4D]">{current.name}</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Payment: <strong>{current.paymentStatus}</strong>
                  {current.expiresAt ? ` · Expires ${displayDate(current.expiresAt)}` : ''}
                </p>
              </div>
              {current.planId && <BadgeCheck className="text-emerald-600" size={24} />}
            </div>
          </section>
        )}

        <div role="status" className="rounded-lg border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900">
          Selecting a plan activates it immediately. Paid plans are marked as unpaid until online checkout is added; free plans have no payment due.
        </div>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-white p-4 text-sm text-red-700">
            <span>{error}</span>
            <button type="button" onClick={() => void retryPlans()} className="inline-flex items-center gap-2 font-bold"><RefreshCw size={15} /> Retry</button>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">Loading available plans…</div>
        ) : !plans.length ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">There are no active plans right now. Please check back later.</div>
        ) : (
          <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {plans.map((plan) => {
              const isCurrent = current?.planId === plan._id &&
                (!current.expiresAt || new Date(current.expiresAt) > new Date())
              return (
                <article key={plan._id} className={`flex flex-col rounded-xl border bg-white p-5 shadow-sm ${isCurrent ? 'border-emerald-300 ring-1 ring-emerald-100' : 'border-slate-200'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-extrabold text-[#172B4D]">{plan.name}</h2>
                      {plan.description && <p className="mt-1 text-sm text-slate-500">{plan.description}</p>}
                    </div>
                    {isCurrent && <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">Current</span>}
                  </div>
                  <p className="mt-5 text-3xl font-black text-[#172B4D]">{money(plan.pricePaise)}<span className="ml-1 text-sm font-semibold text-slate-500">/ {plan.durationDays} days</span></p>
                  <ul className="my-5 flex-1 space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
                    {plan.features.map((feature, index) => <li key={`${feature}-${index}`} className="flex gap-2"><BadgeCheck size={16} className="mt-0.5 shrink-0 text-emerald-600" />{feature}</li>)}
                    {!plan.features.length && <li className="text-slate-400">Plan features as configured by your administrator.</li>}
                  </ul>
                  <button
                    type="button"
                    disabled={isCurrent || Boolean(busyPlanId)}
                    onClick={() => void enroll(plan)}
                    className="w-full rounded-lg bg-[#172B4D] px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busyPlanId === plan._id ? 'Activating…' : isCurrent ? 'Current plan' : 'Enroll now'}
                  </button>
                </article>
              )
            })}
          </section>
        )}
        {current && <p className="text-xs text-slate-500">Plan started {displayDate(current.startedAt)} · Price {money(current.pricePaise || 0)} · Payment status {current.paymentStatus}.</p>}
      </div>
      <Toast message={toast} />
    </AppLayout>
  )
}
