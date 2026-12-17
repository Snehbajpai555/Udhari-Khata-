import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import { apiGet } from '../api/client'

const reportGroups = [
  { label: 'Sales', reports: ['Daily sales', 'Monthly sales', 'Product performance'] },
  { label: 'Profitability', reports: ['Profit & loss', 'Gross margin'] },
  { label: 'Financial position', reports: ['Balance sheet', 'Customer outstanding', 'Supplier outstanding'] },
  { label: 'Inventory', reports: ['Inventory valuation'] },
]
const reportTypes = reportGroups.flatMap((group) => group.reports)
const detailTypes = {
  'Customer outstanding': 'customer-outstanding',
  'Supplier outstanding': 'supplier-outstanding',
  'Product performance': 'product-performance',
  'Inventory valuation': 'inventory-valuation',
}
const balanceSheetDetailTypes = {
  'Customer receivables': 'customer-outstanding',
  'Supplier payables': 'supplier-outstanding',
  'Inventory at cost': 'inventory-valuation',
}
const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

function activityTypesFor(report, metric) {
  if (['Daily sales', 'Monthly sales', 'Product performance'].includes(report)) {
    if (metric === 'Sales returns') return ['Sales Return']
    if (['Sales', 'Net sales', 'Net sales (excl. GST)', 'GST collected', 'Gross profit', 'Gross margin'].includes(metric)) return ['Cash Sale', 'Sales Return']
    if (metric === 'Payments received') return ['Cash Sale', 'Sales Return', 'Payment Received', 'Business Receipt', 'Reversal']
  }
  if (report === 'Profit & loss') {
    if (['Net sales', 'Net sales (excl. GST)', 'Gross profit', 'Gross margin'].includes(metric)) return ['Cash Sale', 'Sales Return']
    if (metric === 'Other business income') return ['Business Receipt']
    if (['Expenses', 'Operating expenses'].includes(metric)) return ['Expense']
    if (metric === 'Purchases') return ['Purchase', 'Purchase Return']
    if (metric === 'Paid to suppliers') return ['Purchase', 'Purchase Return', 'Supplier Payment']
    if (metric === 'Cost of goods sold') return ['Cash Sale', 'Sales Return']
  }
  if (report === 'Gross margin' && ['Net sales', 'Net sales (excl. GST)', 'Cost of goods sold', 'Gross profit', 'Gross margin'].includes(metric)) {
    return ['Cash Sale', 'Sales Return']
  }
  if (report === 'Balance sheet' && ['Cashbook balance', 'Cashbook deficit'].includes(metric)) {
    return ['Cash Sale', 'Payment Received', 'Business Receipt', 'Purchase', 'Supplier Payment', 'Expense', 'Sales Return', 'Purchase Return']
  }
  return []
}

function voucherTypeForMetric(report, metric) {
  if (report !== 'Profit & loss') return ''
  if (metric === 'Sale vouchers') return 'Sale'
  if (metric === 'Purchase vouchers') return 'Purchase'
  return ''
}

const activityColumns = [
  { label: 'Reference', render: (row) => row.reference },
  { label: 'Date', render: (row) => row.transactionDate?.slice(0, 10) || '—' },
  { label: 'Type', render: (row) => row.type },
  { label: 'Party', render: (row) => row.customer?.name || row.supplierName || row.supplier?.name || row.businessOperation?.partyName || row.businessOperation?.title || '—' },
  {
    label: 'Items / details',
    render: (row) => row.items?.length
      ? row.items.map((item) => `${item.name || 'Item'} × ${item.quantity} ${item.unit || 'piece'} @ ${money(item.unitPricePaise || 0)} · GST ${item.gstPercent || 0}% (${money(item.gstPaise || 0)})`).join('; ')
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
const voucherActivityColumns = [
  { label: 'Voucher number', render: (row) => row.reference },
  { label: 'Date', render: (row) => row.voucherDate?.slice(0, 10) || '—' },
  { label: 'Party', render: (row) => `${row.partyType}: ${row.partyName}` },
  { label: 'Narration', render: (row) => row.narration || '—' },
  { label: 'Amount', render: (row) => money(row.amountPaise) },
]
const activityColumnsByMetric = {
  Sales: [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[9]],
  'Net sales': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[9]],
  'Net sales (excl. GST)': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[5], activityColumns[8]],
  'Sales returns': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[9], activityColumns[10]],
  'GST collected': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[5], activityColumns[6]],
  'Payments received': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[10], activityColumns[12]],
  Expenses: [activityColumns[0], activityColumns[1], activityColumns[4], activityColumns[9], activityColumns[12]],
  'Operating expenses': [activityColumns[0], activityColumns[1], activityColumns[4], activityColumns[9], activityColumns[12]],
  'Other business income': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[8], activityColumns[12]],
  Purchases: [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[5], activityColumns[6], activityColumns[9], activityColumns[10], activityColumns[11]],
  'Paid to suppliers': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[9], activityColumns[10], activityColumns[12]],
  'Cost of goods sold': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[4], activityColumns[7]],
  'Gross profit': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[5], activityColumns[7], activityColumns[8]],
  'Gross margin': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[7], activityColumns[8]],
  'Cashbook balance': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[9], activityColumns[10], activityColumns[12]],
  'Cashbook deficit': [activityColumns[0], activityColumns[1], activityColumns[2], activityColumns[3], activityColumns[9], activityColumns[10], activityColumns[12]],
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
  if (['Monthly sales', 'Profit & loss', 'Gross margin', 'Product performance'].includes(report)) {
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
  const [balanceSheet, setBalanceSheet] = useState(null)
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
  const [outstandingTotalPaise, setOutstandingTotalPaise] = useState(null)

  const hasDateRange = report !== 'Balance sheet' && Boolean(
    detailTypes[report] !== 'customer-outstanding' &&
    detailTypes[report] !== 'supplier-outstanding' &&
    detailTypes[report] !== 'inventory-valuation',
  )
  const activityTypes = activityTypesFor(report, selectedMetric)
  const activityTypesKey = activityTypes.join(',')
  const voucherTypeKey = voucherTypeForMetric(report, selectedMetric)
  const detailType = report === 'Balance sheet'
    ? balanceSheetDetailTypes[selectedMetric]
    : detailTypes[report]
  const hasDailyBreakdown = ['Daily sales', 'Monthly sales'].includes(report) &&
    ['Sales', 'GST collected', 'Payments received'].includes(selectedMetric)
  const shouldLoadReportDetails = Boolean(detailType) && (
    report === 'Customer outstanding' ||
    report === 'Supplier outstanding' ||
    report === 'Balance sheet' ||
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
    const voucherParams = new URLSearchParams({
      type: voucherTypeKey,
      page: String(activityPage),
      limit: '20',
    })
    if (from) voucherParams.set('from', from)
    if (to) voucherParams.set('to', to)
    const voucherActivityRequest = voucherTypeKey
      ? apiGet(`/api/reports/voucher-activity?${voucherParams}`)
      : Promise.resolve(null)
    const dailyParams = new URLSearchParams({ page: String(dailySalesPage), limit: '100' })
    if (from) dailyParams.set('from', from)
    if (to) dailyParams.set('to', to)
    const dailyRequest = hasDailyBreakdown
      ? apiGet(`/api/reports/sales-by-day?${dailyParams}`)
      : Promise.resolve(null)
    const balanceSheetRequest = report === 'Balance sheet'
      ? apiGet('/api/reports/balance-sheet')
      : Promise.resolve(null)

    Promise.all([apiGet(summaryUrl), detailRequest, activityRequest, dailyRequest, voucherActivityRequest, balanceSheetRequest])
      .then(([summaryResult, detailResult, activityResult, dailyResult, voucherActivityResult, balanceSheetResult]) => {
        if (!active) return
        setSummary(summaryResult.data)
        setBalanceSheet(balanceSheetResult?.data || null)
        setDetails(detailResult?.data || [])
        setPagination(detailResult?.pagination || null)
        setActivityRows(voucherActivityResult?.data || activityResult?.data || [])
        setActivityPagination(voucherActivityResult?.pagination || activityResult?.pagination || null)
        setDailySales(dailyResult?.data || [])
        setDailySalesPagination(dailyResult?.pagination || null)
      })
      .catch((requestError) => { if (active) setError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [activityPage, activityTypesKey, dailySalesPage, detailType, from, hasDateRange, hasDailyBreakdown, invalidDateRange, page, report, selectedMetric, shouldLoadReportDetails, to, voucherTypeKey])

  useEffect(() => {
    let active = true
    const isOutstanding = detailType === 'customer-outstanding' || detailType === 'supplier-outstanding'
    if (!isOutstanding) {
      setOutstandingTotalPaise(null)
      return () => { active = false }
    }
    const loadTotal = async () => {
      try {
        let total = 0
        let currentPage = 1
        let totalPages = 1
        do {
          const params = new URLSearchParams({ type: detailType, page: String(currentPage) })
          const result = await apiGet(`/api/reports/details?${params}`)
          const rows = result?.data || []
          total += rows.reduce((sum, row) => sum + (row.outstandingPaise || 0), 0)
          totalPages = result?.pagination?.pages || 1
          currentPage += 1
        } while (currentPage <= totalPages)
        if (active) setOutstandingTotalPaise(total)
      } catch (e) {
        if (active) setOutstandingTotalPaise(null)
      }
    }
    loadTotal()
    return () => { active = false }
  }, [detailType, report, from, to])

  const selectReport = (nextReport) => {
    setLoading(true)
    setError('')
    setPage(1)
    setActivityPage(1)
    setDailySalesPage(1)
    setSelectedMetric('')
    setOutstandingTotalPaise(null)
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

  const customerOutstandingTotal = report === 'Customer outstanding'
    ? (outstandingTotalPaise ?? details.reduce((s, r) => s + (r.outstandingPaise || 0), 0))
    : (summary?.customerOutstandingPaise || 0)
  const supplierOutstandingTotal = report === 'Supplier outstanding'
    ? (outstandingTotalPaise ?? details.reduce((s, r) => s + (r.outstandingPaise || 0), 0))
    : (summary?.supplierOutstandingPaise || 0)

  const metricRows = () => {
    if (!summary) return []
    const metrics = {
      'Daily sales': [
        ['Net sales', money(summary.salesPaise)],
        ['Invoices', summary.salesCount],
        ['Sales returns', money(summary.salesReturnsPaise)],
        ['GST collected', money(summary.gstCollectedPaise)],
        ['Payments received', money(summary.receivedPaise)],
      ],
      'Monthly sales': [
        ['Net sales', money(summary.salesPaise)],
        ['Invoices', summary.salesCount],
        ['Sales returns', money(summary.salesReturnsPaise)],
        ['GST collected', money(summary.gstCollectedPaise)],
        ['Payments received', money(summary.receivedPaise)],
      ],
      'Profit & loss': [
        ['Net sales (excl. GST)', money(summary.netSalesExcludingGstPaise)],
        ['Cost of goods sold', money(summary.cogsPaise)],
        ['Gross profit', money(summary.grossProfitPaise)],
        ['Gross margin', `${(summary.grossMarginBps / 100).toFixed(1)}%`],
        ['Sale vouchers', money(summary.saleVouchersPaise)],
        ['Other business income', money(summary.otherBusinessIncomePaise)],
        ['Operating expenses', money(summary.expensesPaise)],
        ['Purchase vouchers', money(summary.purchaseVouchersPaise)],
        ['Net profit', money(summary.netProfitPaise)],
      ],
      'Gross margin': [
        ['Net sales (excl. GST)', money(summary.netSalesExcludingGstPaise)],
        ['Cost of goods sold', money(summary.cogsPaise)],
        ['Gross profit', money(summary.grossProfitPaise)],
        ['Gross margin', `${(summary.grossMarginBps / 100).toFixed(1)}%`],
      ],
      'Balance sheet': balanceSheet ? [
        ['As of', balanceSheet.asOf],
        ...balanceSheet.assets.map((item) => [item.label, money(item.amountPaise)]),
        ['Total assets', money(balanceSheet.totalAssetsPaise)],
        ...balanceSheet.liabilities.map((item) => [item.label, money(item.amountPaise)]),
        ['Total liabilities', money(balanceSheet.totalLiabilitiesPaise)],
        ['Owner equity', money(balanceSheet.ownerEquityPaise)],
        ['Total liabilities and equity', money(balanceSheet.totalLiabilitiesAndEquityPaise)],
        ['Total opening investment', money(balanceSheet.openingInvestmentPaise)],
        ['All-time net cash movement', money(balanceSheet.cashMovementPaise)],
      ] : [],
      'Customer outstanding': [['Total customer outstanding', money(customerOutstandingTotal)]],
      'Supplier outstanding': [['Total supplier outstanding', money(supplierOutstandingTotal)]],
      'Product performance': [['Sales including GST', money(summary.salesPaise)], ['GST collected', money(summary.gstCollectedPaise)]],
      'Inventory valuation': [['Inventory valuation at purchase cost', money(summary.inventoryValuationPaise)]],
    }
    return metrics[report] || []
  }

  const tableConfig = () => {
    if (report === 'Balance sheet' && detailType === 'customer-outstanding') {
      return {
        title: 'Customer receivables',
        columns: [
          { label: 'Customer', render: (row) => row.name },
          { label: 'Phone', render: (row) => row.phone || '—' },
          { label: 'Email', render: (row) => row.email || '—' },
          { label: 'Amount owed', render: (row) => money(row.outstandingPaise) },
        ],
        emptyMessage: 'No customers currently owe the shop.',
      }
    }
    if (report === 'Balance sheet' && detailType === 'supplier-outstanding') {
      return {
        title: 'Supplier payables',
        columns: [
          { label: 'Supplier', render: (row) => row.name },
          { label: 'Phone', render: (row) => row.phone || '—' },
          { label: 'Email', render: (row) => row.email || '—' },
          { label: 'Amount owed', render: (row) => money(row.outstandingPaise) },
        ],
        emptyMessage: 'No amounts are currently owed to suppliers.',
      }
    }
    if (report === 'Balance sheet' && detailType === 'inventory-valuation') {
      return {
        title: 'Inventory at cost',
        columns: [
          { label: 'Product', render: (row) => row.name },
          { label: 'In stock', render: (row) => `${row.stock} ${row.unit || 'piece'}` },
          { label: 'Unit cost', render: (row) => `${money(row.purchasePricePaise)} / ${row.unit || 'piece'}` },
          { label: 'Stock value', render: (row) => money(row.inventoryValuePaise) },
        ],
        emptyMessage: 'No active products found.',
      }
    }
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
          { label: 'In stock', render: (row) => `${row.stock} ${row.unit || 'piece'}` },
          { label: 'Unit cost', render: (row) => `${money(row.purchasePricePaise)} / ${row.unit || 'piece'}` },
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
          { label: 'Quantity sold', render: (row) => `${row.quantitySold} ${row.unit || 'piece'}` },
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
            const params = new URLSearchParams({ type: detailType, page: String(requestedPage) })
            if (detailType === 'product-performance' && from) params.set('from', from)
            if (detailType === 'product-performance' && to) params.set('to', to)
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
        ['Sales', money(summary.salesPaise), `${summary.salesCount} completed invoices, after returns`],
        ['Sales returns', money(summary.salesReturnsPaise), `${summary.salesReturnCount} recorded returns`],
        ['GST collected', money(summary.gstCollectedPaise), 'Tax charged on completed sales'],
        ['Payments received', money(summary.receivedPaise), 'Recorded collections in this period'],
      ]
    } else if (report === 'Profit & loss') {
      cards = [
        ['Net sales (excl. GST)', money(summary.netSalesExcludingGstPaise), 'Sales after returns, excluding tax'],
        ['Cost of goods sold', money(summary.cogsPaise), 'Recorded cost of items sold, less returned items'],
        ['Gross profit', money(summary.grossProfitPaise), 'Net sales less cost of goods sold'],
        ['Gross margin', `${(summary.grossMarginBps / 100).toFixed(1)}%`, 'Gross profit as a share of net sales'],
        ['Sale vouchers', money(summary.saleVouchersPaise), 'Additional income entered as sale vouchers'],
        ['Other business income', money(summary.otherBusinessIncomePaise), 'Collected service, project, and affiliate commission payments'],
        ['Operating expenses', money(summary.expensesPaise), 'Recorded cashbook expenses'],
        ['Purchase vouchers', money(summary.purchaseVouchersPaise), 'Costs entered as purchase vouchers'],
        ['Net profit', money(summary.netProfitPaise), 'Gross profit + sale vouchers + other business income − expenses − purchase vouchers'],
      ]
    } else if (report === 'Gross margin') {
      cards = [
        ['Net sales (excl. GST)', money(summary.netSalesExcludingGstPaise), 'Sales less returns and GST'],
        ['Cost of goods sold', money(summary.cogsPaise), 'Recorded item cost, net of returned items'],
        ['Gross profit', money(summary.grossProfitPaise), 'Net sales less cost of goods sold'],
        ['Gross margin', `${(summary.grossMarginBps / 100).toFixed(1)}%`, 'Gross profit ÷ net sales'],
      ]
    } else if (report === 'Balance sheet' && balanceSheet) {
      cards = [
        ['Total assets', money(balanceSheet.totalAssetsPaise), 'Cashbook + customer receivables + stock'],
        ['Total liabilities', money(balanceSheet.totalLiabilitiesPaise), 'Supplier payables + any cashbook deficit'],
        ['Owner equity', money(balanceSheet.ownerEquityPaise), 'Assets less recorded liabilities'],
        ...balanceSheet.assets.map((item) => [item.label, money(item.amountPaise), item.description]),
        ...balanceSheet.liabilities.map((item) => [item.label, money(item.amountPaise), item.description]),
      ]
    } else if (report === 'Customer outstanding') {
      cards = [['Customer outstanding', money(customerOutstandingTotal), `${details.length} customer accounts shown · total from list`]]
    } else if (report === 'Supplier outstanding') {
      cards = [['Supplier outstanding', money(supplierOutstandingTotal), `${details.length} supplier accounts shown · total from list`]]
    } else if (report === 'Product performance') {
      cards = [['Sales', money(summary.salesPaise), 'Completed sales in selected period'], ['GST collected', money(summary.gstCollectedPaise), 'Tax charged on completed sales']]
    } else {
      cards = [['Inventory valuation', money(summary.inventoryValuationPaise), 'Current stock at purchase cost'], ['Low-stock products', summary.lowStockProducts.length.toLocaleString('en-IN'), 'At or below minimum stock']]
    }
  }
  const config = tableConfig()
  const activityConfig = voucherTypeKey
    ? {
      title: `${selectedMetric} details`,
      columns: voucherActivityColumns,
      emptyMessage: `No ${selectedMetric.toLowerCase()} in the selected period.`,
    }
    : activityTypesKey
    ? {
      title: report === 'Balance sheet'
        ? `Cash movements supporting ${selectedMetric}`
        : `Transactions related to ${selectedMetric}`,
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
    (['Customer outstanding', 'Supplier outstanding', 'Inventory valuation'].includes(report)) ||
    (report === 'Product performance' && selectedMetric === 'Sales') ||
    (report === 'Balance sheet' && Boolean(detailType))
  )
  const lowStockConfig = report === 'Inventory valuation' && selectedMetric === 'Low-stock products'
    ? {
      title: 'Low-stock products',
      columns: [
        { label: 'Product', render: (row) => row.name },
        { label: 'In stock', render: (row) => `${row.stock} ${row.unit || 'piece'}` },
        { label: 'Minimum stock', render: (row) => `${row.minimumStock} ${row.unit || 'piece'}` },
      ],
      rows: summary?.lowStockProducts || [],
      emptyMessage: 'No products are at or below their minimum stock.',
    }
    : null
  const showBalanceSheetBreakdown = report === 'Balance sheet' &&
    ['Total assets', 'Total liabilities', 'Owner equity'].includes(selectedMetric)
  const showCashBalanceFormula = report === 'Balance sheet' &&
    ['Cashbook balance', 'Cashbook deficit'].includes(selectedMetric)
  const showProfitLossBreakdown = report === 'Profit & loss' && selectedMetric === 'Net profit'
  const reportDescription = {
    'Daily sales': 'Sales, returns, tax and collections recorded today. Select a value to inspect the invoices and transactions behind it.',
    'Monthly sales': 'Month-to-date sales, returns, tax and collections. Choose a value to see its dated history.',
    'Profit & loss': 'Period performance: net sales less cost of goods sold, then other vouchers and expenses. This is not the same as cash received.',
    'Gross margin': 'Shows how much remains from sales after item costs, before operating expenses and vouchers.',
    'Balance sheet': 'A current snapshot of cashbook balance, amounts customers owe, stock, and amounts owed to suppliers.',
    'Customer outstanding': 'Current customer balances due to your shop. Select the total to see each customer.',
    'Supplier outstanding': 'Current balances your shop owes suppliers. Select the total to see each supplier.',
    'Product performance': 'Net quantity and sales by product for the selected period, including recorded returns.',
    'Inventory valuation': 'Current stock valued at its recorded purchase cost, with low-stock items identified.',
  }[report]

  return (
    <AppLayout title="Reports" subtitle="Business reports and financial analysis">
      <div className="space-y-6">
        <PageHeader eyebrow="Analytics" title="Reports" description="Understand sales, profitability, balances, and stock. Select a report, set a period where available, then click a figure to inspect its source records." actions={<button type="button" onClick={exportReport} disabled={!summary || loading || invalidDateRange} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-40"><Download size={16} /> Export CSV</button>} />
        <section className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <aside className="rounded-xl border border-slate-200 bg-white p-3">
            {reportGroups.map((group) => <div key={group.label} className="mb-3 last:mb-0">
              <p className="px-2 py-2 text-xs font-bold uppercase tracking-wide text-slate-400">{group.label}</p>
              {group.reports.map((item) => <button key={item} type="button" onClick={() => selectReport(item)} className={`mb-1 w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold ${report === item ? 'bg-[#E9F5F3] text-[#159A8A]' : 'text-slate-600 hover:bg-slate-50'}`}>{item}</button>)}
            </div>)}
          </aside>
          <div className="space-y-4">
            {hasDateRange ? <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="text-xs font-bold text-slate-500">From date<input type="date" value={from} onChange={(event) => { setLoading(true); setError(''); setPage(1); setActivityPage(1); setDailySalesPage(1); setFrom(event.target.value) }} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700" /></label>
              <label className="text-xs font-bold text-slate-500">To date<input type="date" value={to} onChange={(event) => { setLoading(true); setError(''); setPage(1); setActivityPage(1); setDailySalesPage(1); setTo(event.target.value) }} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600" /></label>
              <button type="button" onClick={() => { setLoading(true); setError(''); setPage(1); setActivityPage(1); setDailySalesPage(1); setFrom(''); setTo('') }} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600">All dates</button>
            </div> : <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">Showing current balances and stock levels.</p>}
            {invalidDateRange ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-8 text-center"><p className="font-semibold text-red-600">The start date must be on or before the end date.</p></div> : loading ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">Loading report…</div> : error ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-8 text-center"><p className="font-semibold text-red-600">{error}</p></div> : summary && <>
              <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
                <h2 className="font-bold text-[#172B4D]">{report}</h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">{reportDescription}</p>
              </div>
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
              {showProfitLossBreakdown && <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="font-bold text-[#172B4D]">How net profit is calculated</h3>
                <p className="mt-2 text-sm text-slate-600">Gross profit + sale vouchers − operating expenses − purchase vouchers = net profit.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {['Gross profit', 'Sale vouchers', 'Operating expenses', 'Purchase vouchers'].map((item) => <button key={item} type="button" onClick={() => selectMetric(item)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:border-[#159A8A] hover:text-[#159A8A]">{item}</button>)}
                </div>
              </section>}
              {showCashBalanceFormula && balanceSheet && <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="font-bold text-[#172B4D]">Cashbook balance calculation</h3>
                <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                  <p className="rounded-lg bg-slate-50 p-3"><span className="block text-slate-500">Total opening investment</span><strong className="mt-1 block text-[#172B4D]">{money(balanceSheet.openingInvestmentPaise)}</strong></p>
                  <p className="rounded-lg bg-slate-50 p-3"><span className="block text-slate-500">All-time net cash movement</span><strong className="mt-1 block text-[#172B4D]">{balanceSheet.cashMovementPaise < 0 ? '− ' : '+ '}{money(Math.abs(balanceSheet.cashMovementPaise))}</strong></p>
                  <p className="rounded-lg bg-slate-50 p-3"><span className="block text-slate-500">Current cashbook balance</span><strong className="mt-1 block text-[#172B4D]">{money(balanceSheet.cashbookBalancePaise)}</strong></p>
                </div>
              </section>}
              {showBalanceSheetBreakdown && balanceSheet && <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 md:grid-cols-2">
                <div>
                  <h3 className="font-bold text-[#172B4D]">Assets</h3>
                  <div className="mt-3 space-y-2">
                    {balanceSheet.assets.map((item) => <button key={item.key} type="button" onClick={() => selectMetric(item.label)} className="flex w-full items-start justify-between gap-4 rounded-lg border border-slate-100 p-3 text-left hover:border-[#159A8A] hover:bg-[#F7FBFA]">
                      <span><span className="block text-sm font-semibold text-slate-700">{item.label}</span><span className="mt-1 block text-xs text-slate-500">{item.description}</span></span>
                      <span className="shrink-0 text-sm font-bold text-[#172B4D]">{money(item.amountPaise)}</span>
                    </button>)}
                    <p className="flex justify-between border-t border-slate-200 pt-3 text-sm font-bold text-[#172B4D]"><span>Total assets</span><span>{money(balanceSheet.totalAssetsPaise)}</span></p>
                  </div>
                </div>
                <div>
                  <h3 className="font-bold text-[#172B4D]">Liabilities and equity</h3>
                  <div className="mt-3 space-y-2">
                    {balanceSheet.liabilities.map((item) => <button key={item.key} type="button" onClick={() => selectMetric(item.label)} className="flex w-full justify-between gap-4 rounded-lg border border-slate-100 p-3 text-left hover:border-[#159A8A] hover:bg-[#F7FBFA]">
                      <span><span className="block text-sm font-semibold text-slate-700">{item.label}</span><span className="mt-1 block text-xs text-slate-500">{item.description}</span></span>
                      <span className="shrink-0 text-sm font-bold text-[#172B4D]">{money(item.amountPaise)}</span>
                    </button>)}
                    <button type="button" onClick={() => selectMetric('Owner equity')} className="flex w-full justify-between border-t border-slate-200 pt-3 text-left text-sm font-bold text-[#172B4D] hover:text-[#159A8A]"><span>Owner equity</span><span>{money(balanceSheet.ownerEquityPaise)}</span></button>
                    <p className="flex justify-between text-sm font-bold text-[#172B4D]"><span>Total liabilities + equity</span><span>{money(balanceSheet.totalLiabilitiesAndEquityPaise)}</span></p>
                  </div>
                </div>
                <p className="text-xs leading-5 text-slate-500 md:col-span-2">{balanceSheet.equityNote}</p>
              </section>}
              {selectedMetric && <p className="text-sm text-slate-500">Showing supporting transactions or account details for <strong>{selectedMetric}</strong>. Figures use the selected date range unless this report shows current balances.</p>}
              {!selectedMetric && <p className="text-sm text-slate-500">Select a figure to see the records that make it up.</p>}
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