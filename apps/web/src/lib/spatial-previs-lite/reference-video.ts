export function seek(video: HTMLVideoElement, time: number, signal: AbortSignal) {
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
