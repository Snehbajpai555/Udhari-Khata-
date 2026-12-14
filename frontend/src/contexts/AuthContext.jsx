import { useEffect, useMemo, useState } from 'react'
import { getCurrentUser, logout as logoutRequest } from '../api/auth'
import { apiPost } from '../api/client'
import { AuthContext } from './auth-context.js'

const SESSION_KEY = 'udhari-khata-session'

function readSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession)
  const [loading, setLoading] = useState(Boolean(readSession()?.accessToken))

  useEffect(() => {
    const handleUnauthorized = () => {
      sessionStorage.removeItem(SESSION_KEY)
      setSession(null)
      setLoading(false)
    }
    window.addEventListener('auth:unauthorized', handleUnauthorized)
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized)
  }, [])

  useEffect(() => {
    if (!session?.accessToken) {
      return
    }
    let active = true
    const refreshSession = async (initial = false) => {
      try {
        const result = await getCurrentUser()
        if (active) {
          setSession((current) => {
            if (!current) return current
            const next = {
              ...current,
              user: result.user,
              shop: result.shop ? { ...current.shop, ...result.shop } : current.shop,
            }
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(next))
            return next
          })
        }
      } catch (error) {
        if (active && [401, 403].includes(error.status)) {
          sessionStorage.removeItem(SESSION_KEY)
          setSession(null)
        }
      } finally {
        if (initial && active) setLoading(false)
      }
    }
    void refreshSession(true)
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshSession()
    }
    window.addEventListener('focus', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      active = false
      window.removeEventListener('focus', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [session?.accessToken])

  const value = useMemo(() => ({
    session,
    loading,
    isAuthenticated: Boolean(session?.accessToken),
    setAuthenticatedSession(result) {
      const next = {
        accessToken: result.accessToken,
        user: result.user,
        shop: result.shop,
      }
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(next))
      setSession(next)
    },
    updateShop(shop) {
      const current = session || readSession()
      if (!current) return
      const next = {
        ...current,
        shop: {
          ...current.shop,
          name: shop.name ?? current.shop?.name,
          businessType: shop.businessType ?? current.shop?.businessType,
          role: shop.role ?? current.shop?.role,
          permissions: shop.permissions ?? current.shop?.permissions,
          id: shop.id || shop._id || current.shop?.id,
          subscriptionPlan: shop.subscriptionPlan ?? current.shop?.subscriptionPlan,
          subscriptionPlanId: shop.subscriptionPlanId ?? current.shop?.subscriptionPlanId,
          subscriptionPricePaise: shop.subscriptionPricePaise ?? current.shop?.subscriptionPricePaise,
          subscriptionDurationDays: shop.subscriptionDurationDays ?? current.shop?.subscriptionDurationDays,
          subscriptionStartedAt: shop.subscriptionStartedAt ?? current.shop?.subscriptionStartedAt,
          subscriptionExpiresAt: shop.subscriptionExpiresAt ?? current.shop?.subscriptionExpiresAt,
          paymentStatus: shop.paymentStatus ?? current.shop?.paymentStatus,
        },
      }
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(next))
      setSession(next)
    },
    async switchShop(shopId) {
      const current = session || readSession()
      if (!current?.accessToken) throw new Error('You must be signed in to switch companies.')
      const result = await apiPost(`/api/shops/${shopId}/switch`, {})
      const next = { ...current, accessToken: result.accessToken, shop: result.shop }
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(next))
      setSession(next)
    },
    async signOut() {
      try {
        await logoutRequest()
      } finally {
        sessionStorage.removeItem(SESSION_KEY)
        setSession(null)
      }
    },
  }), [loading, session])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
