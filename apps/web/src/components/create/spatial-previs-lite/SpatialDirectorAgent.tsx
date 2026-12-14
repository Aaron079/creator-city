'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { DirectorPlan, DirectorRole, DirectorScope } from '@/lib/spatial-previs-lite/director-plan'
import { DIRECTOR_ROLES, DIRECTOR_SCOPES, applyDirectorPlan, directorContext, parseDirectorPlan, parseReviewNotes, scopeDirectorPlan } from '@/lib/spatial-previs-lite/director-plan'
import { REHEARSALS, localRehearsal, mergeRolePlan, reviewRehearsal } from '@/lib/spatial-previs-lite/director-team'
import type { InteractionKind, SpatialPrevisState, SpatialVec3 } from '@/lib/spatial-previs-lite/state'
import { ACTOR_ACTIONS } from '@/lib/spatial-previs-lite/actor-motion'
import { CAMERA_MOVE_OPTIONS } from '@/lib/spatial-previs-lite/camera-moves'
import { interactions } from '@/lib/spatial-previs-lite/interaction'
import SpatialReferenceVideo from './SpatialReferenceVideo'

type Props = {
  onPair?: (kind: InteractionKind) => void
  state: SpatialPrevisState
  onApply: (state: SpatialPrevisState) => void
  previewActive?: boolean
  onPreview?: (state: SpatialPrevisState | null) => void
}

export default function SpatialDirectorAgent({ state, onApply, previewActive, onPreview, onPair }: Props) {
  const [relation, setRelation] = useState<InteractionKind>('shake')
  const [instruction, setInstruction] = useState('')
  const [plan, setPlan] = useState<DirectorPlan | null>(null)
  const [baseline, setBaseline] = useState('')
  const [applyActor, setApplyActor] = useState(true)
  const [applyCamera, setApplyCamera] = useState(true)
  const [task, setTask] = useState<(typeof REHEARSALS)[number]>('走位跟拍')
  const [role, setRole] = useState<DirectorRole>('导演')
  const [fineDraft, setFineDraft] = useState<SpatialPrevisState | null>(null)
  const [briefs, setBriefs] = useState<Partial<Record<DirectorRole, DirectorPlan>>>({})
  const [notes, setNotes] = useState<{ source: SpatialPrevisState; result: DirectorPlan } | null>(null)
  const request = useRef<AbortController | null>(null)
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
      return { draft, selected, error: '' }
    } catch (cause) {
      return { draft: null, selected: null, error: cause instanceof Error ? cause.message : '请检查点位。' }
    }
  }, [plan, state, stale, applyActor, applyCamera])

  const draft = review?.draft ?? null
  const fps = draft === fineDraft ? 24 : 4
  const inspection = useMemo(() => review?.selected ? reviewRehearsal(review.selected, review.draft, fps) : null, [review, fps])
  const blocked = busy || analyzing || (!!plan && !draft)
  const source = draft ?? state
  const scopeConflict = (scope === '仅改机位' && role === '动作指导') || (scope === '仅改人物' && role === '摄影指导')
  useEffect(() => () => request.current?.abort(), [current])
  useEffect(() => { if (previewActive) onPreview?.(draft) }, [previewActive, draft, onPreview])
  useEffect(() => () => onPreview?.(null), [onPreview])

  function offer(next: DirectorPlan, author: Exclude<DirectorRole, '审片'> = '导演') {
    const proposal = mergeRolePlan(plan, next, author)
    parseDirectorPlan(JSON.stringify(proposal), state.durationSec)
    setError('')
    setNotes(null)
    setBriefs(old => author === '导演' ? { 导演: next } : { ...old, [author]: next })
    setPlan(proposal)
    onPreview?.(null)
    setBaseline(current)
    if (!plan || author !== '摄影指导') setApplyActor(!!proposal.actor)
    if (!plan || author !== '动作指导') setApplyCamera(!!proposal.camera)
  }

  function roleScope(author: DirectorRole): DirectorScope {
    return author === '动作指导' ? '仅改人物' : author === '摄影指导' ? '仅改机位' : scope
  }

  function rehearse(author: Exclude<DirectorRole, '审片'>) {
    if (blocked) return
    try {
      const next = localRehearsal(source, author === '导演' ? task : '走位跟拍', roleScope(author))
      offer(next, author)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法生成本地提案。')
    }
  }

  async function propose() {
    if (!instruction.trim() || blocked || scopeConflict || request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/agents/text', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'spatial_director',
          spatialRole: role,
          prompt: (role === '审片' ? '只提供审片意见' : roleScope(role)) + '。' + instruction.trim(),
          projectId: state.projectId,
          nodeContext: directorContext(source),
        }),
      })
      const body = await response.json() as { success?: boolean; text?: string; message?: string }
      if (controller.signal.aborted) return
      if (!response.ok || !body.success || typeof body.text !== 'string') throw new Error(body.message || '导演 Agent 暂时无法返回方案。')
      if (role === '审片') {
        setNotes({ source, result: parseReviewNotes(body.text) })
      } else {
        const parsed = parseDirectorPlan(body.text, state.durationSec)
        offer(scopeDirectorPlan(parsed, roleScope(role)), role)
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '导演方案解析失败，现有点位未改变。')
    } finally {
      request.current = null
      setBusy(false)
    }
  }

  function discard() {
    onPreview?.(null)
    setPlan(null)
    setBriefs({})
    setNotes(null)
    setFineDraft(null)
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
        {onPair && scope === '联合编排' && !plan && <details className="space-y-2 text-[11px]">
          <summary className="cursor-pointer font-medium text-teal-100">双人戏 · 按人物关系推荐调度</summary>
          <div className="flex flex-wrap gap-2">
            <select aria-label="人物关系" className="rounded border border-white/15 bg-slate-900 px-2 py-1.5" value={relation} onChange={e => setRelation(e.target.value as InteractionKind)}>
              {Object.entries(interactions).map(([key, item]) => <option key={key} value={key}>{item.relation}</option>)}
            </select>
            <button type="button" className="rounded-md bg-teal-100/10 px-3 py-2 text-teal-100 hover:bg-teal-100/20 disabled:opacity-40" disabled={blocked} onClick={() => onPair(relation)}>预览双人建议</button>
          </div>
          <p className="leading-5 text-white/70">本地试排 · {interactions[relation].direction}</p>
        </details>}
        {(state.partner || state.third || state.fourth) && <p className="text-[11px] text-white/65">以下编排仅调整演员 A 与机位。其余演员保留手动调度。</p>}
        <SpatialReferenceVideo state={state} busy={analyzing || busy} onBusy={setAnalyzing} onPlan={next => offer(next)} />
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <select aria-label="编排范围" value={scope} onChange={(event) => setScope(event.target.value as DirectorScope)} disabled={busy} className="min-w-0 rounded border border-white/15 bg-slate-900 px-2 py-1.5">
            {DIRECTOR_SCOPES.map((name) => <option key={name}>{name}</option>)}
          </select>
          <select aria-label="本地排练任务" value={scope === '仅改机位' ? '走位跟拍' : task} onChange={event => setTask(event.target.value as typeof task)} disabled={busy || scope === '仅改机位'} className="min-w-0 rounded border border-white/15 bg-slate-900 px-2 py-1.5 disabled:opacity-50">
            {REHEARSALS.map(name => <option key={name}>{name}</option>)}
          </select>
          <button type="button" onClick={() => rehearse('导演')} disabled={blocked} className="col-span-2 rounded-md bg-cyan-100/10 px-3 py-2 font-medium text-cyan-100 transition hover:bg-cyan-100/15 disabled:opacity-40">
            {plan ? '重排导演节奏' : '本地四岗联排'} · 免费
          </button>
        </div>
        <details className="space-y-2">
          <summary className="cursor-pointer text-[11px] font-medium text-cyan-100">AI 编排 · 按角色单次调用</summary>
          <select aria-label="AI 角色" value={role} onChange={event => setRole(event.target.value as DirectorRole)} disabled={busy} className="w-full rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-[11px]">
            {DIRECTOR_ROLES.map(name => <option key={name}>{name}</option>)}
          </select>
          <label className="grid gap-1.5 text-[11px] text-white/45" htmlFor="spatial-director-instruction">导演意图
            <textarea
              id="spatial-director-instruction"
              value={instruction}
              disabled={busy}
              onChange={(event) => setInstruction(event.target.value)}
              maxLength={1200}
              rows={3}
              placeholder="人物从入口走到桌边，摄影机向前跟拍，最后停在中景。"
              className="resize-y rounded-md border border-white/10 bg-black/20 px-2.5 py-2 text-[11px] leading-5 text-white/85 outline-none placeholder:text-white/25 focus:border-cyan-100/35"
            />
          </label>
          <div className="flex items-center justify-between gap-2 text-[11px] text-white/60">
            {scopeConflict ? <span className="text-amber-100">所选角色超出编排范围，请调整范围或切换角色。</span>
              : <span>{role === '审片' ? '只返回意见' : roleScope(role)} · 发送指令及{plan ? '勾选后的预演' : '原预演'}点位，不上传视频</span>}
          </div>
          <button type="button" onClick={propose} disabled={!instruction.trim() || blocked || scopeConflict} className="w-full rounded-md border border-cyan-100/20 bg-cyan-200/[0.09] px-3 py-2 text-[11px] font-medium text-cyan-50 transition hover:bg-cyan-200/[0.15] disabled:cursor-not-allowed disabled:opacity-40">
            {busy ? `${role}处理中…` : `调用 AI ${role} · 预计 5 积分`}
          </button>
        </details>
        {error ? <p role="alert" className="text-[11px] leading-4 text-rose-200">{error}</p> : null}
        {notes?.source === source && (
          <div className="space-y-1 text-[11px] text-amber-100" aria-live="polite">
            <p>AI 审片 · {notes.result.explanation}</p>
            {notes.result.warnings.map((note, i) => <p key={i}>{note}</p>)}
            <button type="button" onClick={() => setNotes(null)} className="text-white/60">忽略审片意见</button>
          </div>
        )}
        {plan ? (
          <fieldset disabled={busy || analyzing} className="min-w-0 space-y-2 rounded-md border border-white/10 bg-black/20 p-2.5" aria-live="polite">
            {DIRECTOR_ROLES.map(name => {
              const brief = briefs[name]
              if (!brief || (name === '动作指导' && !applyActor) || (name === '摄影指导' && !applyCamera)) return null
              return <div key={name} className="text-[11px] leading-5 text-white/75">
                <p>{name} · {brief.explanation}</p>
                {brief.warnings.map((warning, i) => <p key={i} className="text-amber-100/70">提示 · {warning}</p>)}
              </div>
            })}
            {inspection && draft && <div className="space-y-1 text-[11px] leading-5 text-white/70">
              {plan.actor && <div className="flex flex-wrap items-center justify-between gap-1">
                <span>动作指导 · {applyActor ? draft.actor.keyframes.length + ' 个走位点' : '使用原轨迹'}</span>
                <button type="button" className="text-cyan-100 hover:underline disabled:opacity-40" disabled={!applyActor || scope === '仅改机位'} onClick={() => rehearse('动作指导')}>重排人物走位</button>
              </div>}
              {plan.camera && <div className="flex flex-wrap items-center justify-between gap-1">
                <span>摄影指导 · {applyCamera ? draft.camera.keyframes.length + ' 个机位点' : '使用原轨迹'}</span>
                <button type="button" className="text-cyan-100 hover:underline disabled:opacity-40" disabled={!applyCamera || scope === '仅改人物'} onClick={() => rehearse('摄影指导')}>重排摄影机</button>
              </div>}
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span>审片 · 每秒 {fps} 帧 · {inspection.blocking.length ? `${inspection.blocking.length} 处构图提醒` : '人物中心在画'}</span>
                <button type="button" className="text-cyan-100 hover:underline disabled:opacity-60" disabled={fps === 24} onClick={() => setFineDraft(draft)}>{fps === 24 ? '逐帧已检查' : '重新审片 · 24 帧'}</button>
              </div>
              {inspection.blocking.slice(0, 4).map(issue => <p key={issue.time} className="text-amber-100">{issue.time.toFixed(2)}s · {issue.label}</p>)}
            </div>}
            {stale ? <p role="alert" className="text-[11px] text-amber-200">原轨迹已变化，请忽略旧方案并重新提取或编排。</p> : null}
            {review?.error && <p role="alert" className="text-[11px] text-rose-200">{review.error}</p>}
            {inspection?.advice.map((text) => <p key={text} className="text-[11px] text-amber-100">本地检查 · {text}</p>)}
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
