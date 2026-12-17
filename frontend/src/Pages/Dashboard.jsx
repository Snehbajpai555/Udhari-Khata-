import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Boxes,
  CircleAlert,
  Landmark,
  Package,
  Plus,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  Truck,
  TrendingUp,
  WalletCards,
} from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import { apiGet } from '../api/client'
import { useAuth } from '../contexts/auth-context.js'
import { getBusinessFeatures } from '../utils/businessTypes.js'

const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN')}`
const dateKey = (date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const compactMoney = (paise) => {
  const amount = paise / 100
  const absolute = Math.abs(amount)
  const prefix = amount < 0 ? '−₹' : '₹'
  if (absolute >= 10000000) return `${prefix}${(absolute / 10000000).toFixed(1)}Cr`
  if (absolute >= 100000) return `${prefix}${(absolute / 100000).toFixed(1)}L`
  if (absolute >= 1000) return `${prefix}${(absolute / 1000).toFixed(0)}k`
  return `${prefix}${Math.round(absolute)}`
}

// Balance still owed on one transaction after payments and returns.
// Cash Sale + Credit Given both count. Sales Return reduces it.
const getTransactionBalance = (row) => {
  if (row.type === 'Sales Return' || row.type === 'Purchase Return') return 0
  if (row.invoiceSummary && typeof row.invoiceSummary.balancePaise === 'number') {
    return Math.max(row.invoiceSummary.balancePaise, 0)
  }
  return Math.max((row.amountPaise || 0) - (row.amountPaidPaise || 0) - (row.returnedPaise || 0), 0)
}

const ActivitySparkline = ({ data, color, label }) => {
  if (!data.length) return <p className="text-[10px] text-slate-400">Trend unavailable</p>
  const width = 120
  const height = 34
  const inset = 3
  const values = data.map((point) => point.value)
  const minValue = Math.min(...values)
  const maxValue = Math.max(...values)
  const valueSpan = maxValue - minValue || 1
  const points = data.map((point, index) => {
    const x = inset + ((width - inset * 2) * index) / Math.max(data.length - 1, 1)
    const y = height - inset - ((point.value - minValue) / valueSpan) * (height - inset * 2)
    return { ...point, x, y }
  })
  const line = points.map(({ x, y }) => `${x},${y}`).join(' ')
  const area = `${inset},${height - inset} ${line} ${width - inset},${height - inset}`
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-8 w-full overflow-visible" role="img" aria-label={`${label} over the last seven days`} preserveAspectRatio="none">
      <title>{`${label} over the last seven days`}</title>
      <polygon points={area} fill={color} fillOpacity="0.1" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((point) => (
        <circle key={point.date} cx={point.x} cy={point.y} r="2" fill={color}>
          <title>{`${point.date}: ${money(point.value)}`}</title>
        </circle>
      ))}
    </svg>
  )
}

const DashboardMetric = ({ label, value, icon: Icon, tone, chartData, chartLabel, loading, chartError, detail }) => {
  const tones = {
    teal: 'bg-[#E8F7F4] text-[#118878]',
    navy: 'bg-[#EDF2F8] text-[#203A5F]',
    amber: 'bg-[#FFF5E8] text-[#C77716]',
    blue: 'bg-[#EEF3FF] text-[#536FC2]',
    rose: 'bg-[#FFF0EF] text-[#D15D50]',
    violet: 'bg-[#F2EDFF] text-[#7356C9]',
    cyan: 'bg-[#E9F8FB] text-[#278A9C]',
  }
  const chartColors = {
    teal: '#118878',
    navy: '#203A5F',
    amber: '#C77716',
    blue: '#536FC2',
    rose: '#D15D50',
    violet: '#7356C9',
    cyan: '#278A9C',
  }
  return (
    <article className="group min-w-0 rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_5px_18px_rgba(27,45,73,0.04)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_26px_rgba(27,45,73,0.08)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-slate-500 sm:text-sm">{label}</p>
          <p className="mt-1 truncate text-xl font-extrabold tracking-tight text-[#172B4D] sm:text-2xl">{value}</p>
          {detail && <p className="mt-1 truncate text-[10px] font-medium text-slate-400">{detail}</p>}
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
          <Icon size={19} strokeWidth={2} />
        </span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3 border-t border-slate-100 pt-2.5">
        <span className="min-w-0 truncate text-[10px] font-medium text-slate-400">{chartLabel}</span>
        <div className="w-[46%] min-w-[72px]">
          {loading
            ? <div className="h-8 animate-pulse rounded bg-slate-50" aria-label="Loading chart" />
            : chartError
              ? <span className="block text-right text-[10px] text-red-500">Unavailable</span>
              : <ActivitySparkline data={chartData} color={chartColors[tone]} label={chartLabel} />}
        </div>
      </div>
    </article>
  )
}

const OutstandingSummary = ({ receivablePaise, payablePaise, loading }) => {
  const total = receivablePaise + payablePaise
  const receivableShare = total > 0 ? (receivablePaise / total) * 100 : 0
  return (
    <article className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_5px_18px_rgba(27,45,73,0.04)]">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-[#172B4D]">Outstanding dues</h2>
          <p className="mt-1 text-xs text-slate-500">Current customer and supplier balances</p>
        </div>
        <WalletCards size={18} className="text-[#536FC2]" />
      </div>
      <div className="mt-5 flex items-center gap-5">
        <div
          className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full"
          style={{
            background: total > 0
              ? `conic-gradient(#F59E0B ${receivableShare}%, #EF4444 ${receivableShare}% 100%)`
              : '#E2E8F0',
          }}
          role="img"
          aria-label={`Receivables ${receivableShare.toFixed(0)} percent of total outstanding`}
        >
          <div className="flex h-[4.25rem] w-[4.25rem] flex-col items-center justify-center rounded-full bg-white">
            <span className="text-[10px] font-medium text-slate-400">Total</span>
            <span className="max-w-[3.75rem] truncate text-xs font-extrabold text-[#172B4D]">
              {loading ? '…' : compactMoney(total)}
            </span>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex items-start gap-2">
            <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Receivable</p>
              <p className="truncate text-sm font-bold text-[#172B4D]">{loading ? '…' : money(receivablePaise)}</p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Payable</p>
              <p className="truncate text-sm font-bold text-[#172B4D]">{loading ? '…' : money(payablePaise)}</p>
            </div>
          </div>
        </div>
      </div>
    </article>
  )
}

const SalesTrendChart = ({ rows, loading, error, period }) => {
  const orderedRows = [...rows].sort((left, right) => left.date.localeCompare(right.date))
  const width = 760
  const height = 270
  const padding = { top: 16, right: 16, bottom: 38, left: 66 }
  const plotWidth = width - padding.left - padding.right
  const plotHeight = height - padding.top - padding.bottom
  const values = orderedRows.flatMap((row) => [row.salesPaise || 0, row.paymentsReceivedPaise || 0])
  const minValue = Math.min(0, ...values)
  const maxValue = Math.max(0, ...values)
  const valueSpan = Math.max(maxValue - minValue, 1)
  const zeroY = padding.top + (maxValue / valueSpan) * plotHeight
  const groupWidth = orderedRows.length ? plotWidth / orderedRows.length : 0
  const barWidth = Math.min(15, Math.max(4, groupWidth * 0.28))
  const labelStep = Math.max(1, Math.ceil(orderedRows.length / 6))
  const valueY = (value) => padding.top + ((maxValue - value) / valueSpan) * plotHeight
  const barGeometry = (value, x) => {
    const y = valueY(value)
    return { x, y: Math.min(y, zeroY), height: Math.max(Math.abs(zeroY - y), value ? 1 : 0) }
  }
  const dateLabel = (value) => new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_8px_24px_rgba(27,45,73,0.04)]">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-start sm:px-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F7F4] text-[#118878]"><TrendingUp size={18} /></span>
            <div>
              <h2 className="font-bold text-[#172B4D]">Sales &amp; collections</h2>
              <p className="mt-0.5 text-xs text-slate-500">Daily performance · {period}</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-500">
          <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-[#159A8A]" />Sales</span>
          <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-[#233F67]" />Money received</span>
        </div>
      </div>
      <div className="px-3 py-4 sm:px-5">
        {error ? (
          <p role="alert" className="px-3 py-10 text-center text-sm text-red-600">Chart data unavailable: {error}</p>
        ) : loading ? (
          <div className="h-[270px] animate-pulse rounded-xl bg-slate-50" aria-label="Loading sales chart" />
        ) : !orderedRows.length ? (
          <div className="flex h-[270px] flex-col items-center justify-center text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 text-slate-400"><TrendingUp size={20} /></span>
            <p className="mt-3 text-sm font-semibold text-slate-600">No sales activity for this period</p>
            <p className="mt-1 text-xs text-slate-400">Recorded sales and collections will appear here.</p>
          </div>
        ) : (
          <svg viewBox={`0 0 ${width} ${height}`} className="h-[270px] w-full overflow-visible" role="img" aria-label={`Daily sales and money received chart for ${period}`}>
            {[0, 1, 2, 3, 4].map((line) => {
              const y = padding.top + (plotHeight / 4) * line
              const value = maxValue - (valueSpan / 4) * line
              return (
                <g key={line}>
                  <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#E8EDF3" strokeDasharray={line === 4 ? undefined : '3 6'} />
                  <text x={padding.left - 10} y={y + 3} textAnchor="end" fill="#94A3B8" fontSize="10">{compactMoney(value)}</text>
                </g>
              )
            })}
            <line x1={padding.left} y1={zeroY} x2={width - padding.right} y2={zeroY} stroke="#CBD5E1" />
            {orderedRows.map((row, index) => {
              const center = padding.left + groupWidth * index + groupWidth / 2
              const salesBar = barGeometry(row.salesPaise || 0, center - barWidth - 2)
              const receivedBar = barGeometry(row.paymentsReceivedPaise || 0, center + 2)
              const showLabel = index % labelStep === 0 || index === orderedRows.length - 1
              return (
                <g key={row.date}>
                  <title>{`${dateLabel(row.date)} · Sales ${money(row.salesPaise || 0)} · Received ${money(row.paymentsReceivedPaise || 0)}`}</title>
                  <rect {...salesBar} width={barWidth} rx="4" fill="#159A8A" />
                  <rect {...receivedBar} width={barWidth} rx="4" fill="#233F67" />
                  {showLabel && <text x={center} y={height - 10} textAnchor="middle" fill="#94A3B8" fontSize="10">{dateLabel(row.date)}</text>}
                </g>
              )
            })}
          </svg>
        )}
      </div>
    </article>
  )
}

export const Dashboard = () => {
  const navigate = useNavigate()
  const { session } = useAuth()
  const businessType = session?.shop?.businessType || session?.user?.role || 'retailer'
  const businessFeature = getBusinessFeatures(businessType)
  const permissions = session?.shop?.permissions || {}
  const canReports = permissions.reports === true
  const canTransactions = permissions.transactions === true
  const canCustomers = permissions.customers === true
  const canInventory = permissions.inventory === true
  const [period, setPeriod] = useState('Today')
  const [summary, setSummary] = useState(null)
  const [activity, setActivity] = useState([])
  const [allTransactions, setAllTransactions] = useState([])
  const [dailySales, setDailySales] = useState([])
  const [dailySummaries, setDailySummaries] = useState([])
  const [financialPosition, setFinancialPosition] = useState(null)
  const [topProducts, setTopProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [sparklineLoading, setSparklineLoading] = useState(true)
  const [error, setError] = useState('')
  const [trendError, setTrendError] = useState('')
  const [sparklineError, setSparklineError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  // FIX: Outstanding from same source as Reports (details API) so Dashboard == Reports
  const [outstandingTotals, setOutstandingTotals] = useState({ receivable: null, payable: null })
  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  useEffect(() => {
    let active = true
    const now = new Date()
    const from = period === 'Month'
      ? dateKey(new Date(now.getFullYear(), now.getMonth(), 1))
      : period === 'Week'
        ? dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6))
        : dateKey(now)
    const to = dateKey(now)
    Promise.resolve()
      .then(() => {
        if (!active) return null
        setLoading(true)
        setError('')
        setTrendError('')
        const trendRequest = canReports
          ? apiGet(`/api/reports/sales-by-day?page=1&limit=100&from=${from}&to=${to}`)
            .then((result) => ({ data: result.data || [], error: '' }))
            .catch((trendRequestError) => ({ data: [], error: trendRequestError.message }))
          : Promise.resolve({ data: [], error: '' })
        const productRequest = canReports
          ? apiGet(`/api/reports/details?type=product-performance&page=1&limit=5&from=${from}&to=${to}`)
          : Promise.resolve(null)
        const positionRequest = canReports
          ? apiGet('/api/reports/balance-sheet')
          : Promise.resolve(null)
        return Promise.all([
          canReports ? apiGet(`/api/reports/summary?from=${from}&to=${to}`) : Promise.resolve(null),
          canTransactions ? apiGet('/api/transactions?limit=5') : Promise.resolve(null),
          canTransactions ? apiGet('/api/transactions?limit=100') : Promise.resolve(null),
          trendRequest,
          productRequest,
          positionRequest,
        ])
      })
      .then((results) => {
        if (!active || !results) return
        const [report, transactions, all, trend, products, position] = results
        setSummary(report?.data || null)
        setActivity(transactions?.data || [])
        setAllTransactions(all?.data || [])
        setDailySales(trend.data)
        setTrendError(trend.error)
        setTopProducts(products?.data || [])
        setFinancialPosition(position?.data || null)
      })
      .catch((requestError) => { if (active) setError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canReports, canTransactions, period, refreshKey])

  // FIX: Fetch outstanding totals from Reports details API (same as Reports page)
  // This is pre-calculated, no click needed. Matches Balance Sheet.
  useEffect(() => {
    if (!canReports) return undefined
    let active = true
    const loadOne = async (type) => {
      let total = 0
      let currentPage = 1
      let totalPages = 1
      do {
        const result = await apiGet(`/api/reports/details?type=${type}&page=${currentPage}`)
        const rows = result?.data || []
        total += rows.reduce((sum, row) => sum + (row.outstandingPaise || 0), 0)
        totalPages = result?.pagination?.pages || 1
        currentPage += 1
      } while (currentPage <= totalPages)
      return total
    }
    Promise.all([loadOne('customer-outstanding'), loadOne('supplier-outstanding')])
      .then(([receivable, payable]) => {
        if (active) setOutstandingTotals({ receivable, payable })
      })
      .catch(() => {})
    return () => { active = false }
  }, [canReports, refreshKey])

  useEffect(() => {
    if (!canReports) return undefined
    let active = true
    const todayDate = new Date()
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() - 6 + index)
      return dateKey(date)
    })
    Promise.resolve()
      .then(() => {
        if (!active) return null
        setSparklineLoading(true)
        setSparklineError('')
        return Promise.all(days.map((day) => apiGet(`/api/reports/summary?from=${day}&to=${day}`)))
      })
      .then((results) => {
        if (active && results) setDailySummaries(results.map((result, index) => ({ date: days[index], ...result.data })))
      })
      .catch((requestError) => {
        if (active) setSparklineError(requestError.message)
      })
      .finally(() => {
        if (active) setSparklineLoading(false)
      })
    return () => { active = false }
  }, [canReports, refreshKey])

  // FIX: Priority 1 = Reports details total (same as Reports page)
  // Priority 2 = Balance Sheet (Customer receivables / Supplier payables)
  // Priority 3 = Live Transactions (Cash Sale + Credit Given - Payments)
  const liveReceivablePaise = useMemo(
    () => allTransactions
      .filter((row) => row.type === 'Cash Sale' || row.type === 'Credit Given')
      .reduce((sum, row) => sum + getTransactionBalance(row), 0),
    [allTransactions]
  )
  const livePayableGross = useMemo(
    () => allTransactions
      .filter((row) => row.type === 'Purchase')
      .reduce((sum, row) => sum + getTransactionBalance(row), 0),
    [allTransactions]
  )
  const supplierPaymentsPaise = useMemo(
    () => allTransactions
      .filter((row) => row.type === 'Supplier Payment')
      .reduce((sum, row) => sum + (row.amountPaise || 0), 0),
    [allTransactions]
  )
  const livePayablePaise = Math.max(livePayableGross - supplierPaymentsPaise, 0)

  const balanceReceivable = financialPosition?.assets?.find((item) => /customer|receiv/i.test(item.label || ''))?.amountPaise
  const balancePayable = financialPosition?.liabilities?.find((item) => /supplier|payab/i.test(item.label || ''))?.amountPaise

  const receivablePaise = outstandingTotals.receivable ?? balanceReceivable ?? (allTransactions.length ? liveReceivablePaise : (summary?.customerOutstandingPaise || 0))
  const payablePaise = outstandingTotals.payable ?? balancePayable ?? (allTransactions.length ? livePayablePaise : (summary?.supplierOutstandingPaise || 0))

  const quickActions = [
    { label: 'Create bill', icon: ReceiptText, path: '/transactions?view=billing' },
    { label: 'Add customer', icon: Plus, path: '/parties?type=debtor' },
    { label: 'Receive payment', icon: ArrowDownLeft, path: '/cashbook?action=receive' },
    { label: 'Pay supplier', icon: ArrowUpRight, path: '/cashbook?action=supplier-payment' },
  ].filter(({ label }) => (
    label === 'Add customer' ? canCustomers && canInventory :
      canTransactions && canCustomers && canInventory
  ))
  const overviewLinks = [
    ...(businessFeature.showInventory && canInventory
      ? [{ title: 'Low-stock products', description: 'Review inventory levels', icon: Package, path: '/inventory' }]
      : []),
    ...(businessFeature.operationType && canTransactions
      ? [{ title: businessFeature.operationLabel, description: businessFeature.mainFeature, icon: Package, path: '/business-operations' }]
      : []),
    ...(canCustomers && canInventory
      ? [{ title: 'Outstanding payments', description: 'Review customer balances', icon: CircleAlert, path: '/customers', alert: true }]
      : []),
  ]
  const sparklineFor = (key) => dailySummaries.map((day) => ({ date: day.date, value: day[key] || 0 }))
  const cashMovementFor = (day) => (day.receivedPaise || 0) - (day.paidToSuppliersPaise || 0) - (day.expensesPaise || 0)
  const cashMovementTotal = dailySummaries.reduce((total, day) => total + cashMovementFor(day), 0)
  const cashBalanceTrend = dailySummaries.reduce((trend, day) => {
    const previousBalance = trend.length
      ? trend[trend.length - 1].value
      : (financialPosition?.cashbookBalancePaise || 0) - cashMovementTotal
    return [...trend, { date: day.date, value: previousBalance + cashMovementFor(day) }]
  }, [])
  const metricLoading = loading || sparklineLoading

  return (
    <AppLayout title="Business Overview" subtitle="Your business performance at a glance">
      <div className="space-y-5 pb-8">
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <CalendarDays size={14} className="text-[#0B2447]" /> {today}
            </div>
            <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-[#172B4D] sm:text-[1.75rem]">Business Overview</h1>
            <span className="mt-2 block h-1 w-14 rounded-full bg-[#FF6B00]" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex w-fit rounded-lg border border-slate-200 bg-white p-1 shadow-sm" aria-label="Summary date range">
              {['Today', 'Week', 'Month'].map((item) => (
                <button key={item} type="button" aria-pressed={period === item} onClick={() => setPeriod(item)} className={`rounded-md px-3 py-2 text-xs font-bold transition ${period === item ? 'bg-[#0B2447] text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-700'}`}>{item}</button>
              ))}
            </div>
            <button type="button" onClick={() => setRefreshKey((key) => key + 1)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 shadow-sm transition hover:bg-slate-50">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
            {canTransactions && <button type="button" onClick={() => navigate('/transactions?view=billing')} className="inline-flex items-center gap-2 rounded-lg bg-[#FF6B00] px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#F25F00] focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30"><Plus size={15} /> Create sale</button>}
          </div>
        </section>

        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        {canReports && <section aria-label="Financial overview">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#172B4D]">Key business figures</h2>
              <p className="mt-0.5 text-xs text-slate-500">Recorded activity for {period.toLowerCase()}</p>
            </div>
            <Sparkles size={16} className="text-[#FF6B00]" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <DashboardMetric label="Total Sales" value={loading ? '…' : summary ? money(summary.salesPaise) : '—'} icon={ShoppingCart} tone="blue" chartData={sparklineFor('salesPaise')} chartLabel="Daily sales · 7 days" loading={metricLoading} chartError={sparklineError} />
            <DashboardMetric label="Total Purchases" value={loading ? '…' : summary ? money(summary.purchasesPaise) : '—'} icon={Truck} tone="amber" chartData={sparklineFor('purchasesPaise')} chartLabel="Daily purchases · 7 days" loading={metricLoading} chartError={sparklineError} />
            <DashboardMetric label="Gross Profit" value={loading ? '…' : summary ? money(summary.grossProfitPaise) : '—'} icon={TrendingUp} tone="teal" chartData={sparklineFor('grossProfitPaise')} chartLabel="Daily gross profit · 7 days" loading={metricLoading} chartError={sparklineError} />
            <DashboardMetric label="Total Receivable" value={loading ? '…' : money(receivablePaise)} icon={WalletCards} tone="violet" chartData={sparklineFor('customerOutstandingPaise')} chartLabel="Outstanding receivable · 7 days" loading={metricLoading} chartError={sparklineError} />
            <DashboardMetric label="Total Payable" value={loading ? '…' : money(payablePaise)} icon={CircleAlert} tone="rose" chartData={sparklineFor('supplierOutstandingPaise')} chartLabel="Outstanding payable · 7 days" loading={metricLoading} chartError={sparklineError} />
            <DashboardMetric label="Cash Balance" value={loading ? '…' : financialPosition ? money(financialPosition.cashbookBalancePaise) : '—'} icon={Landmark} tone="cyan" chartData={cashBalanceTrend} chartLabel="Cash balance · 7 days" loading={metricLoading} chartError={sparklineError || (!financialPosition ? 'Balance unavailable' : '')} detail={financialPosition ? `Total opening investment: ${money(financialPosition.openingInvestmentPaise || 0)}` : ''} />
            <DashboardMetric label="Total Expenses" value={loading ? '…' : summary ? money(summary.expensesPaise) : '—'} icon={ArrowUpRight} tone="amber" chartData={sparklineFor('expensesPaise')} chartLabel="Daily expenses · 7 days" loading={metricLoading} chartError={sparklineError} />
            <DashboardMetric label="Net Profit" value={loading ? '…' : summary ? money(summary.netProfitPaise) : '—'} icon={ReceiptText} tone="navy" chartData={sparklineFor('netProfitPaise')} chartLabel="Daily net profit · 7 days" loading={metricLoading} chartError={sparklineError} />
          </div>
        </section>}

        {(canReports || quickActions.length > 0 || canTransactions) && <section className="grid gap-4 xl:grid-cols-3">
          {canReports && <div className="xl:col-span-2"><SalesTrendChart rows={dailySales} loading={loading} error={trendError} period={period} /></div>}
          {quickActions.length > 0 && <article className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_5px_18px_rgba(27,45,73,0.04)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#FF6B00]">Shortcuts</p>
                <h2 className="mt-1 font-bold text-[#172B4D]">Quick actions</h2>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {quickActions.map(({ label, icon: Icon, path }) => (
                <button key={label} type="button" onClick={() => navigate(path)} className="group flex min-h-24 flex-col items-start justify-between rounded-lg border border-slate-200/80 bg-white p-3 text-left transition hover:border-[#FF6B00]/50 hover:bg-orange-50/40 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF1E7] text-[#FF6B00] transition group-hover:scale-105"><Icon size={16} /></span>
                  <span className="mt-2 flex w-full items-center justify-between gap-1 text-xs font-bold text-[#172B4D]">{label}<ArrowRight size={14} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#159A8A]" /></span>
                </button>
              ))}
            </div>
          </article>}
        </section>}

        {canReports && <section className="grid gap-4 lg:grid-cols-3">
          <OutstandingSummary receivablePaise={receivablePaise} payablePaise={payablePaise} loading={loading} />
          <article className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_5px_18px_rgba(27,45,73,0.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-4">
              <div>
                <h2 className="font-bold text-[#172B4D]">Top products</h2>
                <p className="mt-0.5 text-xs text-slate-500">By quantity sold · {period}</p>
              </div>
              <Boxes size={18} className="text-[#536FC2]" />
            </div>
            <div className="divide-y divide-slate-100">
              {topProducts.map((product, index) => (
                <div key={product.productId || product.name} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#EDF2F8] text-[10px] font-bold text-[#203A5F]">{index + 1}</span>
                  <p className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700">{product.name}</p>
                  <span className="shrink-0 text-xs font-bold text-[#172B4D]">{product.quantitySold}</span>
                </div>
              ))}
              {loading && !topProducts.length && <p className="px-4 py-8 text-center text-xs text-slate-400">Loading products…</p>}
              {!loading && !topProducts.length && <p className="px-4 py-8 text-center text-xs text-slate-500">No product sales for this period.</p>}
            </div>
          </article>
          <article className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_5px_18px_rgba(27,45,73,0.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-4">
              <div>
                <h2 className="font-bold text-[#172B4D]">Stock alerts</h2>
                <p className="mt-0.5 text-xs text-slate-500">{loading ? 'Checking stock levels…' : `${summary?.lowStockProducts?.length || 0} items at or below minimum`}</p>
              </div>
              <Package size={18} className="text-[#FF6B00]" />
            </div>
            <div className="divide-y divide-slate-100">
              {(summary?.lowStockProducts || []).slice(0, 5).map((product) => (
                <div key={product.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <p className="min-w-0 truncate text-xs font-semibold text-slate-700">{product.name}</p>
                  <span className="shrink-0 rounded-full bg-red-50 px-2 py-1 text-[10px] font-bold text-red-600">{product.stock} {product.unit}</span>
                </div>
              ))}
              {loading && !summary?.lowStockProducts?.length && <p className="px-4 py-8 text-center text-xs text-slate-400">Loading stock levels…</p>}
              {!loading && !summary?.lowStockProducts?.length && <p className="px-4 py-8 text-center text-xs text-slate-500">No stock alerts.</p>}
            </div>
          </article>
        </section>}

        {canTransactions && <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_5px_18px_rgba(27,45,73,0.04)]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="font-bold text-[#172B4D]">Recent transactions</h2>
              <p className="mt-0.5 text-xs text-slate-500">Latest recorded activity</p>
            </div>
            <button type="button" onClick={() => navigate('/transactions')} className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-[#0B2447] transition hover:bg-slate-50">View all <ArrowRight size={14} /></button>
          </div>
          <div className="divide-y divide-slate-100">
            {activity.map((item) => {
              const isPayment = ['Payment Received', 'Business Receipt'].includes(item.type)
              const party = item.customer?.name || item.supplier?.name || 'Shop'
              const initials = party.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
              const transactionDate = item.transactionDate ? new Date(item.transactionDate) : null
              const time = transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
              return <div key={item._id} className="flex items-center gap-3 px-5 py-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${isPayment ? 'bg-[#E8F7F4] text-[#118878]' : 'bg-[#EDF2F8] text-[#203A5F]'}`}>{initials}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-800">{party}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{item.type} · {item.paymentMethod}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`text-sm font-bold ${isPayment ? 'text-green-700' : 'text-slate-800'}`}>{isPayment ? '+' : ''}{money(item.amountPaise)}</p>
                  <p className="mt-0.5 text-[10px] text-slate-400">{time}</p>
                </div>
              </div>
            })}
            {loading && !activity.length && <p className="px-5 py-8 text-center text-sm text-slate-400">Loading transactions…</p>}
            {!activity.length && !loading && <p className="px-5 py-8 text-center text-sm text-slate-500">No recent transactions.</p>}
          </div>
        </section>}

        {overviewLinks.length > 0 && <section>
          <div className="mb-3">
            <h2 className="font-bold text-[#172B4D]">Business tools</h2>
            <p className="mt-1 text-xs text-slate-500">Go directly to areas that may need a review</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {overviewLinks.map(({ title, description, icon: Icon, path, alert }) => (
              <button key={title} type="button" onClick={() => navigate(path)} className={`group flex items-center gap-3 rounded-2xl border bg-white p-4 text-left shadow-[0_6px_18px_rgba(27,45,73,0.035)] transition hover:-translate-y-0.5 ${alert ? 'border-red-100 hover:border-red-300 hover:shadow-red-100/60' : 'border-slate-200/80 hover:border-[#159A8A]/50 hover:shadow-[#159A8A]/5'}`}>
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${alert ? 'bg-red-50 text-red-600' : 'bg-[#EDF2F8] text-[#203A5F]'}`}><Icon size={18} /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-[#172B4D]">{title}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></span>
                <ArrowRight size={15} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#159A8A]" />
              </button>
            ))}
          </div>
        </section>}
        {!canReports && !canTransactions && !canCustomers && !canInventory && <section role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">No business modules are enabled for this membership. Ask the company Owner to grant access.</section>}
      </div>
    </AppLayout>
  )
}