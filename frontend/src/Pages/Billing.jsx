import { useEffect, useMemo, useState } from 'react'
import { MessageCircle, Plus, Printer, Search, Trash2, X } from 'lucide-react'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import Toast from '../Components/Toast'
import { apiGet, apiPost } from '../api/client'
import { useAuth } from '../contexts/auth-context.js'
import { createWhatsAppUrl } from '../utils/whatsapp.js'

const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const calculateGstPaise = (taxablePaise, gstPercent) => {
  if (!Number.isSafeInteger(taxablePaise) || !Number.isFinite(gstPercent)) return 0
  const rateBasisPoints = BigInt(Math.round(gstPercent * 100))
  return Number((BigInt(taxablePaise) * rateBasisPoints + 5000n) / 10000n)
}
const emptyInvoiceItem = (products) => {
  const product = products.find((item) => item.stock > 0)
  return {
    productId: product?._id || '',
    quantity: '1',
    unitPrice: product ? (product.sellingPricePaise / 100).toFixed(2) : '',
    gstPercent: '0',
  }
}
const emptyPurchaseItem = (products) => ({
  productId: products[0]?._id || '',
  quantity: '1',
  gstPercent: '0',
})

export function BillingPanel({ onTransactionChanged }) {
  const { session } = useAuth()
  const shopName = session?.shop?.name || session?.user?.businessName || 'My Business'
  const [invoices, setInvoices] = useState([])
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [search, setSearch] = useState('')
  const [draftOpen, setDraftOpen] = useState(false)
  const [newProductDialog, setNewProductDialog] = useState(null)
  const [selectedInvoice, setSelectedInvoice] = useState(null)
  const [billType, setBillType] = useState('Customer')
  const [customerId, setCustomerId] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [invoiceItems, setInvoiceItems] = useState([emptyInvoiceItem([])])
  const [purchaseItems, setPurchaseItems] = useState([emptyPurchaseItem([])])
  const [payment, setPayment] = useState('UPI')
  const [purchasePaidAmount, setPurchasePaidAmount] = useState('0')
  const [purchasePaymentMethod, setPurchasePaymentMethod] = useState('Cash')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState('')
  const existingCategories = [...new Map(
    products
      .map((product) => product.category?.trim())
      .filter(Boolean)
      .map((category) => [category.toLowerCase(), category]),
  ).values()]

  const loadData = async () => {
    setLoadError('')
    try {
      const [invoiceResult, customerResult, productResult, supplierResult] = await Promise.all([
        apiGet('/api/invoices?limit=100'),
        apiGet('/api/customers?limit=100'),
        apiGet('/api/products?limit=100'),
        apiGet('/api/suppliers?limit=100'),
      ])
      setInvoices(invoiceResult.data)
      setCustomers(customerResult.data)
      setProducts(productResult.data)
      setSuppliers(supplierResult.data)
      setInvoiceItems((current) => current.length && current[0].productId
        ? current
        : [emptyInvoiceItem(productResult.data)])
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    Promise.all([
      apiGet('/api/invoices?limit=100'),
      apiGet('/api/customers?limit=100'),
      apiGet('/api/products?limit=100'),
      apiGet('/api/suppliers?limit=100'),
    ])
      .then(([invoiceResult, customerResult, productResult, supplierResult]) => {
        if (!active) return
        setInvoices(invoiceResult.data)
        setCustomers(customerResult.data)
        setProducts(productResult.data)
        setSuppliers(supplierResult.data)
        setInvoiceItems((current) => current.length && current[0].productId
          ? current
          : [emptyInvoiceItem(productResult.data)])
      })
      .catch((error) => { if (active) setLoadError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const filtered = useMemo(
    () => invoices.filter((invoice) =>
      `${invoice.reference} ${invoice.customer?.name || 'Walk-in'}`.toLowerCase().includes(search.toLowerCase())
    ),
    [invoices, search],
  )

  const invoiceTotals = useMemo(() => invoiceItems.reduce((totals, item) => {
    const quantity = Number(item.quantity)
    const unitPricePaise = Math.round(Number(item.unitPrice) * 100)
    const gstPercent = Number(item.gstPercent)
    if (!Number.isInteger(quantity) || quantity <= 0 || !Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0 || !Number.isFinite(gstPercent)) {
      return totals
    }
    const taxablePaise = unitPricePaise * quantity
    const gstPaise = calculateGstPaise(taxablePaise, gstPercent)
    return {
      subtotalPaise: totals.subtotalPaise + taxablePaise,
      gstPaise: totals.gstPaise + gstPaise,
      totalPaise: totals.totalPaise + taxablePaise + gstPaise,
    }
  }, { subtotalPaise: 0, gstPaise: 0, totalPaise: 0 }), [invoiceItems])
  const purchaseTotals = purchaseItems.reduce((totals, item) => {
    const product = products.find((entry) => entry._id === item.productId)
    const quantity = Number(item.quantity)
    const gstPercent = Number(item.gstPercent)
    if (!product || !Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(gstPercent)) return totals
    const taxablePaise = product.purchasePricePaise * quantity
    const gstPaise = calculateGstPaise(taxablePaise, gstPercent)
    return {
      subtotalPaise: totals.subtotalPaise + taxablePaise,
      gstPaise: totals.gstPaise + gstPaise,
      totalPaise: totals.totalPaise + taxablePaise + gstPaise,
    }
  }, { subtotalPaise: 0, gstPaise: 0, totalPaise: 0 })
  const purchaseTotalPaise = purchaseTotals.totalPaise
  const selectedCustomer = customers.find((customer) => customer._id === customerId)
  const selectedSupplier = suppliers.find((supplier) => supplier._id === supplierId)

  const openNewProduct = () => setNewProductDialog({
    name: '',
    sku: '',
    category: '',
    purchasePrice: '',
    sellingPrice: '',
    stock: '',
    minimumStock: '0',
    expiry: '',
  })

  const createInventoryProduct = async (event) => {
    event.preventDefault()
    const purchasePricePaise = Math.round(Number(newProductDialog.purchasePrice) * 100)
    const sellingPricePaise = Math.round(Number(newProductDialog.sellingPrice) * 100)
    const stock = billType === 'Customer' ? Number(newProductDialog.stock) : 0
    const minimumStock = Number(newProductDialog.minimumStock || 0)
    if (
      !newProductDialog.name.trim() ||
      !newProductDialog.sku.trim() ||
      !Number.isSafeInteger(purchasePricePaise) ||
      purchasePricePaise < 0 ||
      !Number.isSafeInteger(sellingPricePaise) ||
      sellingPricePaise < 0 ||
      !Number.isSafeInteger(stock) ||
      stock < (billType === 'Customer' ? 1 : 0) ||
      !Number.isSafeInteger(minimumStock) ||
      minimumStock < 0
    ) {
      setToast(billType === 'Customer'
        ? 'Enter a name, SKU, valid prices, and opening stock of at least one.'
        : 'Enter a name, SKU, and valid purchase and selling prices.')
      return
    }

    const enteredCategory = newProductDialog.category.trim()
    const category = existingCategories.find(
      (existing) => existing.toLowerCase() === enteredCategory.toLowerCase(),
    ) || enteredCategory || 'General'
    setSaving(true)
    try {
      const result = await apiPost('/api/products', {
        name: newProductDialog.name.trim(),
        sku: newProductDialog.sku.trim().toUpperCase(),
        category,
        purchasePricePaise,
        sellingPricePaise,
        stock,
        minimumStock,
        expiryDate: newProductDialog.expiry
          ? new Date(`${newProductDialog.expiry}T00:00:00.000Z`).toISOString()
          : null,
      })
      const product = result.data
      setProducts((current) => [...current, product])
      if (billType === 'Customer') {
        const newLine = {
          productId: product._id,
          quantity: '1',
          unitPrice: (product.sellingPricePaise / 100).toFixed(2),
          gstPercent: '0',
        }
        setInvoiceItems((current) => {
          const blankIndex = current.findIndex((item) => !item.productId)
          return blankIndex < 0
            ? [...current, newLine]
            : current.map((item, index) => index === blankIndex ? newLine : item)
        })
      } else {
        const newLine = { productId: product._id, quantity: '1', gstPercent: '0' }
        setPurchaseItems((current) => {
          const blankIndex = current.findIndex((item) => !item.productId)
          return blankIndex < 0
            ? [...current, newLine]
            : current.map((item, index) => index === blankIndex ? newLine : item)
        })
      }
      setNewProductDialog(null)
      setToast('Inventory item created and added to this bill.')
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const updateInvoiceItem = (index, changes) => {
    setInvoiceItems((current) => current.map((item, itemIndex) => {
      if (itemIndex !== index) return item
      if (changes.productId) {
        const selectedProduct = products.find((product) => product._id === changes.productId)
        return {
          ...item,
          ...changes,
          unitPrice: selectedProduct ? (selectedProduct.sellingPricePaise / 100).toFixed(2) : '',
        }
      }
      return { ...item, ...changes }
    }))
  }

  const createInvoice = async (event) => {
    event.preventDefault()
    if (!invoiceItems.length || invoiceItems.some((item) =>
      !item.productId ||
      !Number.isInteger(Number(item.quantity)) ||
      Number(item.quantity) < 1 ||
      !Number.isSafeInteger(Math.round(Number(item.unitPrice) * 100)) ||
      Number(item.unitPrice) < 0 ||
      !Number.isFinite(Number(item.gstPercent)) ||
      Number(item.gstPercent) < 0 ||
      Number(item.gstPercent) > 100
    )) {
      setToast('Check every item name, quantity, unit price, and GST rate.')
      return
    }
    if (payment === 'Credit' && !customerId) {
      setToast('Choose a customer for a credit invoice.')
      return
    }
    setSaving(true)
    try {
      await apiPost('/api/transactions/sale', {
        customerId: customerId || undefined,
        amountPaidPaise: payment === 'Credit' ? 0 : invoiceTotals.totalPaise,
        paymentMethod: payment,
        items: invoiceItems.map((item) => ({
          productId: item.productId,
          quantity: Number(item.quantity),
          unitPricePaise: Math.round(Number(item.unitPrice) * 100),
          gstPercent: Number(item.gstPercent),
        })),
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } })
      setDraftOpen(false)
      setCustomerId('')
      setInvoiceItems([emptyInvoiceItem([])])
      setToast('Invoice created and inventory updated.')
      await loadData()
      await onTransactionChanged?.()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const createSupplierBill = async (event) => {
    event.preventDefault()
    if (!supplierId) {
      setToast('Choose a supplier for this purchase bill.')
      return
    }
    if (!purchaseItems.length || purchaseItems.some((item) =>
      !item.productId ||
      !Number.isInteger(Number(item.quantity)) ||
      Number(item.quantity) < 1 ||
      !Number.isFinite(Number(item.gstPercent)) ||
      Number(item.gstPercent) < 0 ||
      Number(item.gstPercent) > 100
    )) {
      setToast('Choose an item and enter a valid quantity and GST rate for every purchase line.')
      return
    }
    const amountPaidPaise = Math.round(Number(purchasePaidAmount) * 100)
    if (!Number.isSafeInteger(amountPaidPaise) || amountPaidPaise < 0 || amountPaidPaise > purchaseTotalPaise) {
      setToast('Enter a valid payment amount no greater than the purchase total.')
      return
    }
    setSaving(true)
    try {
      await apiPost('/api/transactions/purchase', {
        supplierId,
        amountPaidPaise,
        paymentMethod: amountPaidPaise === 0 ? 'Credit' : purchasePaymentMethod,
        items: purchaseItems.map((item) => ({
          productId: item.productId,
          quantity: Number(item.quantity),
          gstPercent: Number(item.gstPercent),
        })),
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } })
      setDraftOpen(false)
      setSupplierId('')
      setPurchaseItems([emptyPurchaseItem(products)])
      setPurchasePaidAmount('0')
      setToast('Supplier bill recorded and inventory increased.')
      await loadData()
      await onTransactionChanged?.()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const sendInvoiceToWhatsApp = (invoice) => {
    const customer = invoice.customer
    const balanceDuePaise = Math.max(
      invoice.totalPaise - (invoice.returnedPaise || 0) - (invoice.amountPaidPaise || 0),
      0,
    )
    const url = createWhatsAppUrl(
      customer?.phone,
      `Hi ${customer?.name || 'there'}, here are your bill details from ${shopName}:\nInvoice: ${invoice.reference}\nDate: ${(invoice.invoiceDate || invoice.createdAt)?.slice(0, 10)}\nTotal: ${money(invoice.totalPaise)}\nPaid: ${money(invoice.amountPaidPaise || 0)}\nBalance due: ${money(balanceDuePaise)}\nThank you for your business.`,
    )
    if (!url) {
      setToast('A valid customer phone number is required to open WhatsApp.')
      return
    }
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <>
      <div className="space-y-6">
        <PageHeader eyebrow="Billing" title="Customer & supplier bills" description="Create customer sales invoices or record supplier purchase bills. Supplier bills increase inventory and update the supplier balance." actions={<button type="button" onClick={() => setDraftOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2.5 text-sm font-bold text-white"><Plus size={16} /> Create bill</button>} />
        <section className="grid gap-4 sm:grid-cols-3">
          <MetricCard label="Invoice value" value={money(invoices.reduce((sum, item) => sum + item.totalPaise - (item.returnedPaise || 0), 0))} caption="After recorded returns" />
          <MetricCard label="Collected" value={money(invoices.reduce((sum, item) => sum + item.amountPaidPaise, 0))} caption="Received" />
          <MetricCard label="Outstanding" value={money(invoices.reduce((sum, item) => sum + item.totalPaise - (item.returnedPaise || 0) - item.amountPaidPaise, 0))} caption="Awaiting payment" />
        </section>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 p-4"><label className="flex max-w-sm items-center gap-2 rounded-lg border border-slate-200 px-3 py-2"><Search size={16} className="text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search invoices" className="w-full text-sm outline-none" /></label></div>
          {loading ? <p className="px-6 py-16 text-center text-sm text-slate-500">Loading invoices…</p> : loadError ? <div role="alert" className="px-6 py-12 text-center"><p className="font-semibold text-red-600">{loadError}</p><button type="button" onClick={loadData} className="mt-3 text-sm font-bold text-[#159A8A]">Try again</button></div> : filtered.length ? <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Invoice</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Total incl. GST</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((invoice) => <tr key={invoice._id} className="hover:bg-slate-50"><td className="px-5 py-4 font-bold text-[#172B4D]">{invoice.reference}</td><td className="px-4 py-4">{invoice.customer?.name || 'Walk-in customer'}</td><td className="px-4 py-4 text-slate-600">{(invoice.invoiceDate || invoice.createdAt)?.slice(0, 10)}</td><td className="px-4 py-4 font-semibold">{money(invoice.totalPaise)}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${invoice.status === 'Paid' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>{invoice.status}</span></td><td className="px-4 py-4"><div className="flex items-center gap-1"><button type="button" onClick={() => setSelectedInvoice(invoice)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={`Preview ${invoice.reference}`}><Printer size={16} /></button><button type="button" onClick={() => sendInvoiceToWhatsApp(invoice)} disabled={!invoice.customer?.phone} title={!invoice.customer?.phone ? 'No customer phone number on this invoice' : 'Open WhatsApp with bill details'} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-[#11796E] hover:bg-[#E9F5F3] disabled:cursor-not-allowed disabled:opacity-40"><MessageCircle size={15} /> Send to WhatsApp</button></div></td></tr>)}</tbody></table></div> : <p className="px-6 py-16 text-center text-sm text-slate-500">No invoices yet. Create an invoice to get started.</p>}
        </section>

        {draftOpen && <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4"><form onSubmit={billType === 'Customer' ? createInvoice : createSupplierBill} className="my-auto w-full max-w-3xl rounded-xl bg-white p-6 shadow-xl">
          <div className="flex items-center justify-between"><div><h2 className="text-lg font-bold text-[#172B4D]">Create {billType.toLowerCase()} bill</h2><p className="mt-1 text-sm text-slate-500">{billType === 'Customer' ? 'GST is added to the unit price and stock reduces when saved.' : 'Record the supplier purchase, payment, and stock received.'}</p></div><button type="button" onClick={() => setDraftOpen(false)} className="rounded-lg p-2 text-slate-400" aria-label="Close bill form"><X size={18} /></button></div>
          <div className="mt-5 grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
            {['Customer', 'Supplier'].map((type) => <button key={type} type="button" aria-pressed={billType === type} onClick={() => setBillType(type)} className={`rounded-md px-3 py-2 text-sm font-bold ${billType === type ? 'bg-white text-[#172B4D] shadow-sm' : 'text-slate-500'}`}>{type} bill</button>)}
          </div>
          {billType === 'Customer' ? <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 text-sm font-semibold text-slate-700">Customer<select value={customerId} onChange={(event) => setCustomerId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Walk-in customer</option>{customers.map((customer) => <option key={customer._id} value={customer._id}>{customer.name} · {customer.phone}</option>)}</select></label>
            {selectedCustomer ? <div className="sm:col-span-2 rounded-lg bg-slate-50 p-3 text-sm"><p className="font-bold text-[#172B4D]">{selectedCustomer.name}</p><p className="mt-1 text-slate-500">{selectedCustomer.phone || 'No phone number'} · Current outstanding {money(selectedCustomer.outstandingPaise)}</p></div> : null}
            <label className="text-sm font-semibold text-slate-700">Payment method<select value={payment} onChange={(event) => setPayment(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option>Cash</option><option>UPI</option><option>Bank</option><option>Credit</option></select></label>
          </div>
          <div className="mt-5 space-y-3">
            {invoiceItems.map((item, index) => {
              const product = products.find((entry) => entry._id === item.productId)
              const taxablePaise = (Math.round(Number(item.unitPrice) * 100) || 0) * (Number(item.quantity) || 0)
              const gstPaise = calculateGstPaise(taxablePaise, Number(item.gstPercent) || 0)
              return <div key={`invoice-item-${index}`} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(0,2fr)_0.7fr_1fr_0.7fr_auto] sm:items-end">
                <label className="text-xs font-semibold text-slate-600">Item name<select required value={item.productId} onChange={(event) => updateInvoiceItem(index, { productId: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"><option value="">Select inventory item</option>{products.map((entry) => <option key={entry._id} value={entry._id} disabled={entry.stock < 1}>{entry.name} · stock {entry.stock}</option>)}</select></label>
                <label className="text-xs font-semibold text-slate-600">Quantity<input required type="number" min="1" step="1" max={product?.stock || undefined} value={item.quantity} onChange={(event) => updateInvoiceItem(index, { quantity: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                <label className="text-xs font-semibold text-slate-600">Unit price (₹)<input required type="number" min="0" step="0.01" value={item.unitPrice} onChange={(event) => updateInvoiceItem(index, { unitPrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                <label className="text-xs font-semibold text-slate-600">GST %<input required type="number" min="0" max="100" step="0.01" value={item.gstPercent} onChange={(event) => updateInvoiceItem(index, { gstPercent: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                <button type="button" onClick={() => setInvoiceItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={invoiceItems.length === 1} className="flex h-10 items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label={`Remove invoice item ${index + 1}`}><Trash2 size={16} /></button>
                <p className="text-xs text-slate-500 sm:col-span-5">Taxable {money(taxablePaise)} · GST {money(gstPaise)} · Line total {money(taxablePaise + gstPaise)}</p>
              </div>
            })}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setInvoiceItems((current) => [...current, emptyInvoiceItem(products)])} disabled={!products.some((product) => product.stock > 0)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 disabled:opacity-50"><Plus size={15} /> Add bill line</button>
              <button type="button" onClick={openNewProduct} className="inline-flex items-center gap-2 rounded-lg border border-[#159A8A] px-3 py-2 text-sm font-bold text-[#11796E]"><Plus size={15} /> Add inventory item</button>
            </div>
          </div>
          <div className="mt-5 ml-auto max-w-sm space-y-2 rounded-lg bg-slate-50 p-4 text-sm">
            <div className="flex justify-between"><span className="text-slate-600">Subtotal</span><strong>{money(invoiceTotals.subtotalPaise)}</strong></div>
            <div className="flex justify-between"><span className="text-slate-600">GST</span><strong>{money(invoiceTotals.gstPaise)}</strong></div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base"><span className="font-bold text-[#172B4D]">Invoice total</span><strong className="text-[#172B4D]">{money(invoiceTotals.totalPaise)}</strong></div>
          </div>
          </> : <>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="sm:col-span-2 text-sm font-semibold text-slate-700">Supplier<select required value={supplierId} onChange={(event) => setSupplierId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Select supplier</option>{suppliers.map((supplier) => <option key={supplier._id} value={supplier._id}>{supplier.name} · {supplier.phone || 'No phone'}</option>)}</select></label>
              {selectedSupplier ? <div className="sm:col-span-2 rounded-lg bg-slate-50 p-3 text-sm"><p className="font-bold text-[#172B4D]">{selectedSupplier.name}</p><p className="mt-1 text-slate-500">{selectedSupplier.phone || 'No phone number'} · Current outstanding {money(selectedSupplier.outstandingPaise)}</p></div> : null}
            </div>
            <div className="mt-5 space-y-3">
              {purchaseItems.map((item, index) => {
                const product = products.find((entry) => entry._id === item.productId)
                const quantity = Number(item.quantity) || 0
                const taxablePaise = (product?.purchasePricePaise || 0) * quantity
                const gstPaise = calculateGstPaise(taxablePaise, Number(item.gstPercent) || 0)
                const lineTotalPaise = taxablePaise + gstPaise
                return <div key={`purchase-item-${index}`} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(0,2fr)_0.7fr_1fr_0.7fr_auto] sm:items-end">
                  <label className="text-xs font-semibold text-slate-600">Item name<select required value={item.productId} onChange={(event) => setPurchaseItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, productId: event.target.value } : entry))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"><option value="">Select inventory item</option>{products.map((entry) => <option key={entry._id} value={entry._id}>{entry.name}</option>)}</select></label>
                  <label className="text-xs font-semibold text-slate-600">Quantity<input required type="number" min="1" step="1" value={item.quantity} onChange={(event) => setPurchaseItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: event.target.value } : entry))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                  <div className="text-xs font-semibold text-slate-600">Purchase price<p className="mt-1.5 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal">{money(product?.purchasePricePaise || 0)}</p></div>
                  <label className="text-xs font-semibold text-slate-600">GST %<input required type="number" min="0" max="100" step="0.01" value={item.gstPercent} onChange={(event) => setPurchaseItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, gstPercent: event.target.value } : entry))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                  <button type="button" onClick={() => setPurchaseItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={purchaseItems.length === 1} className="flex h-10 items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label={`Remove purchase item ${index + 1}`}><Trash2 size={16} /></button>
                  <p className="text-xs text-slate-500 sm:col-span-5">Taxable {money(taxablePaise)} · GST {money(gstPaise)} · Line total {money(lineTotalPaise)}</p>
                </div>
              })}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setPurchaseItems((current) => [...current, emptyPurchaseItem(products)])} disabled={!products.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 disabled:opacity-50"><Plus size={15} /> Add bill line</button>
                <button type="button" onClick={openNewProduct} className="inline-flex items-center gap-2 rounded-lg border border-[#159A8A] px-3 py-2 text-sm font-bold text-[#11796E]"><Plus size={15} /> Add inventory item</button>
              </div>
            </div>
            <div className="mt-5 ml-auto max-w-sm space-y-3 rounded-lg bg-slate-50 p-4 text-sm">
              <div className="flex justify-between"><span className="text-slate-600">Subtotal</span><strong>{money(purchaseTotals.subtotalPaise)}</strong></div>
              <div className="flex justify-between"><span className="text-slate-600">GST</span><strong>{money(purchaseTotals.gstPaise)}</strong></div>
              <div className="flex justify-between border-b border-slate-200 pb-2"><span className="font-bold text-[#172B4D]">Purchase total</span><strong>{money(purchaseTotalPaise)}</strong></div>
              <label className="block font-semibold text-slate-700">Amount paid now<input type="number" min="0" step="0.01" max={purchaseTotalPaise / 100} value={purchasePaidAmount} onChange={(event) => setPurchasePaidAmount(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-normal" /></label>
              <label className="block font-semibold text-slate-700">Payment method<select value={Number(purchasePaidAmount) > 0 ? purchasePaymentMethod : 'Credit'} disabled={Number(purchasePaidAmount) === 0} onChange={(event) => setPurchasePaymentMethod(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-normal disabled:bg-slate-100"><option value="Credit">Credit</option><option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank</option><option value="Cheque">Cheque</option></select></label>
              <div className="flex justify-between border-t border-slate-200 pt-2"><span className="text-slate-600">Supplier balance added</span><strong>{money(purchaseTotalPaise - (Math.round(Number(purchasePaidAmount) * 100) || 0))}</strong></div>
            </div>
          </>}
          <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setDraftOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button type="submit" disabled={saving || (billType === 'Supplier' && !suppliers.length)} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : billType === 'Customer' ? 'Create invoice' : 'Record supplier bill'}</button></div>
        </form></div>}

        {newProductDialog && <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <form onSubmit={createInventoryProduct} className="my-auto w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between"><div><h2 className="text-lg font-bold text-[#172B4D]">Add inventory item</h2><p className="mt-1 text-sm text-slate-500">The new product will be selected on this bill.</p></div><button type="button" onClick={() => setNewProductDialog(null)} className="rounded-lg p-2 text-slate-400" aria-label="Close new inventory item form"><X size={18} /></button></div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">Product name<input required maxLength="160" value={newProductDialog.name} onChange={(event) => setNewProductDialog({ ...newProductDialog, name: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">SKU<input required maxLength="80" value={newProductDialog.sku} onChange={(event) => setNewProductDialog({ ...newProductDialog, sku: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Category<input list="inventory-categories" value={newProductDialog.category} onChange={(event) => setNewProductDialog({ ...newProductDialog, category: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /><datalist id="inventory-categories">{existingCategories.map((category) => <option key={category} value={category} />)}</datalist><span className="mt-1 block text-xs font-normal text-slate-500">Select an existing category to reuse it, or enter a new one.</span></label>
              <label className="text-sm font-semibold text-slate-700">Expiry date<input type="date" value={newProductDialog.expiry} onChange={(event) => setNewProductDialog({ ...newProductDialog, expiry: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Purchase price<input required type="number" min="0" step="0.01" value={newProductDialog.purchasePrice} onChange={(event) => setNewProductDialog({ ...newProductDialog, purchasePrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Selling price<input required type="number" min="0" step="0.01" value={newProductDialog.sellingPrice} onChange={(event) => setNewProductDialog({ ...newProductDialog, sellingPrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              {billType === 'Customer'
                ? <label className="text-sm font-semibold text-slate-700">Opening stock<input required type="number" min="1" step="1" value={newProductDialog.stock} onChange={(event) => setNewProductDialog({ ...newProductDialog, stock: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /><span className="mt-1 block text-xs font-normal text-slate-500">Enter stock available to sell on this invoice.</span></label>
                : <p className="self-center rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">Opening stock is 0. The supplier bill will add the purchased quantity to inventory.</p>}
              <label className="text-sm font-semibold text-slate-700">Minimum stock<input type="number" min="0" step="1" value={newProductDialog.minimumStock} onChange={(event) => setNewProductDialog({ ...newProductDialog, minimumStock: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            </div>
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setNewProductDialog(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save and add to bill'}</button></div>
          </form>
        </div>}

        {selectedInvoice && <div className="invoice-print fixed inset-0 z-[100] overflow-y-auto bg-slate-950/40 p-4 sm:p-8">
          <article className="mx-auto max-w-3xl bg-white p-6 shadow-xl sm:p-10">
            <div className="flex items-start justify-between border-b border-slate-300 pb-5">
              <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Bill / Tax Invoice</p><h2 className="mt-2 text-2xl font-bold text-[#172B4D]">{session?.user?.name || shopName}</h2><p className="mt-1 text-sm text-slate-500">Invoice {selectedInvoice.reference}</p></div>
              <button type="button" onClick={() => setSelectedInvoice(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Close invoice preview"><X size={18} /></button>
            </div>
            <div className="grid gap-4 py-5 text-sm sm:grid-cols-2"><p><span className="text-slate-500">Bill to</span><br /><strong>{selectedInvoice.customer?.name || 'Walk-in customer'}</strong></p><p className="sm:text-right"><span className="text-slate-500">Invoice date</span><br /><strong>{(selectedInvoice.invoiceDate || selectedInvoice.createdAt)?.slice(0, 10)}</strong></p></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="border-y border-slate-300 text-xs uppercase text-slate-500"><tr><th className="py-3 pr-3">Item</th><th className="px-2 py-3 text-right">Qty</th><th className="px-2 py-3 text-right">Price</th><th className="px-2 py-3 text-right">GST</th><th className="px-2 py-3 text-right">Tax</th><th className="py-3 pl-2 text-right">Total</th></tr></thead>
                <tbody className="divide-y divide-slate-200">{selectedInvoice.items.map((item, index) => {
                  const taxable = item.taxablePaise ?? item.unitPricePaise * item.quantity
                  const tax = item.gstPaise || 0
                  return <tr key={`${item.product?._id || item.product}-${index}`}><td className="py-3 pr-3 font-semibold">{item.name || item.product?.name || 'Item'}</td><td className="px-2 py-3 text-right">{item.quantity}</td><td className="px-2 py-3 text-right">{money(item.unitPricePaise)}</td><td className="px-2 py-3 text-right">{item.gstPercent || 0}%</td><td className="px-2 py-3 text-right">{money(tax)}</td><td className="py-3 pl-2 text-right font-semibold">{money(item.lineTotalPaise ?? taxable + tax)}</td></tr>
                })}</tbody>
              </table>
            </div>
            <div className="ml-auto mt-5 max-w-xs space-y-2 text-sm"><div className="flex justify-between"><span>Subtotal</span><strong>{money(selectedInvoice.subtotalPaise)}</strong></div><div className="flex justify-between"><span>GST</span><strong>{money(selectedInvoice.gstPaise || 0)}</strong></div><div className="flex justify-between border-t border-slate-300 pt-2 text-base"><strong>Total</strong><strong>{money(selectedInvoice.totalPaise)}</strong></div>{(selectedInvoice.returnedPaise || 0) > 0 && <div className="flex justify-between text-amber-700"><span>Returned</span><span>− {money(selectedInvoice.returnedPaise)}</span></div>}<div className="flex justify-between text-slate-600"><span>Paid</span><span>{money(selectedInvoice.amountPaidPaise || 0)}</span></div><div className="flex justify-between font-bold"><span>Balance due</span><span>{money(selectedInvoice.totalPaise - (selectedInvoice.returnedPaise || 0) - (selectedInvoice.amountPaidPaise || 0))}</span></div></div>
            <p className="mt-10 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">Thank you for your business.</p>
            <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setSelectedInvoice(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Close</button><button type="button" onClick={() => sendInvoiceToWhatsApp(selectedInvoice)} disabled={!selectedInvoice.customer?.phone} title={!selectedInvoice.customer?.phone ? 'No customer phone number on this invoice' : 'Open WhatsApp with bill details'} className="inline-flex items-center gap-2 rounded-lg bg-[#159A8A] px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><MessageCircle size={15} /> Send to WhatsApp</button><button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white"><Printer size={15} /> Print bill</button></div>
          </article>
        </div>}
      </div>
      <Toast message={toast} />
    </>
  )
}

export default BillingPanel
