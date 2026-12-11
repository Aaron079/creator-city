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
