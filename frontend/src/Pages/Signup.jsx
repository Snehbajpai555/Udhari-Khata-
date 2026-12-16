import { useState } from 'react'
import { motion } from 'motion/react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from './AuthLayout.jsx'
import { signup } from '../api/auth.js'
import { useAuth } from '../contexts/auth-context.js'
import { businessTypes, getBusinessFeatures } from '../utils/businessTypes.js'
import { clearAffiliateReferralCode, getAffiliateReferralCode } from '../utils/referralAttribution.js'

const Signup = () => {
  const navigate = useNavigate()
  const { setAuthenticatedSession } = useAuth()
  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedBusinessType, setSelectedBusinessType] = useState('')
  const [openingCash, setOpeningCash] = useState('0')
  const [openingBank, setOpeningBank] = useState('0')

  const handleSubmit = async (event) => {
    event.preventDefault()
    setMessage('')
    setIsSubmitting(true)

    const openingCashPaise = Math.round(Number(openingCash) * 100)
    const openingBankPaise = Math.round(Number(openingBank) * 100)
    const openingBalancePaise = openingCashPaise + openingBankPaise
    if (!Number.isFinite(Number(openingCash)) || Number(openingCash) < 0 ||
      !Number.isFinite(Number(openingBank)) || Number(openingBank) < 0 ||
      !Number.isSafeInteger(openingCashPaise) ||
      !Number.isSafeInteger(openingBankPaise) ||
      !Number.isSafeInteger(openingBalancePaise)) {
      setMessage('Enter valid non-negative opening cash and bank balances.')
      setIsSubmitting(false)
      return
    }

    const formData = new FormData(event.currentTarget)
    const details = {
      name: String(formData.get('name') || '').trim(),
      businessName: String(formData.get('business') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      phone: String(formData.get('phone') || '').trim(),
      role: String(formData.get('businessType') || ''),
      password: String(formData.get('password') || ''),
      openingCashPaise,
      openingBankPaise,
      openingBalancePaise,
    }

    try {
      const referralCode = getAffiliateReferralCode()
      const result = await signup(referralCode ? { ...details, referralCode } : details)
      setAuthenticatedSession(result)
      clearAffiliateReferralCode()
      navigate('/dashboard', { replace: true })
    } catch (error) {
      setMessage(error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthLayout mode="signup">
      <form className="space-y-4" onSubmit={handleSubmit}>
        <div>
          <label htmlFor="signup-name" className="mb-2 block text-sm font-semibold text-[#e2dfeb]">
            Your name
          </label>
          <input
            id="signup-name"
            name="name"
            type="text"
            autoComplete="name"
            required
            placeholder="e.g. Asha Patel"
            className="w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20"
          />
        </div>

        <div>
          <label htmlFor="signup-business" className="mb-2 block text-sm font-semibold text-[#e2dfeb]">
            Business name
          </label>
          <input
            id="signup-business"
            name="business"
            type="text"
            autoComplete="organization"
            required
            placeholder="Your shop or business"
            className="w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="signup-email" className="mb-2 block text-sm font-semibold text-[#e2dfeb]">
              Email address
            </label>
            <input
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@business.com"
              className="w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20"
            />
          </div>
          <div>
            <label htmlFor="signup-phone" className="mb-2 block text-sm font-semibold text-[#e2dfeb]">
              Mobile number
            </label>
            <input
              id="signup-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              placeholder="+91 98765 43210"
              className="w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20"
            />
          </div>
        </div>

        <div>
          <label htmlFor="signup-category" className="mb-2 block text-sm font-semibold text-[#e2dfeb]">
            Business type
          </label>
          <select
            id="signup-category"
            name="businessType"
            defaultValue=""
            required
            onChange={(event) => setSelectedBusinessType(event.target.value)}
            className="w-full appearance-none rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20"
          >
            <option value="" disabled>Select a business type</option>
            {businessTypes.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
          {selectedBusinessType && <p className="mt-1.5 text-xs text-[#aaa6bb]">Main feature: {getBusinessFeatures(selectedBusinessType).mainFeature}</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor="signup-opening-cash" className="block text-sm font-semibold text-[#e2dfeb]">
            Opening Cash (₹)
            <input id="signup-opening-cash" name="openingCash" type="number" min="0" step="0.01" required value={openingCash} onChange={(event) => setOpeningCash(event.target.value)} className="mt-2 w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20" />
          </label>
          <label htmlFor="signup-opening-bank" className="block text-sm font-semibold text-[#e2dfeb]">
            Opening Bank Balance (₹)
            <input id="signup-opening-bank" name="openingBank" type="number" min="0" step="0.01" required value={openingBank} onChange={(event) => setOpeningBank(event.target.value)} className="mt-2 w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20" />
          </label>
          <p className="sm:col-span-2 rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3 text-sm font-bold text-white">Total Opening Investment: ₹ {(Number(openingCash || 0) + Number(openingBank || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}<span className="mt-1 block text-xs font-normal text-[#aaa6bb]">You can edit these balances later in shop settings.</span></p>
        </div>

        <div>
          <label htmlFor="signup-password" className="mb-2 block text-sm font-semibold text-[#e2dfeb]">
            Create a password
          </label>
          <input
            id="signup-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            placeholder="At least 8 characters"
            className="w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20"
          />
        </div>

        {message && (
          <p
            role="alert"
            className="rounded-xl border border-[#735626] bg-[#3b2d1d] px-4 py-3 text-sm leading-5 text-[#ffdc97]"
          >
            {message}
          </p>
        )}

        <motion.button
          type="submit"
          disabled={isSubmitting}
          whileHover={{ y: -2, boxShadow: '0 14px 28px rgba(114,87,255,0.28)' }}
          whileTap={{ scale: 0.98 }}
          className="group flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7257ff] to-[#9768ff] px-5 py-3.5 text-sm font-bold text-white shadow-[0_8px_20px_rgba(114,87,255,0.20)] transition disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? 'Creating account...' : 'Create account'}
          {!isSubmitting && <span className="transition-transform group-hover:translate-x-1">→</span>}
        </motion.button>
      </form>

      <p className="mt-6 text-center text-sm text-[#c2bfd0]">
        Already have an account?{' '}
        <Link to="/login" className="font-bold text-[#c9bdff] transition hover:text-white">
          Log in
        </Link>
      </p>
    </AuthLayout>
  )
}

export default Signup