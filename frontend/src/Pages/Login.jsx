import { useState } from 'react'
import { motion } from 'motion/react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from './AuthLayout.jsx'
import { login } from '../api/auth.js'
import { useAuth } from '../contexts/auth-context.js'
import { clearAffiliateReferralCode, getAffiliateReferralCode } from '../utils/referralAttribution.js'

const Login = () => {
  const navigate = useNavigate()
  const { setAuthenticatedSession } = useAuth()
  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    setMessage('')
    setIsSubmitting(true)

    const formData = new FormData(event.currentTarget)
    const identity = String(formData.get('identity') || '').trim()
    const password = String(formData.get('password') || '')
    const referralCode = getAffiliateReferralCode()
    const credentials = {
      ...(identity.includes('@') ? { email: identity } : { phone: identity }),
      password,
      ...(referralCode ? { referralCode } : {}),
    }

    try {
      const result = await login(credentials)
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
    <AuthLayout mode="login">
      <form className="space-y-5" onSubmit={handleSubmit}>
        <div>
          <label htmlFor="login-identity" className="mb-2 block text-sm font-semibold text-[#e2dfeb]">
            Email or mobile number
          </label>
          <input
            id="login-identity"
            name="identity"
            type="text"
            autoComplete="username"
            required
            placeholder="you@business.com or mobile number"
            className="w-full rounded-xl border border-[#3b3752] bg-[#201e36] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-[#aaa6bb] focus:border-[#8d7aff] focus:bg-[#24213e] focus:ring-4 focus:ring-[#7257ff]/20"
          />
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <label htmlFor="login-password" className="block text-sm font-semibold text-[#e2dfeb]">
              Password
            </label>
            <span className="text-xs font-medium text-[#aaa6bb]">Password recovery not available yet</span>
          </div>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            placeholder="Enter your password"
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
          {isSubmitting ? 'Signing in...' : 'Continue to your khata'}
          {!isSubmitting && <span className="transition-transform group-hover:translate-x-1">→</span>}
        </motion.button>
      </form>

      <p className="mt-7 text-center text-sm text-[#c2bfd0]">
        New to Udhari Khata?{' '}
        <Link to="/signup" className="font-bold text-[#c9bdff] transition hover:text-white">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  )
}

export default Login