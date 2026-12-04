import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('history contribution connectors', () => {
  it('draws separate stems above and below badges instead of through them', () => {
    const css = readFileSync(new URL('../src/App.css', import.meta.url), 'utf8')
    const selector = '.hparents > .hbranch.has-contribution > .hedge-parent'
    const before = css.split(`${selector}::before {`).at(-1)?.split('}')[0] ?? ''
    const after = css.split(`${selector}::after {`).at(-1)?.split('}')[0] ?? ''
    expect(before).toMatch(/bottom:\s*100%/)
    expect(before).toMatch(/height:\s*19px/)
    expect(after).toMatch(/top:\s*100%/)
    expect(after).toMatch(/height:\s*11px/)
  })
})
