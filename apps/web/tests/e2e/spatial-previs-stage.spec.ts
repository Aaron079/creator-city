import { expect, test } from '@playwright/test'
import { getSafePreviewFixture } from './support/canvas-e2e-safety'

const fixture = getSafePreviewFixture(process.env)

test.use({ storageState: fixture.ready ? fixture.storageState : undefined })

test('isolated Preview exposes the spatial director stage and stable track markers', async ({ page }) => {
  if (!fixture.ready) {
    test.skip(true, fixture.reason)
    return
  }

  const url = new URL('/create', fixture.baseUrl)
  url.searchParams.set('projectId', fixture.projectId)
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.canvas-viewport')).toBeVisible()
  await page.getByRole('button', { name: '空间预演 3D' }).click()

  const panel = page.locator('[data-spatial-previs-panel="true"]')
  await expect(panel).toBeVisible()
  for (const label of ['三维导演台', '摄影机内画面']) {
    await expect(panel.getByLabel(label)).toBeVisible()
  }
  await expect(panel.getByRole('button', { name: /人物走位关键帧/ })).toHaveCount(3)
  await expect(panel.getByRole('button', { name: /摄影机关键帧/ })).toHaveCount(3)

  const actorMarker = panel.locator('[data-track-keyframe="actor"][data-keyframe-id="actor-1-mid"]')
  const cameraMarker = panel.locator('[data-track-keyframe="camera"][data-keyframe-id="camera-1-mid"]')
  await actorMarker.click()
  await expect(actorMarker).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByLabel('人物点位检查器')).toBeVisible()
  await cameraMarker.click()
  await expect(cameraMarker).toHaveAttribute('aria-pressed', 'true')
  await expect(actorMarker).toHaveAttribute('aria-pressed', 'false')
  await expect(panel.getByLabel('摄影机点位检查器')).toBeVisible()
})
