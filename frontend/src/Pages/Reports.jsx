import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import { apiGet } from '../api/client'

const reportTypes = ['Daily sales', 'Monthly sales', 'Income and expenses', 'Customer outstanding', 'Supplier outstanding', 'Product performance', 'Inventory valuation']
const detailTypes = {
  'Customer outstanding': 'customer-outstanding',
  'Supplier outstanding': 'supplier-outstanding',
  'Product performance': 'product-performance',
  'Inventory valuation': 'inventory-valuation',
}
const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

function activityTypesFor(report, metric) {
  if (['Daily sales', 'Monthly sales', 'Product performance'].includes(report)) {
    if (metric === 'Sales' || metric === 'GST collected') return ['Cash Sale', 'Sales Return']
    if (metric === 'Payments received') return ['Cash Sale', 'Sales Return', 'Payment Received', 'Reversal']
  }
  if (report === 'Income and expenses') {
    if (metric === 'Sales' || metric === 'Gross profit') return ['Cash Sale', 'Sales Return']
    if (metric === 'Expenses') return ['Expense']
    if (metric === 'Purchases') return ['Purchase', 'Purchase Return']
    if (metric === 'Paid to suppliers') return ['Purchase', 'Purchase Return', 'Supplier Payment']
    if (metric === 'Cost of goods sold') return ['Cash Sale', 'Sales Return']
  }
  return []
}

const activityColumns = [
  { label: 'Reference', render: (row) => row.reference },
  { label: 'Date', render: (row) => row.transactionDate?.slice(0, 10) || '—' },
  { label: 'Type', render: (row) => row.type },
  { label: 'Party', render: (row) => row.customer?.name || row.supplierName || row.supplier?.name || '—' },
  {
    label: 'Items / details',
    render: (row) => row.items?.length
      ? row.items.map((item) => `${item.name || 'Item'} × ${item.quantity} @ ${money(item.unitPricePaise || 0)} · GST ${item.gstPercent || 0}% (${money(item.gstPaise || 0)})`).join('; ')
      : [row.expenseCategory, row.description].filter(Boolean).join(' · ') || '—',
  },
  {
    label: 'Taxable',
    render: (row) => ['Cash Sale', 'Purchase', 'Sales Return', 'Purchase Return'].includes(row.type)
      ? money(row.invoiceSummary?.subtotalPaise ?? Math.max(row.amountPaise - (row.gstPaise || 0), 0))
      : '—',
  },
  {
    label: 'GST',
    render: (row) => ['Cash Sale', 'Purchase', 'Sales Return', 'Purchase Return'].includes(row.type)
      ? money(row.invoiceSummary?.gstPaise ?? row.gstPaise ?? row.items?.reduce((sum, item) => sum + (item.gstPaise || 0), 0))
      : '—',
  },
  { label: 'Cost of goods sold', render: (row) => row.cogsPaise == null ? '—' : money(Math.abs(row.cogsPaise)) },
  { label: 'Gross profit impact', render: (row) => row.grossProfitPaise == null ? '—' : money(row.grossProfitPaise) },
  { label: 'Amount', render: (row) => money(row.amountPaise) },
  {
    label: 'Paid / received',
    render: (row) => money(row.type === 'Cash Sale'
      ? row.invoiceSummary?.amountPaidPaise || 0
      : ['Payment Received', 'Supplier Payment'].includes(row.type)
        ? row.amountPaise
        : row.amountPaidPaise || 0),
  },
  {
    label: 'Balance',
    render: (row) => row.type === 'Cash Sale'
      ? money(row.invoiceSummary?.balancePaise || 0)
      : row.type === 'Purchase'
        ? money(Math.max(row.amountPaise - (row.amountPaidPaise || 0) - (row.returnedPaise || 0), 0))
        : '—',
  },
  { label: 'Method', render: (row) => row.paymentMethod || '—' },
]
const activityColumnsByMetric = {
  Sales: [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[9]],
  'GST collected': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[5], activityColumns[6]],
  'Payments received': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[10], activityColumns[12]],
  Expenses: [activityColumns[0], activityColumns[1], activityColumns[4], activityColumns[9], activityColumns[12]],
  Purchases: [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[5], activityColumns[6], activityColumns[9], activityColumns[10], activityColumns[11]],
  'Paid to suppliers': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[9], activityColumns[10], activityColumns[12]],
  'Cost of goods sold': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[7]],
  'Gross profit': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[5], activityColumns[7], activityColumns[8]],
}
const dailySalesColumns = [
  { label: 'Date', render: (row) => row.date },
  { label: 'Completed invoices', render: (row) => row.invoiceCount.toLocaleString('en-IN') },
  { label: 'Sales incl. GST', render: (row) => money(row.salesPaise) },
  { label: 'GST collected', render: (row) => money(row.gstCollectedPaise) },
  { label: 'Payments received', render: (row) => money(row.paymentsReceivedPaise) },
]
const dailySalesColumnsByMetric = {
  Sales: [dailySalesColumns[0], dailySalesColumns[1], dailySalesColumns[2]],
  'GST collected': [dailySalesColumns[0], dailySalesColumns[3]],
  'Payments received': [dailySalesColumns[0], dailySalesColumns[4]],
}

function rangeFor(report) {
  const today = new Date()
  const todayKey = dateKey(today)
  if (report === 'Daily sales') return [todayKey, todayKey]
  if (['Monthly sales', 'Income and expenses', 'Product performance'].includes(report)) {
    return [dateKey(new Date(today.getFullYear(), today.getMonth(), 1)), todayKey]
  }
  return ['', '']
}

function Table({ title, columns, rows, emptyMessage, pagination, onPageChange }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-5 py-4"><h2 className="font-bold text-[#172B4D]">{title}</h2></div>
      {rows.length ? <>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{columns.map((column) => <th key={column.label} className="px-5 py-3 font-bold">{column.label}</th>)}</tr></thead>
          <tbody>{rows.map((row, index) => <tr key={row._id || row.productId || `${row.name}-${index}`} className="border-t border-slate-100 text-slate-700">
            {columns.map((column) => <td key={column.label} className="px-5 py-3">{column.render(row)}</td>)}
          </tr>)}</tbody>
        </table></div>
        {pagination?.pages > 1 && <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm text-slate-500">
          <span>Page {pagination.page} of {pagination.pages} · {pagination.total} records</span>
          <div className="flex gap-2">
            <button type="button" disabled={pagination.page <= 1} onClick={() => onPageChange(pagination.page - 1)} className="rounded-md border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
            <button type="button" disabled={pagination.page >= pagination.pages} onClick={() => onPageChange(pagination.page + 1)} className="rounded-md border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
          </div>
        </div>}
      </> : <p className="p-5 text-sm text-slate-500">{emptyMessage}</p>}
    </section>
  )
}

export default function Reports() {
  const [report, setReport] = useState(reportTypes[0])
  const [from, setFrom] = useState(() => rangeFor(reportTypes[0])[0])
  const [to, setTo] = useState(() => rangeFor(reportTypes[0])[1])
  const [summary, setSummary] = useState(null)
  const [selectedMetric, setSelectedMetric] = useState('')
  const [details, setDetails] = useState([])
  const [pagination, setPagination] = useState(null)
  const [page, setPage] = useState(1)
  const [activityRows, setActivityRows] = useState([])
  const [activityPagination, setActivityPagination] = useState(null)
  const [activityPage, setActivityPage] = useState(1)
  const [dailySales, setDailySales] = useState([])
  const [dailySalesPagination, setDailySalesPagination] = useState(null)
  const [dailySalesPage, setDailySalesPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const hasDateRange = Boolean(detailTypes[report] !== 'customer-outstanding' && detailTypes[report] !== 'supplier-outstanding' && detailTypes[report] !== 'inventory-valuation')
  const activityTypes = activityTypesFor(report, selectedMetric)
  const activityTypesKey = activityTypes.join(',')
  const hasDailyBreakdown = ['Daily sales', 'Monthly sales'].includes(report) &&
    ['Sales', 'GST collected', 'Payments received'].includes(selectedMetric)
  const shouldLoadReportDetails = Boolean(detailTypes[report]) && (
    (report === 'Product performance' && selectedMetric === 'Sales') ||
    selectedMetric === report
  )
  const invalidDateRange = Boolean(from && to && from > to)

  useEffect(() => {
    let active = true
    if (invalidDateRange) return () => { active = false }
    const summaryParams = new URLSearchParams()
    if (hasDateRange && from) summaryParams.set('from', from)
    if (hasDateRange && to) summaryParams.set('to', to)
    const summaryUrl = `/api/reports/summary${summaryParams.size ? `?${summaryParams}` : ''}`
    const detailType = detailTypes[report]
    const detailParams = new URLSearchParams({ type: detailType || '' })
    detailParams.set('page', String(page))
    if (detailType === 'product-performance' && from) detailParams.set('from', from)
    if (detailType === 'product-performance' && to) detailParams.set('to', to)
    const detailRequest = detailType && shouldLoadReportDetails
      ? apiGet(`/api/reports/details?${detailParams}`)
      : Promise.resolve(null)
    const activityParams = new URLSearchParams({
      page: String(activityPage),
      limit: '20',
      types: activityTypesKey,
    })
    if (from) activityParams.set('from', from)
    if (to) activityParams.set('to', to)
    const activityRequest = activityTypesKey
      ? apiGet(`/api/reports/activity?${activityParams}`)
      : Promise.resolve(null)
    const dailyParams = new URLSearchParams({ page: String(dailySalesPage), limit: '100' })
    if (from) dailyParams.set('from', from)
    if (to) dailyParams.set('to', to)
    const dailyRequest = hasDailyBreakdown
      ? apiGet(`/api/reports/sales-by-day?${dailyParams}`)
      : Promise.resolve(null)

    Promise.all([apiGet(summaryUrl), detailRequest, activityRequest, dailyRequest])
      .then(([summaryResult, detailResult, activityResult, dailyResult]) => {
        if (!active) return
        setSummary(summaryResult.data)
        setDetails(detailResult?.data || [])
        setPagination(detailResult?.pagination || null)
        setActivityRows(activityResult?.data || [])
        setActivityPagination(activityResult?.pagination || null)
        setDailySales(dailyResult?.data || [])
        setDailySalesPagination(dailyResult?.pagination || null)
      })
      .catch((requestError) => { if (active) setError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [activityPage, activityTypesKey, dailySalesPage, from, hasDateRange, hasDailyBreakdown, invalidDateRange, page, report, selectedMetric, shouldLoadReportDetails, to])

  const selectReport = (nextReport) => {
    setLoading(true)
    setError('')
    setPage(1)
    setActivityPage(1)
    setDailySalesPage(1)
    setSelectedMetric('')
    setReport(nextReport)
    const [nextFrom, nextTo] = rangeFor(nextReport)
    setFrom(nextFrom)
    setTo(nextTo)
  }

  const selectMetric = (metric) => {
    setLoading(true)
    setError('')
    setSelectedMetric((current) => current === metric ? '' : metric)
    setPage(1)
    setActivityPage(1)
    setDailySalesPage(1)
  }

  const metricRows = () => {
    if (!summary) return []
    const metrics = {
      'Daily sales': [
        ['Sales including GST', summary.salesPaise],
        ['Invoices', summary.salesCount],
        ['GST collected', summary.gstCollectedPaise],
        ['Payments received', summary.receivedPaise],
      ],
      'Monthly sales': [
        ['Sales including GST', summary.salesPaise],
        ['Invoices', summary.salesCount],
        ['GST collected', summary.gstCollectedPaise],
        ['Payments received', summary.receivedPaise],
      ],
      'Income and expenses': [
        ['Sales including GST', summary.salesPaise],
        ['Payments received', summary.receivedPaise],
        ['Expenses', summary.expensesPaise],
        ['Purchases', summary.purchasesPaise],
        ['Payments to suppliers', summary.paidToSuppliersPaise],
        ['Cost of goods sold', summary.cogsPaise],
        ['Gross profit excluding GST', summary.grossProfitPaise],
      ],
      'Customer outstanding': [['Total customer outstanding', summary.customerOutstandingPaise]],
      'Supplier outstanding': [['Total supplier outstanding', summary.supplierOutstandingPaise]],
      'Product performance': [['Sales including GST', summary.salesPaise], ['GST collected', summary.gstCollectedPaise]],
      'Inventory valuation': [['Inventory valuation at purchase cost', summary.inventoryValuationPaise]],
    }
    return metrics[report] || []
  }

  const tableConfig = () => {
    if (report === 'Customer outstanding' || report === 'Supplier outstanding') {
      return {
        title: report,
        columns: [
          { label: 'Name', render: (row) => row.name },
          { label: 'Phone', render: (row) => row.phone || '—' },
          { label: 'Email', render: (row) => row.email || '—' },
          { label: 'Outstanding', render: (row) => money(row.outstandingPaise) },
        ],
        emptyMessage: 'No accounts currently have an outstanding balance.',
      }
    }
    if (report === 'Inventory valuation') {
      return {
        title: 'Inventory by product',
        columns: [
          { label: 'Product', render: (row) => row.name },
          { label: 'SKU', render: (row) => row.sku || '—' },
          { label: 'In stock', render: (row) => row.stock },
          { label: 'Unit cost', render: (row) => money(row.purchasePricePaise) },
          { label: 'Stock value', render: (row) => money(row.inventoryValuePaise) },
        ],
        emptyMessage: 'No active products found.',
      }
    }
    if (report === 'Product performance') {
      return {
        title: 'Products sold in the selected period',
        columns: [
          { label: 'Product', render: (row) => row.name },
          { label: 'Quantity sold', render: (row) => row.quantitySold },
          { label: 'Sales including GST', render: (row) => money(row.salesPaise) },
        ],
        emptyMessage: 'No completed sales with invoice items in this period.',
      }
    }
    return null
  }

  const exportReport = async () => {
    if (!summary) return
    const config = tableConfig()
    const metadata = [
      ['Report', report],
      ['From', hasDateRange ? from || 'All dates' : 'Current balances'],
      ['To', hasDateRange ? to || 'All dates' : 'Current balances'],
    ]
    let headings
    let csvRows
    if (config) {
      headings = config.columns.map((column) => column.label)
      let allDetails = details
      try {
        if (pagination?.pages > 1) {
          allDetails = [...details]
          for (let requestedPage = 2; requestedPage <= pagination.pages; requestedPage += 1) {
            const params = new URLSearchParams({ type: detailTypes[report], page: String(requestedPage) })
            if (detailTypes[report] === 'product-performance' && from) params.set('from', from)
            if (detailTypes[report] === 'product-performance' && to) params.set('to', to)
            const result = await apiGet(`/api/reports/details?${params}`)
            allDetails.push(...result.data)
          }
        }
      } catch (requestError) {
        setError(requestError.message)
        return
      }
      csvRows = [...metadata, [], headings, ...allDetails.map((item) => config.columns.map((column) => column.render(item)))]
    } else {
      headings = ['Metric', 'Value']
      csvRows = [headings, ...metadata, ...metricRows()]
    }
    const csv = csvRows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${report.toLowerCase().replaceAll(' ', '-')}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  let cards = []
  if (summary) {
    if (report === 'Daily sales' || report === 'Monthly sales') {
      cards = [
        ['Sales', money(summary.salesPaise), `${summary.salesCount} completed invoices`],
        ['GST collected', money(summary.gstCollectedPaise), 'Tax charged on completed sales'],
        ['Payments received', money(summary.receivedPaise), 'Recorded collections in this period'],
      ]
    } else if (report === 'Income and expenses') {
      cards = [
        ['Sales', money(summary.salesPaise), 'Including GST'],
        ['Expenses', money(summary.expensesPaise), 'Recorded expenses'],
        ['Purchases', money(summary.purchasesPaise), 'Supplier bills recorded'],
        ['Paid to suppliers', money(summary.paidToSuppliersPaise), 'Supplier settlements and bill payments'],
        ['Cost of goods sold', money(summary.cogsPaise), 'Based on completed sale stock movements'],
        ['Gross profit', money(summary.grossProfitPaise), 'Sales less GST and cost of goods sold'],
      ]
    } else if (report === 'Customer outstanding') {
      cards = [['Customer outstanding', money(summary.customerOutstandingPaise), `${summary.customerCount} customer accounts`]]
    } else if (report === 'Supplier outstanding') {
      cards = [['Supplier outstanding', money(summary.supplierOutstandingPaise), `${summary.supplierCount} supplier accounts`]]
    } else if (report === 'Product performance') {
      cards = [['Sales', money(summary.salesPaise), 'Completed sales in selected period'], ['GST collected', money(summary.gstCollectedPaise), 'Tax charged on completed sales']]
    } else {
      cards = [['Inventory valuation', money(summary.inventoryValuationPaise), 'Current stock at purchase cost'], ['Low-stock products', summary.lowStockProducts.length.toLocaleString('en-IN'), 'At or below minimum stock']]
    }
  }
  const config = tableConfig()
  const activityConfig = activityTypesKey
    ? {
      title: `Transactions related to ${selectedMetric}`,
      columns: activityColumnsByMetric[selectedMetric] || activityColumns,
      emptyMessage: `No ${selectedMetric.toLowerCase()} transactions in the selected period.`,
    }
    : null
  const dailySalesConfig = hasDailyBreakdown
    ? {
      title: report === 'Daily sales' ? `${selectedMetric} by day` : `${selectedMetric} by day this month`,
      columns: dailySalesColumnsByMetric[selectedMetric],
      emptyMessage: 'No completed sales or payments in the selected period.',
    }
    : null
  const showReportDetailTable = (
    (['Customer outstanding', 'Supplier outstanding', 'Inventory valuation'].includes(report) && selectedMetric === report) ||
    (report === 'Product performance' && selectedMetric === 'Sales')
  )
  const lowStockConfig = report === 'Inventory valuation' && selectedMetric === 'Low-stock products'
    ? {
      title: 'Low-stock products',
      columns: [
        { label: 'Product', render: (row) => row.name },
        { label: 'In stock', render: (row) => row.stock },
        { label: 'Minimum stock', render: (row) => row.minimumStock },
      ],
      rows: summary?.lowStockProducts || [],
      emptyMessage: 'No products are at or below their minimum stock.',
    }
    : null

  return (
    <AppLayout title="Reports" subtitle="Business reports and financial analysis">
      <div className="space-y-6">
        <PageHeader eyebrow="Analytics" title="Reports" description="Review sales, balances, product performance, and inventory from your shop records." actions={<button type="button" onClick={exportReport} disabled={!summary || loading || invalidDateRange} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-40"><Download size={16} /> Export CSV</button>} />
        <section className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <aside className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="px-2 py-2 text-xs font-bold uppercase tracking-wide text-slate-400">Report type</p>
            {reportTypes.map((item) => <button key={item} type="button" onClick={() => selectReport(item)} className={`mb-1 w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold ${report === item ? 'bg-[#E9F5F3] text-[#159A8A]' : 'text-slate-600 hover:bg-slate-50'}`}>{item}</button>)}
          </aside>
          <div className="space-y-4">
            {hasDateRange ? <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="text-xs font-bold text-slate-500">From date<input type="date" value={from} onChange={(event) => { setLoading(true); setError(''); setPage(1); setActivityPage(1); setDailySalesPage(1); setFrom(event.target.value) }} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700" /></label>
              <label className="text-xs font-bold text-slate-500">To date<input type="date" value={to} onChange={(event) => { setLoading(true); setError(''); setPage(1); setActivityPage(1); setDailySalesPage(1); setTo(event.target.value) }} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700" /></label>
              <button type="button" onClick={() => { setLoading(true); setError(''); setPage(1); setActivityPage(1); setDailySalesPage(1); setFrom(''); setTo('') }} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600">All dates</button>
            </div> : <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">Showing current balances and stock levels.</p>}
            {invalidDateRange ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-8 text-center"><p className="font-semibold text-red-600">The start date must be on or before the end date.</p></div> : loading ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">Loading report…</div> : error ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-8 text-center"><p className="font-semibold text-red-600">{error}</p></div> : summary && <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {cards.map(([label, value, caption]) => <MetricCard
                  key={label}
                  label={label}
                  value={value}
                  caption={caption}
                  onClick={() => selectMetric(label)}
                  selected={selectedMetric === label}
                />)}
              </div>
              {!selectedMetric && <p className="text-sm text-slate-500">Select a report metric to view its matching details.</p>}
              {dailySalesConfig && <Table title={dailySalesConfig.title} columns={dailySalesConfig.columns} rows={dailySales} emptyMessage={dailySalesConfig.emptyMessage} pagination={dailySalesPagination} onPageChange={(nextPage) => { setLoading(true); setDailySalesPage(nextPage) }} />}
              {activityConfig && <Table title={activityConfig.title} columns={activityConfig.columns} rows={activityRows} emptyMessage={activityConfig.emptyMessage} pagination={activityPagination} onPageChange={(nextPage) => { setLoading(true); setActivityPage(nextPage) }} />}
              {showReportDetailTable && config && <Table title={config.title} columns={config.columns} rows={details} emptyMessage={config.emptyMessage} pagination={pagination} onPageChange={(nextPage) => { setLoading(true); setPage(nextPage) }} />}
              {lowStockConfig && <Table title={lowStockConfig.title} columns={lowStockConfig.columns} rows={lowStockConfig.rows} emptyMessage={lowStockConfig.emptyMessage} />}
            </>}
          </div>
        </section>
      </div>
    </AppLayout>
  )
}
