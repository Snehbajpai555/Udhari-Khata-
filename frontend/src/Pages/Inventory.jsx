import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Package, Pencil, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import Toast from '../Components/Toast'
import { apiGet, apiPatch, apiPost } from '../api/client'
import { isValidUnitQuantity, PRODUCT_UNIT_OPTIONS } from '../utils/productUnits.js'
import { useAuth } from '../contexts/auth-context.js'
import { getBusinessFeatures } from '../utils/businessTypes.js'

const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const mapProduct = (product) => ({
  ...product,
  unit: product.unit || 'piece',
  purchasePrice: product.purchasePricePaise,
  sellingPrice: product.sellingPricePaise,
  expiry: product.expiryDate?.slice(0, 10) || '—',
})

export default function Inventory() {
  const { session } = useAuth()
  const businessType = session?.shop?.businessType || session?.user?.role || 'retailer'
  const businessFeature = getBusinessFeatures(businessType)
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [adjustment, setAdjustment] = useState(null)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState('')

  const loadProducts = async () => {
    setLoadError('')
    try {
      const result = await apiGet('/api/products?limit=100')
      setProducts(result.data.map(mapProduct))
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    apiGet('/api/products?limit=100')
      .then((result) => { if (active) setProducts(result.data.map(mapProduct)) })
      .catch((error) => { if (active) setLoadError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 2400)
    return () => clearTimeout(timer)
  }, [toast])

  const filtered = useMemo(() => products.filter((product) =>
    (!lowOnly || product.stock <= product.minimumStock) &&
    `${product.name} ${product.unit} ${product.category}`.toLowerCase().includes(search.toLowerCase())
  ), [lowOnly, products, search])

  const openAdd = () => setDialog({ id: null, name: '', unit: 'piece', category: '', purchasePrice: '', sellingPrice: '', stock: '', minimumStock: '', expiry: '' })
  const openEdit = (product) => setDialog({
    id: product._id,
    name: product.name,
    unit: product.unit,
    category: product.category,
    purchasePrice: (product.purchasePricePaise / 100).toFixed(2),
    sellingPrice: (product.sellingPricePaise / 100).toFixed(2),
    minimumStock: String(product.minimumStock),
    expiry: product.expiryDate?.slice(0, 10) || '',
  })

  const saveProduct = async (event) => {
    event.preventDefault()
    if (!dialog.name.trim() || !dialog.unit) {
      setToast('Enter a product name and choose a unit.')
      return
    }
    if (!isValidUnitQuantity(Number(dialog.minimumStock || 0), dialog.unit)) {
      setToast('Minimum stock must match the selected unit.')
      return
    }
    if (!dialog.id && !isValidUnitQuantity(Number(dialog.stock || 0), dialog.unit)) {
      setToast('Opening stock must match the selected unit.')
      return
    }
    const body = {
      name: dialog.name.trim(),
      unit: dialog.unit,
      category: dialog.category.trim() || 'General',
      purchasePricePaise: Math.round(Number(dialog.purchasePrice || 0) * 100),
      sellingPricePaise: Math.round(Number(dialog.sellingPrice || 0) * 100),
      minimumStock: Math.max(Number(dialog.minimumStock || 0), 0),
      expiryDate: dialog.expiry ? new Date(`${dialog.expiry}T00:00:00.000Z`).toISOString() : null,
    }
    if (!dialog.id) body.stock = Math.max(Number(dialog.stock || 0), 0)
    setSaving(true)
    try {
      if (dialog.id) await apiPatch(`/api/products/${dialog.id}`, body)
      else await apiPost('/api/products', body)
      setDialog(null)
      setToast(dialog.id ? 'Product updated.' : 'Product added.')
      await loadProducts()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const saveAdjustment = async (event) => {
    event.preventDefault()
    const quantity = Number(adjustment.quantity)
    if (!Number.isFinite(quantity) || quantity === 0) {
      setToast('Enter a valid non-zero stock quantity.')
      return
    }
    if (!isValidUnitQuantity(Math.abs(quantity), adjustment.product.unit)) {
      setToast(`Enter a stock quantity that matches ${adjustment.product.unit}.`)
      return
    }
    if (adjustment.product.stock + quantity < 0) {
      setToast('Stock cannot be adjusted below zero.')
      return
    }
    if (!adjustment.reason.trim()) {
      setToast('Enter a reason for the stock adjustment.')
      return
    }
    setSaving(true)
    try {
      await apiPost(`/api/products/${adjustment.product._id}/adjust`, {
        quantity,
        reason: adjustment.reason.trim(),
      })
      setAdjustment(null)
      setToast('Stock adjustment recorded.')
      await loadProducts()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppLayout title={businessFeature.inventoryTitle} subtitle={businessFeature.mainFeature}>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Stock management"
          title={businessFeature.inventoryTitle}
          description={`Monitor stock levels and restocking requirements for ${businessFeature.mainFeature.toLowerCase()}.`}
          actions={
            <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#243D66]">
              <Plus size={16} /> Add product
            </button>
          }
        />

        <section className="grid gap-4 sm:grid-cols-3">
          <MetricCard label="Products" value={String(products.length)} caption="Across all categories" icon={Package} />
          <MetricCard label="Low stock" value={String(products.filter((item) => item.stock <= item.minimumStock).length)} caption="Needs attention" />
          <MetricCard label="Inventory value" value={money(products.reduce((sum, item) => sum + Math.round(item.purchasePrice * item.stock), 0))} caption="At purchase cost" />
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 sm:max-w-sm">
              <Search size={16} className="text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search product, category or unit" className="w-full text-sm outline-none" />
            </label>
            <button type="button" onClick={() => setLowOnly((value) => !value)} aria-pressed={lowOnly} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${lowOnly ? 'border-[#159A8A] bg-[#E9F5F3] text-[#159A8A]' : 'border-slate-200 text-slate-600'}`}>
              <SlidersHorizontal size={15} /> Low stock
            </button>
          </div>

          {loading ? <div className="px-6 py-16 text-center text-sm text-slate-500">Loading inventory…</div> : loadError ? (
            <div role="alert" className="px-6 py-12 text-center"><p className="font-semibold text-red-600">{loadError}</p><button type="button" onClick={loadProducts} className="mt-3 text-sm font-bold text-[#159A8A]">Try again</button></div>
          ) : filtered.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr><th className="px-5 py-3">Product</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Purchase / unit</th><th className="px-4 py-3">Selling / unit</th><th className="px-4 py-3">Stock</th><th className="px-4 py-3">Expiry</th><th className="px-5 py-3 text-right">Actions</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((product) => (
                    <tr key={product._id} className="hover:bg-slate-50">
                      <td className="px-5 py-4"><p className="font-bold text-[#172B4D]">{product.name}</p><p className="mt-0.5 text-xs text-slate-400">Measured in {product.unit}</p></td>
                      <td className="px-4 py-4 text-slate-600">{product.category}</td>
                      <td className="px-4 py-4">{money(product.purchasePrice)}</td>
                      <td className="px-4 py-4">{money(product.sellingPrice)}</td>
                      <td className="px-4 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${product.stock <= product.minimumStock ? 'bg-red-50 text-red-600' : 'bg-[#E9F5F3] text-[#159A8A]'}`}>{product.stock} {product.unit}</span>
                      </td>
                      <td className="px-4 py-4 text-slate-600">{product.expiry}</td>
                      <td className="px-5 py-4"><div className="flex justify-end gap-1">
                        <button type="button" onClick={() => openEdit(product)} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100" aria-label={`Edit ${product.name}`}><Pencil size={14} /> Edit</button>
                        <button type="button" onClick={() => setAdjustment({ product, quantity: '', reason: '' })} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100" aria-label={`Adjust stock for ${product.name}`}><ArrowLeftRight size={14} /> Adjust stock</button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-6 py-16 text-center"><p className="font-bold text-[#172B4D]">No products found</p><button type="button" onClick={() => { setSearch(''); setLowOnly(false) }} className="mt-2 text-sm font-bold text-[#159A8A]">Clear filters</button></div>
          )}
        </section>

        {dialog && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4">
            <form onSubmit={saveProduct} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
              <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#172B4D]">{dialog.id ? 'Edit product' : 'Add product'}</h2><button type="button" onClick={() => setDialog(null)} className="rounded-lg p-2 text-slate-400" aria-label="Close product form"><X size={18} /></button></div>
              {dialog.id && <p className="mt-2 text-xs text-slate-500">Use Adjust stock to change quantity. Product edits do not alter stock.</p>}
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">Product name<input required value={dialog.name} onChange={(event) => setDialog({ ...dialog, name: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
                <label className="text-sm font-semibold text-slate-700">Measuring unit<select required disabled={Boolean(dialog.id)} value={dialog.unit} onChange={(event) => setDialog({ ...dialog, unit: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal">{PRODUCT_UNIT_OPTIONS.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select>{dialog.id && <span className="mt-1 block text-xs font-normal text-slate-500">The unit is fixed after creation to preserve stock and transaction history.</span>}</label>
                <label className="text-sm font-semibold text-slate-700">Category<input value={dialog.category} onChange={(event) => setDialog({ ...dialog, category: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
                <label className="text-sm font-semibold text-slate-700">Expiry<input type="date" value={dialog.expiry} onChange={(event) => setDialog({ ...dialog, expiry: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
                <label className="text-sm font-semibold text-slate-700">Purchase price (₹ / {dialog.unit})<input type="number" min="0" step="0.01" value={dialog.purchasePrice} onChange={(event) => setDialog({ ...dialog, purchasePrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
                <label className="text-sm font-semibold text-slate-700">Selling price (₹ / {dialog.unit})<input type="number" min="0" step="0.01" value={dialog.sellingPrice} onChange={(event) => setDialog({ ...dialog, sellingPrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
                {!dialog.id && <label className="text-sm font-semibold text-slate-700">Opening stock ({dialog.unit})<input type="number" min="0" step={['piece', 'pack', 'box'].includes(dialog.unit) ? '1' : 'any'} value={dialog.stock} onChange={(event) => setDialog({ ...dialog, stock: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>}
                <label className="text-sm font-semibold text-slate-700">Minimum stock ({dialog.unit})<input type="number" min="0" step={['piece', 'pack', 'box'].includes(dialog.unit) ? '1' : 'any'} value={dialog.minimumStock} onChange={(event) => setDialog({ ...dialog, minimumStock: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : dialog.id ? 'Save product' : 'Add product'}</button>
              </div>
            </form>
          </div>
        )}
        {adjustment && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4">
          <form onSubmit={saveAdjustment} className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#172B4D]">Adjust stock</h2><button type="button" onClick={() => setAdjustment(null)} className="rounded-lg p-2 text-slate-400" aria-label="Close stock adjustment"><X size={18} /></button></div>
            <p className="mt-2 text-sm font-semibold text-slate-700">{adjustment.product.name}</p>
            <p className="mt-1 text-sm text-slate-500">Current stock: {adjustment.product.stock} {adjustment.product.unit}. Use a positive number to add stock or a negative number to remove it.</p>
            <div className="mt-5 space-y-4">
              <label className="block text-sm font-semibold text-slate-700">Quantity change ({adjustment.product.unit})<input required type="number" step={['piece', 'pack', 'box'].includes(adjustment.product.unit) ? '1' : 'any'} value={adjustment.quantity} onChange={(event) => setAdjustment({ ...adjustment, quantity: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="block text-sm font-semibold text-slate-700">Reason<input required maxLength="300" value={adjustment.reason} onChange={(event) => setAdjustment({ ...adjustment, reason: event.target.value })} placeholder="e.g. Stock count correction" className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              {Number.isFinite(Number(adjustment.quantity)) && Number(adjustment.quantity) !== 0 && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">New stock: {adjustment.product.stock + Number(adjustment.quantity)} {adjustment.product.unit}</p>}
            </div>
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setAdjustment(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save adjustment'}</button></div>
          </form>
        </div>}
      </div>
      <Toast message={toast} />
    </AppLayout>
  )
}
