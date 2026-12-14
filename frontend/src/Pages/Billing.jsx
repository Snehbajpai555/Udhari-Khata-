import { useEffect, useMemo, useState } from 'react'
import { MessageCircle, Plus, Printer, Search, Trash2, X } from 'lucide-react'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import Toast from '../Components/Toast'
import { apiGet, apiPost } from '../api/client'
import { useAuth } from '../contexts/auth-context.js'
import { createWhatsAppUrl } from '../utils/whatsapp.js'
=======
import {
  compatibleUnits,
  convertUnitQuantity,
  isValidUnitQuantity,
  PRODUCT_UNIT_OPTIONS,
} from '../utils/productUnits.js'
const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const localDate = (date = new Date()) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
const loadAllPages = async (path) => {
  const firstPage = await apiGet(`${path}?page=1&limit=100`)
  const laterPages = await Promise.all(
    Array.from({ length: Math.max((firstPage.pagination?.pages || 1) - 1, 0) }, (_, index) =>
      apiGet(`${path}?page=${index + 2}&limit=100`)
    ),
  )
  return [firstPage, ...laterPages].flatMap((page) => page.data)
}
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
    unit: product?.unit || 'piece',
    unitPrice: product ? (product.sellingPricePaise / 100).toFixed(2) : '',
    gstPercent: '0',
  }
}
const emptyPurchaseItem = (products) => ({
  productId: products[0]?._id || '',
  quantity: '1',
  unit: products[0]?.unit || 'piece',
  gstPercent: '0',
})
const stockQuantity = (quantity, enteredUnit, product) => {
  const productUnit = product?.unit || 'piece'
  return convertUnitQuantity(Number(quantity), enteredUnit || productUnit, productUnit)
}
const billQuantityIsValid = (quantity, enteredUnit, product) => {
  const parsedQuantity = Number(quantity)
  const normalizedQuantity = stockQuantity(parsedQuantity, enteredUnit, product)
  return parsedQuantity > 0 &&
    isValidUnitQuantity(parsedQuantity, enteredUnit || product.unit || 'piece') &&
    Number.isFinite(normalizedQuantity) &&
    isValidUnitQuantity(normalizedQuantity, product.unit || 'piece')
}
const quantityStep = (unit) => ['piece', 'pack', 'box'].includes(unit) ? '1' : 'any'
const productUnitLabel = (product) => product?.unit || 'piece'

export function BillingPanel({ onTransactionChanged }) {
  const { session } = useAuth()
  const shopName = session?.shop?.name || session?.user?.businessName || 'My Business'
  const [invoices, setInvoices] = useState([])
  const [vouchers, setVouchers] = useState([])
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [search, setSearch] = useState('')
  const [draftOpen, setDraftOpen] = useState(false)
  const [voucherDraftOpen, setVoucherDraftOpen] = useState(false)
  const [newProductDialog, setNewProductDialog] = useState(null)
  const [selectedInvoice, setSelectedInvoice] = useState(null)
  const [selectedVoucher, setSelectedVoucher] = useState(null)
  const [voucherDate, setVoucherDate] = useState(() => localDate())
  const [voucherNumber, setVoucherNumber] = useState('')
  const [voucherType, setVoucherType] = useState('Sale')
  const [voucherPartyKey, setVoucherPartyKey] = useState('')
  const [voucherAmount, setVoucherAmount] = useState('')
  const [voucherNarration, setVoucherNarration] = useState('')
  const [billType, setBillType] = useState('Customer')
  const [customerId, setCustomerId] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [invoiceItems, setInvoiceItems] = useState([emptyInvoiceItem([])])
  const [invoicePaidAmount, setInvoicePaidAmount] = useState(null)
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
      const [invoiceResult, voucherResult, customerList, productResult, supplierList] = await Promise.all([
        apiGet('/api/invoices?limit=100'),
        apiGet('/api/vouchers?limit=100'),
        loadAllPages('/api/customers'),
        apiGet('/api/products?limit=100'),
        loadAllPages('/api/suppliers'),
      ])
      setInvoices(invoiceResult.data)
      setVouchers(voucherResult.data)
      setCustomers(customerList)
      setProducts(productResult.data)
      setSuppliers(supplierList)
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
      apiGet('/api/vouchers?limit=100'),
      loadAllPages('/api/customers'),
      apiGet('/api/products?limit=100'),
      loadAllPages('/api/suppliers'),
    ])
      .then(([invoiceResult, voucherResult, customerList, productResult, supplierList]) => {
        if (!active) return
        setInvoices(invoiceResult.data)
        setVouchers(voucherResult.data)
        setCustomers(customerList)
        setProducts(productResult.data)
        setSuppliers(supplierList)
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
    const product = products.find((entry) => entry._id === item.productId)
    const quantity = product ? stockQuantity(item.quantity, item.unit, product) : Number(item.quantity)
    const unitPricePaise = Math.round(Number(item.unitPrice) * 100)
    const gstPercent = Number(item.gstPercent)
    if (!product || !billQuantityIsValid(item.quantity, item.unit, product) ||
      !Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0 || !Number.isFinite(gstPercent)) {
      return totals
    }
    const taxablePaise = Math.round(unitPricePaise * quantity)
    const gstPaise = calculateGstPaise(taxablePaise, gstPercent)
    return {
      subtotalPaise: totals.subtotalPaise + taxablePaise,
      gstPaise: totals.gstPaise + gstPaise,
      totalPaise: totals.totalPaise + taxablePaise + gstPaise,
    }
  }, { subtotalPaise: 0, gstPaise: 0, totalPaise: 0 }), [invoiceItems, products])
  const invoiceAmountPaidPaise = invoicePaidAmount === null
    ? invoiceTotals.totalPaise
    : Math.round(Number(invoicePaidAmount) * 100)
  const purchaseTotals = purchaseItems.reduce((totals, item) => {
    const product = products.find((entry) => entry._id === item.productId)
    const quantity = Number(item.quantity)
    const gstPercent = Number(item.gstPercent)
    const normalizedQuantity = product ? stockQuantity(item.quantity, item.unit, product) : quantity
    if (!product || !billQuantityIsValid(item.quantity, item.unit, product) || !Number.isFinite(gstPercent)) return totals
    const taxablePaise = Math.round(product.purchasePricePaise * normalizedQuantity)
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
  const voucherParties = [
    ...customers.map((party) => ({ ...party, partyType: 'Debtor' })),
    ...suppliers.map((party) => ({ ...party, partyType: 'Creditor' })),
  ]
  const selectedVoucherParty = voucherParties.find((party) => `${party.partyType}:${party._id}` === voucherPartyKey)

  const openNewProduct = () => setNewProductDialog({
    name: '',
    category: '',
    unit: 'piece',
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
      !newProductDialog.unit ||
      !Number.isSafeInteger(purchasePricePaise) ||
      purchasePricePaise < 0 ||
      !Number.isSafeInteger(sellingPricePaise) ||
      sellingPricePaise < 0 ||
      !Number.isFinite(stock) ||
      stock < (billType === 'Customer' ? Number.EPSILON : 0) ||
      !isValidUnitQuantity(stock, newProductDialog.unit) ||
      !Number.isFinite(minimumStock) ||
      minimumStock < 0 ||
      !isValidUnitQuantity(minimumStock, newProductDialog.unit)
    ) {
      setToast(billType === 'Customer'
        ? 'Enter a name, valid prices, and opening stock in the selected unit.'
        : 'Enter a name, valid prices, and minimum stock in the selected unit.')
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
        unit: newProductDialog.unit,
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
          unit: product.unit || 'piece',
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
        const newLine = { productId: product._id, quantity: '1', unit: product.unit || 'piece', gstPercent: '0' }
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
          unit: selectedProduct?.unit || 'piece',
          unitPrice: selectedProduct ? (selectedProduct.sellingPricePaise / 100).toFixed(2) : '',
        }
      }
      return { ...item, ...changes }
    }))
  }

  const openVoucherDraft = () => {
    setVoucherDate(localDate())
    setVoucherNumber('')
    setVoucherType('Sale')
    setVoucherPartyKey('')
    setVoucherAmount('')
    setVoucherNarration('')
    setVoucherDraftOpen(true)
  }

  const createVoucher = async (event) => {
    event.preventDefault()
    const amountPaise = Math.round(Number(voucherAmount) * 100)
    if (!voucherDate || !voucherNumber.trim() || !selectedVoucherParty ||
      !Number.isSafeInteger(amountPaise) || amountPaise < 1) {
      setToast('Enter a voucher number, choose a party, and enter an amount greater than zero.')
      return
    }
    setSaving(true)
    try {
      await apiPost('/api/vouchers', {
        voucherDate: new Date(`${voucherDate}T00:00:00.000Z`).toISOString(),
        reference: voucherNumber.trim(),
        voucherType,
        partyType: selectedVoucherParty.partyType,
        partyId: selectedVoucherParty._id,
        amountPaise,
        narration: voucherNarration.trim(),
      })
      setVoucherDraftOpen(false)
      setToast('Voucher saved.')
      await loadData()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const createInvoice = async (event) => {
    event.preventDefault()
    if (!invoiceItems.length || invoiceItems.some((item) =>
      !item.productId ||
      !products.some((product) => product._id === item.productId && billQuantityIsValid(item.quantity, item.unit, product)) ||
      !Number.isSafeInteger(Math.round(Number(item.unitPrice) * 100)) ||
      Number(item.unitPrice) < 0 ||
      !Number.isFinite(Number(item.gstPercent)) ||
      Number(item.gstPercent) < 0 ||
      Number(item.gstPercent) > 100
    )) {
      setToast('Check every item name, quantity, unit price, and GST rate.')
      return
    }
    if (!Number.isSafeInteger(invoiceAmountPaidPaise) ||
      invoiceAmountPaidPaise < 0 ||
      invoiceAmountPaidPaise > invoiceTotals.totalPaise) {
      setToast('Enter a valid payment amount no greater than the invoice total.')
      return
    }
    if (invoiceAmountPaidPaise < invoiceTotals.totalPaise && !customerId) {
      setToast('Choose a customer before billing an unpaid amount.')
      return
    }
    setSaving(true)
    try {
      await apiPost('/api/transactions/sale', {
        customerId: customerId || undefined,
        amountPaidPaise: invoiceAmountPaidPaise,
        paymentMethod: invoiceAmountPaidPaise === 0 ? 'Credit' : payment,
        items: invoiceItems.map((item) => ({
          productId: item.productId,
          quantity: stockQuantity(
            item.quantity,
            item.unit,
            products.find((product) => product._id === item.productId),
          ),
          unit: productUnitLabel(products.find((product) => product._id === item.productId)),
          unitPricePaise: Math.round(Number(item.unitPrice) * 100),
          gstPercent: Number(item.gstPercent),
        })),
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } })
      setDraftOpen(false)
      setCustomerId('')
      setInvoicePaidAmount(null)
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
      !products.some((product) => product._id === item.productId && billQuantityIsValid(item.quantity, item.unit, product)) ||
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
          quantity: stockQuantity(
            item.quantity,
            item.unit,
            products.find((product) => product._id === item.productId),
          ),
          unit: productUnitLabel(products.find((product) => product._id === item.productId)),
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
        <PageHeader eyebrow="Billing" title="Customer & supplier bills" description="Create a product invoice or supplier bill, or record a voucher for a debtor or creditor." actions={<div className="flex flex-wrap gap-2"><button type="button" onClick={() => setDraftOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2.5 text-sm font-bold text-white"><Plus size={16} /> Create invoice / bill</button><button type="button" onClick={openVoucherDraft} className="inline-flex items-center gap-2 rounded-lg border border-[#172B4D] bg-white px-4 py-2.5 text-sm font-bold text-[#172B4D]"><Plus size={16} /> Add voucher</button></div>} />
        <section className="grid gap-4 sm:grid-cols-3">
          <MetricCard label="Invoice value" value={money(invoices.reduce((sum, item) => sum + item.totalPaise - (item.returnedPaise || 0), 0))} caption="After recorded returns" />
          <MetricCard label="Collected" value={money(invoices.reduce((sum, item) => sum + item.amountPaidPaise, 0))} caption="Received" />
          <MetricCard label="Outstanding" value={money(invoices.reduce((sum, item) => sum + item.totalPaise - (item.returnedPaise || 0) - item.amountPaidPaise, 0))} caption="Awaiting payment" />
        </section>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 p-4"><label className="flex max-w-sm items-center gap-2 rounded-lg border border-slate-200 px-3 py-2"><Search size={16} className="text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search invoices" className="w-full text-sm outline-none" /></label></div>
          {loading ? <p className="px-6 py-16 text-center text-sm text-slate-500">Loading invoices…</p> : loadError ? <div role="alert" className="px-6 py-12 text-center"><p className="font-semibold text-red-600">{loadError}</p><button type="button" onClick={loadData} className="mt-3 text-sm font-bold text-[#159A8A]">Try again</button></div> : filtered.length ? <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Invoice</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Total incl. GST</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((invoice) => <tr key={invoice._id} className="hover:bg-slate-50"><td className="px-5 py-4 font-bold text-[#172B4D]">{invoice.reference}</td><td className="px-4 py-4">{invoice.customer?.name || 'Walk-in customer'}</td><td className="px-4 py-4 text-slate-600">{(invoice.invoiceDate || invoice.createdAt)?.slice(0, 10)}</td><td className="px-4 py-4 font-semibold">{money(invoice.totalPaise)}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${invoice.status === 'Paid' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>{invoice.status}</span></td><td className="px-4 py-4"><div className="flex items-center gap-1"><button type="button" onClick={() => setSelectedInvoice(invoice)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={`Preview ${invoice.reference}`}><Printer size={16} /></button><button type="button" onClick={() => sendInvoiceToWhatsApp(invoice)} disabled={!invoice.customer?.phone} title={!invoice.customer?.phone ? 'No customer phone number on this invoice' : 'Open WhatsApp with bill details'} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-[#11796E] hover:bg-[#E9F5F3] disabled:cursor-not-allowed disabled:opacity-40"><MessageCircle size={15} /> Send to WhatsApp</button></div></td></tr>)}</tbody></table></div> : <p className="px-6 py-16 text-center text-sm text-slate-500">No invoices yet. Create an invoice to get started.</p>}
        </section>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4"><h2 className="font-bold text-[#172B4D]">Vouchers</h2><p className="mt-1 text-sm text-slate-500">Voucher records for debtors and creditors.</p></div>
          {vouchers.length ? <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Voucher number</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Party</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Narration</th><th className="px-4 py-3">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{vouchers.map((voucher) => <tr key={voucher._id} className="hover:bg-slate-50"><td className="px-5 py-4 font-bold text-[#172B4D]">{voucher.reference}</td><td className="px-4 py-4 text-slate-600">{voucher.voucherDate?.slice(0, 10)}</td><td className="px-4 py-4">{voucher.voucherType || '—'}</td><td className="px-4 py-4">{voucher.partyType ? `${voucher.partyType}: ${voucher.partyName}` : '—'}</td><td className="px-4 py-4 font-semibold">{money(voucher.amountPaise)}</td><td className="px-4 py-4">{voucher.narration || '—'}</td><td className="px-4 py-4"><button type="button" onClick={() => setSelectedVoucher(voucher)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={`Preview ${voucher.reference}`}><Printer size={16} /></button></td></tr>)}</tbody></table></div> : <p className="px-6 py-10 text-center text-sm text-slate-500">No vouchers recorded yet. Add one for a debtor or creditor.</p>}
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
            <label className="text-sm font-semibold text-slate-700">Payment method<select value={payment} onChange={(event) => setPayment(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option>Cash</option><option>UPI</option><option>Bank</option></select></label>
          </div>
          <div className="mt-5 space-y-3">
            {invoiceItems.map((item, index) => {
              const product = products.find((entry) => entry._id === item.productId)
              const normalizedQuantity = product ? stockQuantity(item.quantity, item.unit, product) : 0
              const taxablePaise = Math.round((Math.round(Number(item.unitPrice) * 100) || 0) * normalizedQuantity)
              const gstPaise = calculateGstPaise(taxablePaise, Number(item.gstPercent) || 0)
              return <div key={`invoice-item-${index}`} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(0,2fr)_0.7fr_0.8fr_1fr_0.7fr_auto] sm:items-end">
                <label className="text-xs font-semibold text-slate-600">Item name<select required value={item.productId} onChange={(event) => updateInvoiceItem(index, { productId: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"><option value="">Select inventory item</option>{products.map((entry) => <option key={entry._id} value={entry._id} disabled={entry.stock <= 0}>{entry.name} · stock {entry.stock} {productUnitLabel(entry)}</option>)}</select></label>
                <label className="text-xs font-semibold text-slate-600">Quantity<input required type="number" min="0.000000001" step={quantityStep(item.unit)} max={product ? convertUnitQuantity(product.stock, productUnitLabel(product), item.unit || productUnitLabel(product)) : undefined} value={item.quantity} onChange={(event) => updateInvoiceItem(index, { quantity: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                <label className="text-xs font-semibold text-slate-600">Unit<select required value={item.unit || productUnitLabel(product)} disabled={!product} onChange={(event) => updateInvoiceItem(index, { unit: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal">{compatibleUnits(productUnitLabel(product)).map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></label>
                <label className="text-xs font-semibold text-slate-600">Price (₹ / {productUnitLabel(product)})<input required type="number" min="0" step="0.01" value={item.unitPrice} onChange={(event) => updateInvoiceItem(index, { unitPrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                <label className="text-xs font-semibold text-slate-600">GST %<input required type="number" min="0" max="100" step="0.01" value={item.gstPercent} onChange={(event) => updateInvoiceItem(index, { gstPercent: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                <button type="button" onClick={() => setInvoiceItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={invoiceItems.length === 1} className="flex h-10 items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label={`Remove invoice item ${index + 1}`}><Trash2 size={16} /></button>
                <p className="text-xs text-slate-500 sm:col-span-6">{item.quantity || 0} {item.unit || productUnitLabel(product)} converts to {normalizedQuantity} {productUnitLabel(product)} · Taxable {money(taxablePaise)} · GST {money(gstPaise)} · Line total {money(taxablePaise + gstPaise)}</p>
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
            <label className="block font-semibold text-slate-700">Amount paid now<input required type="number" min="0" step="0.01" max={invoiceTotals.totalPaise / 100} value={invoicePaidAmount ?? (invoiceTotals.totalPaise / 100).toFixed(2)} onChange={(event) => setInvoicePaidAmount(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-normal" /><span className="mt-1 block text-xs font-normal text-slate-500">Enter 0 to record the full invoice as credit.</span></label>
            <div className="flex justify-between border-t border-slate-200 pt-2"><span className="text-slate-600">Customer balance due</span><strong>{money(Math.max(invoiceTotals.totalPaise - (Number.isSafeInteger(invoiceAmountPaidPaise) ? invoiceAmountPaidPaise : 0), 0))}</strong></div>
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
                const normalizedQuantity = product ? stockQuantity(item.quantity, item.unit, product) : 0
                const taxablePaise = Math.round((product?.purchasePricePaise || 0) * normalizedQuantity)
                const gstPaise = calculateGstPaise(taxablePaise, Number(item.gstPercent) || 0)
                const lineTotalPaise = taxablePaise + gstPaise
                return <div key={`purchase-item-${index}`} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(0,2fr)_0.7fr_0.8fr_1fr_0.7fr_auto] sm:items-end">
                  <label className="text-xs font-semibold text-slate-600">Item name<select required value={item.productId} onChange={(event) => setPurchaseItems((current) => current.map((entry, itemIndex) => {
                    if (itemIndex !== index) return entry
                    const selectedProduct = products.find((candidate) => candidate._id === event.target.value)
                    return { ...entry, productId: event.target.value, unit: selectedProduct?.unit || 'piece' }
                  }))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"><option value="">Select inventory item</option>{products.map((entry) => <option key={entry._id} value={entry._id}>{entry.name} · {entry.stock} {productUnitLabel(entry)}</option>)}</select></label>
                  <label className="text-xs font-semibold text-slate-600">Quantity<input required type="number" min="0.000000001" step={quantityStep(item.unit)} value={item.quantity} onChange={(event) => setPurchaseItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: event.target.value } : entry))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                  <label className="text-xs font-semibold text-slate-600">Unit<select required value={item.unit || productUnitLabel(product)} disabled={!product} onChange={(event) => setPurchaseItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, unit: event.target.value } : entry))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal">{compatibleUnits(productUnitLabel(product)).map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></label>
                  <div className="text-xs font-semibold text-slate-600">Purchase price (₹ / {productUnitLabel(product)})<p className="mt-1.5 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal">{money(product?.purchasePricePaise || 0)}</p></div>
                  <label className="text-xs font-semibold text-slate-600">GST %<input required type="number" min="0" max="100" step="0.01" value={item.gstPercent} onChange={(event) => setPurchaseItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, gstPercent: event.target.value } : entry))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal" /></label>
                  <button type="button" onClick={() => setPurchaseItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={purchaseItems.length === 1} className="flex h-10 items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label={`Remove purchase item ${index + 1}`}><Trash2 size={16} /></button>
                  <p className="text-xs text-slate-500 sm:col-span-6">{quantity} {item.unit || productUnitLabel(product)} converts to {normalizedQuantity} {productUnitLabel(product)} · Taxable {money(taxablePaise)} · GST {money(gstPaise)} · Line total {money(lineTotalPaise)}</p>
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

        {voucherDraftOpen && <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4">
          <form onSubmit={createVoucher} className="my-auto w-full max-w-2xl rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between"><div><h2 className="text-lg font-bold text-[#172B4D]">Add voucher</h2><p className="mt-1 text-sm text-slate-500">Record a voucher for a customer or supplier.</p></div><button type="button" onClick={() => setVoucherDraftOpen(false)} className="rounded-lg p-2 text-slate-400" aria-label="Close voucher form"><X size={18} /></button></div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">Voucher date<input required type="date" value={voucherDate} onChange={(event) => setVoucherDate(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Voucher number<input required maxLength={80} value={voucherNumber} onChange={(event) => setVoucherNumber(event.target.value)} placeholder="Enter voucher number" className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Type<select required value={voucherType} onChange={(event) => setVoucherType(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="Sale">Sale</option><option value="Purchase">Purchase</option></select></label>
              <label className="text-sm font-semibold text-slate-700">Party name<select required value={voucherPartyKey} onChange={(event) => setVoucherPartyKey(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="">Select customer or supplier</option>{voucherParties.map((party) => <option key={`${party.partyType}:${party._id}`} value={`${party.partyType}:${party._id}`}>{party.partyType === 'Debtor' ? 'Customer' : 'Supplier'} · {party.name}{party.phone ? ` · ${party.phone}` : ''}</option>)}</select>{voucherParties.length === 0 && <span className="mt-1 block text-xs font-normal text-amber-700">No active customers or suppliers found in this shop.</span>}</label>
              <label className="text-sm font-semibold text-slate-700">Amount (₹)<input required type="number" min="0.01" step="0.01" value={voucherAmount} onChange={(event) => setVoucherAmount(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="sm:col-span-2 text-sm font-semibold text-slate-700">Narration<input maxLength="500" value={voucherNarration} onChange={(event) => setVoucherNarration(event.target.value)} placeholder="Reason or details for this entry" className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            </div>
            <p className="mt-3 text-xs leading-5 text-amber-700">Sale vouchers add income and purchase vouchers reduce net profit in reports. Vouchers do not record cash movement, create invoices, change stock, or update customer/supplier balances.</p>
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setVoucherDraftOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button type="submit" disabled={saving || voucherParties.length === 0} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save voucher'}</button></div>
          </form>
        </div>}

        {newProductDialog && <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <form onSubmit={createInventoryProduct} className="my-auto w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between"><div><h2 className="text-lg font-bold text-[#172B4D]">Add inventory item</h2><p className="mt-1 text-sm text-slate-500">The new product will be selected on this bill.</p></div><button type="button" onClick={() => setNewProductDialog(null)} className="rounded-lg p-2 text-slate-400" aria-label="Close new inventory item form"><X size={18} /></button></div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">Product name<input required maxLength="160" value={newProductDialog.name} onChange={(event) => setNewProductDialog({ ...newProductDialog, name: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Measuring unit<select required value={newProductDialog.unit} onChange={(event) => setNewProductDialog({ ...newProductDialog, unit: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal">{PRODUCT_UNIT_OPTIONS.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select></label>
              <label className="text-sm font-semibold text-slate-700">Category<input list="inventory-categories" value={newProductDialog.category} onChange={(event) => setNewProductDialog({ ...newProductDialog, category: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /><datalist id="inventory-categories">{existingCategories.map((category) => <option key={category} value={category} />)}</datalist><span className="mt-1 block text-xs font-normal text-slate-500">Select an existing category to reuse it, or enter a new one.</span></label>
              <label className="text-sm font-semibold text-slate-700">Expiry date<input type="date" value={newProductDialog.expiry} onChange={(event) => setNewProductDialog({ ...newProductDialog, expiry: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Purchase price (₹ / {newProductDialog.unit})<input required type="number" min="0" step="0.01" value={newProductDialog.purchasePrice} onChange={(event) => setNewProductDialog({ ...newProductDialog, purchasePrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Selling price (₹ / {newProductDialog.unit})<input required type="number" min="0" step="0.01" value={newProductDialog.sellingPrice} onChange={(event) => setNewProductDialog({ ...newProductDialog, sellingPrice: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              {billType === 'Customer'
                ? <label className="text-sm font-semibold text-slate-700">Opening stock ({newProductDialog.unit})<input required type="number" min="0.000000001" step={quantityStep(newProductDialog.unit)} value={newProductDialog.stock} onChange={(event) => setNewProductDialog({ ...newProductDialog, stock: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /><span className="mt-1 block text-xs font-normal text-slate-500">Enter stock available to sell on this invoice.</span></label>
                : <p className="self-center rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">Opening stock is 0. The supplier bill will add the purchased quantity to inventory.</p>}
              <label className="text-sm font-semibold text-slate-700">Minimum stock ({newProductDialog.unit})<input type="number" min="0" step={quantityStep(newProductDialog.unit)} value={newProductDialog.minimumStock} onChange={(event) => setNewProductDialog({ ...newProductDialog, minimumStock: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <p className="sm:col-span-2 text-xs text-slate-500">Stock and prices are stored in the selected unit. Compatible units can be used on bills and are converted automatically. Pack and box units are not converted.</p>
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
                <thead className="border-y border-slate-300 text-xs uppercase text-slate-500"><tr><th className="py-3 pr-3">Item</th><th className="px-2 py-3 text-right">Qty</th><th className="px-2 py-3 text-right">Price / unit</th><th className="px-2 py-3 text-right">GST</th><th className="px-2 py-3 text-right">Tax</th><th className="py-3 pl-2 text-right">Total</th></tr></thead>
                <tbody className="divide-y divide-slate-200">{selectedInvoice.items.map((item, index) => {
                  const taxable = item.taxablePaise ?? Math.round(item.unitPricePaise * item.quantity)
                  const tax = item.gstPaise || 0
                  return <tr key={`${item.product?._id || item.product}-${index}`}><td className="py-3 pr-3 font-semibold">{item.name || item.product?.name || 'Item'}</td><td className="px-2 py-3 text-right">{item.quantity} {item.unit || item.product?.unit || 'piece'}</td><td className="px-2 py-3 text-right">{money(item.unitPricePaise)}</td><td className="px-2 py-3 text-right">{item.gstPercent || 0}%</td><td className="px-2 py-3 text-right">{money(tax)}</td><td className="py-3 pl-2 text-right font-semibold">{money(item.lineTotalPaise ?? taxable + tax)}</td></tr>
                })}</tbody>
              </table>
            </div>
            <div className="ml-auto mt-5 max-w-xs space-y-2 text-sm"><div className="flex justify-between"><span>Subtotal</span><strong>{money(selectedInvoice.subtotalPaise)}</strong></div><div className="flex justify-between"><span>GST</span><strong>{money(selectedInvoice.gstPaise || 0)}</strong></div><div className="flex justify-between border-t border-slate-300 pt-2 text-base"><strong>Total</strong><strong>{money(selectedInvoice.totalPaise)}</strong></div>{(selectedInvoice.returnedPaise || 0) > 0 && <div className="flex justify-between text-amber-700"><span>Returned</span><span>− {money(selectedInvoice.returnedPaise)}</span></div>}<div className="flex justify-between text-slate-600"><span>Paid</span><span>{money(selectedInvoice.amountPaidPaise || 0)}</span></div><div className="flex justify-between font-bold"><span>Balance due</span><span>{money(selectedInvoice.totalPaise - (selectedInvoice.returnedPaise || 0) - (selectedInvoice.amountPaidPaise || 0))}</span></div></div>
            <p className="mt-10 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">Thank you for your business.</p>
            <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setSelectedInvoice(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Close</button><button type="button" onClick={() => sendInvoiceToWhatsApp(selectedInvoice)} disabled={!selectedInvoice.customer?.phone} title={!selectedInvoice.customer?.phone ? 'No customer phone number on this invoice' : 'Open WhatsApp with bill details'} className="inline-flex items-center gap-2 rounded-lg bg-[#159A8A] px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><MessageCircle size={15} /> Send to WhatsApp</button><button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white"><Printer size={15} /> Print bill</button></div>
          </article>
        </div>}
        {selectedVoucher && <div className="invoice-print fixed inset-0 z-[100] overflow-y-auto bg-slate-950/40 p-4 sm:p-8">
          <article className="mx-auto max-w-2xl bg-white p-6 shadow-xl sm:p-10">
            <div className="flex items-start justify-between border-b border-slate-300 pb-5">
              <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{selectedVoucher.voucherType || 'Voucher'}</p><h2 className="mt-2 text-2xl font-bold text-[#172B4D]">{shopName}</h2><p className="mt-1 text-sm text-slate-500">Voucher {selectedVoucher.reference}</p></div>
              <button type="button" onClick={() => setSelectedVoucher(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Close voucher preview"><X size={18} /></button>
            </div>
            <div className="grid gap-4 py-5 text-sm sm:grid-cols-2"><p><span className="text-slate-500">Voucher date</span><br /><strong>{selectedVoucher.voucherDate?.slice(0, 10)}</strong></p><p><span className="text-slate-500">Type</span><br /><strong>{selectedVoucher.voucherType || '—'}</strong></p></div>
            {selectedVoucher.partyType && <p className="mb-4 text-sm"><span className="text-slate-500">{selectedVoucher.partyType}</span><br /><strong>{selectedVoucher.partyName}</strong></p>}
            <div className="flex justify-between border-y border-slate-300 py-4 text-sm"><span>Amount</span><strong>{money(selectedVoucher.amountPaise)}</strong></div>
            <p className="mt-5 text-sm"><span className="text-slate-500">Narration</span><br /><strong>{selectedVoucher.narration || '—'}</strong></p>
            <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setSelectedVoucher(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Close</button><button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white"><Printer size={15} /> Print voucher</button></div>
          </article>
        </div>}
      </div>
      <Toast message={toast} />
    </>
  )
}

export default BillingPanel
