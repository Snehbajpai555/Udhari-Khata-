import { useEffect, useState } from 'react'
import AppLayout from '../Components/AppLayout'
import PageHeader from '../Components/PageHeader'
import Toast from '../Components/Toast'
import { apiGet, apiPatch } from '../api/client'
import { useAuth } from '../contexts/auth-context.js'
import { businessTypes, getBusinessFeatures } from '../utils/businessTypes.js'

export default function Settings() {
  const { updateShop } = useAuth()
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState('')

  const setSavedProfile = (shop) => {
    const legacyOpeningCashPaise = shop.openingBalancePaise ||
      Math.round(Number(shop.openingInvestment || 0) * 100)
    const openingCashValue = shop.openingCashPaise || 0
    const openingBankValue = shop.openingBankPaise || 0
    const hasSplitOpeningBalance =
      (shop.openingCashPaise !== undefined || shop.openingBankPaise !== undefined) &&
      (openingCashValue > 0 || openingBankValue > 0 || legacyOpeningCashPaise === 0)
    const openingCashPaise = hasSplitOpeningBalance ? openingCashValue : legacyOpeningCashPaise
    const openingBankPaise = hasSplitOpeningBalance ? openingBankValue : 0
    setProfile({
      name: shop.name || '',
      businessType: shop.businessType || 'retailer',
      phone: shop.phone || '',
      email: shop.email || '',
      address: shop.address || '',
      openingCash: (openingCashPaise / 100).toFixed(2),
      openingBank: (openingBankPaise / 100).toFixed(2),
    })
  }

  const loadProfile = async () => {
    setLoading(true)
    setLoadError('')
    try {
      const result = await apiGet('/api/shops/current')
      setSavedProfile(result.data)
    } catch (error) {
      setLoadError(error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    apiGet('/api/shops/current')
      .then((result) => { if (active) setSavedProfile(result.data) })
      .catch((error) => { if (active) setLoadError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const save = async (event) => {
    event.preventDefault()
    const openingCash = Number(profile.openingCash)
    const openingBank = Number(profile.openingBank)
    const openingCashPaise = Math.round(openingCash * 100)
    const openingBankPaise = Math.round(openingBank * 100)
    const openingBalancePaise = openingCashPaise + openingBankPaise
    if (!Number.isFinite(openingCash) || openingCash < 0 ||
      !Number.isFinite(openingBank) || openingBank < 0 ||
      !Number.isSafeInteger(openingCashPaise) ||
      !Number.isSafeInteger(openingBankPaise) ||
      !Number.isSafeInteger(openingBalancePaise)) {
      setToast('Enter valid non-negative opening cash and bank balances.')
      return
    }
    setSaving(true)
    try {
      const shopDetails = {
        name: profile.name,
        businessType: profile.businessType,
        phone: profile.phone,
        email: profile.email,
        address: profile.address,
      }
      const result = await apiPatch('/api/shops/current', {
        ...shopDetails,
        openingCashPaise,
        openingBankPaise,
        openingBalancePaise,
      })
      setSavedProfile(result.data)
      updateShop(result.data)
      setToast('Shop information saved.')
    } catch (error) {
      setToast(error.message)
    } finally {
      setSaving(false)
    }
  }

  const openingTotalPaise = Math.round(
    (Number(profile?.openingCash || 0) + Number(profile?.openingBank || 0)) * 100,
  )

  return (
    <AppLayout title="Settings" subtitle="Manage your shop profile">
      <div className="space-y-6">
        <PageHeader eyebrow="Administration" title="Shop settings" description="Update the shop details used across your account." />
        {loading ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">Loading shop settings…</div> : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-white p-8 text-center">
            <p className="font-semibold text-red-600">{loadError}</p>
            <button type="button" onClick={loadProfile} className="mt-3 text-sm font-bold text-[#159A8A]">Try again</button>
          </div>
        ) : profile && <form onSubmit={save} className="max-w-3xl rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="font-bold text-[#172B4D]">Shop information</h2>
          <p className="mt-1 text-sm text-slate-500">These details are saved to this shop and shared with its authorized users.</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">Shop name<input required maxLength="120" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold text-slate-700">Business type<select value={profile.businessType} onChange={(event) => setProfile({ ...profile, businessType: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal">{businessTypes.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select><span className="mt-1 block text-xs font-normal text-slate-500">Main feature: {getBusinessFeatures(profile.businessType).mainFeature}. Changing this updates the business tools and inventory options shown in the app. Existing records are preserved if you switch types.</span></label>
            <label className="text-sm font-semibold text-slate-700">Business phone<input type="tel" maxLength="20" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <label className="text-sm font-semibold text-slate-700">Business email<input type="email" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
            <div className="sm:col-span-2 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">Opening Cash (₹)<input required type="number" min="0" step="0.01" value={profile.openingCash} onChange={(event) => setProfile({ ...profile, openingCash: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-semibold text-slate-700">Opening Bank Balance (₹)<input required type="number" min="0" step="0.01" value={profile.openingBank} onChange={(event) => setProfile({ ...profile, openingBank: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <p className="sm:col-span-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-bold text-[#172B4D]">Total Opening Investment: ₹ {(openingTotalPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}<span className="mt-1 block text-xs font-normal text-slate-500">Opening cash and bank balances are combined in the cashbook starting balance.</span></p>
            </div>
            <label className="sm:col-span-2 text-sm font-semibold text-slate-700">Business address<textarea rows="3" maxLength="300" value={profile.address} onChange={(event) => setProfile({ ...profile, address: event.target.value })} className="mt-1.5 w-full resize-none rounded-lg border border-slate-200 px-3 py-2.5 font-normal" /></label>
          </div>
          <div className="mt-6 flex justify-end"><button type="submit" disabled={saving} className="rounded-lg bg-[#172B4D] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save shop details'}</button></div>
        </form>}
      </div>
      <Toast message={toast} />
    </AppLayout>
  )
}
