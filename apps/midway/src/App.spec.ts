import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App.vue'
import BoardGrid from './components/BoardGrid.vue'
import { GUTTER } from './game/renderer'
import type { Snapshot } from './game/types'

const h = vi.hoisted(() => {
  const stateCallbacks: ((state: Snapshot) => void)[] = []
  const welcomeCallbacks: ((id: string, room: string, key?: string) => void)[] = []
  const errorCallbacks: ((message: string) => void)[] = []
  const closeCallbacks: (() => void)[] = []
  const leftCallbacks: (() => void)[] = []
  const sent: Record<string, unknown>[] = []

  class FakeClient {
    connect = vi.fn((name?: string) => {
      sent.push({ type: 'connect', name })
    })
    createRoom = vi.fn((name?: string) => {
      sent.push({ type: 'create', name })
    })
    joinRoom = vi.fn((name: string | undefined, room: string, key: string) => {
      sent.push({ type: 'join', name, room, key })
    })
    leaveRoom = vi.fn(() => {
      sent.push({ type: 'leave' })
    })
    disconnect = vi.fn()
    place = vi.fn((kind: string, x: number, y: number, orientation: string) => {
      sent.push({ type: 'place', kind, x, y, orientation })
    })
    removeShip = vi.fn((kind: string) => {
      sent.push({ type: 'remove', kind })
    })
    ready = vi.fn(() => {
      sent.push({ type: 'ready' })
    })
    shoot = vi.fn((x: number, y: number) => {
      sent.push({ type: 'shoot', x, y })
    })
    start = vi.fn(() => {
      sent.push({ type: 'start' })
    })
    ping = vi.fn()
    onState = vi.fn((cb: (state: Snapshot) => void) => {
      stateCallbacks.push(cb)
    })
    onError = vi.fn((cb: (message: string) => void) => {
      errorCallbacks.push(cb)
    })
    onWelcome = vi.fn((cb: (id: string, room: string, key?: string) => void) => {
      welcomeCallbacks.push(cb)
    })
    onClose = vi.fn((cb: () => void) => {
      closeCallbacks.push(cb)
    })
    onLeft = vi.fn((cb: () => void) => {
      leftCallbacks.push(cb)
    })
  }

  return {
    FakeClient,
    stateCallbacks,
    welcomeCallbacks,
    errorCallbacks,
    closeCallbacks,
    leftCallbacks,
    sent,
  }
})

vi.mock('./game/client', () => ({
  GameClient: h.FakeClient,
}))

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    phase: 'setup',
    width: 10,
    height: 10,
    players: [
      { id: 'p1', name: 'Ana', color: '#e94f6d', ready: false },
      { id: 'p2', name: 'Beto', color: '#4f8ef7', ready: false },
    ],
    own: { width: 10, height: 10, ships: [], sunkShips: [], shots: [] },
    enemy: { width: 10, height: 10, ships: [], sunkShips: [], shots: [] },
    currentTurn: '',
    winner: '',
    yourFleet: [
      { kind: 'carrier', name: 'Portaaviones', size: 5 },
      { kind: 'battleship', name: 'Acorazado', size: 4 },
      { kind: 'cruiser', name: 'Crucero', size: 3 },
      { kind: 'submarine', name: 'Submarino', size: 3 },
      { kind: 'destroyer', name: 'Destructor', size: 2 },
    ],
    enemyFleet: [],
    readyPlayers: [],
    ...overrides,
  }
}

function stubCanvas(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    imageSmoothingEnabled: true,
    fillStyle: '#000000',
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
}

function mountApp() {
  stubCanvas()
  return mount(App)
}

/** clickCell dispatches a click on the cell (x, y) of the board at the given index. */
function clickCell(wrapper: ReturnType<typeof mount>, index: number, x: number, y: number): void {
  const canvas = wrapper.findAll('canvas')[index]
  const event = new MouseEvent('click', { bubbles: true })
  // The play area starts after the gutter that holds the coordinates.
  Object.defineProperty(event, 'offsetX', { value: GUTTER + 24 * x + 3 })
  Object.defineProperty(event, 'offsetY', { value: GUTTER + 24 * y + 4 })
  canvas.element.dispatchEvent(event)
}

/** fleetPlaced returns the own board with the whole fleet placed. */
function fleetPlaced(): Snapshot['own'] {
  return {
    width: 10,
    height: 10,
    sunkShips: [],
    shots: [],
    ships: [
      { kind: 'carrier', name: 'Portaaviones', size: 5, x: 0, y: 0, orientation: 'horizontal' },
      { kind: 'battleship', name: 'Acorazado', size: 4, x: 0, y: 1, orientation: 'horizontal' },
      { kind: 'cruiser', name: 'Crucero', size: 3, x: 0, y: 2, orientation: 'horizontal' },
      { kind: 'submarine', name: 'Submarino', size: 3, x: 0, y: 3, orientation: 'horizontal' },
      { kind: 'destroyer', name: 'Destructor', size: 2, x: 0, y: 4, orientation: 'horizontal' },
    ],
  }
}

describe('App', () => {
  beforeEach(() => {
    h.stateCallbacks.length = 0
    h.welcomeCallbacks.length = 0
    h.errorCallbacks.length = 0
    h.closeCallbacks.length = 0
    h.leftCallbacks.length = 0
    h.sent.length = 0
    // jsdom has no clipboard: each test that needs one defines its own.
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    delete (document as unknown as Record<string, unknown>).execCommand
  })

  it('shows the connection screen first', () => {
    const wrapper = mountApp()
    expect(wrapper.find('[data-join]').exists()).toBe(true)
    expect(wrapper.find('canvas').exists()).toBe(false)
  })

  it('opens the websocket connection on mount', () => {
    mountApp()
    expect(h.sent).toContainEqual({ type: 'connect', name: undefined })
  })

  it('offers the two ways to enter a room', async () => {
    const wrapper = mountApp()
    expect(wrapper.find('[data-create]').exists()).toBe(true)
    expect(wrapper.find('[data-join-room]').exists()).toBe(true)
  })

  it('creates a room with the typed name', async () => {
    const wrapper = mountApp()
    await wrapper.find('[data-name]').setValue('Ana')
    await wrapper.find('[data-create]').trigger('submit')
    expect(h.sent).toContainEqual({ type: 'create', name: 'Ana' })
  })

  it('joins an existing room with its code and its key', async () => {
    const wrapper = mountApp()
    await wrapper.find('[data-name]').setValue('Beto')
    await wrapper.find('[data-room-code]').setValue('123456')
    await wrapper.find('[data-room-key]').setValue('a'.repeat(32))
    await wrapper.find('[data-join-room]').trigger('submit')
    expect(h.sent).toContainEqual({
      type: 'join',
      name: 'Beto',
      room: '123456',
      key: 'a'.repeat(32),
    })
  })

  it('does not send a join without a valid key', async () => {
    const wrapper = mountApp()
    await wrapper.find('[data-name]').setValue('Beto')
    await wrapper.find('[data-room-code]').setValue('123456')
    await wrapper.find('[data-join-room]').trigger('submit')
    expect(h.sent.filter((m) => m.type === 'join')).toHaveLength(0)
    expect(wrapper.find('[data-error]').text()).toContain('clave')
  })

  it('does not send a join with a malformed code', async () => {
    const wrapper = mountApp()
    await wrapper.find('[data-name]').setValue('Beto')
    await wrapper.find('[data-room-code]').setValue('12')
    await wrapper.find('[data-join-room]').trigger('submit')
    expect(h.sent.filter((m) => m.type === 'join')).toHaveLength(0)
    expect(wrapper.find('[data-error]').text()).toContain('seis dígitos')
  })

  it('shows the room code and the invite link once in a room', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456', 'a'.repeat(32)))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    expect(wrapper.find('[data-room-code-display]').text()).toContain('123456')
    expect(wrapper.find('[data-invite-link]').text()).toContain('room=123456')
    expect(wrapper.find('[data-invite-link]').text()).toContain(`key=${'a'.repeat(32)}`)
  })

  it('keeps the invite link for a player that joined with a key', async () => {
    const wrapper = mountApp()
    await wrapper.find('[data-name]').setValue('Beto')
    await wrapper.find('[data-room-code]').setValue('123456')
    await wrapper.find('[data-room-key]').setValue('a'.repeat(32))
    await wrapper.find('[data-join-room]').trigger('submit')
    // The welcome of a player that joined carries no key: the one it used
    // has to be kept.
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    expect(wrapper.find('[data-invite-link]').text()).toContain(`key=${'a'.repeat(32)}`)
  })

  it('warns when the opponent is disconnected', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456'))
    const state = snapshot()
    state.players = [
      { id: 'p1', name: 'Ana', color: '#e94f6d', ready: true },
      { id: 'p2', name: 'Beto', color: '#4f8ef7', ready: true, disconnected: true },
    ]
    h.stateCallbacks.forEach((cb) => cb(state))
    await flushPromises()

    expect(wrapper.find('[data-opponent-away]').exists()).toBe(true)
  })

  it('asks for confirmation before leaving and goes back to the lobby on confirm', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    await wrapper.find('[data-leave]').trigger('click')
    await flushPromises()

    // The confirmation comes first: nothing is sent yet.
    expect(wrapper.find('[data-leave-modal]').exists()).toBe(true)
    expect(h.sent.filter((m) => m.type === 'leave')).toHaveLength(0)
    expect(wrapper.find('[data-room]').exists()).toBe(true)

    await wrapper.find('[data-leave-confirm]').trigger('click')
    await flushPromises()

    expect(h.sent).toContainEqual({ type: 'leave' })
    expect(wrapper.find('[data-join]').exists()).toBe(true)
    expect(wrapper.find('[data-leave-modal]').exists()).toBe(false)
  })

  it('stays in the room when the leave confirmation is cancelled', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    await wrapper.find('[data-leave]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-leave-modal]').exists()).toBe(true)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('[data-leave-modal]').exists()).toBe(false)

    await wrapper.find('[data-leave]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-leave-cancel]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-leave-modal]').exists()).toBe(false)

    await wrapper.find('[data-leave]').trigger('click')
    await flushPromises()
    await wrapper.find('.leave-modal__backdrop').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-leave-modal]').exists()).toBe(false)

    expect(h.sent.filter((m) => m.type === 'leave')).toHaveLength(0)
    expect(wrapper.find('[data-room]').exists()).toBe(true)
  })

  it('stays in the lobby when a late state from the old room arrives after leaving', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456'))
    h.stateCallbacks.forEach((cb) => cb(snapshot({ phase: 'playing', currentTurn: 'p1' })))
    await flushPromises()
    expect(wrapper.findAll('canvas')).toHaveLength(2)

    await wrapper.find('[data-leave]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-leave-confirm]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-join]').exists()).toBe(true)

    // A broadcast queued before the server processed the leave arrives late:
    // it must not resurrect the match the player just left.
    h.stateCallbacks.forEach((cb) => cb(snapshot({ phase: 'playing', currentTurn: 'p1' })))
    await flushPromises()

    expect(wrapper.find('[data-join]').exists()).toBe(true)
    expect(wrapper.findAll('canvas')).toHaveLength(0)
  })

  it('returns to the lobby when the server confirms the leave', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456'))
    h.stateCallbacks.forEach((cb) => cb(snapshot({ phase: 'playing', currentTurn: 'p1' })))
    await flushPromises()
    expect(wrapper.findAll('canvas')).toHaveLength(2)

    h.leftCallbacks.forEach((cb) => cb())
    await flushPromises()

    expect(wrapper.find('[data-join]').exists()).toBe(true)
    expect(wrapper.findAll('canvas')).toHaveLength(0)
  })

  it('shows an error message from the server', async () => {
    const wrapper = mountApp()
    h.errorCallbacks.forEach((cb) => cb('no se puede entrar'))
    await flushPromises()
    expect(wrapper.find('[data-error]').text()).toContain('no se puede entrar')
  })

  it('keeps the copy error visible when the next state arrives', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456', 'a'.repeat(32)))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    const copyButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Copiar enlace'))
    expect(copyButton).toBeDefined()
    await copyButton!.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-error]').text()).toContain('No se pudo copiar')

    // The server broadcasts a fresh snapshot 20 times a second: the next
    // one must not wipe the error before it can be read.
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()
    expect(wrapper.find('[data-error]').text()).toContain('No se pudo copiar')
  })

  it('keeps a server error across states and hides it after a few seconds', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mountApp()
      h.errorCallbacks.forEach((cb) => cb('no se puede entrar'))
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-error]').text()).toContain('no se puede entrar')

      // A fresh snapshot must not wipe it either.
      h.stateCallbacks.forEach((cb) => cb(snapshot()))
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-error]').text()).toContain('no se puede entrar')

      vi.advanceTimersByTime(6000)
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-error]').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('copies the invite link with the legacy fallback when there is no clipboard API', async () => {
    // No navigator.clipboard: an insecure origin such as the LAN IP over
    // plain HTTP, where the Clipboard API does not exist.
    let copiedText = ''
    const execCommand = vi.fn(() => {
      copiedText = document.querySelector('textarea')?.value ?? ''
      return true
    })
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand })

    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456', 'a'.repeat(32)))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    const copyButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Copiar enlace'))
    await copyButton!.trigger('click')
    await flushPromises()

    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(copiedText).toContain('room=123456')
    expect(copiedText).toContain(`key=${'a'.repeat(32)}`)
    expect(wrapper.find('[data-error]').exists()).toBe(false)
  })

  it('copies the invite link with the clipboard API when it is available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const execCommand = vi.fn(() => true)
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand })

    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', '123456', 'a'.repeat(32)))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    const copyButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Copiar enlace'))
    await copyButton!.trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toContain('room=123456')
    expect(writeText.mock.calls[0][0]).toContain(`key=${'a'.repeat(32)}`)
    expect(execCommand).not.toHaveBeenCalled()
    expect(wrapper.find('[data-error]').exists()).toBe(false)
  })

  it('shows a copied notice after copying and hides it after a few seconds', async () => {
    vi.useFakeTimers()
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
      })
      const wrapper = mountApp()
      h.welcomeCallbacks.forEach((cb) => cb('p1', '123456', 'a'.repeat(32)))
      h.stateCallbacks.forEach((cb) => cb(snapshot()))
      await wrapper.vm.$nextTick()

      await wrapper.find('[data-copy]').trigger('click')
      await wrapper.vm.$nextTick()

      const toast = wrapper.find('[data-toast]')
      expect(toast.exists()).toBe(true)
      expect(toast.text()).toContain('copiado')

      vi.advanceTimersByTime(3500)
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-toast]').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders both boards and the fleet panel during setup', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()
    expect(wrapper.findAll('canvas')).toHaveLength(2)
    expect(wrapper.find('[data-fleet]').exists()).toBe(true)
  })

  it('places the selected ship when clicking the own board', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()
    await wrapper.find('[data-ship="carrier"]').trigger('click')
    const canvas = wrapper.findAll('canvas')[0]
    const event = new MouseEvent('click', { bubbles: true })
    Object.defineProperty(event, 'offsetX', { value: GUTTER + 24 * 2 + 3 })
    Object.defineProperty(event, 'offsetY', { value: GUTTER + 24 * 4 + 4 })
    canvas.element.dispatchEvent(event)
    await flushPromises()
    expect(h.sent).toContainEqual({
      type: 'place',
      kind: 'carrier',
      x: 2,
      y: 4,
      orientation: 'horizontal',
    })
  })

  it('shoots at the enemy board only on your turn', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) =>
      cb(snapshot({ phase: 'playing', currentTurn: 'p2' })),
    )
    await flushPromises()
    const enemy = wrapper.findAll('canvas')[1]
    const event = new MouseEvent('click', { bubbles: true })
    Object.defineProperty(event, 'offsetX', { value: GUTTER + 24 * 1 + 1 })
    Object.defineProperty(event, 'offsetY', { value: GUTTER + 24 * 2 + 2 })
    enemy.element.dispatchEvent(event)
    await flushPromises()
    expect(h.sent.filter((m) => m.type === 'shoot')).toHaveLength(0)
  })

  it('shoots at the enemy board when it is your turn', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) =>
      cb(snapshot({ phase: 'playing', currentTurn: 'p1' })),
    )
    await flushPromises()
    const enemy = wrapper.findAll('canvas')[1]
    const event = new MouseEvent('click', { bubbles: true })
    Object.defineProperty(event, 'offsetX', { value: GUTTER + 24 * 1 + 1 })
    Object.defineProperty(event, 'offsetY', { value: GUTTER + 24 * 2 + 2 })
    enemy.element.dispatchEvent(event)
    await flushPromises()
    expect(h.sent).toContainEqual({ type: 'shoot', x: 1, y: 2 })
  })

  it('shoots with the keyboard using A-J and 1-10', async () => {
    mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) =>
      cb(snapshot({ phase: 'playing', currentTurn: 'p1' })),
    )
    await flushPromises()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '5' }))
    await flushPromises()
    expect(h.sent).toContainEqual({ type: 'shoot', x: 2, y: 4 })
  })

  it('shows the game over screen with the winner', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) =>
      cb(snapshot({ phase: 'gameover', winner: 'p1' })),
    )
    await flushPromises()
    expect(wrapper.find('[data-gameover]').text()).toContain('Ana')
    expect(wrapper.find('[data-restart]').exists()).toBe(true)
  })

  it('restarts the game from the game over screen', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) =>
      cb(snapshot({ phase: 'gameover', winner: 'p1' })),
    )
    await flushPromises()
    await wrapper.find('[data-restart]').trigger('click')
    expect(h.sent).toContainEqual({ type: 'start' })
  })

  it('clears the selected ship once it is placed', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    await wrapper.find('[data-ship="carrier"]').trigger('click')

    // The first click places the carrier.
    clickCell(wrapper, 0, 2, 4)
    await flushPromises()
    expect(h.sent.filter((m) => m.type === 'place')).toHaveLength(1)

    // The server confirms the placement: the ship now appears in own.ships.
    h.stateCallbacks.forEach((cb) =>
      cb(
        snapshot({
          own: {
            width: 10,
            height: 10,
            sunkShips: [],
            shots: [],
            ships: [
              {
                kind: 'carrier',
                name: 'Portaaviones',
                size: 5,
                x: 2,
                y: 4,
                orientation: 'horizontal',
              },
            ],
          },
        }),
      ),
    )
    await flushPromises()

    // Clicking the board again must not try to place the carrier a second
    // time: the server would answer "el portaaviones ya fue colocado".
    clickCell(wrapper, 0, 2, 4)
    await flushPromises()
    expect(h.sent.filter((m) => m.type === 'place')).toHaveLength(1)

    // Prove the click still reaches the board: placing another ship works.
    await wrapper.find('[data-ship="cruiser"]').trigger('click')
    clickCell(wrapper, 0, 6, 6)
    await flushPromises()

    const places = h.sent.filter((m) => m.type === 'place')
    expect(places).toHaveLength(2)
    expect(places[1]).toEqual({
      type: 'place',
      kind: 'cruiser',
      x: 6,
      y: 6,
      orientation: 'horizontal',
    })
  })

  it('paints the enemy board with the opponent color', async () => {
    const wrapper = mountApp()
    // I am the second player (blue), so the enemy board must be red.
    h.welcomeCallbacks.forEach((cb) => cb('p2', 'room-1'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    const grids = wrapper.findAllComponents(BoardGrid)
    expect(grids).toHaveLength(2)
    expect(grids[0].props('playerColor')).toBe('#4f8ef7')
    expect(grids[1].props('playerColor')).toBe('#e94f6d')
  })

  it('paints the enemy board with the opponent color for the first player', async () => {
    const wrapper = mountApp()
    // I am the first player (red), so the enemy board must be blue.
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) => cb(snapshot()))
    await flushPromises()

    const grids = wrapper.findAllComponents(BoardGrid)
    expect(grids[0].props('playerColor')).toBe('#e94f6d')
    expect(grids[1].props('playerColor')).toBe('#4f8ef7')
  })

  it('sends ready when the fleet panel is ready', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) =>
      cb(
        snapshot({
          own: {
            width: 10,
            height: 10,
            sunkShips: [],
            shots: [],
            ships: [
              { kind: 'carrier', name: 'Portaaviones', size: 5, x: 0, y: 0, orientation: 'horizontal' },
              { kind: 'battleship', name: 'Acorazado', size: 4, x: 0, y: 1, orientation: 'horizontal' },
              { kind: 'cruiser', name: 'Crucero', size: 3, x: 0, y: 2, orientation: 'horizontal' },
              { kind: 'submarine', name: 'Submarino', size: 3, x: 0, y: 3, orientation: 'horizontal' },
              { kind: 'destroyer', name: 'Destructor', size: 2, x: 0, y: 4, orientation: 'horizontal' },
            ],
          },
        }),
      ),
    )
    await flushPromises()
    await wrapper.find('[data-ready]').trigger('click')
    expect(h.sent).toContainEqual({ type: 'ready' })
  })

  it('shows a waiting toast and Esperando... after ready while the rival is not ready', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) => cb(snapshot({ own: fleetPlaced() })))
    await flushPromises()

    await wrapper.find('[data-ready]').trigger('click')
    await flushPromises()

    expect(h.sent).toContainEqual({ type: 'ready' })
    const toast = wrapper.find('[data-toast]')
    expect(toast.exists()).toBe(true)
    expect(toast.text()).toContain('Esperando a tu rival')

    // The server confirms my ready flag: the button enters waiting state.
    h.stateCallbacks.forEach((cb) =>
      cb(
        snapshot({
          own: fleetPlaced(),
          players: [
            { id: 'p1', name: 'Ana', color: '#e94f6d', ready: true },
            { id: 'p2', name: 'Beto', color: '#4f8ef7', ready: false },
          ],
        }),
      ),
    )
    await flushPromises()

    const button = wrapper.find('[data-ready]')
    expect(button.text()).toContain('Esperando...')
    expect(button.attributes('disabled')).toBeDefined()
  })

  it('shows no waiting toast when the rival is already ready', async () => {
    const wrapper = mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    h.stateCallbacks.forEach((cb) =>
      cb(
        snapshot({
          own: fleetPlaced(),
          players: [
            { id: 'p1', name: 'Ana', color: '#e94f6d', ready: false },
            { id: 'p2', name: 'Beto', color: '#4f8ef7', ready: true },
          ],
        }),
      ),
    )
    await flushPromises()

    await wrapper.find('[data-ready]').trigger('click')
    await flushPromises()

    expect(h.sent).toContainEqual({ type: 'ready' })
    expect(wrapper.find('[data-toast]').exists()).toBe(false)
  })
})

describe('audio', () => {
  let played: string[]

  beforeEach(() => {
    // The state listeners of the other tests would start their own theme.
    h.stateCallbacks.length = 0
    h.welcomeCallbacks.length = 0
    h.errorCallbacks.length = 0
    h.closeCallbacks.length = 0
    h.leftCallbacks.length = 0
    h.sent.length = 0
    played = []
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      played.push(this.src)
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** pushState sends a state to every listener of the app. */
  function pushState(state: Snapshot): void {
    h.stateCallbacks.forEach((cb) => cb(state))
  }

  it('plays the battle theme when the match starts', async () => {
    mountApp()
    pushState(snapshot({ phase: 'playing' }))
    await flushPromises()

    expect(played.filter((src) => src.includes('midway-battle-theme.mp3'))).toHaveLength(1)
  })

  it('plays the battle theme while waiting for the rival once ready', async () => {
    mountApp()
    h.welcomeCallbacks.forEach((cb) => cb('p1', 'room-1'))
    pushState(
      snapshot({
        players: [
          { id: 'p1', name: 'Ana', color: '#e94f6d', ready: true },
          { id: 'p2', name: 'Beto', color: '#4f8ef7', ready: false },
        ],
      }),
    )
    await flushPromises()

    expect(played.filter((src) => src.includes('midway-battle-theme.mp3'))).toHaveLength(1)

    // Starting the match does not restart it.
    pushState(
      snapshot({
        phase: 'playing',
        players: [
          { id: 'p1', name: 'Ana', color: '#e94f6d', ready: true },
          { id: 'p2', name: 'Beto', color: '#4f8ef7', ready: true },
        ],
      }),
    )
    await flushPromises()

    expect(played.filter((src) => src.includes('midway-battle-theme.mp3'))).toHaveLength(1)
  })

  it('stops the battle theme when the match is over', async () => {
    const paused: string[] = []
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      paused.push(this.src)
    })
    mountApp()
    pushState(snapshot({ phase: 'playing' }))
    await flushPromises()
    pushState(snapshot({ phase: 'gameover', winner: 'p1' }))
    await flushPromises()

    expect(paused.some((src) => src.includes('midway-battle-theme.mp3'))).toBe(true)
  })

  it('plays the miss sound when the shot falls on the water', async () => {
    mountApp()
    pushState(snapshot({ phase: 'playing' }))
    await flushPromises()
    pushState(
      snapshot({
        phase: 'playing',
        enemy: {
          width: 10,
          height: 10,
          ships: [],
          sunkShips: [],
          shots: [{ x: 3, y: 4, result: 'water' }],
        },
      }),
    )
    await flushPromises()

    expect(played.some((src) => src.includes('miss.mp3'))).toBe(true)
    expect(played.some((src) => src.includes('hit.mp3'))).toBe(false)
  })

  it('plays the hit sound when the shot hits a ship', async () => {
    mountApp()
    pushState(snapshot({ phase: 'playing' }))
    await flushPromises()
    pushState(
      snapshot({
        phase: 'playing',
        enemy: {
          width: 10,
          height: 10,
          ships: [],
          sunkShips: [],
          shots: [{ x: 3, y: 4, result: 'hit' }],
        },
      }),
    )
    await flushPromises()

    expect(played.some((src) => src.includes('hit.mp3'))).toBe(true)
    expect(played.some((src) => src.includes('miss.mp3'))).toBe(false)
  })

  it('plays the hit sound when the shot sinks a ship', async () => {
    mountApp()
    pushState(snapshot({ phase: 'playing' }))
    await flushPromises()
    pushState(
      snapshot({
        phase: 'playing',
        enemy: {
          width: 10,
          height: 10,
          ships: [],
          sunkShips: [],
          shots: [{ x: 3, y: 4, result: 'sunk' }],
        },
      }),
    )
    await flushPromises()

    expect(played.some((src) => src.includes('hit.mp3'))).toBe(true)
  })

  it('stays silent when the rival shoots', async () => {
    mountApp()
    pushState(snapshot({ phase: 'playing' }))
    await flushPromises()
    // The shots of the rival land on the own board.
    pushState(
      snapshot({
        phase: 'playing',
        own: {
          width: 10,
          height: 10,
          ships: [],
          sunkShips: [],
          shots: [{ x: 3, y: 4, result: 'water' }],
        },
      }),
    )
    await flushPromises()

    expect(played.some((src) => src.includes('miss.mp3'))).toBe(false)
    expect(played.some((src) => src.includes('hit.mp3'))).toBe(false)
  })

  it('does not repeat a sound when the state arrives again', async () => {
    mountApp()
    pushState(snapshot({ phase: 'playing' }))
    await flushPromises()
    const shot = snapshot({
      phase: 'playing',
      enemy: {
        width: 10,
        height: 10,
        ships: [],
        sunkShips: [],
        shots: [{ x: 3, y: 4, result: 'water' }],
      },
    })
    pushState(shot)
    await flushPromises()
    const before = played.filter((src) => src.includes('miss.mp3')).length
    pushState(shot)
    await flushPromises()

    expect(played.filter((src) => src.includes('miss.mp3')).length).toBe(before)
  })
})
