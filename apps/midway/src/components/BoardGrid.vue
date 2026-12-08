<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { canvasSize, GUTTER, pixelToTile, renderBoard, TILE_SIZE } from '../game/renderer'
import type { BoardView, ShipView } from '../game/types'

const props = withDefaults(
  defineProps<{
    board: BoardView
    showShips: boolean
    interactive: boolean
    highlight?: { x: number; y: number } | null
    playerColor?: string
  }>(),
  {
    highlight: null,
    playerColor: '#e94f6d',
  },
)

const emit = defineEmits<{
  (event: 'shoot', x: number, y: number): void
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const wrapperRef = ref<HTMLElement | null>(null)

// The canvas holds the play area plus the gutter with the coordinates.
const logicalWidth = computed(() => canvasSize(props.board.width, props.board.height).width)
const logicalHeight = computed(() => canvasSize(props.board.width, props.board.height).height)

/**
 * The board is scaled by a whole number of pixels. A fractional scale would
 * blur the 1px grid lines and the 2px glyphs, breaking the pixel art.
 */
const scale = ref(1)

function updateScale(): void {
  const wrapper = wrapperRef.value
  if (!wrapper) return
  const available = wrapper.clientWidth
  if (available <= 0) return
  const factor = Math.max(1, Math.floor(available / logicalWidth.value))
  scale.value = factor
}

const displayWidth = computed(() => logicalWidth.value * scale.value)
const displayHeight = computed(() => logicalHeight.value * scale.value)

function paint(): void {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  renderBoard(ctx, props.board, {
    showShips: props.showShips,
    highlight: props.highlight,
    color: props.playerColor,
  })
}

function onClick(event: MouseEvent): void {
  if (!props.interactive) return
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1
  const tile = pixelToTile(
    event.offsetX * scaleX,
    event.offsetY * scaleY,
    props.board.width,
    props.board.height,
  )
  if (!tile) return
  emit('shoot', tile.x, tile.y)
}

let observer: ResizeObserver | null = null

onMounted(() => {
  updateScale()
  paint()
  if (wrapperRef.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => updateScale())
    observer.observe(wrapperRef.value)
  }
})

onBeforeUnmount(() => {
  if (effectTimer) clearTimeout(effectTimer)
  effectTimer = null
  observer?.disconnect()
  observer = null
})

watch(
  () => [props.board, props.showShips, props.highlight, props.playerColor],
  () => paint(),
  { deep: true },
)

watch([displayWidth, displayHeight], () => paint())

/** A shot that just landed and should be animated over its cell. */
interface ShotEffect {
  /** Unique per shot: keying the overlay by it forces a fresh DOM node,
   * so the CSS animation restarts instead of continuing the previous one. */
  id: number
  x: number
  y: number
  result: 'hit' | 'sunk'
  /** The ship that went down with this shot, when the shot sank one. */
  ship: ShipView | null
}

// How long each animation stays on screen, matching the CSS durations.
const HIT_EFFECT_MS = 650
const SUNK_EFFECT_MS = 1600

/** Pixel debris blown out of the impact cell, in cell units. */
const PARTICLES = [
  { dx: -1.6, dy: -1.2, shade: 0 },
  { dx: -0.4, dy: -1.8, shade: 1 },
  { dx: 0.9, dy: -1.5, shade: 2 },
  { dx: 1.7, dy: -0.6, shade: 0 },
  { dx: 1.5, dy: 1.0, shade: 1 },
  { dx: 0.5, dy: 1.7, shade: 2 },
  { dx: -0.9, dy: 1.4, shade: 0 },
  { dx: -1.7, dy: 0.3, shade: 1 },
]

const effect = ref<ShotEffect | null>(null)
let effectTimer: ReturnType<typeof setTimeout> | null = null
let effectSequence = 0

const cellPx = computed(() => TILE_SIZE * scale.value)

const effectStyle = computed(() => {
  if (!effect.value) return undefined
  const cell = cellPx.value
  return {
    left: `${(GUTTER + effect.value.x * TILE_SIZE) * scale.value}px`,
    top: `${(GUTTER + effect.value.y * TILE_SIZE) * scale.value}px`,
    width: `${cell}px`,
    height: `${cell}px`,
    '--cell': `${cell}px`,
  } as Record<string, string>
})

/** shipAt returns the sunk ship covering (x, y), if any. */
function shipAt(x: number, y: number): ShipView | null {
  return (
    props.board.sunkShips.find((ship) => {
      for (let i = 0; i < ship.size; i++) {
        const cx = ship.orientation === 'vertical' ? ship.x : ship.x + i
        const cy = ship.orientation === 'vertical' ? ship.y + i : ship.y
        if (cx === x && cy === y) return true
      }
      return false
    }) ?? null
  )
}

const sinkingShipStyle = computed(() => {
  const ship = effect.value?.ship
  if (!ship) return undefined
  const cell = cellPx.value
  const horizontal = ship.orientation === 'horizontal'
  return {
    left: `${(GUTTER + ship.x * TILE_SIZE) * scale.value}px`,
    top: `${(GUTTER + ship.y * TILE_SIZE) * scale.value}px`,
    width: `${(horizontal ? ship.size : 1) * cell}px`,
    height: `${(horizontal ? 1 : ship.size) * cell}px`,
    '--cell': `${cell}px`,
    '--hull': props.playerColor,
  } as Record<string, string>
})

// Play the pixel explosion once per new shot: the snapshots arrive twenty
// times a second, so only a growing shots list counts as a new impact.
watch(
  () => props.board.shots,
  (shots, previous) => {
    if (!shots || shots.length === 0) return
    if (previous && shots.length <= previous.length) return
    const shot = shots[shots.length - 1]
    if (shot.result === 'water') return

    effectSequence += 1
    effect.value = {
      id: effectSequence,
      x: shot.x,
      y: shot.y,
      result: shot.result,
      ship: shot.result === 'sunk' ? shipAt(shot.x, shot.y) : null,
    }
    if (effectTimer) clearTimeout(effectTimer)
    effectTimer = setTimeout(
      () => {
        effect.value = null
        effectTimer = null
      },
      shot.result === 'sunk' ? SUNK_EFFECT_MS : HIT_EFFECT_MS,
    )
  },
)
</script>

<template>
  <div ref="wrapperRef" class="board-grid__wrapper">
    <div
      class="board-grid__stage"
      :style="{ width: `${displayWidth}px`, height: `${displayHeight}px` }"
    >
      <canvas
        ref="canvasRef"
        class="board-grid"
        :width="canvasSize(board.width, board.height).width"
        :height="canvasSize(board.width, board.height).height"
        :style="{ width: `${displayWidth}px`, height: `${displayHeight}px` }"
        :class="{ 'board-grid--interactive': interactive }"
        @click="onClick"
      />
      <div
        v-if="effect"
        :key="effect.id"
        class="shot-effect"
        :class="`shot-effect--${effect.result}`"
        :data-shot-effect="effect.result"
        :style="effectStyle"
      >
        <div class="shot-effect__core" />
        <span
          v-for="(particle, index) in PARTICLES"
          :key="index"
          class="shot-effect__particle"
          :class="`shot-effect__particle--${particle.shade}`"
          :style="{ '--dx': particle.dx, '--dy': particle.dy }"
        />
      </div>
      <div
        v-if="effect?.ship"
        :key="effect.id"
        class="sinking-ship"
        :class="`sinking-ship--${effect.ship.orientation}`"
        data-sinking-ship
        :style="sinkingShipStyle"
      >
        <span v-for="index in effect.ship.size" :key="index" class="sinking-ship__cell">
          <span class="sinking-ship__hull" />
          <i
            class="sinking-ship__bubble"
            :style="{ animationDelay: `${(index - 1) * 0.15}s` }"
          />
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.board-grid__wrapper {
  width: 100%;
  /* Wide enough for the board to scale to 2x with its gutter. */
  max-width: 520px;
  display: flex;
  justify-content: center;
}

.board-grid {
  display: block;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
  border: 2px solid #0c0e14;
  background: #12304a;
  cursor: default;
}

.board-grid--interactive {
  cursor: crosshair;
}

/* The stage is the canvas box: the shot effects anchor to its cells. */
.board-grid__stage {
  position: relative;
}

/*
 * Pixel-art explosion over the impacted cell. The core is a single 1em
 * square whose box-shadow paints the rest of the 7x7 star sprite, so the
 * whole burst scales with --cell and moves in hard steps, like the board.
 */
.shot-effect {
  position: absolute;
  z-index: 2;
  pointer-events: none;
  --burst: #ffd447;
}

.shot-effect--sunk {
  --burst: #ff6b8a;
}

.shot-effect__core {
  position: absolute;
  inset: 0;
  width: 1em;
  height: 1em;
  font-size: calc(var(--cell) / 7);
  background: transparent;
  box-shadow:
    3em 0 0 var(--burst),
    1em 1em 0 var(--burst),
    3em 1em 0 var(--burst),
    5em 1em 0 var(--burst),
    2em 2em 0 var(--burst),
    3em 2em 0 var(--burst),
    4em 2em 0 var(--burst),
    0 3em 0 var(--burst),
    1em 3em 0 var(--burst),
    2em 3em 0 var(--burst),
    3em 3em 0 var(--burst),
    4em 3em 0 var(--burst),
    5em 3em 0 var(--burst),
    6em 3em 0 var(--burst),
    2em 4em 0 var(--burst),
    3em 4em 0 var(--burst),
    4em 4em 0 var(--burst),
    1em 5em 0 var(--burst),
    3em 5em 0 var(--burst),
    5em 5em 0 var(--burst),
    3em 6em 0 var(--burst);
  transform-origin: calc(var(--cell) / 2) calc(var(--cell) / 2);
  animation: shot-explosion 0.6s steps(4) both;
}

.shot-effect--sunk .shot-effect__core {
  animation-duration: 0.9s;
}

@keyframes shot-explosion {
  0% {
    transform: scale(0.75);
    opacity: 1;
  }
  35% {
    transform: scale(1.3);
    opacity: 1;
  }
  70% {
    transform: scale(1.45);
    opacity: 0.55;
  }
  100% {
    transform: scale(1.65);
    opacity: 0;
  }
}

.shot-effect__particle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: calc(var(--cell) / 6);
  height: calc(var(--cell) / 6);
  margin: calc(var(--cell) / -12);
  animation: shot-particle 0.55s steps(4) both;
}

.shot-effect--sunk .shot-effect__particle {
  animation-duration: 0.7s;
}

.shot-effect__particle--0 {
  background: var(--burst);
}

.shot-effect__particle--1 {
  background: #ffffff;
}

.shot-effect__particle--2 {
  background: #ff9f43;
}

@keyframes shot-particle {
  0% {
    transform: translate(0, 0) scale(1);
    opacity: 1;
  }
  100% {
    transform: translate(calc(var(--dx) * var(--cell)), calc(var(--dy) * var(--cell))) scale(0.4);
    opacity: 0;
  }
}

/*
 * The sunk ship, drawn again over the canvas wreck so it can go down:
 * hard steps downward while it fades, with a bubble rising per cell.
 */
.sinking-ship {
  position: absolute;
  z-index: 1;
  display: flex;
  pointer-events: none;
  animation: sinking-ship 1.5s steps(6) both;
}

.sinking-ship--vertical {
  flex-direction: column;
}

@keyframes sinking-ship {
  0% {
    transform: translateY(0);
    opacity: 1;
  }
  60% {
    opacity: 0.8;
  }
  100% {
    transform: translateY(calc(var(--cell) * 1.1));
    opacity: 0;
  }
}

.sinking-ship__cell {
  position: relative;
  width: var(--cell);
  height: var(--cell);
  background: #0c0e14;
}

.sinking-ship__hull {
  position: absolute;
  inset: 15%;
  background: var(--hull);
}

.sinking-ship__bubble {
  position: absolute;
  left: 50%;
  top: 0;
  width: calc(var(--cell) / 5);
  height: calc(var(--cell) / 5);
  margin-left: calc(var(--cell) / -10);
  background: #9ad9ff;
  animation: sinking-bubble 1.2s steps(4) both;
}

@keyframes sinking-bubble {
  0% {
    transform: translateY(0);
    opacity: 1;
  }
  100% {
    transform: translateY(calc(var(--cell) * -1.4));
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .shot-effect__core,
  .shot-effect__particle,
  .sinking-ship,
  .sinking-ship__bubble {
    animation: none;
    opacity: 0;
  }
}
</style>
