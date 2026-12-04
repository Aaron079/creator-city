'use client'

import { useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useAuthStore } from '@/store/auth.store'
import { clientLogin, type AuthUserPublic } from '@/lib/auth/client'
import { loginWithPasskey } from '@/lib/auth/passkey-client'

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { setAuth } = useAuthStore()
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [passkeyLoading, setPasskeyLoading] = useState(false)

  const completeLogin = (user: AuthUserPublic) => {
    setAuth(null, {
      id: user.id,
      username: user.username ?? '',
      displayName: user.displayName,
      email: user.email,
      avatarUrl: user.avatarUrl ?? undefined,
      role: user.role,
      reputation: 0,
      level: 1,
      credits: 0,
    })
    const next = searchParams.get('next') ?? '/create'
    router.push(next)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const user = await clientLogin(form.email, form.password)
      completeLogin(user)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '登录失败')
    } finally {
      setLoading(false)
    }
  }

  const handlePasskeyLogin = async () => {
    setError('')
    if (!form.email.trim()) {
      setError('请先输入邮箱，再使用 Passkey 登录。')
      return
    }
    setPasskeyLoading(true)
    try {
      const user = await loginWithPasskey(form.email)
      completeLogin(user)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Passkey 登录失败')
    } finally {
      setPasskeyLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--cc-paper)] px-4">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <Link href="/" className="text-2xl font-bold tracking-tight text-white">Creator City</Link>
          <p className="text-white/50 mt-2 text-sm">登录账号</p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 space-y-5">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm px-4 py-3">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-white/60 mb-1.5 uppercase tracking-wider">邮箱</label>
            <input
              type="email"
              required
              autoComplete="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/25 focus:outline-none focus:border-white/30 transition-colors text-sm"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-white/60 mb-1.5 uppercase tracking-wider">密码</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/25 focus:outline-none focus:border-white/30 transition-colors text-sm"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-white/[0.08] hover:bg-white/[0.12] border border-white/10 hover:border-white/20 text-white font-medium py-2.5 text-sm transition disabled:opacity-50"
          >
            {loading ? '登录中…' : '登录'}
          </button>

          <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
            <div className="text-sm font-medium text-white">设备生物识别登录</div>
            <p className="mt-1 text-xs leading-5 text-white/45">
              已绑定 Passkey 的账号可使用 Touch ID、Face ID、Windows Hello 或系统解锁登录。
              Creator City 不读取或保存指纹、人脸数据。
            </p>
            <button
              type="button"
              onClick={handlePasskeyLogin}
              disabled={passkeyLoading || loading}
              className="mt-3 w-full rounded-xl border border-white/10 bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-50"
            >
              {passkeyLoading ? '等待设备验证…' : '使用 Passkey 登录'}
            </button>
          </div>

          <p className="text-center text-sm text-white/40">
            还没有账号？{' '}
            <Link href="/auth/register" className="text-white/70 hover:text-white transition">注册</Link>
          </p>
        </form>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}
