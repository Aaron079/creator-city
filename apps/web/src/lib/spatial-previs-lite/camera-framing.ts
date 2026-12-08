/** Camera field of view derived from a 36mm-wide film gate and the preview aspect ratio. */
export function cameraVerticalFovDegrees(focalLengthMm: number, aspect: number): number {
  const sensorHeightMm = 36 / aspect
  return 2 * Math.atan(sensorHeightMm / (2 * focalLengthMm)) * (180 / Math.PI)
}
