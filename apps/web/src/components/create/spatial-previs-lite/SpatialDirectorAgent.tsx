'use client'

import { useMemo, useState } from 'react'
import type { DirectorPlan } from '@/lib/spatial-previs-lite/director-plan'
import { applyDirectorPlan, parseDirectorPlan } from '@/lib/spatial-previs-lite/director-plan'
import type { SpatialPrevisState, SpatialVec3 } from '@/lib/spatial-previs-lite/state'

type Props = { state: SpatialPrevisState; onApply: (state: SpatialPrevisState) => void }

export default function SpatialDirectorAgent({ state, onApply }: Props) {
  const [instruction, setInstruction] = useState('')
  const [plan, setPlan] = useState<DirectorPlan | null>(null)
  const [baseline, setBaseline] = useState('')
  const [applyActor, setApplyActor] = useState(true)
  const [applyCamera, setApplyCamera] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = useMemo(() => JSON.stringify(state), [state])
  const stale = !!plan && baseline !== current

  async function propose() {
    if (!instruction.trim() || busy) return
    setBusy(true)
    setError('')
    setPlan(null)
    try {
      const response = await fetch('/api/agents/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'spatial_director',
          prompt: instruction.trim(),
          projectId: state.projectId,
          nodeContext: JSON.stringify({
            durationSec: state.durationSec,
            actor: state.actor,
            camera: state.camera,
          }),
        }),
      })
      const body = await response.json() as { success?: boolean; text?: string; message?: string }
      if (!response.ok || !body.success || typeof body.text !== 'string') throw new Error(body.message || '导演 Agent 暂时无法返回方案。')
      const parsed = parseDirectorPlan(body.text, state.durationSec)
      setPlan(parsed)
      setBaseline(current)
      setApplyActor(!!parsed.actor)
      setApplyCamera(!!parsed.camera)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导演方案解析失败，现有点位未改变。')
    } finally {
      setBusy(false)
    }
  }

  function apply() {
    if (!plan || stale || (!applyActor && !applyCamera)) return
    const approved: DirectorPlan = {
      ...plan,
      actor: applyActor ? plan.actor : undefined,
      camera: applyCamera ? plan.camera : undefined,
    }
    try {
      const validated = parseDirectorPlan(JSON.stringify(approved), state.durationSec)
      onApply(applyDirectorPlan(state, validated))
      setPlan(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '方案校验失败，现有点位未改变。')
    }
  }

  function updateActorPoint(id: string, patch: { timeSec?: number; position?: SpatialVec3; headingDeg?: number }) {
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
    return <label key={label} className="grid gap-0.5 text-[8px] text-white/38">{label}<input aria-label={label} type="number" step="0.1" value={value} onChange={(event) => onChange(Number(event.target.value))} className="min-w-0 rounded border border-white/10 bg-black/25 px-1.5 py-1 text-[8px] text-white/75 outline-none focus:border-cyan-100/35" /></label>
  }

  function vectorInputs(prefix: string, value: SpatialVec3, update: (next: SpatialVec3) => void) {
    return <div className="grid grid-cols-3 gap-1">{(['x', 'y', 'z'] as const).map((axis) => pointInput(`${prefix} ${axis.toUpperCase()}`, value[axis], (next) => update({ ...value, [axis]: next })))}</div>
  }

  return (
    <details className="rounded-lg border border-cyan-100/15 bg-cyan-100/[0.035] text-white/80">
      <summary className="cursor-pointer list-none px-3 py-2.5 text-[10px] font-semibold text-cyan-50/90">✦ Creator City 导演 Agent <span className="ml-1 font-normal text-white/40">自然语言编排人物与机位</span></summary>
      <div className="space-y-2.5 border-t border-white/[0.07] px-3 py-3">
        <label className="grid gap-1.5 text-[9px] text-white/45" htmlFor="spatial-director-instruction">导演意图
          <textarea
            id="spatial-director-instruction"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            maxLength={1200}
            rows={3}
            placeholder="例如：人物从入口走到桌边；摄影机独立向前跟拍，最后停在中景。"
            className="resize-y rounded-md border border-white/10 bg-black/20 px-2.5 py-2 text-[10px] leading-5 text-white/85 outline-none placeholder:text-white/25 focus:border-cyan-100/35"
          />
        </label>
        <div className="flex items-center justify-between gap-2 text-[9px] text-white/40">
          <span>只规划当前人物/摄影机轨道 · 最长 {state.durationSec}s</span>
          <span>本次预计 5 积分</span>
        </div>
        <button type="button" onClick={propose} disabled={!instruction.trim() || busy} className="w-full rounded-md border border-cyan-100/20 bg-cyan-200/[0.09] px-3 py-2 text-[10px] font-medium text-cyan-50 transition hover:bg-cyan-200/[0.15] disabled:cursor-not-allowed disabled:opacity-40">
          {busy ? '正在整理导演方案…' : '生成可审阅方案 · 预计 5 积分'}
        </button>
        {error ? <p role="alert" className="text-[9px] leading-4 text-rose-200">{error}</p> : null}
        {plan ? (
          <div className="space-y-2 rounded-md border border-white/10 bg-black/20 p-2.5" aria-live="polite">
            <p className="text-[10px] leading-5 text-white/75">{plan.explanation}</p>
            {stale ? <p role="alert" className="text-[9px] text-amber-200">点位已变化，这份方案已过期；请重新生成后再应用。</p> : null}
            {plan.warnings.map((warning, index) => <p key={`${index}-${warning}`} className="text-[9px] leading-4 text-amber-100/70">提示：{warning}</p>)}
            <div className="space-y-1.5 border-t border-white/[0.07] pt-2">
              {plan.actor ? <label className="flex items-center justify-between gap-2 text-[9px]"><span><input type="checkbox" checked={applyActor} onChange={(event) => setApplyActor(event.target.checked)} className="mr-1.5 accent-cyan-300" />人物轨迹</span><span className="text-white/40">{state.actor.keyframes.length} → {plan.actor.keyframes.length} 点</span></label> : null}
              {plan.actor ? <details className="ml-4 rounded border border-white/[0.06] px-2 py-1"><summary className="cursor-pointer text-[8px] text-white/40">逐点检查并调整</summary><div className="mt-1.5 space-y-1.5">{plan.actor.keyframes.map((frame, index) => <div key={frame.id} className="rounded bg-white/[0.025] p-1.5"><p className="mb-1 text-[8px] text-cyan-100/65">人物点 {index + 1}</p><div className="grid grid-cols-2 gap-1">{pointInput(`人物点 ${index + 1} 时间`, frame.timeSec, (timeSec) => updateActorPoint(frame.id, { timeSec }))}{pointInput(`人物点 ${index + 1} 朝向`, frame.headingDeg, (headingDeg) => updateActorPoint(frame.id, { headingDeg }))}</div><div className="mt-1">{vectorInputs(`人物点 ${index + 1}`, frame.position, (position) => updateActorPoint(frame.id, { position }))}</div></div>)}</div></details> : null}
              {plan.camera ? <label className="flex items-center justify-between gap-2 text-[9px]"><span><input type="checkbox" checked={applyCamera} onChange={(event) => setApplyCamera(event.target.checked)} className="mr-1.5 accent-amber-300" />摄影机轨迹</span><span className="text-white/40">{state.camera.keyframes.length} → {plan.camera.keyframes.length} 点</span></label> : null}
              {plan.camera ? <details className="ml-4 rounded border border-white/[0.06] px-2 py-1"><summary className="cursor-pointer text-[8px] text-white/40">逐点检查并调整</summary><div className="mt-1.5 space-y-1.5">{plan.camera.keyframes.map((frame, index) => <div key={frame.id} className="rounded bg-white/[0.025] p-1.5"><p className="mb-1 text-[8px] text-amber-100/65">摄影机点 {index + 1}</p><div className="grid grid-cols-2 gap-1">{pointInput(`摄影机点 ${index + 1} 时间`, frame.timeSec, (timeSec) => updateCameraPoint(frame.id, { timeSec }))}{pointInput(`摄影机点 ${index + 1} 焦段`, frame.focalLengthMm, (focalLengthMm) => updateCameraPoint(frame.id, { focalLengthMm }))}</div><p className="mt-1 text-[8px] text-white/35">机位</p>{vectorInputs(`摄影机点 ${index + 1} 机位`, frame.position, (position) => updateCameraPoint(frame.id, { position }))}<p className="mt-1 text-[8px] text-white/35">目标</p>{vectorInputs(`摄影机点 ${index + 1} 目标`, frame.target, (target) => updateCameraPoint(frame.id, { target }))}</div>)}</div></details> : null}
            </div>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={apply} disabled={stale || (!applyActor && !applyCamera)} className="flex-1 rounded-md bg-cyan-200 px-2.5 py-2 text-[9px] font-semibold text-slate-950 disabled:opacity-40">应用所选轨迹</button>
              <button type="button" onClick={() => setPlan(null)} className="rounded-md border border-white/10 px-2.5 py-2 text-[9px] text-white/65">忽略方案</button>
            </div>
          </div>
        ) : null}
      </div>
    </details>
  )
}
