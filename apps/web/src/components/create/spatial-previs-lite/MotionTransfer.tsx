'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Film, ImagePlus, Pause, Play, Save, Trash2 } from 'lucide-react'
import { fetchCurrentUser } from '../../../lib/auth/client'
import { isPlaceholderProjectId } from '../../../lib/routing/placeholders'
import type { TransferStudio } from '../../../lib/spatial-previs-lite/transfer-studio'
import css from './MotionTransfer.module.css'

type Props = { projectId: string; onClose: () => void }
type Draft = { image?: File; video: File; frame: number }
const accountKey = 'creator-city:last-auth-user-id'

// Keep the selected originals and playhead in a single project/account record.
function localDraft(projectId: string, user: string, edit?: Draft | null) {
  return new Promise<Draft | undefined>((resolve, reject) => {
    const current = () => !!user && localStorage.getItem(accountKey) === user
    if (!current()) return reject()
    const open = indexedDB.open('creator-city-motion-transfer', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('drafts')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        if (!current()) return reject()
        const tx = db.transaction('drafts', edit === undefined ? 'readonly' : 'readwrite')
        const store = tx.objectStore('drafts')
        const key = [projectId, user]
        const read = edit === undefined ? store.get(key) : undefined
        if (edit === null) store.delete(key)
        else if (edit) store.put(edit, key)
        tx.onabort = () => reject(tx.error)
        tx.oncomplete = () => {
          try { if (current()) resolve(read?.result); else reject() }
          catch (error) { reject(error) }
        }
      } catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}

function useFileUrl(file?: File) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!file) return
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return file ? url : undefined
}

export default function MotionTransfer({ projectId, onClose }: Props) {
  const videoInput = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const player = useRef<HTMLVideoElement>(null)
  const job = useRef<AbortController>()
  const [studio, setStudio] = useState<TransferStudio>()
  const [image, setImage] = useState<File>()
  const [video, setVideo] = useState<File>()
  const imageUrl = useFileUrl(image)
  const videoUrl = useFileUrl(video)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [view, setView] = useState<'result' | 'video' | 'image'>('video')
  const [busy, setBusy] = useState('')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [owner, setOwner] = useState('')
  const [saved, setSaved] = useState(false)
  const [notice, setNotice] = useState('')
  const touched = useRef(false)

  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    let active = true
    async function restore() {
      try {
        if (!projectId.trim() || isPlaceholderProjectId(projectId) || !localStorage.getItem(accountKey)) return
        const { user, authenticated } = await fetchCurrentUser()
        if (!authenticated || !user || !active) return
        const draft = await localDraft(projectId, user.id)
        if (!active) return
        setOwner(user.id)
        setSaved(!!draft)
        if (!draft || touched.current) return
        setImage(draft.image)
        setVideo(draft.video)
        setFrame(draft.frame)
        setNotice(`已恢复本机素材，上次保存在第 ${draft.frame + 1} 帧。`)
      } catch {
        if (active) setNotice('无法读取本机记录，请检查登录状态与浏览器存储。')
      }
    }
    void restore()
    return () => { active = false; job.current?.abort(); el.close() }
  }, [projectId])
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === accountKey && event.oldValue) onClose()
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [onClose])
  useEffect(() => () => studio?.dispose(), [studio])

  async function saveLocal(remove: boolean) {
    const draft = video ? { image, video, frame } : null
    if (!owner || busy || (!remove && !draft)) return
    if (remove && !window.confirm('清除此项目在本机保存的动作素材？当前预览会保留。')) return
    setBusy(remove ? '正在清除' : '正在保存')
    try {
      await localDraft(projectId, owner, remove ? null : draft)
      setSaved(!remove)
      setNotice(remove ? '本机记录已清除。' : '已保存素材和当前帧，仅此账号与项目可恢复。')
    } catch { setNotice('操作失败，请检查登录账号与本机可用空间。') }
    finally { setBusy('') }
  }

  function resetPreview() {
    touched.current = true
    player.current?.pause()
    setStudio(undefined)
    setFrame(0)
    setNotice('')
    setError('')
    setView('video')
  }

  function choose(kind: 'image' | 'video', file?: File) {
    if (!file || busy) return
    const png = kind === 'image'
    if (!file.size || !(png ? /\.png$/i : /\.mp4$/i).test(file.name)) {
      setError(png ? '请选择有效的 PNG 人物模板。' : '请选择有效的 MP4 动作原片。')
      return
    }
    resetPreview()
    if (png) setImage(file)
    else {
      setVideo(file)
      if (!image) void run(file)
    }
  }

  function seek(index: number, target = studio) {
    if (!target) return
    const next = Math.min(target.count - 1, Math.max(0, index))
    const source = player.current!
    source.pause()
    // Match captureTransfer's frame-centre sampling on variable-rate sources.
    source.currentTime = (next + .5) / target.fps
    target.seek(next)
    setFrame(next)
  }

  useEffect(() => {
    if (!playing || !studio) return
    const source = player.current!
    let last = -1
    let raf = 0
    const tick = () => {
      if (source.paused) return
      const i = Math.min(studio.count - 1, Math.floor(source.currentTime * studio.fps))
      if (i !== last) {
        studio.seek(i)
        setFrame(i)
        last = i
      }
      if (i === studio.count - 1) source.pause()
      else raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [playing, studio])

  // A new video takes priority over the previous preview while React updates the file controls.
  async function run(incoming?: File) {
    const clip = incoming ?? video
    const template = incoming ? undefined : image
    const exporting = incoming ? undefined : studio
    if (!clip || busy || job.current) return
    player.current?.pause()
    const request = job.current = new AbortController()
    const { signal } = request
    const update = (fraction: number) => { if (!signal.aborted) setProgress(Math.round(fraction * 100)) }
    setBusy(exporting ? '正在导出' : template ? '正在迁移' : '正在分析与精修')
    setError('')
    setProgress(0)
    try {
      if (exporting) {
        const blob = await exporting.exportMp4(signal, update)
        if (signal.aborted) return
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = (template ?? clip).name.replace(/\.(png|mp4)$/i, '') + '-动作迁移.mp4'
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      } else {
        const { openTransfer } = await import('../../../lib/spatial-previs-lite/transfer-studio')
        if (signal.aborted) return
        const ready = await openTransfer(canvas.current!, template, clip, signal, update, projectId)
        if (signal.aborted) return ready.dispose()
        seek(incoming ? 0 : frame, ready)
        setStudio(ready)
        setView('result')
      }
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : '处理失败，请检查素材后重试。')
    } finally {
      job.current = undefined
      setBusy('')
    }
  }

  const canRun = !!video && !busy
  const showVideo = studio ? view === 'video' : !!videoUrl
  const showImage = studio ? view === 'image' : !!imageUrl
  return createPortal(<dialog ref={dialog} className={css.desk} aria-label="动作迁移" onCancel={onClose}
    onKeyDown={e => e.stopPropagation()}>
    <header>
      <button type="button" onClick={onClose} aria-label="返回空间预演"><ArrowLeft size={17} />空间预演</button>
      <h2>动作迁移</h2><span>本机工作区</span>
      <button type="button" className={css.primary} disabled={!studio || !!busy} onClick={() => run()}><Download size={15} />下载 MP4</button>
    </header>
    <div className={css.body}>
      <aside>
        <h3>迁移素材</h3>
        {(['video', 'image'] as const).map(kind => {
          const png = kind === 'image'
          if (png && !['localhost', '127.0.0.1'].includes(location.hostname)) return null
          const file = png ? image : video
          const label = png ? '人物模板' : '动作原片'
          return <label key={kind} className={css.file}>
            {png ? <ImagePlus size={18} /> : <Film size={18} />}
            <strong>{png && !file ? '定稿白模' : label}</strong><span>{file ? '更换' : png ? '自定义' : '选择'}</span>
            <small title={file?.name}>{file?.name || (png ? '内置 3D 人物 · 可选自定义 PNG' : 'MP4 · 单人动作，最长 60 秒')}</small>
            <input type="file" id={png ? undefined : videoInput} aria-label={label} disabled={!!busy} accept={png ? 'image/png,.png' : 'video/mp4,.mp4'}
              onChange={e => { choose(kind, e.target.files?.[0]); e.target.value = '' }} />
          </label>
        })}
        {image ? <>
          <button type="button" disabled={!!busy} onClick={() => {
            resetPreview()
            setImage(undefined)
            if (video) void run(video)
          }}>使用定稿白模</button>
          <p>自定义 PNG 需在配有离线动捕模型的本机工作台运行。请使用白底或透明底全身图，并核对转身时被遮挡的手脚。</p>
        </> : <p>单人全身连续入镜，手脚尽量清晰。自动调整重心与脚步，原片仅在本机处理。</p>}
        {!studio && !job.current && (image || video) && <button type="button" className={css.primary} disabled={!canRun} onClick={() => run()}>开始迁移</button>}
        {busy && <div className={css.progress} role="status">{busy}
          {job.current && <><span>{progress}%</span><progress max={100} value={progress} />
            <button type="button" onClick={() => job.current?.abort()}>取消</button></>}
        </div>}
        {error && <p role="alert">{error}</p>}
        {!!studio?.review?.length && <>
          <p>以下片段跟踪不稳，点击对照原片。</p>
          {studio.review.map(({ part, start, end }) =>
            <button key={part} type="button" disabled={!!busy} onClick={() => {
              setView('video')
              seek(Math.round(start * studio.fps))
            }}>
              <Film size={14} />{part} · {start.toFixed(1)}–{end.toFixed(1)} 秒
            </button>)}
        </>}
        <div className={css.storage}>
          <button type="button" disabled={!owner || !canRun} onClick={() => saveLocal(false)}><Save size={14} />保存到本机</button>
          <button type="button" disabled={!owner || !saved || !!busy} onClick={() => saveLocal(true)}><Trash2 size={14} />清除</button>
          <p role="status">{notice || (owner ? '保存后可在此浏览器恢复本项目素材。' : '未核验账号或项目时，仅可临时使用。')}</p>
        </div>
      </aside>
      <section className={css.preview}>
        <div className={css.views}>
          {studio ? (['result', 'video', 'image'] as const).slice(0, image ? 3 : 2).map((mode, i) => <button key={mode} type="button"
            aria-pressed={view === mode} onClick={() => setView(mode)}>{['迁移结果','同步比较','原图对照'][i]}</button>) : <h3>素材预览</h3>}
          {studio && <small>{studio.fps.toFixed(2)} 帧/秒</small>}
        </div>
        <div className={css.stage}>
          {showImage && <figure><figcaption>人物原图</figcaption>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt="人物模板原图" onError={() => setError('无法打开模板，请重新选择 PNG。')} />
          </figure>}
          <figure hidden={!showVideo}><figcaption>动作原片</figcaption>
            <video muted playsInline preload="auto" src={videoUrl} ref={player} aria-label="动作原片预览"
              onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
              onError={() => setError('浏览器无法播放此原片，请更换可解码的 MP4。')} />
          </figure>
          <figure hidden={!studio}><figcaption>迁移结果</figcaption><canvas ref={canvas} aria-label="动作迁移结果" /></figure>
          {!studio && !imageUrl && !videoUrl && <label className={css.empty} htmlFor={videoInput}><Film size={32} strokeWidth={1.3} />
            <strong>选择动作原片</strong><span>自动生成 3D 白模，可逐帧对照。支持的设备可导出 4K。</span></label>}
        </div>
        {studio && <div className={css.transport}>
          <button type="button" aria-label="上一帧" disabled={!!busy || frame === 0} onClick={() => seek(frame - 1)}><ChevronLeft size={17} /></button>
          <button type="button" aria-label={playing ? '暂停' : '播放'} disabled={!!busy} onClick={() => {
            if (playing) return seek(frame)
            if (frame >= studio.count - 1) seek(0)
            void player.current?.play().catch(() => setError('原片播放失败，请检查视频格式。'))
          }}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
          <button type="button" aria-label="下一帧" disabled={!!busy || frame >= studio.count - 1} onClick={() => seek(frame + 1)}><ChevronRight size={17} /></button>
          <input type="range" disabled={!!busy} aria-label="逐帧查看" min={0} max={studio.count - 1} value={frame} onChange={e => seek(Number(e.target.value))} />
          <output>{frame + 1} / {studio.count} 帧</output>
        </div>}
      </section>
    </div>
  </dialog>, document.body)
}
