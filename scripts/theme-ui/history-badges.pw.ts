import { expect, test } from '@playwright/test'

for (const scheme of ['beige', 'bright', 'dark']) {
  test(`history cloning badges use readable inverse ink in ${scheme}`, async ({ page }) => {
    await page.goto('/theme-audit.html')
    await page.evaluate((activeScheme) => {
      document.documentElement.dataset.colorScheme = activeScheme
      const host = document.createElement('div')
      host.innerHTML = '<span class="hop-label op-clone">Restriction digest</span><button class="hop-label op-clone">Gibson assembly</button>'
      document.body.append(host)
    }, scheme)
    for (const badge of await page.locator('.hop-label.op-clone').all()) {
      const colors = await badge.evaluate((element) => {
        const style = getComputedStyle(element)
        const rgb = (value: string) => value.match(/\d+(?:\.\d+)?/g)!.slice(0, 3).map(Number)
        const luminance = (value: string) => rgb(value).map((component) => {
          const c = component / 255
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        }).reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index]!, 0)
        const foreground = luminance(style.color)
        const background = luminance(style.backgroundColor)
        return { foreground, background, contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) }
      })
      expect(colors.foreground).toBeGreaterThan(colors.background)
      expect(colors.contrast).toBeGreaterThanOrEqual(4.5)
    }
  })
}
