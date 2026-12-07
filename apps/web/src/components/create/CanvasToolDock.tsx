'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Clapperboard,
  ImageIcon,
  PencilLine,
  Plus,
  Square,
  Text,
  Video,
  Box,
} from 'lucide-react'
import type { VisualCanvasNodeKind } from '@/components/create/CanvasNodeCard'
import { SettingsHoverMenu } from '@/components/navigation/SettingsHoverMenu'

interface CanvasToolDockProps {
  onAddNode: (kind: VisualCanvasNodeKind, presetTitle?: string) => void
  isAddMenuOpen: boolean
  onSetAddMenuOpen: (open: boolean) => void
  hasActiveGenerations: boolean
  onStopAllGenerations: () => void
  onOpenDirectorTool: (tool: 'shot-list-builder' | 'continuity-checker' | 'character-bible' | 'scene-bible' | 'shot-sequencer' | 'spatial-previs') => void
  onOpenPromptTool: (tool: 'batch-rewriter') => void
}

export type CanvasToolDockMenu = 'add' | 'director' | 'prompt' | 'user' | null

export function nextCanvasToolDockMenu(
  current: CanvasToolDockMenu,
  requested: Exclude<CanvasToolDockMenu, null>,
): CanvasToolDockMenu {
  return current === requested ? null : requested
}

export function isCanvasToolDockMenuOpen(
  current: CanvasToolDockMenu,
  target: Exclude<CanvasToolDockMenu, null>,
) {
  return current === target
}

const NODE_OPTIONS: Array<{
  id: string
  kind: VisualCanvasNodeKind
  icon: typeof Text
  label: string
  hint: string
}> = [
  { id: 'text', kind: 'text', icon: Text, label: '文本', hint: '脚本、广告词、品牌文案' },
  { id: 'image', kind: 'image', icon: ImageIcon, label: '图片', hint: '关键画面、角色、场景图' },
  { id: 'video', kind: 'video', icon: Video, label: '视频', hint: '生成镜头、动作和转场' },
]

export function CanvasToolDock({
  onAddNode,
  isAddMenuOpen,
  onSetAddMenuOpen,
  hasActiveGenerations,
  onStopAllGenerations,
  onOpenDirectorTool,
  onOpenPromptTool,
}: CanvasToolDockProps) {
  const [openMenu, setOpenMenu] = useState<CanvasToolDockMenu>(isAddMenuOpen ? 'add' : null)

  useEffect(() => {
    setOpenMenu((current) => {
      if (isAddMenuOpen) return 'add'
      return current === 'add' ? null : current
    })
  }, [isAddMenuOpen])

  function selectMenu(requested: Exclude<CanvasToolDockMenu, null>) {
    const next = nextCanvasToolDockMenu(openMenu, requested)
    setOpenMenu(next)
    onSetAddMenuOpen(next === 'add')
  }

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center">
      <div className="relative">
      <div className="canvas-toolbar-shell">
        <div className="flex flex-col gap-2">
          {/* Add node */}
          <button
            type="button"
            onClick={() => {
              selectMenu('add')
            }}
            className={`canvas-toolbar-button ${openMenu === 'add' ? 'is-active' : ''}`}
            title="添加节点"
            aria-label="添加节点"
            data-no-node-drag="true"
          >
            <Plus size={24} strokeWidth={2.35} />
            <span className="canvas-hover-tooltip" aria-hidden="true">添加节点</span>
          </button>

          {/* Stop all generations — shown only when active */}
          {hasActiveGenerations ? (
            <button
              type="button"
              onClick={() => {
                onStopAllGenerations()
              }}
              className="canvas-toolbar-button"
              style={{ color: '#f87171' }}
              title="停止所有生成"
              aria-label="停止所有生成"
              data-no-node-drag="true"
            >
              <Square size={22} strokeWidth={2.5} fill="currentColor" />
              <span className="canvas-hover-tooltip" aria-hidden="true">停止所有生成</span>
            </button>
          ) : null}

          {/* Director tools group */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                selectMenu('director')
              }}
              className={`canvas-toolbar-button ${openMenu === 'director' ? 'is-active' : ''}`}
              title="导演工具"
              aria-label="导演工具"
              data-no-node-drag="true"
            >
              <Clapperboard size={20} strokeWidth={2.1} />
              <span className="canvas-hover-tooltip" aria-hidden="true">导演工具</span>
            </button>
            <AnimatePresence>
              {openMenu === 'director' ? (
                <motion.div
                  initial={{ opacity: 0, x: -8, scale: 0.98 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -8, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                  className="absolute left-[calc(100%+8px)] top-0 z-[1201] w-[172px] overflow-hidden rounded-xl border border-white/10 bg-[#111319] py-1.5 shadow-2xl"
                  data-no-node-drag="true"
                >
                  <div className="px-3 pb-1 pt-0.5">
                    <p className="text-[9px] font-semibold uppercase tracking-widest text-white/25">导演工具</p>
                  </div>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-white/70 transition hover:bg-white/5 hover:text-white/90"
                    onClick={() => { setOpenMenu(null); onOpenDirectorTool('shot-list-builder') }}
                  >
                    <span className="text-[13px]">🎬</span>
                    <span>分镜清单生成器</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-white/70 transition hover:bg-white/5 hover:text-white/90"
                    onClick={() => { setOpenMenu(null); onOpenDirectorTool('continuity-checker') }}
                  >
                    <span className="text-[13px]">🔍</span>
                    <span>连贯性检查器</span>
                  </button>
                  <div className="mx-3 my-1 border-t border-white/[0.06]" />
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-violet-300/80 transition hover:bg-violet-500/[0.06] hover:text-violet-200"
                    onClick={() => { setOpenMenu(null); onOpenDirectorTool('character-bible') }}
                  >
                    <span className="text-[13px]">👤</span>
                    <span>角色圣经</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-violet-300/80 transition hover:bg-violet-500/[0.06] hover:text-violet-200"
                    onClick={() => { setOpenMenu(null); onOpenDirectorTool('scene-bible') }}
                  >
                    <span className="text-[13px]">🏞</span>
                    <span>场景圣经</span>
                  </button>
                  <div className="mx-3 my-1 border-t border-white/[0.06]" />
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-indigo-300/80 transition hover:bg-indigo-500/[0.06] hover:text-indigo-200"
                    onClick={() => { setOpenMenu(null); onOpenDirectorTool('shot-sequencer') }}
                  >
                    <span className="text-[13px]">🎞</span>
                    <span>镜头编排器</span>
                  </button>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={() => {
              setOpenMenu(null)
              onSetAddMenuOpen(false)
              onOpenDirectorTool('spatial-previs')
            }}
            className="canvas-toolbar-button"
            style={{ color: 'rgba(165,243,252,.9)' }}
            title="空间预演 · 3D"
            aria-label="空间预演 3D"
            data-no-node-drag="true"
          >
            <span className="relative inline-flex">
              <Box size={20} strokeWidth={2.1} />
              <span className="absolute -right-2 -top-2 rounded bg-cyan-200 px-1 text-[7px] font-bold leading-[11px] text-slate-950">3D</span>
            </span>
            <span className="canvas-hover-tooltip" aria-hidden="true">空间预演 · 3D</span>
          </button>

          {/* Prompt tools group */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                selectMenu('prompt')
              }}
              className={`canvas-toolbar-button ${openMenu === 'prompt' ? 'is-active' : ''}`}
              title="提示词工具"
              aria-label="提示词工具"
              data-no-node-drag="true"
            >
              <PencilLine size={20} strokeWidth={2.1} />
              <span className="canvas-hover-tooltip" aria-hidden="true">提示词工具</span>
            </button>
            <AnimatePresence>
              {openMenu === 'prompt' ? (
                <motion.div
                  initial={{ opacity: 0, x: -8, scale: 0.98 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -8, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                  className="absolute left-[calc(100%+8px)] top-0 z-[1201] w-[172px] overflow-hidden rounded-xl border border-white/10 bg-[#111319] py-1.5 shadow-2xl"
                  data-no-node-drag="true"
                >
                  <div className="px-3 pb-1 pt-0.5">
                    <p className="text-[9px] font-semibold uppercase tracking-widest text-white/25">提示词工具</p>
                  </div>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-white/70 transition hover:bg-white/5 hover:text-white/90"
                    onClick={() => { setOpenMenu(null); onOpenPromptTool('batch-rewriter') }}
                  >
                    <span className="text-[13px]">⚡</span>
                    <span>批量 Prompt 重写器</span>
                  </button>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          <div className="canvas-toolbar-divider" />

          {/* User menu */}
          <div className="canvas-toolbar-user-wrap">
            <button
              type="button"
              className={`canvas-toolbar-button ${openMenu === 'user' ? 'is-active' : ''}`}
              title="当前用户"
              aria-label="当前用户"
              data-no-node-drag="true"
              onClick={() => {
                selectMenu('user')
              }}
            >
              <span className="canvas-toolbar-avatar" style={{ fontSize: 16, fontWeight: 700, lineHeight: 1 }}>U</span>
              <span className="canvas-hover-tooltip" aria-hidden="true">当前用户</span>
            </button>
            <AnimatePresence>
              {openMenu === 'user' ? (
                <motion.div
                  initial={{ opacity: 0, x: -8, scale: 0.98 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -8, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                  className="canvas-user-menu"
                >
                  <a href="/dashboard" className="canvas-user-menu-item" style={{ fontWeight: 600 }}>工作台</a>
                  <a href="/me" className="canvas-user-menu-item">我的工作台</a>
                  <div style={{ height: 1, background: 'rgba(255,255,255,0.07)', margin: '4px 8px' }} />
                  <a href="/projects" className="canvas-user-menu-item">项目中心</a>
                  <a href="/assets" className="canvas-user-menu-item">资产中心</a>
                  <a href="/tasks" className="canvas-user-menu-item">生成任务</a>
                  <div style={{ height: 1, background: 'rgba(255,255,255,0.07)', margin: '4px 8px' }} />
                  <a href="/providers" className="canvas-user-menu-item">API 中心</a>
                  <a href="/" className="canvas-user-menu-item">退出当前画布</a>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          <div className="canvas-toolbar-divider" />

          {/* Settings hover menu */}
          <SettingsHoverMenu />
        </div>
      </div>

      {/* Add node menu */}
      <AnimatePresence>
        {isCanvasToolDockMenuOpen(openMenu, 'add') ? (
          <motion.div
            initial={{ opacity: 0, x: -10, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -10, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="canvas-add-menu"
            data-no-node-drag="true"
          >
            <div className="canvas-add-menu-header">
              <div className="canvas-add-menu-label">添加节点</div>
            </div>
            <div className="space-y-2">
              {NODE_OPTIONS.map((option) => {
                const Icon = option.icon
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      onAddNode(option.kind)
                      setOpenMenu(null)
                      onSetAddMenuOpen(false)
                    }}
                    className="canvas-add-option"
                  >
                    <span className="canvas-add-option-icon"><Icon size={24} strokeWidth={2.3} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="canvas-add-option-title">{option.label}</span>
                      <span className="canvas-add-option-hint">{option.hint}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      </div>
    </div>
  )
}
