import { expect, type Page } from '@playwright/test'

import { GUTTER, TILE_SIZE } from '../../midway/src/game/renderer'

export interface Cell {
  x: number
  y: number
}

/** Deterministic fleet placement used by every flow: horizontal ships at
 * x=0, one row each. Always legal, so placement never depends on the game. */
const PLACEMENTS: ({ kind: string } & Cell & { size: number })[] = [
  { kind: 'carrier', x: 0, y: 0, size: 5 },
  { kind: 'battleship', x: 0, y: 1, size: 4 },
  { kind: 'cruiser', x: 0, y: 2, size: 3 },
  { kind: 'submarine', x: 0, y: 3, size: 3 },
  { kind: 'destroyer', x: 0, y: 4, size: 2 },
]

/** Every cell of the placed fleet, ship by ship: 5 + 4 + 3 + 3 + 2 = 17. */
export const SHIP_CELLS: Cell[] = PLACEMENTS.flatMap((ship) =>
  Array.from({ length: ship.size }, (_, i) => ({ x: ship.x + i, y: ship.y })),
)

/** Cells that are always water against that placement (right-hand columns). */
export const WATER_CELLS: Cell[] = [
  ...Array.from({ length: 10 }, (_, y) => ({ x: 9, y })),
  ...Array.from({ length: 6 }, (_, y) => ({ x: 8, y })),
]

/** Clicks a board cell deriving pixels from the canvas box, never hardcoded:
 * the logical width comes from the canvas attribute and the play area starts
 * after the coordinate gutter. */
async function clickCell(page: Page, canvasIndex: number, cell: Cell): Promise<void> {
  const canvas = page.locator('canvas').nth(canvasIndex)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('canvas without a bounding box')
  const logical = Number(await canvas.getAttribute('width'))
  const scale = box.width / logical
  await page.mouse.click(
    box.x + (GUTTER + cell.x * TILE_SIZE + TILE_SIZE / 2) * scale,
    box.y + (GUTTER + cell.y * TILE_SIZE + TILE_SIZE / 2) * scale,
  )
}

/** Creates a room and returns the invite link shown to its creator. */
export async function createRoom(page: Page, name: string): Promise<string> {
  await page.goto('/')
  await page.locator('[data-name]').fill(name)
  await page.locator('[data-create]').click()
  await page.locator('[data-room]').waitFor()
  const invite = (await page.locator('[data-invite-link]').textContent())?.trim()
  if (!invite) throw new Error('no invite link rendered after creating the room')
  return invite
}

/** Joins a room through its invite link (code and key come prefilled). */
export async function joinRoom(page: Page, name: string, invite: string): Promise<void> {
  await page.goto(invite)
  await page.locator('[data-name]').fill(name)
  await page.locator('[data-join-room]').click()
  await page.locator('[data-room]').waitFor()
}

/** Places the whole deterministic fleet on the own board (first canvas). */
export async function placeFleet(page: Page): Promise<void> {
  for (const ship of PLACEMENTS) {
    await page.locator(`[data-ship="${ship.kind}"]`).click()
    await clickCell(page, 0, ship)
  }
  // Placement is server-confirmed via broadcast: the button enables itself.
  await expect(page.locator('[data-ready]')).toBeEnabled()
}

/** Clicks ¡Listo! on the fleet panel. */
export async function readyUp(page: Page): Promise<void> {
  await page.locator('[data-ready]').click()
}

/** True when the playing hint says it is this page's turn. */
export async function isMyTurn(page: Page): Promise<boolean> {
  const hint = await page.locator('.app__hint').textContent()
  return hint?.includes('Tu turno') ?? false
}

/** Waits until it is this page's turn (turns are server-gated). */
export async function waitMyTurn(page: Page): Promise<void> {
  await expect(page.locator('.app__hint')).toContainText('Tu turno')
}

/** Waits for the turn and shoots the enemy board (second canvas). */
export async function shoot(page: Page, cell: Cell): Promise<void> {
  await waitMyTurn(page)
  await clickCell(page, 1, cell)
}
