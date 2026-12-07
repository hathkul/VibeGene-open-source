import { describe, expect, it } from 'vitest'
import { DESKTOP_DOWNLOADS } from './desktopDownloads'

describe('desktop downloads', () => {
  it('keeps links on the desktop versions that were actually released', () => {
    expect(DESKTOP_DOWNLOADS.find(({ id }) => id === 'mac')?.href).toContain('1.8.2')
    expect(DESKTOP_DOWNLOADS.filter(({ id }) => id.startsWith('linux')).every(({ href }) => href.includes('1.8.0'))).toBe(true)
    expect(DESKTOP_DOWNLOADS.find(({ id }) => id === 'windows-setup')?.href).toBe('/downloads/VibeGene_1.8.2_x64-setup.exe')
    expect(DESKTOP_DOWNLOADS.find(({ id }) => id === 'windows-portable')?.href).toBe('/downloads/VibeGene_1.8.2_x64-portable.exe')
  })
})
