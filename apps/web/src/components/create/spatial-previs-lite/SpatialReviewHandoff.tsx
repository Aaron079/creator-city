'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { buildSpatialVideoDraft } from '@/lib/spatial-previs-lite/director-instructions'
import {
  inspectBlocking, inspectFrame, projectVideoChoices, reviewLinks, videoReviewSource,
  type ProjectVideo, type ReviewIssue,
} from '@/lib/spatial-previs-lite/director-review'
import type { SpatialPrevisState } from '@/lib/spatial-previs-lite/state'

type Props = {
  state: SpatialPrevisState
  videoUrl: string | null
  onSeek: (time: number) => void
  onCreateVideoDraft?: (prompt: string, sourceAssetId?: string) => void
}

const button = 'rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs text-white/90 hover:bg-white/10 disabled:opacity-40'

export default function SpatialReviewHandoff(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="h-7 rounded-md border border-cyan-100/20 bg-cyan-100/[0.08] px-2.5 text-[10px] text-cyan-50">审片与精修</button>
      {open && createPortal(<ReviewDialog key={props.state.projectId} {...props} close={() => setOpen(false)} />, document.body)}
    </>
  )
}

function ReviewDialog({ state, videoUrl, onSeek, onCreateVideoDraft, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [projectMode, setProjectMode] = useState(false)
  const [videos, setVideos] = useState<ProjectVideo[]>([])
  const [status, setStatus] = useState('')
  const [assetId, setAssetId] = useState('')
  const selected = videos.find(video => video.id === assetId)
  const issues = useMemo(() => inspectBlocking(state), [state])

  useEffect(() => {
    const panel = dialog.current!
    panel.showModal()
    return () => panel.close()
  }, [])

  useEffect(() => {
    if (!projectMode) return
    const controller = new AbortController()
    setStatus('正在读取本项目的视频…')
    fetch(`/api/assets?projectId=${encodeURIComponent(state.projectId)}&type=VIDEO&limit=200`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const data = await response.json()
        if (controller.signal.aborted) return
        if (!response.ok || !data.success || !Array.isArray(data.assets)) throw new Error()
        const choices = projectVideoChoices(data.assets, state.projectId)
        setVideos(choices)
        setStatus(choices.length ? '' : '项目中还没有已保存的视频。生成后请先保存到当前项目。')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('无法读取作品，请检查登录和项目权限后重试。')
      })
    return () => controller.abort()
  }, [projectMode, state.projectId])

  return (
    <dialog ref={dialog} aria-label="审片与精修" onCancel={close} onKeyDown={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}
      className="m-auto max-h-[90dvh] w-[min(94vw,740px)] overflow-y-auto rounded-2xl border border-white/15 bg-[#14191f] p-5 text-sm text-zinc-100 shadow-2xl backdrop:bg-black/60">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">审片与精修</h2>
        {onCreateVideoDraft && <button type="button" className={button} onClick={() => {
          setAssetId('')
          setVideos([])
          setProjectMode(!projectMode)
        }}>{projectMode ? '返回预演' : '选择项目作品'}</button>}
        <button type="button" className={button} onClick={close}>关闭</button>
      </div>
      {projectMode && (status ? <p role="status">{status}</p> : (
        <select aria-label="本项目视频" value={assetId} onChange={event => setAssetId(event.target.value)} className="w-full rounded-lg bg-zinc-800 p-2">
          <option value="">选择本项目视频</option>
          {videos.map(video => <option key={video.id} value={video.id}>{video.title || video.name} · {video.id.slice(-6)}</option>)}
        </select>
      ))}
      {!projectMode && (
        <div className="space-y-2">
          <p className="text-xs text-zinc-300">预演构图 · 每 0.25 秒检查人物中心与机位距离，点击问题返回导演台调整。</p>
          {issues.length === 0 && <p className="text-xs text-teal-200">采样点未见人物中心出画或机位过近。</p>}
          {issues.map(issue => <button key={issue.time} type="button" className={button} onClick={() => { onSeek(issue.time); close() }}>{issue.time}s · {issue.label} ↗</button>)}
        </div>
      )}
      {(!projectMode || selected) && <ReviewCut key={assetId} state={state} videoUrl={videoUrl} asset={selected} onCreateVideoDraft={onCreateVideoDraft} />}
    </dialog>
  )
}

function ReviewCut({ state, asset, videoUrl, onCreateVideoDraft }: Omit<Props, 'onSeek'> & { asset?: ProjectVideo }) {
  const player = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const previous = useRef<{ time: number; pixels: Uint8ClampedArray; label?: string }>()
  const [issues, setIssues] = useState<ReviewIssue[]>([])
  const [warning, setWarning] = useState('')
  const [start, setStart] = useState(0)
  const [notes, setNotes] = useState<Record<number, string>>({})
  const note = notes[start] ?? ''
  const source = asset ? videoReviewSource(asset) : videoUrl
  const links = asset && reviewLinks(asset)
  const prompt = useMemo(() => asset ? asset.prompt || '' : buildSpatialVideoDraft(state, start), [asset, state, start])

  function sample(video: HTMLVideoElement) {
    const time = video.currentTime
    const last = previous.current
    if (warning || video.seeking || video.readyState < 2 || (last && time < last.time + 0.45)) return
    try {
      const context = canvas.current!.getContext('2d', { willReadFrequently: true })!
      context.drawImage(video, 0, 0, 48, 27)
      const pixels = context.getImageData(0, 0, 48, 27).data
      const label = inspectFrame(pixels, last?.pixels)
      if (label && label !== last?.label) {
        setIssues(current => current.some(item => item.label === label && Math.abs(item.time - time) < 0.5) ? current : [...current, { time, label }])
      }
      previous.current = { time, pixels, label }
    } catch {
      setWarning('浏览器无法读取画面，自动抽检不可用。可播放并手动标记。')
    }
  }

  function mark(time: number, label = '') {
    if (!player.current) return
    player.current.pause()
    player.current.currentTime = time
    const cut = asset ? 0 : Math.min(Math.ceil(state.durationSec / 5) - 1, Math.floor(time / 5)) * 5
    setStart(cut)
    const stamp = asset ? `原片 ${time.toFixed(2)} 秒` : `片段 ${(time - cut).toFixed(2)} 秒`
    setNotes(current => ({ ...current, [cut]: [current[cut], `${stamp}：${label}`].filter(Boolean).join('\n') }))
  }

  return (
    <div className="mt-4 space-y-3 text-xs">
      {source ? <>
        <video ref={player} controls playsInline preload="metadata" className="max-h-[37vh] w-full rounded-xl bg-black" src={source}
          onTimeUpdate={event => sample(event.currentTarget)} onSeeking={() => { previous.current = undefined }}
          onError={() => setWarning('视频加载失败，请检查素材状态。')} />
        <canvas hidden ref={canvas} width={48} height={27} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={button} onClick={() => mark(player.current!.currentTime)}>标记当前时间</button>
          <span className="text-zinc-400">{warning || '播放时在本机抽检黑帧与静止画面，仅供复核。'}</span>
          {issues.map(issue => <button key={issue.time} type="button" className={button} onClick={() => mark(issue.time, issue.label)}>{issue.time.toFixed(2)}s · {issue.label}</button>)}
        </div>
      </> : <p className="text-zinc-400">{asset ? '此作品缺少视频文件。' : '录制白模参考视频后，可在这里回放并标记时间。'}</p>}
      {!asset && <label className="flex items-center gap-2">视频节点 · 5 秒一段
        <select aria-label="预演片段" className="rounded-lg bg-zinc-800 p-2" value={start} onChange={event => {
          const time = Number(event.target.value)
          setStart(time)
          if (player.current) player.current.currentTime = time
        }}>
          {Array.from({ length: Math.ceil(state.durationSec / 5) }, (_, i) => <option key={i} value={i * 5}>{i * 5}–{Math.min(i * 5 + 5, state.durationSec)} 秒{(i + 1) * 5 > state.durationSec ? ' · 末尾保持至 5 秒' : ''}</option>)}
        </select>
      </label>}
      {prompt && <details><summary className="cursor-pointer text-teal-200">{asset ? '原片提示词' : '查看分段调度'}</summary><p className="mt-2 whitespace-pre-wrap text-zinc-300">{prompt}</p></details>}
      {onCreateVideoDraft && <>
        <textarea aria-label="精修要求" className="w-full rounded-lg bg-black/25 p-3 text-sm" rows={3} value={note} onChange={event => setNotes({ ...notes, [start]: event.target.value })}
          placeholder={asset ? '写下这一版需要保留和调整的内容' : '补充人物、场景或风格要求'} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={Boolean(asset && !note.trim())} className={button}
            onClick={() => onCreateVideoDraft([prompt, note.trim()].filter(Boolean).join('\n'), asset?.id)}>{asset ? '新建精修草稿' : '新建视频草稿'}</button>
          {links && <>
            <a className={button} target="_blank" rel="noopener noreferrer" href={links.delivery}>客户审片与交付 ↗</a>
            <a className={button} target="_blank" rel="noopener noreferrer" href={links.licensing}>作品授权与挂牌 ↗</a>
          </>}
        </div>
        <p className="text-zinc-400">草稿仅带入文字，按 5 秒生成。可在节点中修改或补充参考图。生成、交付和挂牌均需另行确认。</p>
      </>}
    </div>
  )
}
