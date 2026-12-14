import { measureFrameMotion, type GrayFrame, type Pixel, type ReferenceSample } from './reference-motion'

function seek(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - time) < 0.001) return
  return new Promise<void>((resolve, reject) => {
    const handlers = new AbortController()
    const timer = setTimeout(fail, 8000)
    function finish(error?: Error) {
      clearTimeout(timer)
      handlers.abort()
      if (error) reject(error)
      else resolve()
    }
    function fail() { finish(new Error('视频帧读取失败，请尝试可在浏览器中播放的视频。')) }
    const options = { signal: handlers.signal }
    signal.addEventListener('abort', () => finish(signal.reason), options)
    video.addEventListener('error', fail, options)
    video.addEventListener('seeked', () => finish(), options)
    video.currentTime = time
  })
}

export async function sampleReferenceVideo(
  video: HTMLVideoElement,
  start: number,
  duration: number,
  marker: Pixel | undefined,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  const canvas = document.createElement('canvas')
  const scale = 320 / Math.max(video.videoWidth, video.videoHeight)
  const width = canvas.width = Math.round(video.videoWidth * scale)
  const height = canvas.height = Math.round(video.videoHeight * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context || Math.min(width, height) < 32) throw new Error('无法读取这个画幅的视频。')
  function capture(): GrayFrame {
    context!.drawImage(video, 0, 0, width, height)
    const { data } = context!.getImageData(0, 0, width, height)
    const pixels = new Uint8Array(width * height)
    for (let i = 0; i < pixels.length; i++) {
      pixels[i] = (data[4 * i]! + 2 * data[4 * i + 1]! + data[4 * i + 2]!) >> 2
    }
    return { width, height, pixels }
  }
  const origin = marker && { x: Math.round(marker.x * width), y: Math.round(marker.y * height) }
  let subject = origin
  let x = 0, y = 0
  const samples: ReferenceSample[] = [{ timeSec: 0, backgroundX: 0, backgroundY: 0, actorX: origin ? 0 : undefined }]
  video.pause()
  await seek(video, start, signal)
  let previous = capture()
  const count = Math.ceil(duration * 6)
  for (let i = 1; i <= count; i++) {
    const timeSec = duration * i / count
    await seek(video, Math.min(start + timeSec, video.duration - 0.025), signal)
    const current = capture()
    try {
      const motion = measureFrameMotion(previous, current, subject)
      x += motion.background.x
      y += motion.background.y
      subject = motion.subject
    } catch (cause) {
      throw new Error(`原片 ${(start + timeSec).toFixed(2)} 秒 · ${cause instanceof Error ? cause.message : '无法追踪。'}`)
    }
    samples.push({
      timeSec, backgroundX: x / width, backgroundY: y / width,
      actorX: subject && origin ? (subject.x - origin.x - x) / width : undefined,
    })
    previous = current
    progress(Math.round(100 * i / count))
  }
  return samples
}
