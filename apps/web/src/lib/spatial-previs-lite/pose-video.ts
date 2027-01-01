import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

const digest = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'

export async function localPoseModel(_projectId: string, signal: AbortSignal) {
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) return
  const response = await fetch('/models/pose-landmarker-lite.task', { signal, redirect: 'error', credentials: 'omit' })
  if (!response.ok) throw new Error('无法读取白模动捕模型，请稍后重试。')
  return response.arrayBuffer()
}

export async function loadDetector(signal: AbortSignal, bytes: ArrayBuffer, runningMode: 'VIDEO' | 'IMAGE') {
  if (!globalThis.crypto?.subtle || !await FilesetResolver.isSimdSupported()) {
    throw new Error('本机动捕需要 HTTPS 或 localhost 和支持 WebAssembly SIMD 的浏览器，请更新浏览器后重试。')
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== digest) {
    throw new Error('白模动捕模型校验失败，请刷新后重试。')
  }
  signal.throwIfAborted()
  return PoseLandmarker.createFromOptions({
    wasmLoaderPath: new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', import.meta.url).href,
    wasmBinaryPath: new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', import.meta.url).href,
  }, {
    baseOptions: { modelAssetBuffer: new Uint8Array(bytes) },
    runningMode,
    numPoses: 2,
  })
}
