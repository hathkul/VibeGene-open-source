import { describe, expect, it } from 'vitest'
import { expandedBox, LabelNeighborhood } from '../src/domain/labelNeighborhood'

describe('label neighborhood', () => {
  it('finds an overlapping box across a cell boundary and skips a distant one', () => {
    const grid = new LabelNeighborhood<string>()
    grid.insert({ left: 60, right: 70, top: 0, bottom: 10 }, 'near')
    grid.insert({ left: 400, right: 420, top: 400, bottom: 420 }, 'far')
    const found: string[] = []
    grid.query({ left: 68, right: 90, top: 0, bottom: 12 }, (value) => {
      found.push(value)
      return false
    })
    expect(found).toEqual(['near'])
  })

  it('still finds a label when one stored box spans the whole map', () => {
    const grid = new LabelNeighborhood<string>()
    grid.insert({ left: 0, right: 20_000, top: 0, bottom: 10 }, 'wide')
    grid.insert({ left: 30, right: 40, top: 100, bottom: 110 }, 'local')
    const found: string[] = []
    grid.query({ left: 10, right: 12, top: 0, bottom: 4 }, (value) => {
      found.push(value)
      return false
    })
    expect(found).toContain('wide')
  })

  it('expands a query without moving the stored box', () => {
    expect(expandedBox({ left: 0, right: 10, top: 0, bottom: 8 }, 2)).toEqual({
      left: -2, right: 12, top: -2, bottom: 10,
    })
  })
})
