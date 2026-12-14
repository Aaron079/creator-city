export const SPATIAL_PREVIEW_VIDEO = { width: 1920, height: 1080, framesPerSecond: 24 } as const

const VIDEO_FORMATS = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
  { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
] as const

export function getSpatialPreviewVideoFormat(isTypeSupported: (mimeType: string) => boolean) {
  return VIDEO_FORMATS.find((format) => isTypeSupported(format.mimeType)) ?? null
}

// Output timestamps always begin at zero. Sample from the requested point on
// the original timeline, repeating its last visible frame for a short tail.
export function previewFrameRange(durationSec: number, shotStartSec?: number) {
  const fps = SPATIAL_PREVIEW_VIDEO.framesPerSecond
  const first = (shotStartSec ?? 0) * fps
  const total = Math.ceil(durationSec * fps)
  if (!Number.isFinite(first) || first < 0 || first >= total) throw new RangeError('请选择预演范围内的片段。')
  return {
    frameCount: shotStartSec === undefined ? total : 5 * fps,
    timeAt: (index: number) => Math.min(first + index, total - 1) / fps,
  }
}

export function previewFrameTiming(index: number) {
  const us = (frame: number) => Math.round(frame * 1_000_000 / SPATIAL_PREVIEW_VIDEO.framesPerSecond)
  const timestamp = us(index)
  return { timestamp, duration: us(index + 1) - timestamp }
}

// A live capture stream drops frames whenever rendering takes longer than 42 ms.
// On capable browsers, encode the actual camera framebuffer on a fixed clock.
export async function createFrameWriter() {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null
  const { width, height, framesPerSecond: fps } = SPATIAL_PREVIEW_VIDEO
  const config: VideoEncoderConfig = {
    codec: 'avc1.420028', width, height, framerate: fps, bitrate: 6_000_000, avc: { format: 'avc' },
  }
  if (!(await VideoEncoder.isConfigSupported(config)).supported) return null
  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer')
  const target = new ArrayBufferTarget()
  const muxer = new Muxer({ target, video: { codec: 'avc', width, height, frameRate: fps }, fastStart: 'in-memory' })
  let failure: Error | undefined
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      try { muxer.addVideoChunk(chunk, meta) } catch (e) { failure = e as Error }
    },
    error(error) { failure = error },
  })
  encoder.configure(config)
  return {
    write(canvas: HTMLCanvasElement, index: number) {
      if (failure) throw failure
      if (encoder.encodeQueueSize >= 4) return false
      if (canvas.width !== width || canvas.height !== height) throw new Error('Preview resized during export')
      const frame = new VideoFrame(canvas, previewFrameTiming(index))
      try { encoder.encode(frame, { keyFrame: index % (fps * 2) === 0 }) } finally { frame.close() }
      return true
    },
    async finish() {
      await encoder.flush()
      if (failure) throw failure
      muxer.finalize()
      return new Blob([target.buffer], { type: 'video/mp4' })
    },
    close() { if (encoder.state !== 'closed') encoder.close() },
  }
}
