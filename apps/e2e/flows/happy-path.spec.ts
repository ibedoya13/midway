import { expect, test } from '@playwright/test'

import {
  createRoom,
  joinRoom,
  placeFleet,
  readyUp,
  SHIP_CELLS,
  shoot,
  WATER_CELLS,
} from './helpers'

test('a player who hits every shot wins the match', async ({ browser }) => {
  // Tall viewport: the boards overflow a 720p viewport and clicks on the
  // last rows would land below the fold.
  const contextA = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const contextB = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const pageA = await contextA.newPage()
  const pageB = await contextB.newPage()

  try {
    const invite = await createRoom(pageA, 'Luis')
    await joinRoom(pageB, 'Pedro', invite)

    await placeFleet(pageA)
    await placeFleet(pageB)
    await readyUp(pageA)
    await readyUp(pageB)

    // Luis shoots every cell of Pedro's fleet; Pedro only ever hits water.
    // Whoever the server puts first goes first; after that turns strictly
    // alternate, and each shot is confirmed by the hint flipping to
    // "Esperando al rival" — a click the game rejected as out of turn
    // would never flip it, so it can never be miscounted as a hit.
    let aTurn = true
    try {
      await expect(pageA.locator('.app__hint')).toContainText('Tu turno', { timeout: 3_000 })
    } catch {
      aTurn = false
    }

    // No milestone for the 17th hit: the HUD (with that counter) unmounts
    // when the game over screen replaces it.
    const sunkAfterHits = new Map([
      [5, 1],
      [9, 2],
      [12, 3],
      [15, 4],
    ])
    let hits = 0
    let waters = 0
    for (let guard = 0; guard < 64 && hits < SHIP_CELLS.length; guard++) {
      if (aTurn) {
        const cell = SHIP_CELLS[hits]
        await shoot(pageA, cell)
        hits++
        const sunk = sunkAfterHits.get(hits)
        if (sunk) {
          await expect(pageA.locator('body')).toContainText(`Enemigos hundidos: ${sunk}`)
        }
        if (hits < SHIP_CELLS.length) {
          await expect(pageA.locator('.app__hint')).toContainText('Esperando al rival')
        }
      } else {
        await shoot(pageB, WATER_CELLS[waters])
        waters++
        await expect(pageB.locator('.app__hint')).toContainText('Esperando al rival')
      }
      aTurn = !aTurn
    }
    expect(hits).toBe(SHIP_CELLS.length)

    await expect(pageA.locator('[data-gameover]')).toContainText('¡Victoria!')
    await expect(pageA.locator('[data-gameover]')).toContainText('Ganó Luis')
    await expect(pageA.locator('[data-restart]')).toBeVisible()
    await expect(pageB.locator('[data-gameover]')).toContainText('Derrota')
    await expect(pageB.locator('[data-gameover]')).toContainText('Ganó Luis')
  } finally {
    await contextA.close()
    await contextB.close()
  }
})
