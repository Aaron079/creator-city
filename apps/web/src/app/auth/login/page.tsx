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
  const next = searchParams.get('next') ?? '/create'
  const returnHint = next === '/create'
    ? '登录后将返回创作工作区，继续开始你的项目。'
    : next === '/projects' || next === '/projects?new=1'
      ? '登录后将进入项目中心，查看和管理你的项目。'
      : null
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
    <div className="flex min-h-screen items-center justify-center bg-[var(--cc-paper)] px-4 py-12">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <Link href="/" className="text-2xl font-semibold tracking-tight text-[var(--cc-ink)]">Creator City</Link>
          <p className="mt-2 text-sm text-[var(--cc-muted)]">登录账号</p>
          {returnHint && <p className="mt-2 text-xs leading-5 text-[var(--cc-muted)]">{returnHint}</p>}
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-[var(--cc-line)] bg-white p-6 shadow-[0_18px_55px_rgba(20,30,45,0.07)] sm:p-8">
          {error && (
            <div role="alert" className="rounded-xl border border-[#f1c9c5] bg-[#fff5f4] px-4 py-3 text-sm text-[#b42318]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-[var(--cc-muted)]">邮箱</label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className="w-full rounded-xl border border-[var(--cc-line)] bg-white px-4 py-2.5 text-sm text-[var(--cc-ink)] placeholder:text-[#98a2b3] transition-colors focus:border-[var(--cc-blue)] focus:outline-none"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-[var(--cc-muted)]">密码</label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full rounded-xl border border-[var(--cc-line)] bg-white px-4 py-2.5 text-sm text-[var(--cc-ink)] placeholder:text-[#98a2b3] transition-colors focus:border-[var(--cc-blue)] focus:outline-none"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[var(--cc-blue)] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1e49bc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-blue)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? '登录中…' : '登录'}
          </button>

          <div className="rounded-2xl border border-[var(--cc-line)] bg-[#fafbfc] p-4">
            <div className="text-sm font-medium text-[var(--cc-ink)]">设备生物识别登录</div>
            <p className="mt-1 text-xs leading-5 text-[var(--cc-muted)]">
              已绑定 Passkey 的账号可使用 Touch ID、Face ID、Windows Hello 或系统解锁登录。
              Creator City 不读取或保存指纹、人脸数据。
            </p>
            <button
              type="button"
              onClick={handlePasskeyLogin}
              disabled={passkeyLoading || loading}
              className="mt-3 w-full rounded-xl border border-[var(--cc-line)] bg-white py-2.5 text-sm font-semibold text-[var(--cc-ink)] transition-colors hover:border-[var(--cc-blue)] hover:text-[var(--cc-blue)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-blue)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {passkeyLoading ? '等待设备验证…' : '使用 Passkey 登录'}
            </button>
          </div>

          <p className="text-center text-sm text-[var(--cc-muted)]">
            还没有账号？{' '}
            <Link href="/auth/register" className="font-medium text-[var(--cc-blue)] transition-colors hover:text-[#1e49bc]">注册</Link>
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
