'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { interactionIssue } from '@/lib/spatial-previs-lite/interaction'
import { buildCastHandoff } from '@/lib/spatial-previs-lite/cast-handoff'
import { comparisonUrl, saveShot, shotStarts, type SpatialShot } from '@/lib/spatial-previs-lite/shot-handoff'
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
  workflowId?: string
  playheadSec: number
  sourceShot?: Pick<SpatialShot, 'startSec' | 'note' | 'referenceVideoAssetId'>
  renderShot: (startSec: number, signal?: AbortSignal) => Promise<Blob>
  onCreateVideoDraft?: (prompt: string, sourceAssetId?: string, shot?: SpatialShot) => void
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

function ReviewDialog({ state, videoUrl, onSeek, onCreateVideoDraft, close, ...shotProps }: Props & { close: () => void }) {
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
          <p className="text-xs text-zinc-300">预演构图 · 每 0.25 秒检查人物中心、机位距离{state.partner || state.third || state.fourth ? '、演员间距与前后遮挡' : ''}，点击问题返回导演台调整。</p>
          {issues.length === 0 && <p className="text-xs text-teal-200">采样点未见人物中心出画或机位过近。</p>}
          {issues.map(issue => <button key={issue.time} type="button" className={button} onClick={() => { onSeek(issue.time); close() }}>{issue.time}s · {issue.label} ↗</button>)}
        </div>
      )}
      {(!projectMode || selected) && <ReviewCut key={assetId} {...shotProps} state={state} videoUrl={videoUrl} asset={selected} onCreateVideoDraft={onCreateVideoDraft} />}
    </dialog>
  )
}

function ReviewCut({ state, asset, videoUrl, onCreateVideoDraft, renderShot, workflowId, sourceShot, playheadSec }: Omit<Props, 'onSeek'> & { asset?: ProjectVideo }) {
  const player = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const previous = useRef<{ time: number; pixels: Uint8ClampedArray; label?: string }>()
  const [issues, setIssues] = useState<ReviewIssue[]>([])
  const [warning, setWarning] = useState('')
  const shotStart = sourceShot?.startSec
  const shotNote = sourceShot?.note
  const [playhead] = useState(() => Number(playheadSec.toFixed(1)))
  const cue = !asset && state.interaction && !interactionIssue(state) ? state.interaction : undefined
  const firstLine = !asset && state.lines?.[0]
  const pairStart = firstLine ? Math.min(firstLine.timeSec, state.durationSec - 5) : cue && Math.min(state.durationSec - 5, Math.max(0, (cue.startSec + cue.endSec - 5) / 2))
  const initial = !asset && shotStart !== undefined && shotStart < state.durationSec ? shotStart : pairStart ?? 0
  const [start, setStart] = useState(initial)
  const [notes, setNotes] = useState<Record<number, string>>(!asset && shotNote ? { [initial]: shotNote } : {})
  const [clip, setClip] = useState<{ url: string; file: Blob } | null>(null)
  const [busy, setBusy] = useState('')
  const [failure, setFailure] = useState('')
  const original = useRef<HTMLVideoElement>(null)
  const [compare, setCompare] = useState(false)
  const originalUrl = clip && comparisonUrl(sourceShot, start)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => () => operation.current?.abort(), [])
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url) }, [clip])
  const note = notes[start] ?? ''
  const source = asset ? videoReviewSource(asset) : clip?.url ?? videoUrl
  const links = asset && reviewLinks(asset)
  const prompt = useMemo(() => asset ? asset.prompt || '' : buildSpatialVideoDraft(state, start), [asset, state, start])

  function syncOriginal() {
    const a = original.current
    const b = player.current
    if (!a || !b || a.readyState < 1) return
    if (Math.abs(a.currentTime - b.currentTime) > (b.paused || b.seeking ? 0.01 : 0.08)) a.currentTime = b.currentTime
    a.playbackRate = b.playbackRate
    if (b.paused || b.seeking) a.pause()
    else if (a.paused) void a.play().catch(() => {
      if (!b.paused && !b.seeking) setWarning('原镜头无法联播，请暂停后拖动进度条对比。')
    })
  }

  async function prepareClip() {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setFailure('')
    player.current?.pause()
    setBusy(clip ? '正在保存到项目素材…' : '正在本机绘制 120 帧…')
    try {
      if (clip && workflowId && onCreateVideoDraft) {
        const shot = await saveShot({ state, workflowId, startSec: start, file: clip.file, note, signal: controller.signal })
        controller.signal.throwIfAborted()
        onCreateVideoDraft(['参考视频 1 的动作节奏、空间关系和运镜，人物与场景外观按创作要求呈现。', prompt, note.trim()].filter(Boolean).join('\n'), undefined, shot)
      } else {
        const file = await renderShot(start, controller.signal)
        controller.signal.throwIfAborted()
        setClip({ file, url: URL.createObjectURL(file) })
        setIssues([])
        setWarning('')
        previous.current = undefined
      }
    } catch (error) {
      if (!controller.signal.aborted) setFailure(clip
        ? '保存未确认，未创建草稿。请检查网络与项目权限，或先下载片段。'
        : error instanceof Error ? error.message : '白模导出失败，请重试。')
    } finally {
      operation.current = null
      if (!controller.signal.aborted) setBusy('')
    }
  }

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
    const cut = asset ? 0 : clip || (time >= start && time < start + 5) ? start : Math.min(Math.ceil(state.durationSec / 5) - 1, Math.floor(time / 5)) * 5
    setStart(cut)
    const stamp = asset ? `原片 ${time.toFixed(2)} 秒` : `片段 ${(clip ? time : time - cut).toFixed(2)} 秒`
    setNotes(current => ({ ...current, [cut]: [current[cut], `${stamp}：${label}`].filter(Boolean).join('\n') }))
  }

  return (
    <div className="mt-4 space-y-3 text-xs">
      {source ? <>
        <div className={compare ? 'grid grid-cols-1 gap-2 sm:grid-cols-2' : ''}>
          {compare && originalUrl && <div>
            <p className="mb-1 text-zinc-300">原镜头</p>
            <video ref={original} aria-label="原镜头" muted playsInline className="w-full rounded-xl bg-black" src={originalUrl}
              onLoadedMetadata={syncOriginal} onError={() => { setCompare(false); setWarning('原镜头暂时无法读取，副本仍可预览。') }} />
          </div>}
          <div>
            {compare && <p className="mb-1 text-teal-200">当前副本 · 拖动进度同步对比</p>}
            <video ref={player} controls playsInline preload="metadata" className="max-h-[37vh] w-full rounded-xl bg-black" src={source}
              onPlay={syncOriginal} onPause={syncOriginal} onSeeked={syncOriginal} onRateChange={syncOriginal}
              onTimeUpdate={event => { syncOriginal(); sample(event.currentTarget) }}
              onSeeking={() => { previous.current = undefined; syncOriginal() }}
              onError={() => setWarning('视频加载失败，请检查素材状态。')} />
          </div>
        </div>
        <canvas hidden ref={canvas} width={48} height={27} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!!busy} className={button} onClick={() => mark(player.current!.currentTime)}>标记当前时间</button>
          <span className="text-zinc-400">{warning || '播放时在本机抽检黑帧与静止画面，仅供复核。'}</span>
          {issues.map(issue => <button key={issue.time} type="button" className={button} onClick={() => mark(issue.time, issue.label)}>{issue.time.toFixed(2)}s · {issue.label}</button>)}
        </div>
      </> : <p className="text-zinc-400">{asset ? '此作品缺少视频文件。' : '可从主时间尺停留的位置开始预览。预览在本机运行，不上传、不调用模型。'}</p>}
      {!asset && <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">白模片段
          <select disabled={!!busy} aria-label="预演片段" className="rounded-lg bg-zinc-800 p-2" value={start} onChange={event => {
            const time = Number(event.target.value)
            setStart(time)
            setClip(null)
            setCompare(false)
            setFailure('')
            setIssues([])
            setWarning('')
            previous.current = undefined
            if (player.current && !clip) player.current.currentTime = time
          }}>
            {shotStarts(state.durationSec, playhead, shotStart, pairStart).map(time => (
              <option key={time} value={time}>
                {time === pairStart ? firstLine ? '对白 · ' : '互动 · ' : time === playhead && time % 5 !== 0 ? '时间尺 · ' : ''}{time}–{Math.min(time + 5, state.durationSec)} 秒{time + 5 > state.durationSec ? ' · 末尾保持至 5 秒' : ''}
              </option>
            ))}
          </select>
        </label>
        {!clip && <button type="button" className={button} disabled={!!busy} onClick={prepareClip}>预览这 5 秒</button>}
        {!asset && <button type="button" className={button} disabled={!!busy} onClick={() => {
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob([JSON.stringify(buildCastHandoff(state, start))], { type: 'application/json' }))
          link.download = '调度-' + start + 's.json'
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        }}>下载调度 JSON</button>}
        {clip && <>
          <a className="text-teal-200 hover:underline" href={clip.url} download={`白模-${start}s.mp4`}>下载 MP4</a>
          <span className="text-zinc-400">1080p · 24 fps · {(clip.file.size / 1048576).toFixed(1)} MB</span>
        </>}
        {originalUrl && <button type="button" disabled={!!busy} aria-pressed={compare} className={button}
          onClick={() => setCompare(!compare)}>{compare ? '只看副本' : '并排对比'}</button>}
        {busy && <span role="status" className="text-teal-200">{busy}</span>}
        {busy && !clip && <button type="button" className={button} onClick={() => { operation.current?.abort(); setBusy('') }}>取消预览</button>}
      </div>}
      {failure && <p role="alert" className="text-amber-200">{failure}</p>}
      {prompt && <details><summary className="cursor-pointer text-teal-200">{asset ? '原片提示词' : '查看分段调度'}</summary><p className="mt-2 whitespace-pre-wrap text-zinc-300">{prompt}</p></details>}
      {onCreateVideoDraft && <>
        <textarea disabled={!!busy} aria-label="精修要求" className="w-full rounded-lg bg-black/25 p-3 text-sm" rows={3} value={note} onChange={event => setNotes({ ...notes, [start]: event.target.value })}
          placeholder={asset ? '写下这一版需要保留和调整的内容' : '补充人物、场景或风格要求'} />
        <div className="flex flex-wrap items-center gap-2">
          {clip && workflowId && <button type="button" disabled={!!busy} onClick={prepareClip}
            className="rounded-lg bg-teal-200 px-3 py-2 font-semibold text-zinc-950 hover:bg-teal-100 disabled:opacity-50">保存白模并新建草稿</button>}
          <button type="button" disabled={!!busy || Boolean(asset && !note.trim())} className={button}
            onClick={() => onCreateVideoDraft([prompt, note.trim()].filter(Boolean).join('\n'), asset?.id)}>{asset ? '新建精修草稿' : '仅创建文字草稿'}</button>
          {links && <>
            <a className={button} target="_blank" rel="noopener noreferrer" href={links.delivery}>客户审片与交付 ↗</a>
            <a className={button} target="_blank" rel="noopener noreferrer" href={links.licensing}>作品授权与挂牌 ↗</a>
          </>}
        </div>
        <p className="text-zinc-400">{asset ? '精修草稿只带入文字与原片标识。' : clip ? '仅上传这 5 秒。新节点先存本地，点击画布「保存到云端」同步镜头。' : '在主时间尺停到想要的画面，就能从该处选取 5 秒。'}创建草稿不会启动生成或扣费。</p>
      </>}
    </div>
  )
}
