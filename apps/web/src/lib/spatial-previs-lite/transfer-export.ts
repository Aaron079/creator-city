import { SPATIAL_PREVIEW_VIDEO, WHITEBOX_VIDEO_BITRATE } from './preview-video'

const MAX_ENCODED_BYTES = 128 * 1024 * 1024
const preview = SPATIAL_PREVIEW_VIDEO

export async function exportTransfer(
  canvas: HTMLCanvasElement, count: number, fps: number, seek: (index: number) => void,
  signal: AbortSignal, onProgress: (fraction: number) => void,
  resize?: (width: number, height: number) => void,
): Promise<Blob> {
  signal.throwIfAborted()
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(fps) || fps <= 0) {
    throw new RangeError('请检查动作帧数和帧率。')
  }
  if (canvas.width !== preview.width || canvas.height !== preview.height) throw new RangeError('导出前请恢复预览画幅。')
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') throw new Error('请使用支持 WebCodecs 的浏览器导出。')
  const hd: VideoEncoderConfig = {
    codec: fps <= 30 ? 'avc1.420028' : 'avc1.42002a', width: preview.width, height: preview.height,
    framerate: fps, bitrate: WHITEBOX_VIDEO_BITRATE, avc: { format: 'avc' },
  }
  // Rerender the 3D scene at the delivery resolution. Leave headroom for
  // bitrate spikes within the same memory cap, even on a full minute clip.
  const uhd: VideoEncoderConfig = {
    ...hd, codec: 'avc1.640034', width: 3840, height: 2160,
    bitrate: Math.min(32_000_000, Math.floor(MAX_ENCODED_BYTES * 6.4 * fps / count)),
  }
  const config = resize && (await VideoEncoder.isConfigSupported(uhd)).supported ? uhd : hd
  if (config === hd && !(await VideoEncoder.isConfigSupported(hd)).supported) {
    throw new Error('当前浏览器不支持以此帧率导出 1080p H.264 视频。')
  }
  const { width, height } = config
  const { Muxer, StreamTarget } = await import('mp4-muxer')
  signal.throwIfAborted()
  // Keep encoded data in Blob slices. The muxer patches the mdat header at finalization.
  let file = new Blob()
  const target = new StreamTarget({
    chunked: true, chunkSize: 4 * 1024 * 1024,
    onData(data, position) {
      file = new Blob([file.slice(0, position), data as Uint8Array<ArrayBuffer>, file.slice(position + data.byteLength)],
        { type: 'video/mp4' })
    },
  })
  const muxer = new Muxer({
    target, fastStart: false,
    video: { codec: 'avc', width, height, frameRate: Number.isInteger(fps) ? fps : undefined },
  })
  let bytes = 0, written = 0
  let failure: unknown
  let resume: (() => void) | undefined
  const wake = () => resume?.()
  const fail = (error: unknown) => { failure = error; wake() }
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      if (failure) return
      try {
        bytes += chunk.byteLength
        if (bytes > MAX_ENCODED_BYTES) throw new RangeError('导出视频超出本地内存预算，已停止导出。')
        muxer.addVideoChunk(chunk, meta)
        written++
      } catch (error) { fail(error) }
    },
    error: fail,
  })
  const useDequeue = 'ondequeue' in encoder
  const close = () => {
    wake()
    if (encoder.state !== 'closed') encoder.close()
  }
  const time = (i: number) => Math.round(i * 1_000_000 / fps)
  const keyInterval = Math.max(1, Math.round(fps * 2))
  if (useDequeue) encoder.addEventListener('dequeue', wake)
  signal.addEventListener('abort', close)
  try {
    if (config === uhd) resize!(width, height)
    encoder.configure(config)
    for (let i = 0; i < count; i++) {
      while (encoder.encodeQueueSize >= 4 && !signal.aborted && !failure) {
        // Background tabs can throttle timers long after WebCodecs has drained.
        await new Promise<void>(resolve => {
          resume = resolve
          if (!useDequeue) setTimeout(resolve, 0)
        })
        resume = undefined
      }
      signal.throwIfAborted()
      if (failure) throw failure
      seek(i)
      signal.throwIfAborted()
      if (canvas.width !== width || canvas.height !== height) throw new RangeError('导出过程中画幅发生变化。')
      const timestamp = time(i)
      const frame = new VideoFrame(canvas, { timestamp, duration: time(i + 1) - timestamp })
      try { encoder.encode(frame, { keyFrame: i % keyInterval === 0 }) }
      finally { frame.close() }
      if (i + 1 < count) onProgress((i + 1) / count)
    }
    await encoder.flush()
    signal.throwIfAborted()
    if (failure) throw failure
    if (written !== count) throw new Error('视频编码帧数不完整，已停止导出。')
    muxer.finalize()
    onProgress(1)
    return file
  } catch (error) {
    signal.throwIfAborted()
    throw failure ?? error
  } finally {
    if (useDequeue) encoder.removeEventListener('dequeue', wake)
    signal.removeEventListener('abort', close)
    close()
    if (config === uhd) resize!(preview.width, preview.height)
  }
}
