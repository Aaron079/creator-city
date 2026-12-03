'use client'

import { useRef, useState } from 'react'

type DeliveryItem = {
  id: string
  title?: string | null
  type?: string
  url?: string | null
}

export type DeliveryCommentForDisplay = {
  id: string
  itemId?: string | null
  authorName?: string | null
  authorEmail?: string | null
  body: string
  status: string
  createdAt: string
  timecodeMs?: number | null
  item?: { id: string; title: string | null } | null
}

type Props = {
  token: string
  items: DeliveryItem[]
  initialComments?: DeliveryCommentForDisplay[]
}

function statusLabel(status: string) {
  if (status === 'approved') return '已通过'
  if (status === 'change_requested') return '要求修改'
  return '评论'
}

function statusBadgeClass(status: string) {
  if (status === 'approved') return 'bg-emerald-400/15 text-emerald-200'
  if (status === 'change_requested') return 'bg-amber-400/15 text-amber-200'
  return 'bg-sky-400/15 text-sky-200'
}

export function DeliveryFeedbackForm({ token, items, initialComments = [] }: Props) {
  const [comments, setComments] = useState<DeliveryCommentForDisplay[]>(initialComments)
  const [itemId, setItemId] = useState('')
  const [status, setStatus] = useState<'comment' | 'approved' | 'change_requested'>('comment')
  const [authorName, setAuthorName] = useState('')
  const [authorEmail, setAuthorEmail] = useState('')
  const [body, setBody] = useState('')
  const [videoCurrentMs, setVideoCurrentMs] = useState(0)
  const [timecodeMs, setTimecodeMs] = useState<number | null>(null)
  const [jumpTarget, setJumpTarget] = useState<{ itemId: string; timecodeMs: number } | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  function jumpToComment(comment: DeliveryCommentForDisplay) {
    if (!comment.itemId || comment.timecodeMs == null) return
    setItemId(comment.itemId)
    setTimecodeMs(comment.timecodeMs)
    setJumpTarget({ itemId: comment.itemId, timecodeMs: comment.timecodeMs })
    if (comment.itemId === itemId && videoRef.current?.readyState) {
      videoRef.current.currentTime = comment.timecodeMs / 1000
      videoRef.current.focus()
      setVideoCurrentMs(comment.timecodeMs)
      setJumpTarget(null)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setMessage(null)
    const res = await fetch(`/api/delivery/${encodeURIComponent(token)}/comments`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        itemId: itemId || null,
        status,
        authorName,
        authorEmail,
        body,
        timecodeMs: items.find((item) => item.id === itemId)?.type === 'video' ? timecodeMs : null,
      }),
    })
    const raw = await res.text()
    let data: { success?: boolean; comment?: DeliveryCommentForDisplay; message?: string; errorCode?: string } = {}
    try { data = JSON.parse(raw) as typeof data } catch { /* non-json body */ }
    setSubmitting(false)
    if (!res.ok || !data.success) {
      const errMsg = data.message ?? `提交反馈失败（${res.status}）`
      const errCode = data.errorCode ? `[${data.errorCode}] ` : ''
      setMessage({ ok: false, text: `${errCode}${errMsg}` })
      return
    }
    if (data.comment) {
      setComments((prev) => [data.comment!, ...prev])
    }
    setBody('')
    setItemId('')
    setStatus('comment')
    setTimecodeMs(null)
    setMessage({ ok: true, text: '评论已保存' })
  }

  return (
    <div className="space-y-5">
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            placeholder="姓名（可选）"
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:ring-1 focus:ring-white/30"
          />
          <input
            value={authorEmail}
            onChange={(e) => setAuthorEmail(e.target.value)}
            placeholder="邮箱（可选）"
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:ring-1 focus:ring-white/30"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <select
            value={itemId}
            onChange={(e) => {
              setItemId(e.target.value)
              setVideoCurrentMs(0)
              setTimecodeMs(null)
              setJumpTarget(null)
            }}
            className="rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-white/30"
          >
            <option value="">整体交付</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>{item.title || '未命名条目'}</option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-white/30"
          >
            <option value="comment">评论</option>
            <option value="approved">标记通过</option>
            <option value="change_requested">要求修改</option>
          </select>
        </div>
        {items.some((item) => item.id === itemId && item.type === 'video') ? (() => {
          const selectedVideo = items.find((item) => item.id === itemId)
          return selectedVideo?.url ? (
            <div className="space-y-2 rounded-md border border-white/10 bg-black/25 p-3">
              <video
                key={selectedVideo.id}
                ref={videoRef}
                src={selectedVideo.url}
                controls
                preload="metadata"
                onTimeUpdate={(event) => setVideoCurrentMs(Math.round(event.currentTarget.currentTime * 1000))}
                onLoadedMetadata={(event) => {
                  if (jumpTarget?.itemId === selectedVideo.id) {
                    event.currentTarget.currentTime = jumpTarget.timecodeMs / 1000
                    setVideoCurrentMs(jumpTarget.timecodeMs)
                    setJumpTarget(null)
                  }
                }}
                className="max-h-[360px] w-full rounded bg-black"
              />
              <div className="flex flex-wrap items-center gap-2 text-xs text-white/55">
                <span>播放位置：{(videoCurrentMs / 1000).toFixed(3)} 秒</span>
                <button type="button" onClick={() => setTimecodeMs(videoCurrentMs)} className="rounded border border-white/10 px-2 py-1 text-white/75">将当前时间用于批注</button>
                {timecodeMs !== null ? <span>批注位置：{(timecodeMs / 1000).toFixed(3)} 秒</span> : <span>尚未绑定时间码</span>}
              </div>
            </div>
          ) : <p className="text-xs text-amber-200/75">该视频没有可播放地址，无法添加时间码。</p>
        })() : null}
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          required
          maxLength={2000}
          rows={4}
          placeholder="写下反馈..."
          className="w-full rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:ring-1 focus:ring-white/30"
        />
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-100 disabled:opacity-50"
        >
          {submitting ? '提交中...' : '提交反馈'}
        </button>
        {message ? <p className={`text-sm ${message.ok ? 'text-emerald-300' : 'text-red-300'}`}>{message.text}</p> : null}
      </form>

      {comments.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="text-sm font-semibold text-white/60">已提交的反馈</h3>
          {comments.map((c) => (
            <div key={c.id} className="rounded-md border border-white/10 bg-black/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{c.authorName || '匿名客户'}</span>
                <span className={`rounded-full px-2.5 py-1 text-xs ${statusBadgeClass(c.status)}`}>{statusLabel(c.status)}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white/70">{c.body}</p>
              {c.item?.title && (
                <p className="mt-1 text-xs text-white/35">关联：{c.item.title}</p>
              )}
              {c.timecodeMs !== null && c.timecodeMs !== undefined ? (
                <button type="button" onClick={() => jumpToComment(c)} className="mt-1 text-left text-xs text-cyan-200/75 underline underline-offset-2">
                  跳转到 {formatTimecode(c.timecodeMs)}
                </button>
              ) : null}
              <p className="mt-1 text-xs text-white/35">{new Date(c.createdAt).toLocaleString('zh-CN')}</p>
            </div>
          ))}
        </div>
      )}

      {comments.length === 0 && (
        <p className="text-xs text-white/30">暂无评论。</p>
      )}
    </div>
  )
}

function formatTimecode(milliseconds: number) {
  const hours = Math.floor(milliseconds / 3600000)
  const minutes = Math.floor((milliseconds % 3600000) / 60000)
  const seconds = Math.floor((milliseconds % 60000) / 1000)
  const millis = milliseconds % 1000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
}
