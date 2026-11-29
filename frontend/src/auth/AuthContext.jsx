/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { authApi } from '@/api/auth'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const queryClient = useQueryClient()
  const [token, setToken] = useState(() => {
    return localStorage.getItem('nodues_token') || null
  })
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('nodues_user')
      if (saved) return JSON.parse(saved)
    } catch {
      // ignore JSON errors
    }
    return null
  })
  const [isLoading, setIsLoading] = useState(false)
  const skipNextEffectRef = useRef(false)

  const fetchProfile = useCallback(async () => {
    if (!token) {
      setUser(null)
      setIsLoading(false)
      return
    }
    try {
      const profile = await authApi.me()
      setUser(profile)
      localStorage.setItem('nodues_user', JSON.stringify(profile))
    } catch {
      localStorage.removeItem('nodues_token')
      localStorage.removeItem('nodues_user')
      setToken(null)
      setUser(null)
    } finally {
      setIsLoading(false)
    }
  }, [token])

  useEffect(() => {
    let isMounted = true
    if (skipNextEffectRef.current) {
      skipNextEffectRef.current = false
      setIsLoading(false)
      return () => {
        isMounted = false
      }
    }
    if (token) {
      authApi.me().then((profile) => {
        if (isMounted) {
          setUser(profile)
          localStorage.setItem('nodues_user', JSON.stringify(profile))
          setIsLoading(false)
        }
      }).catch(() => {
        if (isMounted) {
          localStorage.removeItem('nodues_token')
          localStorage.removeItem('nodues_user')
          setToken(null)
          setUser(null)
          setIsLoading(false)
        }
      })
    } else {
      setIsLoading(false)
    }
    return () => {
      isMounted = false
    }
  }, [token])

  const login = useCallback(async (accessToken, fallbackData = null) => {
    queryClient.clear()
    localStorage.setItem('nodues_token', accessToken)
    localStorage.removeItem('nodues_user')
    setUser(null)
    setIsLoading(true)

    try {
      const fresh = await authApi.me()
      const merged =
        fallbackData?.must_change_password && fresh.must_change_password == null
          ? { ...fresh, must_change_password: true }
          : fresh
      localStorage.setItem('nodues_user', JSON.stringify(merged))
      skipNextEffectRef.current = true
      setUser(merged)
      setToken(accessToken)
      setIsLoading(false)
      return merged
    } catch (err) {
      localStorage.removeItem('nodues_token')
      localStorage.removeItem('nodues_user')
      setToken(null)
      setUser(null)
      setIsLoading(false)
      throw err
    }
  }, [queryClient])

  const logout = useCallback(() => {
    queryClient.clear()
    localStorage.removeItem('nodues_token')
    localStorage.removeItem('nodues_user')
    setToken(null)
    setUser(null)
    window.location.href = '/login'
  }, [queryClient])

  const value = {
    token,
    user,
    isLoading,
    isAuthenticated: Boolean(token && user),
    login,
    logout,
    refreshProfile: fetchProfile,
    role: user?.role,
    mustChangePassword: Boolean(user?.must_change_password),
    isStudent: user?.role === 'student',
    isOfficer: user?.role === 'dept_officer',
    isHod: user?.role === 'hod',
    isRegistrar: user?.role === 'registrar_accounts',
    isAdmin: user?.role === 'admin',
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
