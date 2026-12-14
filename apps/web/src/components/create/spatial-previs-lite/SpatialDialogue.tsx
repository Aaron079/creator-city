'use client'

import { useRef, useState } from 'react'
import { Crosshair, Plus, Trash2 } from 'lucide-react'
import { dialogueCoverage } from '@/lib/spatial-previs-lite/ensemble-scene'
import { actorLabel, castTracks, type ActorTrack, type DialogueLine, type SpatialPrevisState } from '@/lib/spatial-previs-lite/state'

type Props = {
  state: SpatialPrevisState
  onPreview: (take: SpatialPrevisState) => void
  onSeek: (time: number) => void
}

const field = 'min-w-0 rounded-md border border-white/10 bg-[#22272d] px-2 py-1 text-xs text-white/90 outline-none focus:border-teal-300/70'
const icon = 'grid size-7 shrink-0 place-items-center rounded-md text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-30'
const gap = 0.8
const fits = (from: number, to: number) => to - from >= gap - 1e-8

export function SpatialDialogue({ state, onPreview, onSeek }: Props) {
  const cast = castTracks(state)
  const [names, setNames] = useState(() => Object.fromEntries(cast.map(track => [track, state[track]!.name])))
  const [rows, setRows] = useState(() => (state.lines ?? []).map((line, id) => ({ ...line, id })))
  const serial = useRef(rows.length)
  const lastInput = useRef<HTMLTextAreaElement>(null)
  const lines = rows.map(({ speaker, timeSec, text }) => ({ speaker, timeSec, text: text.trim() }))
    .sort((a, b) => a.timeSec - b.timeSec)
  const validTime = (time: number) => time >= 0 && fits(time, state.durationSec)
  const issue = cast.some(track => !names[track]?.trim()) ? '请填好角色姓名。'
    : lines.some(line => !validTime(line.timeSec)) ? '请填写有效秒数，末句与片尾至少间隔 0.8 秒。'
    : lines.some((line, i) => i > 0 && !fits(lines[i - 1]!.timeSec, line.timeSec)) ? '相邻台词至少间隔 0.8 秒。'
    : lines.some(line => !line.text) ? '请填好每句台词，或删除空行。' : ''
  // Prefer appending. If the tail is full, offer an earlier gap without retiming existing lines.
  const last = lines.at(-1)
  const nextTime = [last ? last.timeSec + 2 : 1, ...lines.map(l => l.timeSec + gap).reverse(), 0]
    .map(t => Math.ceil((t - 1e-8) * 10) / 10)
    .find(t => validTime(t) && lines.every(line => fits(0, Math.abs(line.timeSec - t))))

  function add() {
    if (nextTime === undefined) return
    const speaker = last ? cast[(cast.indexOf(last.speaker) + 1) % cast.length]! : cast[0]!
    setRows([...rows, { id: serial.current++, speaker, timeSec: nextTime, text: '' }])
    requestAnimationFrame(() => lastInput.current?.focus())
  }

  function preview() {
    if (issue) return
    const take = { ...state }
    for (const track of cast) take[track] = { ...state[track]!, name: names[track]!.trim() }
    delete take.lines
    onPreview(lines.length ? dialogueCoverage(take, lines) : take)
  }

  return <details className="rounded-lg border border-teal-100/15 bg-teal-100/[0.035] text-[11px] text-white/80">
    <summary className="cursor-pointer px-3 py-2.5 font-semibold text-teal-50/90">对白分镜 · {rows.length} 句</summary>
    <div className="space-y-2 px-2.5 pb-2.5">
      <div className="grid grid-cols-2 gap-1.5">
        {cast.map(track => <label key={track} className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-teal-200">{actorLabel(track).slice(-1)}</span>
          <input className={field + ' w-full'} aria-label={actorLabel(track) + ' 姓名'} value={names[track]}
            onChange={e => setNames({ ...names, [track]: e.target.value })} />
        </label>)}
      </div>
      <div className="max-h-56 space-y-2 overflow-y-auto">
        {rows.map((row, index) => {
          const label = '第 ' + (index + 1) + ' 句'
          const update = (change: Partial<DialogueLine>) => setRows(rows.map(r => r === row ? { ...row, ...change } : r))
          return <div key={row.id} className="space-y-1.5 border-t border-white/10 pt-2">
            <div className="flex items-center gap-1">
              <input className={field + ' w-16 tabular-nums'} aria-label={label + '时间（秒）'} type="number" min={0} step="0.1"
                max={state.durationSec - gap} value={Number.isFinite(row.timeSec) ? row.timeSec : ''}
                onChange={e => update({ timeSec: e.target.valueAsNumber })} />
              <span className="mr-1 text-white/50">秒</span>
              <select className={field + ' flex-1'} aria-label={label + '说话人'} value={row.speaker}
                onChange={e => update({ speaker: e.target.value as ActorTrack })}>
                {cast.map(track => <option key={track} value={track}>{names[track]?.trim() || actorLabel(track)}</option>)}
              </select>
              <button type="button" className={icon} aria-label={'跳到' + label} title="跳到该时间" disabled={!validTime(row.timeSec)}
                onClick={() => onSeek(row.timeSec)}><Crosshair size={14} /></button>
              <button type="button" className={icon + ' hover:text-rose-300'} aria-label={'删除' + label} title="删除台词"
                onClick={() => setRows(rows.filter(r => r !== row))}><Trash2 size={14} /></button>
            </div>
            <textarea className={field + ' block w-full resize-y leading-5'} rows={2} ref={index === rows.length - 1 ? lastInput : null}
              aria-label={label + '台词'} value={row.text} placeholder="输入台词" onChange={e => update({ text: e.target.value })} />
          </div>
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <button type="button" onClick={add} disabled={nextTime === undefined} className="flex items-center gap-1 rounded-md px-1 py-1.5 hover:bg-white/10 disabled:opacity-40">
          <Plus size={13} />添加台词
        </button>
        <button type="button" onClick={preview} disabled={!!issue} className="rounded-md bg-teal-200 px-2.5 py-1.5 font-semibold text-teal-950 hover:bg-teal-100 disabled:opacity-40">预览对白分镜</button>
      </div>
      <p role="status" className={issue ? 'text-amber-200' : 'text-white/60'}>
        {issue || (rows.length ? '按发言时间重新分镜，采用后才写入。' : '无台词时保留原机位，采用后才写入。')}
        {!issue && nextTime === undefined && ' 时间已排满，调整时间或删除台词后可再添加。'}
      </p>
    </div>
  </details>
}
