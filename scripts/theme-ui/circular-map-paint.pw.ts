import { expect, test } from '@playwright/test'

for (const scheme of ['beige', 'bright', 'dark']) {
  test(`circular map preserves readable styling in ${scheme}`, async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.map-feature-shape').first()).toBeAttached()
    await page.evaluate((value) => { document.documentElement.dataset.colorScheme = value }, scheme)
    const feature = page.locator('.map-feature-shape').first()
    const leader = page.locator('.enzyme-callout polyline').first()
    const label = page.locator('.enzyme-callout text.enzyme-callout-name:not(.is-blunt-green)').first()
    await expect(leader).toBeAttached()
    await expect(label).toBeAttached()
    const styles = await page.evaluate(() => {
      const feature = getComputedStyle(document.querySelector('.map-feature-shape')!)
      const leader = getComputedStyle(document.querySelector('.enzyme-callout polyline')!)
      const label = getComputedStyle(document.querySelector('.enzyme-callout text.enzyme-callout-name:not(.is-blunt-green)')!)
      const probe = document.createElement('div')
      probe.style.backgroundColor = 'var(--vg-diagram-surface)'
      document.body.append(probe)
      const background = getComputedStyle(probe).backgroundColor
      probe.remove()
      const context = document.createElement('canvas').getContext('2d')!
      const luminance = (color: string) => {
        context.clearRect(0, 0, 1, 1)
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
        const rgb = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
        return rgb.map((value) => {
          const channel = value / 255
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
        }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0)
      }
      const contrast = (color: string) => {
        const a = luminance(color)
        const b = luminance(background)
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      }
      return { outline: feature.stroke, outlineWidth: feature.strokeWidth, leader: leader.stroke, leaderVector: leader.vectorEffect, label: label.fill, labelWeight: label.fontWeight, labelContrast: contrast(label.fill), leaderContrast: contrast(leader.stroke), outlineContrast: contrast(feature.stroke) }
    })
    expect(styles.outlineWidth).toBe('1.2px')
    expect(styles.leaderVector).toBe('non-scaling-stroke')
    expect(styles.outline).not.toBe('none')
    expect(styles.leader).not.toBe('none')
    expect(styles.label).not.toBe('none')
    expect(styles.labelContrast).toBeGreaterThanOrEqual(4.5)
    expect(styles.leaderContrast).toBeGreaterThanOrEqual(1.5)
    expect(styles.outlineContrast).toBeGreaterThanOrEqual(2)
    expect(Number(styles.labelWeight)).toBeGreaterThanOrEqual(500)
    await expect(feature).toHaveCSS('vector-effect', 'non-scaling-stroke')
  })
}
