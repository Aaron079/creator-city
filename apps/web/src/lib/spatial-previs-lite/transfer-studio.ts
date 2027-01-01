import { dancerRest, halfFrames, settleShoes, shoeLift, stabilizeShoulders, studioGeometry } from './transfer-figure'
import { studioRenderer } from './transfer-stage'
import { alignClasp, refineWeight } from './transfer-weight'
import { captureTransfer, locateTemplate, type TransferClip } from './transfer-capture'
import { exportTransfer } from './transfer-export'
import { prepareTransfer } from './transfer-pose'
import { transferRenderer } from './transfer-render'
import { bindTemplate, registeredPose } from './transfer-template'

export type TransferStudio = {
  fps: number
  count: number
  review?: TransferClip['review']
  seek: (index: number) => void
  dispose: () => void
  exportMp4: (signal: AbortSignal, onProgress: (fraction: number) => void) => Promise<Blob>
}

export async function openTransfer(canvas: HTMLCanvasElement, image: File | undefined, video: File, signal: AbortSignal,
  onProgress: (fraction: number) => void, projectId: string): Promise<TransferStudio> {
  signal.throwIfAborted()
  if (!image) {
    const mesh=await fetch('/assets/spatial-previs/studio-dancer-v1.bin',{signal,credentials:'omit',redirect:'error'})
    if (!mesh.ok) throw new Error('未能载入三维白模，请重试。')
    const buffer=await mesh.arrayBuffer()
    signal.throwIfAborted()
    const geometry=studioGeometry(buffer)
    const clip=await captureTransfer(video,signal,v=>onProgress(v*.9),projectId,'studio')
    signal.throwIfAborted()
    const rest=dancerRest()
    const {take}=prepareTransfer(clip,{rest,neutral:true})
    refineWeight(clip,rest,take,shoeLift(geometry,rest))
    stabilizeShoulders(take,rest)
    alignClasp(clip,rest,take)
    const poses=halfFrames(take,rest)
    settleShoes(geometry,rest,poses)
    const renderer=studioRenderer(canvas,geometry,rest,poses)
    return { ...playback(canvas,poses.length,clip.fps*2,renderer,onProgress), review: clip.review }
  }
  const url = URL.createObjectURL(image)
  const source = new Image()
  source.src = url
  try {
    await source.decode()
    const { naturalWidth: width, naturalHeight: height } = source
    if (!width || !height || width*height > 16_777_216) throw new Error('请使用不超过 1600 万像素的定稿图。')
    const bytes = await crypto.subtle.digest('SHA-256', await image.arrayBuffer())
    const digest = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('')
    const landmarks = registeredPose(digest) ?? await locateTemplate(source,signal,projectId)
    signal.throwIfAborted()
    const temp = document.createElement('canvas')
    temp.width = width
    temp.height = height
    const ctx = temp.getContext('2d')
    if (!ctx) throw new Error('无法读取定稿图片。')
    ctx.drawImage(source,0,0)
    const binding = bindTemplate(ctx.getImageData(0,0,width,height),landmarks,digest)
    temp.width = temp.height = 0
    const clip = await captureTransfer(video,signal,v => onProgress(v*.96),projectId)
    signal.throwIfAborted()
    const { take,magnification,h,center } = prepareTransfer(clip,binding)
    const renderer = transferRenderer(canvas,source,binding,h,center,take)
    return playback(canvas,take.length,clip.fps,{
      draw:i => renderer.draw(take[i]!,magnification[i]!),
      dispose:() => renderer.dispose(),
    },onProgress)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function playback(canvas:HTMLCanvasElement, count:number, fps:number,
  renderer:{draw:(index:number)=>void;dispose:()=>void;resize?:(width:number,height:number)=>void}, onProgress:(fraction:number)=>void):TransferStudio {
  let current = 0, disposed = false
  const seek = (index: number) => {
    if (disposed) throw new DOMException('已关闭','AbortError')
    current = Math.max(0,Math.min(count-1,Math.round(index)))
    renderer.draw(current)
  }
  try {
    seek(0)
    onProgress(1)
  } catch (err) {
    renderer.dispose()
    throw err
  }
  return {
    fps, count, seek,
    dispose(){ if(!disposed) renderer.dispose(); disposed = true },
    async exportMp4(abort,progress) {
      const saved = current
      try {
        return await exportTransfer(canvas,count,fps,seek,abort,progress,renderer.resize)
      } finally {
        if (!disposed) seek(saved)
      }
    },
  }
}
