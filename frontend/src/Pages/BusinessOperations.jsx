import { useEffect, useMemo, useState } from 'react'
import { Download, Pencil, Plus, Search, X } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import Toast from '../Components/Toast'
import { apiGet, apiPatch, apiPost } from '../api/client'
import { useAuth } from '../contexts/auth-context.js'
import { getBusinessFeatures } from '../utils/businessTypes.js'

const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const moneyKeys = ['amountPaise', 'paidPaise', 'commissionPaise']
const statusClass = {
  Active: 'bg-green-50 text-green-700',
  Available: 'bg-green-50 text-green-700',
  Delivered: 'bg-green-50 text-green-700',
  Completed: 'bg-green-50 text-green-700',
  'Commission paid': 'bg-green-50 text-green-700',
  'In progress': 'bg-blue-50 text-blue-700',
  'In transit': 'bg-blue-50 text-blue-700',
  'Commission due': 'bg-amber-50 text-amber-700',
  Open: 'bg-amber-50 text-amber-700',
  Pending: 'bg-amber-50 text-amber-700',
  Planned: 'bg-slate-100 text-slate-700',
  Ordered: 'bg-slate-100 text-slate-700',
  Inactive: 'bg-slate-100 text-slate-700',
  Cancelled: 'bg-red-50 text-red-700',
  Retired: 'bg-slate-100 text-slate-700',
}

function createDraft(feature, record = null) {
  const draft = {}
  for (const field of feature.fields) {
    const value = record?.[field.key]
    if (moneyKeys.includes(field.key)) draft[field.key] = value == null ? '' : (value / 100).toFixed(2)
    else if (field.type === 'date') draft[field.key] = value?.slice(0, 10) || ''
    else draft[field.key] = value ?? ''
  }
  draft.status = record?.status || feature.statuses[0]
  draft.notes = record?.notes || ''
  draft.transactionDate = record?.transactionDate?.slice(0, 10) || new Date().toISOString().slice(0, 10)
  draft.paymentMethod = record?.paymentMethod || 'Cash'
  return draft
}

function recordSummary(record) {
  return [
    record.reference,
    record.partyName,
    record.location,
    record.category,
    record.productName && `${record.productName}${record.quantity ? ` · ${record.quantity} ${record.unit || ''}` : ''}`,
    record.materialName && `${record.materialName}${record.materialQuantity ? ` · ${record.materialQuantity} ${record.materialUnit || ''}` : ''}`,
    record.dueDate && `Due ${record.dueDate.slice(0, 10)}`,
  ].filter(Boolean)
}

export default function BusinessOperations() {
  const { session } = useAuth()
  const businessType = session?.shop?.businessType || session?.user?.role || 'retailer'
  const feature = getBusinessFeatures(businessType)
  const [records, setRecords] = useState([])
  const [products, setProducts] = useState([])
  const [draft, setDraft] = useState(() => createDraft(feature))
  const [editingId, setEditingId] = useState('')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [productError, setProductError] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState('')

  const loadRecords = async () => {
    setLoadError('')
    try {
      const result = await apiGet('/api/business-operations')
      setRecords(result.data)
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    apiGet('/api/business-operations')
      .then((result) => { if (active) setRecords(result.data) })
      .catch((error) => { if (active) setLoadError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!['production', 'supply'].includes(feature.operationType)) return
    let active = true
    apiGet('/api/products?limit=100')
      .then((result) => { if (active) setProducts(result.data) })
      .catch((error) => { if (active) setProductError(error.message) })
    return () => { active = false }
  }, [feature.operationType])

  const filteredRecords = useMemo(() => records.filter((record) =>
    `${record.title} ${record.reference} ${record.partyName} ${record.productName} ${record.location} ${record.status}`
      .toLowerCase()
      .includes(search.toLowerCase())
  ), [records, search])

  const openNew = () => {
    setEditingId('')
    setDraft(createDraft(feature))
    setOpen(true)
  }

  const openEdit = (record) => {
    setEditingId(record._id)
    setDraft(createDraft(feature, record))
    setOpen(true)
  }

  const updateDraft = (key, value) => setDraft((current) => ({ ...current, [key]: value }))

  const selectProduct = (key, productId) => {
    const product = products.find((item) => item._id === productId)
    const isMaterial = key === 'materialProductId'
    setDraft((current) => ({
      ...current,
      [key]: productId,
      [isMaterial ? 'materialName' : 'productName']: product?.name || '',
      [isMaterial ? 'materialUnit' : 'unit']: product?.unit || '',
    }))
  }

  const saveRecord = async (event) => {
    event.preventDefault()
    const body = { ...draft }
    const outputProduct = products.find((product) => product._id === draft.productId)
    const materialProduct = products.find((product) => product._id === draft.materialProductId)
    if (outputProduct) {
      body.productName = outputProduct.name
      body.unit = outputProduct.unit
    }
    if (materialProduct) {
      body.materialName = materialProduct.name
      body.materialUnit = materialProduct.unit
    }
    for (const field of feature.fields) {
      if (moneyKeys.includes(field.key)) {
        body[field.key] = Math.round(Number(draft[field.key] || 0) * 100)
      } else if (field.type === 'number') {
        body[field.key] = Number(draft[field.key] || 0)
      }
    }
    if (!Number.isSafeInteger(body.amountPaise || 0) ||
      !Number.isSafeInteger(body.paidPaise || 0) ||
      !Number.isSafeInteger(body.commissionPaise || 0)) {
      setToast('Enter valid amounts with no more than two decimal places.')
      return
    }
    setSaving(true)
    try {
      if (editingId) await apiPatch(`/api/business-operations/${editingId}`, body)
      else await apiPost('/api/business-operations', body)
      setOpen(false)
      setEditingId('')
      setToast(editingId ? 'Business record updated.' : 'Business record created.')
      await loadRecords()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const exportCsv = () => {
    const columns = ['Title', 'Reference', 'Contact', 'Status', 'Product', 'Quantity', 'Location', 'Amount (₹)', 'Paid (₹)', 'Commission (₹)', 'Due date', 'Notes']
    const rows = records.map((record) => [
      record.title,
      record.reference,
      record.partyName,
      record.status,
      record.productName,
      record.quantity,
      record.location,
      (record.amountPaise / 100).toFixed(2),
      (record.paidPaise / 100).toFixed(2),
      (record.commissionPaise / 100).toFixed(2),
      record.dueDate?.slice(0, 10),
      record.notes,
    ])
    const csv = [columns, ...rows]
      .map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))
      .join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${feature.operationType}-records.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const totalTrackedPaise = records.reduce((sum, record) => sum + (record.amountPaise || 0), 0)
  const activeCount = records.filter((record) => !['Completed', 'Cancelled', 'Inactive', 'Retired'].includes(record.status)).length

  return (
    <AppLayout title={feature.operationTitle} subtitle={feature.mainFeature}>
      <div className="space-y-6">
        <PageHeader
          eyebrow={feature.operationLabel}
          title={feature.operationTitle}
          description={feature.operationDescription}
          actions={<div className="flex gap-2">
            <button type="button" onClick={exportCsv} disabled={!records.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-40"><Download size={16} /> Export CSV</button>
            <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2.5 text-sm font-bold text-white"><Plus size={16} /> Add record</button>
          </div>}
        />
        <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          {['production', 'supply'].includes(feature.operationType)
            ? 'Completing a production batch posts finished stock and consumes the selected raw material. Marking a supply Delivered adds its quantity to inventory. Editing a completed record reconciles the stock change.'
            : feature.fields.some((field) => field.key === 'paidPaise')
              ? 'Recorded project, service, or commission receipts are posted to the cashbook. Editing the collected amount updates the linked cashbook entry.'
              : 'These records help organize this workflow without creating extra inventory or cashbook entries.'}
        </div>
        {productError && <p role="alert" className="text-sm text-red-600">{productError}</p>}
        <section className="grid gap-4 sm:grid-cols-3">
          <MetricCard label="Total records" value={records.length.toLocaleString('en-IN')} caption={`Saved ${feature.operationLabel.toLowerCase()} records`} />
          <MetricCard label="Active / in progress" value={activeCount.toLocaleString('en-IN')} caption="Not completed, cancelled, inactive, or retired" />
          <MetricCard label="Tracked value" value={money(totalTrackedPaise)} caption="Informational amount only" />
        </section>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 p-4">
            <label className="flex max-w-md items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5">
              <Search size={16} className="text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${feature.operationLabel.toLowerCase()}`} className="w-full text-sm outline-none" />
            </label>
          </div>
          {loading ? <p className="px-6 py-16 text-center text-sm text-slate-500">Loading business records…</p> : loadError ? (
            <div role="alert" className="px-6 py-12 text-center"><p className="font-semibold text-red-600">{loadError}</p><button type="button" onClick={loadRecords} className="mt-3 text-sm font-bold text-[#159A8A]">Try again</button></div>
          ) : filteredRecords.length ? <div className="divide-y divide-slate-100">
            {filteredRecords.map((record) => {
              const details = recordSummary(record)
              return <article key={record._id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-bold text-[#172B4D]">{record.title}</h2>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusClass[record.status] || 'bg-slate-100 text-slate-700'}`}>{record.status}</span>
                  </div>
                  {details.length > 0 && <p className="mt-1 text-sm text-slate-500">{details.join(' · ')}</p>}
                  {(record.amountPaise > 0 || record.paidPaise > 0 || record.commissionPaise > 0) && <p className="mt-2 text-sm text-slate-700">
                    {record.amountPaise > 0 && <span>Value {money(record.amountPaise)}</span>}
                    {record.paidPaise > 0 && <span> · Paid {money(record.paidPaise)}</span>}
                    {record.commissionPaise > 0 && <span> · Commission {money(record.commissionPaise)}</span>}
                  </p>}
                  {record.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{record.notes}</p>}
                </div>
                <button type="button" onClick={() => openEdit(record)} className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"><Pencil size={14} /> Edit</button>
              </article>
            })}
          </div> : <div className="px-6 py-16 text-center">
            <p className="font-semibold text-slate-700">No {feature.operationLabel.toLowerCase()} records yet.</p>
            <p className="mt-1 text-sm text-slate-500">Add a record to start tracking this workflow.</p>
          </div>}
        </section>
        {open && <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4">
          <form onSubmit={saveRecord} className="my-auto max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#172B4D]">{editingId ? 'Edit business record' : 'Add business record'}</h2>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-400" aria-label="Close form"><X size={18} /></button>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {feature.fields.map((field) => <label key={field.key} className={`text-sm font-semibold text-slate-700 ${field.key === 'notes' ? 'sm:col-span-2' : ''}`}>
                {field.label}
                {field.type === 'product' ? <select required={field.required} value={draft[field.key] || ''} onChange={(event) => selectProduct(field.key, event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal">
                  <option value="">Select a product</option>
                  {products.map((product) => <option key={product._id} value={product._id}>{product.name} · {product.stock} {product.unit || 'piece'} in stock</option>)}
                </select> : <input
                    required={field.required}
                    type={field.type === 'money' || field.type === 'number' ? 'number' : field.type || 'text'}
                    min={field.type === 'money' ? '0' : field.type === 'number' ? '0' : undefined}
                    step={field.type === 'money' ? '0.01' : field.type === 'number' ? '0.001' : undefined}
                    value={draft[field.key] ?? ''}
                    onChange={(event) => updateDraft(field.key, event.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"
                  />}
              </label>)}
              {feature.fields.some((field) => field.key === 'paidPaise') && <>
                <label className="text-sm font-semibold text-slate-700">Payment date<input required type="date" value={draft.transactionDate} onChange={(event) => updateDraft('transactionDate', event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
                <label className="text-sm font-semibold text-slate-700">Payment method<select required value={draft.paymentMethod} onChange={(event) => updateDraft('paymentMethod', event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal">{['Cash', 'UPI', 'Bank', 'Cheque'].map((method) => <option key={method}>{method}</option>)}</select></label>
              </>}
              <label className="text-sm font-semibold text-slate-700">Status<select required value={draft.status} onChange={(event) => updateDraft('status', event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal">{feature.statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
              <label className="text-sm font-semibold text-slate-700 sm:col-span-2">Notes<textarea rows="3" maxLength="1000" value={draft.notes} onChange={(event) => updateDraft('notes', event.target.value)} className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-lg bg-[#172B4D] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add record'}</button>
            </div>
          </form>
        </div>}
      </div>
      <Toast message={toast} />
    </AppLayout>
  )
}
