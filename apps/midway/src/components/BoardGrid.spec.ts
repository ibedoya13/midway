import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import BoardGrid from './BoardGrid.vue'
import { GUTTER, TILE_SIZE } from '../game/renderer'
import type { BoardView } from '../game/types'

const board: BoardView = {
  width: 10,
  height: 10,
  ships: [],
  sunkShips: [],
  shots: [],
}

function stubCanvas(): { ctx: Record<string, unknown>; fillRect: ReturnType<typeof vi.fn> } {
  const fillRect = vi.fn()
  const ctx = {
    imageSmoothingEnabled: true,
    fillStyle: '#000',
    fillRect,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  )
  return { ctx, fillRect }
}

function clickCell(wrapper: ReturnType<typeof mount>, x: number, y: number): void {
  const canvas = wrapper.find('canvas')
  const event = new MouseEvent('click', { bubbles: true })
  // The play area starts after the gutter that holds the coordinates.
  Object.defineProperty(event, 'offsetX', { value: GUTTER + x * TILE_SIZE + 3 })
  Object.defineProperty(event, 'offsetY', { value: GUTTER + y * TILE_SIZE + 4 })
  canvas.element.dispatchEvent(event)
}

describe('BoardGrid', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders a canvas with the logical board size', () => {
    stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: { board, showShips: true, interactive: false },
    })
    const canvas = wrapper.find('canvas')
    expect(canvas.attributes('width')).toBe(String(10 * TILE_SIZE + GUTTER))
    expect(canvas.attributes('height')).toBe(String(10 * TILE_SIZE + GUTTER))
  })

  it('paints the board when mounted', () => {
    const { fillRect } = stubCanvas()
    mount(BoardGrid, { props: { board, showShips: true, interactive: false } })
    expect(fillRect).toHaveBeenCalled()
  })

  it('emits shoot with the clicked cell', () => {
    stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: { board, showShips: false, interactive: true },
    })
    clickCell(wrapper, 3, 4)
    expect(wrapper.emitted('shoot')).toEqual([[3, 4]])
  })

  it('does not emit shoot when the board is not interactive', () => {
    stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: { board, showShips: false, interactive: false },
    })
    clickCell(wrapper, 3, 4)
    expect(wrapper.emitted('shoot')).toBeUndefined()
  })

  it('scales the canvas by an integer factor to keep the pixel art crisp', () => {
    stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: { board, showShips: false, interactive: false },
      attachTo: document.body,
    })
    const canvas = wrapper.find('canvas')
    const width = Number(canvas.attributes('style')?.match(/width:\s*([\d.]+)px/)?.[1] ?? 0)
    const logical = 10 * TILE_SIZE + GUTTER
    expect(width).toBeGreaterThan(0)
    expect(width % logical).toBe(0)
    wrapper.unmount()
  })

  it('repaints when the board changes', async () => {
    const { fillRect } = stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: { board, showShips: false, interactive: false },
    })
    const before = fillRect.mock.calls.length
    await wrapper.setProps({
      board: { ...board, shots: [{ x: 0, y: 0, result: 'water' }] },
    })
    expect(fillRect.mock.calls.length).toBeGreaterThan(before)
  })

  it('shows an impact explosion at the newest hit shot and removes it after the animation', async () => {
    vi.useFakeTimers()
    try {
      stubCanvas()
      const wrapper = mount(BoardGrid, {
        props: { board, showShips: false, interactive: false },
      })
      expect(wrapper.find('[data-shot-effect]').exists()).toBe(false)

      await wrapper.setProps({
        board: { ...board, shots: [{ x: 2, y: 3, result: 'hit' }] },
      })

      const effect = wrapper.find('[data-shot-effect="hit"]')
      expect(effect.exists()).toBe(true)
      // The explosion sits over cell (2, 3), past the coordinate gutter.
      // The canvas is not attached, so the scale factor is 1.
      expect(effect.attributes('style')).toContain(`left: ${GUTTER + 2 * TILE_SIZE}px`)
      expect(effect.attributes('style')).toContain(`top: ${GUTTER + 3 * TILE_SIZE}px`)

      vi.advanceTimersByTime(800)
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-shot-effect]').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sinks the ship when the newest shot sinks it', async () => {
    vi.useFakeTimers()
    try {
      stubCanvas()
      const wrapper = mount(BoardGrid, {
        props: { board, showShips: false, interactive: false },
      })

      await wrapper.setProps({
        board: {
          ...board,
          sunkShips: [
            { kind: 'submarine', name: 'Submarino', size: 3, x: 2, y: 3, orientation: 'horizontal' },
          ],
          shots: [{ x: 4, y: 3, result: 'sunk' }],
        },
      })

      expect(wrapper.find('[data-shot-effect="sunk"]').exists()).toBe(true)
      const ship = wrapper.find('[data-sinking-ship]')
      expect(ship.exists()).toBe(true)
      expect(ship.attributes('style')).toContain(`left: ${GUTTER + 2 * TILE_SIZE}px`)
      expect(ship.attributes('style')).toContain(`top: ${GUTTER + 3 * TILE_SIZE}px`)
      expect(ship.findAll('.sinking-ship__cell')).toHaveLength(3)

      vi.advanceTimersByTime(1700)
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-shot-effect]').exists()).toBe(false)
      expect(wrapper.find('[data-sinking-ship]').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sinks a vertical ship along its column', async () => {
    vi.useFakeTimers()
    try {
      stubCanvas()
      const wrapper = mount(BoardGrid, {
        props: { board, showShips: false, interactive: false },
      })

      await wrapper.setProps({
        board: {
          ...board,
          sunkShips: [
            { kind: 'destroyer', name: 'Destructor', size: 2, x: 5, y: 1, orientation: 'vertical' },
          ],
          shots: [{ x: 5, y: 2, result: 'sunk' }],
        },
      })

      const ship = wrapper.find('[data-sinking-ship]')
      expect(ship.exists()).toBe(true)
      expect(ship.classes()).toContain('sinking-ship--vertical')
      expect(ship.findAll('.sinking-ship__cell')).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows no effect for a water shot', async () => {
    stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: { board, showShips: false, interactive: false },
    })
    await wrapper.setProps({
      board: { ...board, shots: [{ x: 1, y: 1, result: 'water' }] },
    })
    expect(wrapper.find('[data-shot-effect]').exists()).toBe(false)
  })

  it('does not replay an effect for shots that were already there on mount', () => {
    stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: {
        board: { ...board, shots: [{ x: 2, y: 3, result: 'hit' }] },
        showShips: false,
        interactive: false,
      },
    })
    expect(wrapper.find('[data-shot-effect]').exists()).toBe(false)
  })

  it('restarts the effect element for a new shot instead of reusing the running one', async () => {
    stubCanvas()
    const wrapper = mount(BoardGrid, {
      props: { board, showShips: false, interactive: false },
    })
    await wrapper.setProps({
      board: { ...board, shots: [{ x: 2, y: 3, result: 'hit' }] },
    })
    const first = wrapper.find('.shot-effect__core').element

    // A second shot lands while the first animation is still on screen:
    // it must mount a fresh element, or the CSS animation never restarts
    // and the new explosion is born finished.
    await wrapper.setProps({
      board: {
        ...board,
        shots: [
          { x: 2, y: 3, result: 'hit' },
          { x: 5, y: 3, result: 'hit' },
        ],
      },
    })
    const second = wrapper.find('.shot-effect__core').element
    expect(second).not.toBe(first)
  })

  it('does not retrigger when the same shots arrive again', async () => {
    vi.useFakeTimers()
    try {
      stubCanvas()
      const wrapper = mount(BoardGrid, {
        props: { board, showShips: false, interactive: false },
      })
      await wrapper.setProps({
        board: { ...board, shots: [{ x: 2, y: 3, result: 'hit' }] },
      })
      expect(wrapper.find('[data-shot-effect="hit"]').exists()).toBe(true)

      vi.advanceTimersByTime(800)
      await wrapper.vm.$nextTick()
      // The next snapshots carry the same shots: no second explosion.
      await wrapper.setProps({
        board: { ...board, shots: [{ x: 2, y: 3, result: 'hit' }] },
      })
      expect(wrapper.find('[data-shot-effect]').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
