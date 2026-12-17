import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarDays, Download, Pencil, Plus, Search, RotateCcw, Trash2, X } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import Toast from '../Components/Toast'
import { apiGet, apiPatch, apiPost, apiDelete } from '../api/client'
import { useAuth } from '../contexts/auth-context.js'
import BillingPanel from './Billing'
import { isValidUnitQuantity } from '../utils/productUnits.js'

const types = ['All', 'Credit Given', 'Payment Received', 'Business Receipt', 'Cash Sale', 'Purchase', 'Sales Return', 'Purchase Return', 'Expense', 'Supplier Payment', 'Reversal']
const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const calculateGstPaise = (taxablePaise, gstPercent) => {
  if (!Number.isSafeInteger(taxablePaise) || !Number.isFinite(gstPercent)) return 0
  const rateBasisPoints = BigInt(Math.round(gstPercent * 100))
  return Number((BigInt(taxablePaise) * rateBasisPoints + 5000n) / 10000n)
}
const isReturn = (row) => row.type === 'Sales Return' || row.type === 'Purchase Return'
const getBalance = (row) => isReturn(row) ? 0 : Math.max(row.amountPaise - (row.amountPaidPaise || 0) - (row.returnedPaise || 0), 0)
const getStatus = (row) => row.status === 'Reversed' ? 'Reversed' : isReturn(row) ? 'Returned' : (row.returnedPaise || 0) > 0 ? (row.returnedPaise >= row.amountPaise ? 'Returned' : 'Partially returned') : getBalance(row) === 0 ? 'Paid' : (row.amountPaidPaise || 0) > 0 ? 'Partial' : 'Unpaid'

const toView = (row) => ({
  ...row,
  id: row._id,
  reference: row.reference,
  date: row.transactionDate?.slice(0, 10) || '',
  party: row.customer?.name || row.supplierName || row.supplier?.name || row.businessOperation?.partyName || row.businessOperation?.title || 'Walk-in',
  amountPaise: row.amountPaise,
  amountPaidPaise: row.amountPaidPaise || 0,
  items: row.items || [],
})

export default function Transaction() {
  const { session } = useAuth()
  const permissions = session?.shop?.permissions || {}
  const canUseBilling = permissions.transactions === true &&
    permissions.customers === true &&
    permissions.inventory === true
  const [searchParams, setSearchParams] = useSearchParams()
  const [section, setSection] = useState(searchParams.get('view') === 'billing' && canUseBilling ? 'billing' : 'ledger')
  const [rows, setRows] = useState([])
  const [transactionCount, setTransactionCount] = useState(0)
  const [tab, setTab] = useState('All')
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [status, setStatus] = useState('All statuses')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [editing, setEditing] = useState(null)
  const [products, setProducts] = useState([])
  const [returning, setReturning] = useState(null)
  const [returnQuantities, setReturnQuantities] = useState({})
  const [returnPaymentMethod, setReturnPaymentMethod] = useState('Cash')
  const [savingReturn, setSavingReturn] = useState(false)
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

  // Outstanding = sum of balances for Credit Given only
  const totalOutstandingPaise = useMemo(() => rows.filter((r) => r.type === 'Credit Given').reduce((sum, r) => sum + getBalance(r), 0), [rows])

  // Treat Credit Given as a bill too, so its items can be edited
  const editingBill = editing && ['Cash Sale', 'Credit Given', 'Purchase'].includes(editing.type)
  const canEditBillItems = editingBill &&
    !(editing.returnedPaise > 0) &&
    !editing.items.some((item) => item.returnedQuantity > 0)
  const editingTotals = canEditBillItems
    ? editing.items.reduce((totals, item) => {
      const taxablePaise = Math.round(Number(item.unitPrice) * 100) * (Number(item.quantity) || 0)
      const gstPaise = calculateGstPaise(Math.round(taxablePaise), Number(item.gstPercent) || 0)
      return {
        subtotalPaise: totals.subtotalPaise + Math.round(taxablePaise),
        gstPaise: totals.gstPaise + gstPaise,
        totalPaise: totals.totalPaise + Math.round(taxablePaise) + gstPaise,
      }
    }, { subtotalPaise: 0, gstPaise: 0, totalPaise: 0 })
    : null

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

  const deleteTransaction = async (row) => {
    if (!window.confirm(`Delete ${row.reference}? Stock and party balance will be restored. This cannot be undone.`)) return
    try {
      await apiDelete(`/api/transactions/${row.id}`)
      setToast('Transaction deleted.')
      await loadData()
    } catch (error) {
      setToast(error.message)
    }
  }

  const openEdit = async (row) => {
    let editProducts = products
    if (['Cash Sale', 'Credit Given', 'Purchase'].includes(row.type) && !editProducts.length) {
      try {
        const result = await apiGet('/api/products?limit=100')
        editProducts = result.data
        setProducts(editProducts)
      } catch (error) {
        setToast(error.message)
        return
      }
    }
    setEditing({
      ...row,
      originalType: row.type,
      items: row.items.map((item) => ({
        ...item,
        productId: item.productId || item.product,
        quantity: String(item.quantity),
        unitPrice: ((item.unitPricePaise || 0) / 100).toFixed(2),
        gstPercent: String(item.gstPercent || 0),
      })),
    })
  }

  const updateEditingItem = (index, changes) => {
    setEditing((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => {
        if (itemIndex !== index) return item
        if (changes.productId) {
          const product = products.find((entry) => entry._id === changes.productId)
          return {
            ...item,
            ...changes,
            unit: product?.unit || 'piece',
            unitPrice: product
              ? ((current.type === 'Purchase' ? product.purchasePricePaise : product.sellingPricePaise) / 100).toFixed(2)
              : '',
            gstPercent: '0',
          }
        }
        return { ...item, ...changes }
      }),
    }))
  }

  const saveEdit = async (event) => {
    event.preventDefault()
    if (canEditBillItems && (!editing.items.length || editing.items.some((item) =>
      !item.productId ||
      !Number.isFinite(Number(item.quantity)) ||
      Number(item.quantity) <= 0 ||
      !isValidUnitQuantity(Number(item.quantity), products.find((product) => product._id === item.productId)?.unit || item.unit || 'piece') ||
      !Number.isSafeInteger(Math.round(Number(item.unitPrice) * 100)) ||
      Number(item.unitPrice) < 0 ||
      !Number.isFinite(Number(item.gstPercent)) ||
      Number(item.gstPercent) < 0 ||
      Number(item.gstPercent) > 100
    ))) {
      setToast('Check every bill item, quantity, unit price, and GST rate.')
      return
    }
    // Type can only be changed between Cash Sale and Credit Given
    const typeChanged = editing.type !== editing.originalType
    const isSaleTypeChange = ['Cash Sale', 'Credit Given'].includes(editing.originalType) && ['Cash Sale', 'Credit Given'].includes(editing.type)
    if (typeChanged && !isSaleTypeChange) {
      setToast('Type can only be changed between Cash Sale and Credit Given.')
      return
    }
    setSavingEdit(true)
    try {
      await apiPatch(`/api/transactions/${editing.id}`, {
        transactionDate: new Date(`${editing.date}T00:00:00.000Z`).toISOString(),
        description: editing.description,
        // Send the new type to the backend
        ...(typeChanged ? { type: editing.type } : {}),
        ...(canEditBillItems ? {
          items: editing.items.map((item) => ({
            productId: item.productId,
            quantity: Number(item.quantity),
            unit: products.find((product) => product._id === item.productId)?.unit || item.unit || 'piece',
            unitPricePaise: Math.round(Number(item.unitPrice) * 100),
            gstPercent: Number(item.gstPercent),
          })),
        } : {}),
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

  const submitReturn = async (event) => {
    event.preventDefault()
    const items = returning.items.flatMap((item) => {
      const quantity = Number(returnQuantities[String(item.lineIndex ?? item.productId)] || 0)
      if (!isValidUnitQuantity(quantity, item.unit || 'piece') || quantity <= 0) return []
      return [{
        ...(returning.type === 'Cash Sale' || returning.type === 'Credit Given'
          ? { lineIndex: item.lineIndex }
          : { productId: item.productId }),
        quantity,
      }]
    })
    if (!items.length) {
      setToast('Enter a return quantity for at least one item.')
      return
    }
    setSavingReturn(true)
    try {
      await apiPost(`/api/transactions/${returning.id}/return`, {
        items,
        paymentMethod: returnPaymentMethod,
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } })
      setReturning(null)
      setReturnQuantities({})
      setToast('Return recorded; stock and balances were updated.')
      await loadData()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSavingReturn(false)
    }
  }

  const exportCsv = () => {
    const headings = ['Reference', 'Date', 'Type', 'Party', 'Items', 'Invoice allocations', 'Description', 'Amount (₹)', 'Paid (₹)', 'Balance (₹)', 'Status']
    const data = filtered.map((row) => [row.reference, row.date, row.type, row.party, row.items.map((item) => `${item.name} x ${item.quantity}`).join('; '), (row.allocations || []).map((allocation) => `${allocation.reference}: ${money(allocation.amountPaise)}`).join('; '), row.description, (row.amountPaise / 100).toFixed(2), (row.amountPaidPaise / 100).toFixed(2), (getBalance(row) / 100).toFixed(2), getStatus(row)])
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
    if (nextSection === 'billing' && !canUseBilling) return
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
          {canUseBilling && <button type="button" onClick={() => changeSection('billing')} aria-pressed={section === 'billing'} className={`rounded-lg px-4 py-2 text-sm font-bold ${section === 'billing' ? 'bg-[#172B4D] text-white' : 'text-slate-600 hover:bg-slate-50'}`}>Billing</button>}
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

        <section className="grid gap-4 sm:grid-cols-2">
          <MetricCard label="Total transactions" value={transactionCount.toLocaleString('en-IN')} caption="All ledger entries, including reversals" />
          <MetricCard label="Total Outstanding (Credit Given)" value={money(totalOutstandingPaise)} caption="Total unpaid Credit Given — matches the list below" />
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
                    <td className="px-5 py-4"><p className="font-bold text-[#172B4D]">{row.reference}</p><p className="mt-0.5 max-w-44 truncate text-xs text-slate-400">{row.description}</p>{row.allocations?.length > 0 && <p className="mt-1 text-[11px] text-teal-700">Applied to {row.allocations.map((allocation) => allocation.reference).join(', ')}</p>}</td>
                    <td className="px-4 py-4 font-semibold text-slate-700">{row.party}</td>
                    <td className="px-4 py-4 text-slate-600">{row.items.length ? <div className="max-w-56 space-y-1">{row.items.map((item, index) => <p key={`${item.name}-${index}`} className="truncate" title={`${item.name} x ${item.quantity} ${item.unit || 'piece'} @ ${money(item.unitPricePaise || 0)}`}>{item.name} <span className="text-slate-400">× {item.quantity} {item.unit || 'piece'} @ {money(item.unitPricePaise || 0)}</span></p>)}</div> : '—'}</td>
                    <td className="px-4 py-4"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">{row.type}</span></td>
                    <td className="px-4 py-4 text-slate-600">{row.date}</td>
                    <td className="px-4 py-4 font-bold text-slate-800">{money(row.amountPaise)}</td>
                    <td className="px-4 py-4 text-green-700">{money(row.amountPaidPaise)}</td>
                    <td className="px-4 py-4 font-bold text-red-600">{money(getBalance(row))}</td>
                    <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${getStatus(row) === 'Paid' ? 'bg-green-50 text-green-700' : getStatus(row) === 'Reversed' ? 'bg-slate-100 text-slate-500' : 'bg-red-50 text-red-600'}`}>{getStatus(row)}</span></td>
                    <td className="px-5 py-4"><div className="flex justify-end gap-1">{row.status !== 'Reversed' && <>{['Cash Sale', 'Credit Given', 'Purchase'].includes(row.type) && row.items.some((item) => item.returnableQuantity > 0) && <button type="button" onClick={() => { setReturning(row); setReturnQuantities({}); setReturnPaymentMethod('Cash') }} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-bold text-amber-700 hover:bg-amber-50" aria-label={`Return items from ${row.reference}`}>Return</button>}<button type="button" onClick={() => openEdit(row)} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100" aria-label={`Edit transaction ${row.reference}`}><Pencil size={14} /> Edit</button><button type="button" onClick={() => deleteTransaction(row)} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-bold text-red-600 hover:bg-red-50" aria-label={`Delete transaction ${row.reference}`}><Trash2 size={14} /> Delete</button><button type="button" onClick={() => reverse(row)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Reverse ${row.reference}`}><RotateCcw size={16} /></button></>}</div></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <div className="px-6 py-16 text-center"><p className="font-bold text-[#172B4D]">No transactions found</p><button type="button" onClick={clearFilters} className="mt-2 text-sm font-bold text-[#159A8A]">Clear filters</button></div>}
        </section>
        </>}
      </div>

      {editing && <div className="fixed inset-0 z-[85] flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4" onMouseDown={(event) => event.target === event.currentTarget && setEditing(null)}><form onSubmit={saveEdit} className="my-auto w-full max-w-3xl rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Edit transaction details</p><h2 className="mt-1 text-lg font-bold text-[#172B4D]">{editing.reference}</h2></div><button type="button" onClick={() => setEditing(null)} className="rounded-lg p-2 text-slate-400"><X size={18} /></button></div>
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">{editingBill ? canEditBillItems ? 'Changing bill items recalculates totals, GST, stock, and outstanding balances. The edited total cannot be less than the amount already paid.' : 'Bill items cannot be edited after a return has been recorded. You can still update the date and description.' : 'Only the date and description can be changed for this transaction type.'}</p>
        <div className="mt-5 space-y-4">
          <label className="block text-sm font-semibold text-slate-700">Transaction date<input required type="date" value={editing.date} onChange={(event) => setEditing({ ...editing, date: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          {['Cash Sale', 'Credit Given'].includes(editing.originalType) && (
            <label className="block text-sm font-semibold text-slate-700">Type
              <select value={editing.type} onChange={(event) => setEditing({ ...editing, type: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal">
                <option value="Cash Sale">Cash Sale — payment received now</option>
                <option value="Credit Given">Credit Given — payment due later</option>
              </select>
              <span className="mt-1 block text-xs font-normal text-slate-500">Cash Sale to Credit Given moves this to Outstanding. Credit Given to Cash Sale removes it from Outstanding.</span>
            </label>
          )}
          <label className="block text-sm font-semibold text-slate-700">Description<input maxLength="300" value={editing.description || ''} onChange={(event) => setEditing({ ...editing, description: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
        </div>
        {canEditBillItems && <div className="mt-5 space-y-3">
          {editing.items.map((item, index) => {
            const product = products.find((entry) => entry._id === item.productId)
            return <div key={`edit-item-${index}`} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(0,2fr)_0.8fr_1fr_0.7fr_auto] sm:items-end">
              <label className="text-xs font-semibold text-slate-600">Item<select required value={item.productId} onChange={(event) => updateEditingItem(index, { productId: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"><option value="">Select product</option>{products.map((entry) => <option key={entry._id} value={entry._id} disabled={editing.type === 'Purchase' && editing.items.some((other, otherIndex) => otherIndex !== index && other.productId === entry._id)}>{entry.name}</option>)}</select></label>
              <label className="text-xs font-semibold text-slate-600">Quantity ({product?.unit || item.unit || 'piece'})<input required type="number" min="0.000000001" step={['piece', 'pack', 'box'].includes(product?.unit || item.unit || 'piece') ? '1' : 'any'} value={item.quantity} onChange={(event) => updateEditingItem(index, { quantity: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
              <label className="text-xs font-semibold text-slate-600">Unit price (₹ / {product?.unit || item.unit || 'piece'})<input required type="number" min="0" step="0.01" value={item.unitPrice} onChange={(event) => updateEditingItem(index, { unitPrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
              <label className="text-xs font-semibold text-slate-600">GST %<input required type="number" min="0" max="100" step="0.01" value={item.gstPercent} onChange={(event) => updateEditingItem(index, { gstPercent: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
              <button type="button" onClick={() => setEditing((current) => ({ ...current, items: current.items.filter((_, itemIndex) => itemIndex !== index) }))} disabled={editing.items.length === 1} className="flex h-10 items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label={`Remove item ${index + 1}`}><Trash2 size={16} /></button>
              <p className="text-xs text-slate-500 sm:col-span-5">{product?.name || 'Product'} · {money(Math.round(Math.round(Number(item.unitPrice || 0) * 100) * (Number(item.quantity) || 0)))} before GST</p>
            </div>
          })}
          <button type="button" onClick={() => {
            const product = products.find((entry) => editing.type !== 'Purchase' || !editing.items.some((item) => item.productId === entry._id))
            if (!product) {
              setToast('There are no additional products available to add.')
              return
            }
            const unitPricePaise = editing.type === 'Purchase' ? product.purchasePricePaise : product.sellingPricePaise
            setEditing((current) => ({
              ...current,
              items: [...current.items, {
                productId: product._id,
                quantity: '1',
                unitPrice: (unitPricePaise / 100).toFixed(2),
                gstPercent: '0',
              }],
            }))
          }} disabled={!products.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 disabled:opacity-50"><Plus size={15} /> Add item</button>
          <div className="ml-auto max-w-sm space-y-2 rounded-lg bg-slate-50 p-4 text-sm">
            <div className="flex justify-between"><span className="text-slate-600">Subtotal</span><strong>{money(editingTotals.subtotalPaise)}</strong></div>
            <div className="flex justify-between"><span className="text-slate-600">GST</span><strong>{money(editingTotals.gstPaise)}</strong></div>
            <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-[#172B4D]"><span>Bill total</span><strong>{money(editingTotals.totalPaise)}</strong></div>
          </div>
        </div>}
        <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700">Cancel</button><button type="submit" disabled={savingEdit} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{savingEdit ? 'Saving…' : 'Save details'}</button></div>
      </form></div>}
      {returning && <div className="fixed inset-0 z-[86] flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4"><form onSubmit={submitReturn} className="my-auto w-full max-w-xl rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-400">{returning.type === 'Cash Sale' ? 'Customer return' : 'Supplier return'}</p><h2 className="mt-1 text-lg font-bold text-[#172B4D]">Return items from {returning.reference}</h2></div><button type="button" onClick={() => setReturning(null)} className="rounded-lg p-2 text-slate-400" aria-label="Close return form"><X size={18} /></button></div>
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">Returned amounts reduce the related outstanding balance first. Any remainder is paid to the customer or reimbursed by the supplier using the selected payment method.</p>
        <div className="mt-4 max-h-80 space-y-2 overflow-y-auto">{returning.items.map((item, index) => {
          const itemKey = String(item.lineIndex ?? item.productId)
          return <label key={`${itemKey}-${index}`} className="grid grid-cols-[1fr_112px] items-center gap-3 rounded-lg border border-slate-200 p-3 text-sm">
            <span className="text-slate-600"><strong className="block text-slate-800">{item.name}</strong>{money(item.unitPricePaise || 0)} per {item.unit || 'piece'} · {item.returnableQuantity} {item.unit || 'piece'} available to return</span>
            <input type="number" min="0" max={item.returnableQuantity} step={['piece', 'pack', 'box'].includes(item.unit || 'piece') ? '1' : 'any'} value={returnQuantities[itemKey] || ''} onChange={(event) => setReturnQuantities((current) => ({ ...current, [itemKey]: event.target.value }))} placeholder="Quantity" aria-label={`Return quantity for ${item.name}`} className="w-full rounded-md border border-slate-200 px-2 py-2" />
          </label>
        })}</div>
        <label className="mt-4 block text-sm font-semibold">Refund account<select value={returnPaymentMethod} onChange={(event) => setReturnPaymentMethod(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option>Cash</option><option>UPI</option><option>Bank</option><option>Cheque</option></select></label>
        <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setReturning(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button type="submit" disabled={savingReturn} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{savingReturn ? 'Saving…' : 'Record return'}</button></div>
      </form></div>}
      <Toast message={toast} />
    </AppLayout>
  )
}