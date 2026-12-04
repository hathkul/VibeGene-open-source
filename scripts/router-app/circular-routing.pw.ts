import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

async function openCircularMap(page: Page, dnaPath: string, query = '') {
  await page.goto(`/?bootSplash=0${query}`)
  const welcome = page.getByRole('button', { name: 'Got it', exact: true })
  if (await welcome.isVisible()) await welcome.click()
  await page.locator('nav input[type=file]').first().setInputFiles(dnaPath)
  const map = page.locator('svg[aria-label$="circular plasmid map"]')
  await expect(map).toBeVisible()
  return map
}

test('old router flags cannot override the circular map or its Debug stages', async ({ page }) => {
  const dnaPath = resolve('Stock vectors/Basic Cloning Vectors/pBC SK(-).dna')
  test.skip(!existsSync(dnaPath), 'Requires the local stock-vector library.')

  await page.setViewportSize({ width: 1650, height: 1000 })
  const map = await openCircularMap(page, dnaPath, '&router=elliptic&wasmRouter=1&wasmRouterRender=1')
  await expect(map).toHaveAttribute('data-router-selection-status', 'valid-fit')
  await page.getByTitle('Show visual controls').click()
  await expect(page.getByLabel('Leader turn target', { exact: true })).toHaveValue('75')
  await expect(page.getByLabel('Minimum ring gap to labels and viewport edges')).toHaveValue('30')
  const debug = page.getByRole('button', { name: 'Debug', exact: true })
  const stages = page.getByRole('group', { name: 'Display routing stage' })
  await expect(stages).toBeHidden()
  await debug.click()
  await expect(stages.getByRole('button')).toHaveCount(4)
  await expect(page.getByRole('region', { name: 'Concept router monitoring' })).toContainText('concept (standard)')
  await stages.getByRole('button', { name: 'Radial initial' }).click()
  await expect(stages.getByRole('button', { name: 'Radial initial' })).toHaveAttribute('aria-pressed', 'true')
})

test('the dense circular map keeps its compact scrollable route through a resize', async ({ page }) => {
  const dnaPath = process.env.VIBEGENE_DENSE_ROUTER_DNA
  test.skip(!dnaPath || !existsSync(dnaPath), 'Set VIBEGENE_DENSE_ROUTER_DNA to the local dense-map fixture.')
  if (!dnaPath) return

  await page.setViewportSize({ width: 1390, height: 960 })
  const map = await openCircularMap(page, dnaPath)
  await page.getByTitle('Show visual controls').click()
  await page.getByRole('button', { name: 'Debug', exact: true }).click()
  const viewport = page.getByText('Map stage viewport', { exact: true }).locator('xpath=following-sibling::dd[1]')
  const fitStage = async (width: number, height: number) => {
    await expect.poll(async () => {
      const [currentWidth, currentHeight] = (await viewport.innerText()).match(/\d+\.\d+/g)?.map(Number) ?? []
      if (currentWidth === width && currentHeight === height) return true
      const browserViewport = page.viewportSize()
      if (!browserViewport || currentWidth === undefined || currentHeight === undefined) return false
      await page.setViewportSize({
        width: browserViewport.width + width - currentWidth,
        height: browserViewport.height + height - currentHeight,
      })
      return false
    }).toBe(true)
  }
  await fitStage(1302, 834)
  await expect(map).toHaveAttribute('data-router-selection-status', 'valid-overflow')
  await expect(map.locator('.map-backbone.outer')).toHaveAttribute('r', '163')
  const height = await map.getAttribute('height')
  expect(Number(height)).toBeGreaterThan(834)
  await fitStage(1350, 900)
  await fitStage(1302, 834)
  await expect(map).toHaveAttribute('height', height!)
})
