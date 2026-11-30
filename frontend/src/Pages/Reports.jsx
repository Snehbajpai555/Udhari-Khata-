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
  const [details, setDetails] = useState([])
  const [pagination, setPagination] = useState(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const hasDateRange = Boolean(detailTypes[report] !== 'customer-outstanding' && detailTypes[report] !== 'supplier-outstanding' && detailTypes[report] !== 'inventory-valuation')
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
    const detailRequest = detailType
      ? apiGet(`/api/reports/details?${detailParams}`)
      : Promise.resolve(null)

    Promise.all([apiGet(summaryUrl), detailRequest])
      .then(([summaryResult, detailResult]) => {
        if (!active) return
        setSummary(summaryResult.data)
        setDetails(detailResult?.data || [])
        setPagination(detailResult?.pagination || null)
      })
      .catch((requestError) => { if (active) setError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [from, hasDateRange, invalidDateRange, page, report, to])

  const selectReport = (nextReport) => {
    setLoading(true)
    setError('')
    setPage(1)
    setReport(nextReport)
    const [nextFrom, nextTo] = rangeFor(nextReport)
    setFrom(nextFrom)
    setTo(nextTo)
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
              <label className="text-xs font-bold text-slate-500">From date<input type="date" value={from} onChange={(event) => { setLoading(true); setError(''); setPage(1); setFrom(event.target.value) }} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700" /></label>
              <label className="text-xs font-bold text-slate-500">To date<input type="date" value={to} onChange={(event) => { setLoading(true); setError(''); setPage(1); setTo(event.target.value) }} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700" /></label>
              <button type="button" onClick={() => { setLoading(true); setError(''); setPage(1); setFrom(''); setTo('') }} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600">All dates</button>
            </div> : <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">Showing current balances and stock levels.</p>}
            {invalidDateRange ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-8 text-center"><p className="font-semibold text-red-600">The start date must be on or before the end date.</p></div> : loading ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">Loading report…</div> : error ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-8 text-center"><p className="font-semibold text-red-600">{error}</p></div> : summary && <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {cards.map(([label, value, caption]) => <MetricCard key={label} label={label} value={value} caption={caption} />)}
              </div>
              {config && <Table title={config.title} columns={config.columns} rows={details} emptyMessage={config.emptyMessage} pagination={pagination} onPageChange={(nextPage) => { setLoading(true); setPage(nextPage) }} />}
            </>}
          </div>
        </section>
      </div>
    </AppLayout>
  )
}
