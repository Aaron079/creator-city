'use client'

import { useEffect, useRef, useState } from 'react'
import type { DirectorPlan } from '@/lib/spatial-previs-lite/director-plan'
import { buildReferencePlan, type Pixel } from '@/lib/spatial-previs-lite/reference-motion'
import { sampleReferenceVideo } from '@/lib/spatial-previs-lite/reference-video'
import type { SpatialPrevisState } from '@/lib/spatial-previs-lite/state'

type Props = {
  state: SpatialPrevisState
  busy: boolean
  onBusy: (busy: boolean) => void
  onPlan: (plan: DirectorPlan) => void
}

export default function SpatialReferenceVideo({ state, busy, onBusy, onPlan }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const job = useRef<AbortController | null>(null)
  const [url, setUrl] = useState('')
  const [marker, setMarker] = useState<(Pixel & { time: number })>()
  const [marking, setMarking] = useState(false)
  const [duration, setDuration] = useState(0)
  const [cursor, setCursor] = useState(0)
  const [length, setLength] = useState(state.durationSec)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const start = marker?.time ?? cursor
  const seconds = Math.min(30, length, duration - start)

  useEffect(() => () => {
    job.current?.abort()
    if (url) URL.revokeObjectURL(url)
  }, [url])

  async function analyze() {
    const clip = video.current
    if (!clip || busy || job.current || seconds < 0.5) return
    const controller = job.current = new AbortController()
    setProgress(0)
    setError('')
    onBusy(true)
    try {
      const samples = await sampleReferenceVideo(clip, start, seconds, marker, controller.signal, setProgress)
      if (!controller.signal.aborted) onPlan(buildReferencePlan(state, samples, start))
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '无法读取视频。')
    } finally {
      job.current = null
      if (video.current === clip) {
        clip.currentTime = start
        setCursor(start)
        onBusy(false)
      }
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-white/10 bg-black/15 p-2.5 text-[11px] leading-5 text-white/70">
      <label className="block font-medium text-cyan-100">视频参考 · 仅本机处理
        <input type="file" accept="video/*" aria-label="选择参考视频" disabled={busy}
          className="mt-1 block w-full rounded bg-black/20 text-white/60 file:mr-2 file:rounded file:border-0 file:bg-cyan-100/10 file:px-2 file:py-1 file:text-white"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            setMarker(undefined)
            setMarking(false)
            setError('')
            setDuration(0)
            setCursor(0)
            setUrl(URL.createObjectURL(file))
          }} />
      </label>
      {url && <>
        <div className="relative mx-auto w-fit">
          <video key={url} ref={video} src={url} controls={!marking && !busy} playsInline muted preload="auto"
            className="block max-h-48 max-w-full rounded"
            onLoadedData={(event) => {
              const value = event.currentTarget.duration
              if (Number.isFinite(value)) setDuration(value)
              else setError('该视频没有可读取的时长，请换一个文件。')
            }}
            onTimeUpdate={(event) => setCursor(event.currentTarget.currentTime)}
            onError={() => setError('浏览器无法解码，请换用可播放的视频。')} />
          {marking && <button type="button" aria-label="点选人物躯干" className="absolute inset-0 cursor-crosshair"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setMarker({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height, time: video.current!.currentTime })
              setMarking(false)
            }} />}
          {marker && Math.abs(cursor - marker.time) < 0.05 && <span aria-hidden className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-cyan-400/60 shadow" style={{ left: marker.x * 100 + '%', top: marker.y * 100 + '%' }} />}
        </div>
        {duration > 0 && <>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy} className="rounded border border-cyan-200/40 px-2 py-1 text-cyan-100" onClick={() => {
              video.current?.pause()
              setMarking(!marking)
            }}>{marking ? '取消标记' : marker ? '重新标记' : '标记人物'}</button>
            {marker && <button type="button" disabled={busy} onClick={() => { setMarker(undefined); setMarking(false) }}>移除标记</button>}
            <label className="ml-auto">取样 <input type="number" aria-label="取样秒数" min={0.5} max={30} step={0.5} value={length} disabled={busy}
              className="w-14 rounded border border-white/15 bg-black/30 px-1.5 py-1 text-white/90" onChange={(event) => setLength(Math.min(30, Number(event.target.value)))} /> 秒</label>
          </div>
          <p>{marking ? '点选人物躯干上有纹理的位置。' : marker ? '已锁定标记帧为起点，提取横向走位与运镜。' : '暂停在起始帧。未标记人物时仅估算运镜。'}</p>
          {job.current
            ? <button type="button" className="w-full rounded bg-white/10 py-1.5" onClick={() => job.current?.abort()}>分析中 {progress}% · 取消</button>
            : <button type="button" disabled={busy || marking || seconds < 0.5} className="w-full rounded bg-cyan-200/15 py-1.5 text-cyan-50 disabled:opacity-40" onClick={analyze}>
                {seconds < 0.5 ? '请保留至少 0.5 秒' : `本地提取 ${start.toFixed(1)}–${(start + seconds).toFixed(1)} 秒 · 免费`}
              </button>}
        </>}
      </>}
      {error && <p role="alert" className="text-rose-200">{error}</p>}
    </div>
  )
}
