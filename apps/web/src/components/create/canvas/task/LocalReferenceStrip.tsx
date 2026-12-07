'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { LocalRefEntry } from '@/lib/canvas/localImageImport'
import type { LocalScriptEntry } from '@/lib/canvas/localScriptImport'
import { getProxiedMediaUrl } from '@/lib/media/getProxiedMediaUrl'

interface LocalReferenceStripProps {
  nodeKind: string
  refs: LocalRefEntry[]
  scriptInputs: LocalScriptEntry[]
  onImageUpload: (file: File) => void
  onRemoveRef: (inputId: string) => void
  onScriptUpload: (file: File) => void
  onRemoveScript: (inputId: string) => void
  onApplyScript: (text: string) => void
  onOpenTool: (tool: 'draw-annotation' | 'look-package' | 'character-bible' | 'scene-bible' | 'camera-control') => void
  onApplyPreset: (promptBlock: string) => void
}

const LAYOUT_PRESETS = [
  ['多机位九宫格', '3×3 多机位视角，同一场景与角色保持连续。'],
  ['剧情推演四宫格', '2×2 剧情四格，按动作发展顺序呈现关键瞬间。'],
  ['角色脸部三视图', '角色脸部正面、四分之三侧面、侧面三视图，保持五官一致。'],
  ['角色设定图', '角色设定页，展示正侧背视图、服装层次与关键细节。'],
  ['场景设定图', '场景设定页，展示主视角、空间关系与重要陈设。'],
  ['产品设定图', '产品设定页，展示主视图、多角度与材质细节。'],
  ['25宫格连续分镜', '5×5 连续分镜，保持角色、场景、光线与动作顺序一致。'],
] as const

function friendlyUploadError(msg: string | undefined): string {
  if (!msg) return '上传失败'
  if (msg.includes('UPLOAD_TIMEOUT') || msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('超时')) return '超时，请重试'
  if (msg.includes('STORAGE_UPLOAD_FAILED') || msg.includes('存储失败')) return '存储失败'
  if (msg.includes('PROJECT_CHECK_FAILED') || msg.includes('验证失败')) return '验证失败'
  if (msg.includes('ASSET_RECORD_FAILED') || msg.includes('记录失败')) return '记录失败'
  if (msg.includes('FILE_TOO_LARGE') || msg.includes('20MB')) return '文件过大'
  if (msg.includes('UNAUTHORIZED') || msg.includes('登录')) return '请先登录'
  if (msg.includes('prisma') || msg.includes('Prisma') || msg.includes('Invalid `')) return '上传失败'
  return '上传失败'
}

function RefCard({ entry, onRemove }: { entry: LocalRefEntry; onRemove: (id: string) => void }) {
  const isUploading = entry.status === 'uploading'
  const isError = entry.status === 'error'
  const isDone = entry.status === 'done'
  const thumbUrl = isDone && entry.mediaUrl ? getProxiedMediaUrl(entry.mediaUrl) : null
  const shortName = entry.originalFileName.length > 12
    ? `${entry.originalFileName.slice(0, 10)}…`
    : entry.originalFileName

  return (
    <div
      className="canvas-task-reference-card"
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        padding: '6px 8px',
        borderRadius: 8,
        background: isError ? 'rgba(255,60,60,0.06)' : 'rgba(255,255,255,0.03)',
        border: `1px solid ${isError ? 'rgba(255,60,60,0.18)' : 'rgba(255,255,255,0.07)'}`,
        width: 76,
        minWidth: 76,
        flex: 'none',
      }}
    >
      {/* Remove button */}
      <button
        type="button"
        onClick={() => onRemove(entry.inputId)}
        aria-label="移除"
        style={{
          position: 'absolute',
          top: 2,
          right: 2,
          width: 16,
          height: 16,
          borderRadius: '50%',
          border: 'none',
          background: 'rgba(255,255,255,0.12)',
          color: 'rgba(255,255,255,0.5)',
          cursor: 'pointer',
          fontSize: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          lineHeight: 1,
        }}
      >
        ×
      </button>

      {/* Thumbnail / spinner / error */}
      <div
        className="canvas-task-reference-thumbnail"
        style={{
          width: 52,
          height: 38,
          borderRadius: 4,
          background: 'rgba(255,255,255,0.06)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        {isUploading && (
          <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)', animation: 'spin 1s linear infinite' }}>◌</span>
        )}
        {isDone && thumbUrl && (
          <img
            src={thumbUrl}
            alt=""
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        )}
        {isDone && !thumbUrl && (
          <span style={{ fontSize: 16, color: 'rgba(255,255,255,0.3)' }}>🖼</span>
        )}
        {isError && (
          <span style={{ fontSize: 14, color: 'rgba(255,60,60,0.7)' }}>✗</span>
        )}
      </div>

      {/* Filename */}
      <div
        className="canvas-task-reference-filename"
        style={{
          fontSize: 9,
          color: 'rgba(255,255,255,0.5)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          maxWidth: '100%',
          textAlign: 'center',
        }}
        title={entry.originalFileName}
      >
        {shortName}
      </div>

      {/* Status badge */}
      <span
        className="canvas-task-reference-status"
        style={{
          fontSize: 9,
          color: isError ? 'rgba(255,100,100,0.7)' : isUploading ? 'rgba(255,220,100,0.7)' : 'rgba(100,220,100,0.7)',
          background: isError ? 'rgba(255,60,60,0.06)' : isUploading ? 'rgba(255,220,100,0.06)' : 'rgba(100,220,100,0.06)',
          border: `1px solid ${isError ? 'rgba(255,60,60,0.15)' : isUploading ? 'rgba(255,220,100,0.15)' : 'rgba(100,220,100,0.15)'}`,
          borderRadius: 3,
          padding: '1px 4px',
        }}
      >
        {isUploading ? '上传中' : isError ? '失败' : '已上传'}
      </span>

      {/* Error message */}
      {isError && (
        <div
          className="canvas-task-reference-error"
          style={{ fontSize: 8, color: 'rgba(255,100,100,0.6)', textAlign: 'center', maxWidth: '100%', wordBreak: 'break-all' }}
          title={entry.errorMessage ?? '上传失败'}
        >
          {friendlyUploadError(entry.errorMessage)}
        </div>
      )}
    </div>
  )
}

function ScriptCard({
  entry,
  onRemove,
  onApply,
}: {
  entry: LocalScriptEntry
  onRemove: (id: string) => void
  onApply: (text: string) => void
}) {
  return (
    <div
      className="canvas-task-script-card"
      style={{
        padding: '6px 8px',
        borderRadius: 8,
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.07)',
        minWidth: 200,
        maxWidth: 280,
        flex: 'none',
      }}
    >
      {/* Header row */}
      <div className="canvas-task-script-card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 10, fontWeight: 600, color: 'rgba(255,255,255,0.6)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 180 }}>
          {entry.fileName}
        </span>
        <button
          type="button"
          onClick={() => onRemove(entry.inputId)}
          aria-label="移除"
          style={{
            width: 16, height: 16, borderRadius: '50%',
            border: 'none', background: 'rgba(255,255,255,0.1)',
            color: 'rgba(255,255,255,0.5)', cursor: 'pointer',
            fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 0, flexShrink: 0,
          }}
        >
          ×
        </button>
      </div>

      {/* Char count */}
      <div className="canvas-task-script-card-count" style={{ fontSize: 9, color: 'rgba(255,255,255,0.3)', marginBottom: 4 }}>
        {entry.charCount.toLocaleString()} 字符
      </div>

      {/* Preview */}
      <div
        className="canvas-task-script-card-preview"
        style={{
          fontSize: 9, color: 'rgba(255,255,255,0.45)',
          background: 'rgba(255,255,255,0.03)', borderRadius: 4,
          padding: '4px 6px', marginBottom: 6,
          whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          maxHeight: 48, overflow: 'hidden',
          lineHeight: 1.4,
        }}
        title={entry.textPreview || '（空文件）'}
      >
        {entry.textPreview || '（空文件）'}
      </div>

      {/* Apply button */}
      <button
        className="canvas-task-script-card-apply"
        type="button"
        onClick={() => onApply(entry.fullText)}
        style={{
          width: '100%',
          padding: '3px 0',
          borderRadius: 5,
          border: '1px solid rgba(255,255,255,0.12)',
          background: 'rgba(255,255,255,0.05)',
          color: 'rgba(255,255,255,0.65)',
          fontSize: 10,
          cursor: 'pointer',
          textAlign: 'center',
        }}
      >
        应用到 Prompt
      </button>
    </div>
  )
}

export function LocalReferenceStrip({
  nodeKind,
  refs,
  scriptInputs,
  onImageUpload,
  onRemoveRef,
  onScriptUpload,
  onRemoveScript,
  onApplyScript,
  onOpenTool,
  onApplyPreset,
}: LocalReferenceStripProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const scriptInputRef = useRef<HTMLInputElement | null>(null)
  const layoutButtonRef = useRef<HTMLButtonElement | null>(null)
  const [isLayoutMenuOpen, setIsLayoutMenuOpen] = useState(false)
  const [layoutMenuPosition, setLayoutMenuPosition] = useState({ left: 12, top: 12 })

  const updateLayoutMenuPosition = useCallback(() => {
    const rect = layoutButtonRef.current?.getBoundingClientRect()
    if (!rect) return
    const menuWidth = 220
    const menuHeight = Math.min(260, window.innerHeight - 24)
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12))
    const belowSpace = window.innerHeight - rect.bottom - 12
    const top = belowSpace >= menuHeight ? rect.bottom + 4 : Math.max(12, rect.top - menuHeight - 4)
    setLayoutMenuPosition({ left, top })
  }, [])

  useEffect(() => {
    if (!isLayoutMenuOpen) return

    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target
      const menu = document.getElementById('canvas-layout-presets-menu')
      if (target instanceof Node && !layoutButtonRef.current?.contains(target) && !menu?.contains(target)) {
        setIsLayoutMenuOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsLayoutMenuOpen(false)
    }

    document.addEventListener('pointerdown', closeOnOutsidePointer, true)
    document.addEventListener('keydown', closeOnEscape)
    window.addEventListener('resize', updateLayoutMenuPosition)
    window.addEventListener('scroll', updateLayoutMenuPosition, true)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true)
      document.removeEventListener('keydown', closeOnEscape)
      window.removeEventListener('resize', updateLayoutMenuPosition)
      window.removeEventListener('scroll', updateLayoutMenuPosition, true)
    }
  }, [isLayoutMenuOpen, updateLayoutMenuPosition])

  const showImageSection = nodeKind === 'image' || nodeKind === 'video'
  const showScriptSection = nodeKind === 'text'

  if (!showImageSection && !showScriptSection) return null

  const labelStyle: React.CSSProperties = {
    fontSize: 9,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.3)',
    fontWeight: 600,
  }

  const uploadBtnStyle: React.CSSProperties = {
    fontSize: 10,
    padding: '2px 8px',
    borderRadius: 5,
    border: '1px solid rgba(255,255,255,0.12)',
    background: 'rgba(255,255,255,0.05)',
    color: '#c7d0db',
    cursor: 'pointer',
    flexShrink: 0,
    lineHeight: '16px',
  }

  return (
    <div
      className="canvas-task-local-reference-strip"
      data-no-node-drag="true"
      style={{
        padding: '8px 12px',
        borderBottom: '1px solid rgba(255,255,255,0.06)',
        background: 'rgba(255,255,255,0.012)',
      }}
    >
      <nav aria-label="创作快捷工具" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, marginBottom: 7 }}>
        <span style={{ ...labelStyle, marginRight: 3, flexShrink: 0 }}>快捷工具</span>
        {([
          ['draw-annotation', '标记'],
          ['look-package', '风格'],
          ['character-bible', '角色'],
          ['scene-bible', '场景'],
          ['camera-control', '镜头'],
        ] as const).map(([tool, label]) => (
          <button
            key={tool}
            type="button"
            onClick={() => onOpenTool(tool)}
            style={{ ...uploadBtnStyle, padding: '2px 7px', color: '#e0e7ef' }}
          >
            {label}
          </button>
        ))}
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button
            ref={layoutButtonRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={isLayoutMenuOpen}
            onClick={() => {
              if (isLayoutMenuOpen) {
                setIsLayoutMenuOpen(false)
              } else {
                updateLayoutMenuPosition()
                setIsLayoutMenuOpen(true)
              }
            }}
            style={{ ...uploadBtnStyle, padding: '2px 7px', color: '#e0e7ef' }}
          >
            版式⌄
          </button>
          {isLayoutMenuOpen && typeof document !== 'undefined' ? createPortal(
            <div id="canvas-layout-presets-menu" role="menu" aria-label="出图版式" style={{ position: 'fixed', top: layoutMenuPosition.top, left: layoutMenuPosition.left, zIndex: 1600, display: 'grid', boxSizing: 'border-box', width: 220, maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', gap: 2, padding: 6, border: '1px solid rgba(255,255,255,.14)', borderRadius: 10, background: '#171b20', boxShadow: '0 12px 32px rgba(0,0,0,.4)' }}>
              {LAYOUT_PRESETS.map(([label, promptBlock]) => (
                <button
                  key={label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onApplyPreset(`【出图版式｜${label}】${promptBlock}`)
                    setIsLayoutMenuOpen(false)
                  }}
                  style={{ width: '100%', border: 0, borderRadius: 6, background: 'transparent', padding: '7px 8px', color: '#dce4ed', fontSize: 11, textAlign: 'left', cursor: 'pointer' }}
                >
                  {label}
                </button>
              ))}
            </div>,
            document.body,
          ) : null}
        </div>
      </nav>
      {/* Image reference section */}
      {showImageSection && (
        <div className="canvas-task-reference-section">
          <div className="canvas-task-reference-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <div className="canvas-task-reference-label" style={labelStyle}>
              本地参考输入{refs.length > 0 ? ` (${refs.length})` : ''}
            </div>
            <button
              className="canvas-task-reference-upload"
              type="button"
              style={uploadBtnStyle}
              onClick={() => imageInputRef.current?.click()}
            >
              + 上传参考图
            </button>
          </div>

          <div
            className="canvas-task-reference-description"
            style={{ fontSize: 9, color: 'rgba(255,255,255,0.28)', marginBottom: refs.length > 0 ? 6 : 0, lineHeight: 1.4 }}
            title="参考图已保存到任务上下文；当前 Provider 不支持直接参考图输入，可复制图片 URL 至 Prompt，或后续使用支持图生图的 Provider。"
          >
            参考图已保存到任务上下文；当前 Provider 不支持直接参考图输入，可复制图片 URL 至 Prompt，或后续使用支持图生图的 Provider。
          </div>

          {refs.length > 0 && (
            <div className="canvas-task-reference-list" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
              {refs.map((ref) => (
                <RefCard key={ref.inputId} entry={ref} onRemove={onRemoveRef} />
              ))}
            </div>
          )}

          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onImageUpload(file)
              e.target.value = ''
            }}
          />
        </div>
      )}

      {/* Script / text section */}
      {showScriptSection && (
        <div className="canvas-task-reference-section is-script" style={{ marginTop: showImageSection ? 8 : 0 }}>
          <div className="canvas-task-reference-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <div className="canvas-task-reference-label" style={labelStyle}>
              剧本 / 文本输入{scriptInputs.length > 0 ? ` (${scriptInputs.length})` : ''}
            </div>
            <button
              className="canvas-task-reference-upload"
              type="button"
              style={uploadBtnStyle}
              onClick={() => scriptInputRef.current?.click()}
            >
              + 上传文本文件
            </button>
          </div>

          <div
            className="canvas-task-reference-description"
            style={{ fontSize: 9, color: 'rgba(255,255,255,0.28)', marginBottom: scriptInputs.length > 0 ? 6 : 0, lineHeight: 1.4 }}
            title={'TXT / Markdown / Fountain / SRT / VTT / CSV / JSON · 仅本次草稿，需"应用到 Prompt"后生效'}
          >
            TXT / Markdown / Fountain / SRT / VTT / CSV / JSON · 仅本次草稿，需&quot;应用到 Prompt&quot;后生效
          </div>

          {scriptInputs.length > 0 && (
            <div className="canvas-task-reference-list" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
              {scriptInputs.map((s) => (
                <ScriptCard key={s.inputId} entry={s} onRemove={onRemoveScript} onApply={onApplyScript} />
              ))}
            </div>
          )}

          <input
            ref={scriptInputRef}
            type="file"
            accept=".txt,.md,.markdown,.fountain,.csv,.srt,.vtt,.json,text/plain,text/markdown,text/csv,application/json,text/vtt"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onScriptUpload(file)
              e.target.value = ''
            }}
          />
        </div>
      )}
    </div>
  )
}
