import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarDays, Download, Pencil, Search, RotateCcw, X } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import Toast from '../Components/Toast'
import { apiGet, apiPatch, apiPost } from '../api/client'
import BillingPanel from './Billing'

const types = ['All', 'Credit Given', 'Payment Received', 'Cash Sale', 'Purchase', 'Expense', 'Supplier Payment', 'Reversal']
const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const getBalance = (row) => Math.max(row.amountPaise - (row.amountPaidPaise || 0), 0)
const getStatus = (row) => row.status === 'Reversed' ? 'Reversed' : getBalance(row) === 0 ? 'Paid' : (row.amountPaidPaise || 0) > 0 ? 'Partial' : 'Unpaid'

const toView = (row) => ({
  ...row,
  id: row._id,
  reference: row.reference,
  date: row.transactionDate?.slice(0, 10) || '',
  party: row.customer?.name || row.supplier?.name || 'Walk-in',
  amountPaise: row.amountPaise,
  amountPaidPaise: row.amountPaidPaise || 0,
  items: row.items || [],
})

export default function Transaction() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [section, setSection] = useState(searchParams.get('view') === 'billing' ? 'billing' : 'ledger')
  const [rows, setRows] = useState([])
  const [transactionCount, setTransactionCount] = useState(0)
  const [tab, setTab] = useState('All')
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [status, setStatus] = useState('All statuses')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [editing, setEditing] = useState(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [toast, setToast] = useState('')

  const loadData = async () => {
    setLoadError('')
    try {
      const transactionResult = await apiGet('/api/transactions?limit=100')
      setRows(transactionResult.data.map(toView))
      setTransactionCount(transactionResult.pagination.total)
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    apiGet('/api/transactions?limit=100')
      .then((transactionResult) => {
        if (!active) return
        setRows(transactionResult.data.map(toView))
        setTransactionCount(transactionResult.pagination.total)
      })
      .catch((error) => { if (active) setLoadError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const filtered = useMemo(() => rows.filter((row) => {
    const matchesTab = tab === 'All' || row.type === tab
    const matchesStatus = status === 'All statuses' || getStatus(row) === status
    const itemNames = row.items.map((item) => item.name).join(' ')
    const matchesSearch = `${row.reference} ${row.party} ${row.description} ${itemNames}`.toLowerCase().includes(search.toLowerCase())
    const matchesFrom = !from || row.date >= from
    const matchesTo = !to || row.date <= to
    return matchesTab && matchesStatus && matchesSearch && matchesFrom && matchesTo
  }).sort((a, b) => b.date.localeCompare(a.date)), [from, rows, search, status, tab, to])

  const reverse = async (row) => {
    if (!window.confirm(`Reverse ${row.reference}? This will create a reversal record and update the ledger.`)) return
    try {
      await apiPost(`/api/transactions/${row.id}/reverse`, {})
      setToast('Transaction reversed.')
      await loadData()
    } catch (error) {
      setToast(error.message)
    }
  }

  const saveEdit = async (event) => {
    event.preventDefault()
    setSavingEdit(true)
    try {
      await apiPatch(`/api/transactions/${editing.id}`, {
        transactionDate: new Date(`${editing.date}T00:00:00.000Z`).toISOString(),
        description: editing.description,
      })
      setEditing(null)
      setToast('Transaction details updated.')
      await loadData()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSavingEdit(false)
    }
  }

  const exportCsv = () => {
    const headings = ['Reference', 'Date', 'Type', 'Party', 'Items', 'Description', 'Amount paise', 'Paid paise', 'Balance paise', 'Status']
    const data = filtered.map((row) => [row.reference, row.date, row.type, row.party, row.items.map((item) => `${item.name} x ${item.quantity}`).join('; '), row.description, row.amountPaise, row.amountPaidPaise, getBalance(row), getStatus(row)])
    const csv = [headings, ...data].map((line) => line.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'transactions.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  const clearFilters = () => {
    setSearch('')
    setStatus('All statuses')
    setFrom('')
    setTo('')
    setTab('All')
  }

  const changeSection = (nextSection) => {
    setSection(nextSection)
    const nextParams = new URLSearchParams(searchParams)
    if (nextSection === 'billing') nextParams.set('view', 'billing')
    else nextParams.delete('view')
    setSearchParams(nextParams)
    if (nextSection === 'ledger') void loadData()
  }

  return (
    <AppLayout title="Sales & transactions" subtitle="Bills, customer balances, payments and expenses">
      <div className="space-y-6">
        <div className="flex w-fit gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <button type="button" onClick={() => changeSection('ledger')} aria-pressed={section === 'ledger'} className={`rounded-lg px-4 py-2 text-sm font-bold ${section === 'ledger' ? 'bg-[#172B4D] text-white' : 'text-slate-600 hover:bg-slate-50'}`}>Transactions</button>
          <button type="button" onClick={() => changeSection('billing')} aria-pressed={section === 'billing'} className={`rounded-lg px-4 py-2 text-sm font-bold ${section === 'billing' ? 'bg-[#172B4D] text-white' : 'text-slate-600 hover:bg-slate-50'}`}>Billing</button>
        </div>
        {section === 'billing' ? <BillingPanel onTransactionChanged={loadData} /> : <>
        <PageHeader
          eyebrow="Financial ledger"
          title="Transactions"
          description="Review shop activity and record customer credit, payments or expenses. Stock changes only when a bill is completed."
          actions={
            <button type="button" onClick={exportCsv} disabled={!filtered.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-40"><Download size={16} /> Export CSV</button>
          }
        />

        <section className="grid gap-4 sm:grid-cols-1">
          <MetricCard label="Total transactions" value={transactionCount.toLocaleString('en-IN')} caption="All ledger entries, including reversals" />
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 xl:flex-row xl:items-center xl:justify-between">
            <label className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 xl:max-w-sm"><Search size={16} className="text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search reference, party, item or description" className="w-full text-sm outline-none" /></label>
            <div className="grid gap-2 sm:grid-cols-3">
              <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Payment status" className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><option>All statuses</option><option>Paid</option><option>Partial</option><option>Unpaid</option><option>Reversed</option></select>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3"><CalendarDays size={15} className="text-slate-400" /><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} aria-label="From date" className="w-full py-2 text-sm outline-none" /></label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3"><CalendarDays size={15} className="text-slate-400" /><input type="date" value={to} onChange={(event) => setTo(event.target.value)} aria-label="To date" className="w-full py-2 text-sm outline-none" /></label>
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto border-b border-slate-200 px-4 py-3">
            {types.map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-bold ${tab === item ? 'bg-[#E9F5F3] text-[#159A8A]' : 'border border-slate-200 text-slate-600'}`}>{item}</button>)}
            {(search || status !== 'All statuses' || from || to || tab !== 'All') && <button type="button" onClick={clearFilters} className="shrink-0 px-2 text-xs font-bold text-slate-500">Clear</button>}
          </div>

          {loading ? <div className="px-6 py-16 text-center text-sm text-slate-500">Loading transactions…</div> : loadError ? (
            <div role="alert" className="px-6 py-12 text-center"><p className="font-semibold text-red-600">{loadError}</p><button type="button" onClick={loadData} className="mt-3 text-sm font-bold text-[#159A8A]">Try again</button></div>
          ) : filtered.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Reference</th><th className="px-4 py-3">Party</th><th className="px-4 py-3">Items</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Paid</th><th className="px-4 py-3">Balance</th><th className="px-4 py-3">Status</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-5 py-4"><p className="font-bold text-[#172B4D]">{row.reference}</p><p className="mt-0.5 max-w-44 truncate text-xs text-slate-400">{row.description}</p></td>
                    <td className="px-4 py-4 font-semibold text-slate-700">{row.party}</td>
                    <td className="px-4 py-4 text-slate-600">{row.items.length ? <div className="max-w-56 space-y-1">{row.items.map((item, index) => <p key={`${item.name}-${index}`} className="truncate" title={`${item.name} x ${item.quantity}`}>{item.name} <span className="text-slate-400">× {item.quantity}</span></p>)}</div> : '—'}</td>
                    <td className="px-4 py-4"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">{row.type}</span></td>
                    <td className="px-4 py-4 text-slate-600">{row.date}</td>
                    <td className="px-4 py-4 font-bold text-slate-800">{money(row.amountPaise)}</td>
                    <td className="px-4 py-4 text-green-700">{money(row.amountPaidPaise)}</td>
                    <td className="px-4 py-4 font-bold text-red-600">{money(getBalance(row))}</td>
                    <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${getStatus(row) === 'Paid' ? 'bg-green-50 text-green-700' : getStatus(row) === 'Reversed' ? 'bg-slate-100 text-slate-500' : 'bg-red-50 text-red-600'}`}>{getStatus(row)}</span></td>
                    <td className="px-5 py-4"><div className="flex justify-end gap-1">{row.status !== 'Reversed' && <><button type="button" onClick={() => setEditing({ ...row })} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100" aria-label={`Edit transaction ${row.reference}`}><Pencil size={14} /> Edit</button><button type="button" onClick={() => reverse(row)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Reverse ${row.reference}`}><RotateCcw size={16} /></button></>}</div></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <div className="px-6 py-16 text-center"><p className="font-bold text-[#172B4D]">No transactions found</p><button type="button" onClick={clearFilters} className="mt-2 text-sm font-bold text-[#159A8A]">Clear filters</button></div>}
        </section>
        </>}
      </div>

      {editing && <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/40 p-4" onMouseDown={(event) => event.target === event.currentTarget && setEditing(null)}><form onSubmit={saveEdit} className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Edit transaction details</p><h2 className="mt-1 text-lg font-bold text-[#172B4D]">{editing.reference}</h2></div><button type="button" onClick={() => setEditing(null)} className="rounded-lg p-2 text-slate-400"><X size={18} /></button></div>
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">Only the date and description can be changed. Amount, party, balance, and stock records are protected.</p>
        <div className="mt-5 space-y-4">
          <label className="block text-sm font-semibold text-slate-700">Transaction date<input required type="date" value={editing.date} onChange={(event) => setEditing({ ...editing, date: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="block text-sm font-semibold text-slate-700">Description<input maxLength="300" value={editing.description || ''} onChange={(event) => setEditing({ ...editing, description: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
        </div>
        <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700">Cancel</button><button type="submit" disabled={savingEdit} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{savingEdit ? 'Saving…' : 'Save details'}</button></div>
      </form></div>}
      <Toast message={toast} />
    </AppLayout>
  )
}
