import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, MessageCircle, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import MetricCard from '../Components/MetricCard'
import Toast from '../Components/Toast'
import { apiDelete, apiGet, apiPatch, apiPost } from '../api/client'
import { createWhatsAppUrl } from '../utils/whatsapp'

const money = (paise) => `₹ ${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const emptyParty = { accountType: 'Debtor', name: '', phone: '', email: '', address: '', category: 'Regular', creditLimit: '', openingBalance: '' }
const normalize = (party, accountType) => ({ ...party, accountType, id: party._id })
const isValidIndianPhone = (phone) => /^(\+?91[\s-]?)?[6-9]\d{9}$/.test(phone.replace(/\s/g, ''))

export default function Parties() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [parties, setParties] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')
  const [accountType, setAccountType] = useState(
    ['debtor', 'creditor'].includes(searchParams.get('type')) ? searchParams.get('type') : 'all',
  )
  const [dialog, setDialog] = useState(null)
  const [toast, setToast] = useState('')
  const [saving, setSaving] = useState(false)

  const loadParties = async () => {
    setLoadError('')
    try {
      const [customers, suppliers] = await Promise.all([
        apiGet('/api/customers?limit=100'),
        apiGet('/api/suppliers?limit=100'),
      ])
      setParties([
        ...customers.data.map((party) => normalize(party, 'Debtor')),
        ...suppliers.data.map((party) => normalize(party, 'Creditor')),
      ])
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    Promise.all([
      apiGet('/api/customers?limit=100'),
      apiGet('/api/suppliers?limit=100'),
    ])
      .then(([customers, suppliers]) => {
        if (!active) return
        setParties([
          ...customers.data.map((party) => normalize(party, 'Debtor')),
          ...suppliers.data.map((party) => normalize(party, 'Creditor')),
        ])
      })
      .catch((error) => { if (active) setLoadError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const debtors = parties.filter((party) => party.accountType === 'Debtor')
  const creditors = parties.filter((party) => party.accountType === 'Creditor')
  const filtered = useMemo(() => parties.filter((party) =>
    (accountType === 'all' || party.accountType.toLowerCase() === accountType) &&
    `${party.name} ${party.phone || ''} ${party.email || ''} ${party.address || ''}`.toLowerCase().includes(search.toLowerCase())
  ).sort((a, b) => a.name.localeCompare(b.name)), [accountType, parties, search])

  const selectType = (type) => {
    setAccountType(type)
    const next = new URLSearchParams(searchParams)
    if (type === 'all') next.delete('type')
    else next.set('type', type)
    setSearchParams(next)
  }

  const sendWhatsAppReminder = (customer) => {
    const amount = ((customer.outstandingPaise || 0) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    const message = `Namaste ${customer.name}, Udhari Khata se reminder hai. Aapka ₹${amount} udhaar baki hai. Kripya jald payment kar dein. Dhanyavaad!`
    const url = createWhatsAppUrl(customer.phone, message)
    if (!url) {
      setToast('Phone number not available')
      return
    }
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const openAdd = (type = 'Debtor') => setDialog({ ...emptyParty, accountType: type })
  const openEdit = (party) => setDialog({
    ...emptyParty,
    ...party,
    creditLimit: String((party.creditLimitPaise || 0) / 100),
  })

  const saveParty = async (event) => {
    event.preventDefault()
    if (!dialog.name.trim()) return
    if (dialog.accountType === 'Debtor' && !isValidIndianPhone(dialog.phone)) {
      setToast('Enter a valid Indian mobile number for the debtor.')
      return
    }
    setSaving(true)
    try {
      if (dialog.accountType === 'Debtor') {
        const record = {
          name: dialog.name.trim(),
          phone: dialog.phone.trim(),
          address: dialog.address.trim(),
          category: dialog.category,
          creditLimitPaise: Math.round(Number(dialog.creditLimit || 0) * 100),
        }
        if (dialog.id) {
          await apiPatch(`/api/customers/${dialog.id}`, record)
        } else {
          record.openingBalancePaise = Math.round(Number(dialog.openingBalance || 0) * 100)
          await apiPost('/api/customers', record)
        }
      } else {
        const record = {
          name: dialog.name.trim(),
          phone: dialog.phone.trim(),
          email: dialog.email.trim(),
          address: dialog.address.trim(),
        }
        if (dialog.id) {
          await apiPatch(`/api/suppliers/${dialog.id}`, record)
        } else {
          record.outstandingPaise = Math.round(Number(dialog.openingBalance || 0) * 100)
          await apiPost('/api/suppliers', record)
        }
      }
      setDialog(null)
      setToast(`${dialog.accountType} ${dialog.id ? 'updated' : 'added'}.`)
      await loadParties()
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const removeDebtor = async (party) => {
    if (!window.confirm(`Remove debtor ${party.name}?`)) return
    try {
      await apiDelete(`/api/customers/${party.id}`)
      setToast('Debtor removed.')
      await loadParties()
    } catch (error) {
      setToast(error.message)
    }
  }

  const exportCsv = () => {
    const headings = ['Name', 'Account type', 'Phone', 'Email', 'Balance (₹)']
    const rows = filtered.map((party) => [party.name, party.accountType, party.phone, party.email, ((party.outstandingPaise || 0) / 100).toFixed(2)])
    const csv = [headings, ...rows].map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'parties.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <AppLayout title="Parties" subtitle="Manage debtors and creditors together">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Accounts"
          title="Customers & suppliers"
          description="Debtors owe your shop. Creditors are suppliers your shop owes."
          actions={
            <>
              <button type="button" onClick={exportCsv} disabled={!filtered.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-40"><Download size={16} /> Export list</button>
              <button type="button" onClick={() => openAdd(accountType === 'creditor' ? 'Creditor' : 'Debtor')} className="inline-flex items-center gap-2 rounded-lg bg-[#172B4D] px-4 py-2.5 text-sm font-bold text-white"><Plus size={16} /> Add party</button>
            </>
          }
        />

        <section className="grid gap-4 sm:grid-cols-3">
          <MetricCard label="Total parties" value={String(parties.length)} caption="Debtors and creditors" icon={Users} />
          <MetricCard label="Debtor balance" value={money(debtors.reduce((sum, party) => sum + (party.outstandingPaise || 0), 0))} caption="Customers owe your shop" />
          <MetricCard label="Creditor balance" value={money(creditors.reduce((sum, party) => sum + (party.outstandingPaise || 0), 0))} caption="Your shop owes suppliers" />
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
            <label className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 lg:max-w-sm"><Search size={16} className="text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or contact" className="w-full text-sm outline-none" /></label>
            <div className="flex gap-2">
              {[['all', 'All parties'], ['debtor', 'Debtors'], ['creditor', 'Creditors']].map(([value, label]) => <button key={value} type="button" onClick={() => selectType(value)} aria-pressed={accountType === value} className={`rounded-lg px-3 py-2 text-sm font-semibold ${accountType === value ? 'bg-[#E9F5F3] text-[#159A8A]' : 'border border-slate-200 text-slate-600'}`}>{label}</button>)}
            </div>
          </div>
          {loading ? <p className="px-6 py-16 text-center text-sm text-slate-500">Loading parties…</p> : loadError ? <div role="alert" className="px-6 py-12 text-center"><p className="font-semibold text-red-600">{loadError}</p><button type="button" onClick={loadParties} className="mt-3 text-sm font-bold text-[#159A8A]">Try again</button></div> : filtered.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Name</th><th className="px-4 py-3">Account type</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Balance</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{filtered.map((party) => <tr key={`${party.accountType}-${party.id}`} className="hover:bg-slate-50">
                  <td className="px-5 py-4"><p className="font-bold text-[#172B4D]">{party.name}</p><p className="mt-0.5 text-xs text-slate-400">{party.address || party.email || '—'}</p></td>
                  <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${party.accountType === 'Debtor' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>{party.accountType}</span></td>
                  <td className="px-4 py-4 text-slate-600">{party.phone || party.email || '—'}</td>
                  <td className="px-4 py-4 text-slate-600">{party.accountType === 'Debtor' ? party.category : 'Supplier'}</td>
                  <td className="px-4 py-4"><p className="font-bold text-slate-800">{money(party.outstandingPaise || 0)}</p><p className="mt-0.5 text-xs text-slate-400">{party.accountType === 'Debtor' ? 'Owed to shop' : 'Payable by shop'}</p></td>
                  <td className="px-5 py-4"><div className="flex justify-end gap-1">{party.accountType === 'Debtor' && <button type="button" onClick={() => sendWhatsAppReminder(party)} className="rounded-lg p-2 text-green-600 hover:bg-green-50" aria-label={`WhatsApp reminder to ${party.name}`}><MessageCircle size={16} /></button>}<button type="button" onClick={() => openEdit(party)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={`Edit ${party.name}`}><Pencil size={16} /></button>{party.accountType === 'Debtor' && <button type="button" onClick={() => removeDebtor(party)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${party.name}`}><Trash2 size={16} /></button>}</div></td>
                </tr>)}</tbody>
              </table>
            </div>
          ) : <p className="px-6 py-16 text-center text-sm text-slate-500">No parties found. Add a debtor or creditor to get started.</p>}
        </section>
      </div>

      {dialog && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4"><form onSubmit={saveParty} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#172B4D]">{dialog.id ? `Edit ${dialog.accountType === 'Debtor' ? 'debtor' : 'supplier'}` : 'Add party'}</h2><button type="button" onClick={() => setDialog(null)} className="rounded-lg p-2 text-slate-400" aria-label="Close"><X size={18} /></button></div>
        {!dialog.id && <label className="mt-5 block text-sm font-semibold text-slate-700">Account type<select value={dialog.accountType} onChange={(event) => setDialog({ ...dialog, accountType: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option value="Debtor">Debtor · Customer owes the shop</option><option value="Creditor">Creditor · Shop owes supplier</option></select></label>}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2 text-sm font-semibold text-slate-700">{dialog.accountType === 'Debtor' ? 'Customer name' : 'Supplier name'}<input required value={dialog.name} onChange={(event) => setDialog({ ...dialog, name: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="text-sm font-semibold text-slate-700">Phone<input required={dialog.accountType === 'Debtor'} value={dialog.phone} onChange={(event) => setDialog({ ...dialog, phone: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          {dialog.accountType === 'Creditor' && <label className="text-sm font-semibold text-slate-700">Email<input type="email" value={dialog.email} onChange={(event) => setDialog({ ...dialog, email: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>}
          {dialog.accountType === 'Debtor' && <label className="text-sm font-semibold text-slate-700">Customer category<select value={dialog.category} onChange={(event) => setDialog({ ...dialog, category: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"><option>Regular</option><option>Retail</option><option>Wholesale</option></select></label>}
          <label className="sm:col-span-2 text-sm font-semibold text-slate-700">Address<textarea rows="2" value={dialog.address} onChange={(event) => setDialog({ ...dialog, address: event.target.value })} className="mt-1.5 w-full resize-none rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          {dialog.accountType === 'Debtor' && <label className="text-sm font-semibold text-slate-700">Credit limit<input type="number" min="0" step="0.01" value={dialog.creditLimit} onChange={(event) => setDialog({ ...dialog, creditLimit: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>}
          {!dialog.id && <label className="text-sm font-semibold text-slate-700">Opening balance<input type="number" min="0" step="0.01" value={dialog.openingBalance} onChange={(event) => setDialog({ ...dialog, openingBalance: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /><span className="mt-1 block text-xs font-normal text-slate-500">{dialog.accountType === 'Debtor' ? 'Amount the customer owes your shop' : 'Amount your shop owes the supplier'}</span></label>}
        </div>
        <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-[#172B4D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : dialog.id ? 'Save changes' : 'Add party'}</button></div>
      </form></div>}
      <Toast message={toast} />
    </AppLayout>
  )
}
