'use client'

import { useEffect, useMemo, useState } from 'react'
import type { DirectorPlan, DirectorScope } from '@/lib/spatial-previs-lite/director-plan'
import { DIRECTOR_SCOPES, applyDirectorPlan, directorContext, parseDirectorPlan, reviewDirectorPlan, scopeDirectorPlan } from '@/lib/spatial-previs-lite/director-plan'
import type { SpatialPrevisState, SpatialVec3 } from '@/lib/spatial-previs-lite/state'
import { ACTOR_ACTIONS } from '@/lib/spatial-previs-lite/actor-motion'
import { CAMERA_MOVE_OPTIONS } from '@/lib/spatial-previs-lite/camera-moves'
import SpatialReferenceVideo from './SpatialReferenceVideo'

type Props = {
  state: SpatialPrevisState
  onApply: (state: SpatialPrevisState) => void
  previewActive?: boolean
  onPreview?: (state: SpatialPrevisState | null) => void
}

export default function SpatialDirectorAgent({ state, onApply, previewActive, onPreview }: Props) {
  const [instruction, setInstruction] = useState('')
  const [plan, setPlan] = useState<DirectorPlan | null>(null)
  const [baseline, setBaseline] = useState('')
  const [applyActor, setApplyActor] = useState(true)
  const [applyCamera, setApplyCamera] = useState(true)
  const [busy, setBusy] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [scope, setScope] = useState<DirectorScope>('联合编排')
  const [error, setError] = useState('')
  const current = useMemo(() => JSON.stringify(state), [state])
  const stale = !!plan && baseline !== current

  const review = useMemo(() => {
    if (!plan || stale || (!applyActor && !applyCamera)) return null
    try {
      const selected = parseDirectorPlan(JSON.stringify({
        ...plan, actor: applyActor ? plan.actor : undefined, camera: applyCamera ? plan.camera : undefined,
      }), state.durationSec)
      const draft = applyDirectorPlan(state, selected)
      return { draft, advice: reviewDirectorPlan(selected, draft), error: '' }
    } catch (cause) {
      return { draft: null, advice: [], error: cause instanceof Error ? cause.message : '请检查点位。' }
    }
  }, [plan, state, stale, applyActor, applyCamera])

  const draft = review?.draft ?? null
  useEffect(() => { if (previewActive) onPreview?.(draft) }, [previewActive, draft, onPreview])
  useEffect(() => () => onPreview?.(null), [onPreview])

  function offer(next: DirectorPlan) {
    setError('')
    setPlan(next)
    onPreview?.(null)
    setBaseline(current)
    setApplyActor(!!next.actor)
    setApplyCamera(!!next.camera)
  }

  async function propose() {
    if (!instruction.trim() || busy || analyzing || (plan && !draft)) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/agents/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'spatial_director',
          prompt: scope + '。' + instruction.trim(),
          projectId: state.projectId,
          nodeContext: directorContext(draft ?? state),
        }),
      })
      const body = await response.json() as { success?: boolean; text?: string; message?: string }
      if (!response.ok || !body.success || typeof body.text !== 'string') throw new Error(body.message || '导演 Agent 暂时无法返回方案。')
      const parsed = parseDirectorPlan(body.text, state.durationSec)
      offer(scopeDirectorPlan(parsed, scope))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导演方案解析失败，现有点位未改变。')
    } finally {
      setBusy(false)
    }
  }

  function discard() {
    onPreview?.(null)
    setPlan(null)
    setError('')
  }

  function updateActorPoint(id: string, patch: { timeSec?: number; position?: SpatialVec3; headingDeg?: number; manualHeading?: boolean; actionClipId?: string | null }) {
    setPlan((currentPlan) => currentPlan?.actor ? {
      ...currentPlan,
      actor: { keyframes: currentPlan.actor.keyframes.map((frame) => frame.id === id ? { ...frame, ...patch } : frame) },
    } : currentPlan)
  }

  function updateCameraPoint(id: string, patch: { timeSec?: number; position?: SpatialVec3; target?: SpatialVec3; focalLengthMm?: number }) {
    setPlan((currentPlan) => currentPlan?.camera ? {
      ...currentPlan,
      camera: { keyframes: currentPlan.camera.keyframes.map((frame) => frame.id === id ? { ...frame, ...patch } : frame) },
    } : currentPlan)
  }

  function pointInput(label: string, value: number, onChange: (value: number) => void) {
    return <label key={label} className="grid gap-0.5 text-[11px] text-white/60">{label}<input aria-label={label} type="number" step="0.1" value={value} onChange={(event) => onChange(Number(event.target.value))} className="min-w-0 rounded border border-white/10 bg-black/25 px-1.5 py-1 text-[11px] text-white/75 outline-none focus:border-cyan-100/35" /></label>
  }

  function vectorInputs(prefix: string, value: SpatialVec3, update: (next: SpatialVec3) => void) {
    return <div className="grid grid-cols-3 gap-1">{(['x', 'y', 'z'] as const).map((axis) => pointInput(`${prefix} ${axis.toUpperCase()}`, value[axis], (next) => update({ ...value, [axis]: next })))}</div>
  }

  return (
    <details onToggle={(event) => { if (event.target === event.currentTarget && !event.currentTarget.open) onPreview?.(null) }} className="rounded-lg border border-cyan-100/15 bg-cyan-100/[0.035] text-white/80">
      <summary className="cursor-pointer list-none px-3 py-2.5 text-[11px] font-semibold text-cyan-50/90">✦ Creator City 导演 Agent <span className="ml-1 font-normal text-white/60">视频参考 · 动作与运镜</span></summary>
      <div className="space-y-2.5 border-t border-white/[0.07] px-3 py-3">
        <SpatialReferenceVideo state={state} busy={analyzing || busy} onBusy={setAnalyzing} onPlan={offer} />
        <details className="space-y-2">
        <summary className="cursor-pointer text-[11px] font-medium text-cyan-100">导演、动作指导与摄影指导 · AI 编排</summary>
          <select aria-label="编排范围" value={scope} onChange={(event) => setScope(event.target.value as DirectorScope)} disabled={busy} className="w-full rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-[11px]">
            {DIRECTOR_SCOPES.map((name) => <option key={name}>{name}</option>)}
          </select>
          <label className="grid gap-1.5 text-[11px] text-white/45" htmlFor="spatial-director-instruction">导演意图
            <textarea
              id="spatial-director-instruction"
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
              maxLength={1200}
              rows={3}
              placeholder="例如：人物从入口走到桌边；摄影机独立向前跟拍，最后停在中景。"
              className="resize-y rounded-md border border-white/10 bg-black/20 px-2.5 py-2 text-[11px] leading-5 text-white/85 outline-none placeholder:text-white/25 focus:border-cyan-100/35"
            />
          </label>
          <div className="flex items-center justify-between gap-2 text-[11px] text-white/60">
            <span>单次调用 · 发送指令和{plan ? '勾选后的预演' : '原预演'}点位，不上传视频</span>
            <span>本次预计 5 积分</span>
          </div>
          <button type="button" onClick={propose} disabled={!instruction.trim() || busy || analyzing || (!!plan && !draft)} className="w-full rounded-md border border-cyan-100/20 bg-cyan-200/[0.09] px-3 py-2 text-[11px] font-medium text-cyan-50 transition hover:bg-cyan-200/[0.15] disabled:cursor-not-allowed disabled:opacity-40">
            {busy ? '正在整理导演方案…' : plan ? '根据当前提案重新编排 · 预计 5 积分' : '生成可审阅方案 · 预计 5 积分'}
          </button>
        </details>
        {error ? <p role="alert" className="text-[11px] leading-4 text-rose-200">{error}</p> : null}
        {plan ? (
          <fieldset disabled={busy || analyzing} className="min-w-0 space-y-2 rounded-md border border-white/10 bg-black/20 p-2.5" aria-live="polite">
            <p className="text-[11px] leading-5 text-white/75">{plan.explanation}</p>
            {stale ? <p role="alert" className="text-[11px] text-amber-200">原轨迹已变化，请忽略旧方案并重新提取或编排。</p> : null}
            {plan.warnings.map((warning, index) => <p key={`${index}-${warning}`} className="text-[11px] leading-4 text-amber-100/70">提示：{warning}</p>)}
            {review?.error && <p role="alert" className="text-[11px] text-rose-200">{review.error}</p>}
            {review?.advice.map((text) => <p key={text} className="text-[11px] text-amber-100">本地检查 · {text}</p>)}
            {onPreview && <button type="button" aria-pressed={previewActive && !!draft} disabled={!draft} onClick={() => onPreview(previewActive ? null : draft)}
              className="w-full rounded border border-cyan-100/30 px-2 py-1.5 text-[11px] text-cyan-100 disabled:opacity-40">{previewActive && draft ? '对比原轨迹' : '在导演台预览选中轨迹'}</button>}
            <div className="space-y-1.5 border-t border-white/[0.07] pt-2">
              {plan.actor ? <label className="flex items-center justify-between gap-2 text-[11px]"><span><input type="checkbox" aria-label="人物轨迹" checked={applyActor} onChange={(event) => setApplyActor(event.target.checked)} className="mr-1.5 accent-cyan-300" />人物轨迹</span><span className="text-white/60">{state.actor.keyframes.length} → {plan.actor.keyframes.length} 点</span></label> : null}
              {plan.actor ? <details className="ml-4 rounded border border-white/[0.06] px-2 py-1"><summary className="cursor-pointer text-[11px] text-white/60">逐点检查并调整</summary><div className="mt-1.5 space-y-1.5">{plan.actor.keyframes.map((frame, index) => <div key={frame.id} className="rounded bg-[#20262d] p-1.5"><p className="mb-1 text-[11px] text-cyan-100/65">人物点 {index + 1}</p>
                <select aria-label={`人物点 ${index + 1} 动作`} value={frame.actionClipId ?? ''} onChange={(event) => updateActorPoint(frame.id, { actionClipId: event.target.value || null })} className="mb-1 w-full rounded border border-white/10 bg-slate-900 px-1 py-1 text-[11px]">
                  <option value="">自动动作</option>
                  {ACTOR_ACTIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
                <div className="grid grid-cols-2 gap-1">{pointInput(`人物点 ${index + 1} 时间`, frame.timeSec, (timeSec) => updateActorPoint(frame.id, { timeSec }))}{pointInput(`人物点 ${index + 1} 朝向`, frame.headingDeg, (headingDeg) => updateActorPoint(frame.id, { headingDeg, manualHeading: true }))}</div><div className="mt-1">{vectorInputs(`人物点 ${index + 1}`, frame.position, (position) => updateActorPoint(frame.id, { position }))}</div></div>)}</div></details> : null}
              {plan.camera ? <label className="flex items-center justify-between gap-2 text-[11px]"><span><input type="checkbox" aria-label="摄影机轨迹" checked={applyCamera} onChange={(event) => setApplyCamera(event.target.checked)} className="mr-1.5 accent-amber-300" />摄影机轨迹</span><span className="text-white/60">{state.camera.keyframes.length} → {plan.camera.keyframes.length} 点</span></label> : null}
              {plan.camera ? <details className="ml-4 rounded border border-white/[0.06] px-2 py-1"><summary className="cursor-pointer text-[11px] text-white/60">逐点检查并调整</summary><div className="mt-1.5 space-y-1.5">{plan.camera.keyframes.map((frame, index) => <div key={frame.id} className="rounded bg-[#20262d] p-1.5"><p className="mb-1 text-[11px] text-amber-100/65">摄影机点 {index + 1} {CAMERA_MOVE_OPTIONS.find((move) => move.id === frame.moveId)?.label}</p><div className="grid grid-cols-2 gap-1">{pointInput(`摄影机点 ${index + 1} 时间`, frame.timeSec, (timeSec) => updateCameraPoint(frame.id, { timeSec }))}{pointInput(`摄影机点 ${index + 1} 焦段`, frame.focalLengthMm, (focalLengthMm) => updateCameraPoint(frame.id, { focalLengthMm }))}</div><p className="mt-1 text-[11px] text-white/60">机位</p>{vectorInputs(`摄影机点 ${index + 1} 机位`, frame.position, (position) => updateCameraPoint(frame.id, { position }))}<p className="mt-1 text-[11px] text-white/60">目标</p>{vectorInputs(`摄影机点 ${index + 1} 目标`, frame.target, (target) => updateCameraPoint(frame.id, { target }))}</div>)}</div></details> : null}
            </div>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => { if (draft) { onApply(draft); discard() } }} disabled={!draft} className="flex-1 rounded-md bg-cyan-200 px-2.5 py-2 text-[11px] font-semibold text-slate-950 disabled:opacity-40">应用所选轨迹</button>
              <button type="button" onClick={discard} className="rounded-md border border-white/10 px-2.5 py-2 text-[11px] text-white/65">忽略方案</button>
            </div>
          </fieldset>
        ) : null}
      </div>
    </details>
  )
}
