import { updateStatusCoords } from '../components/Statusbar.ts'

export const ZOOM_BASE = 1.5

let currentZoom = ZOOM_BASE
let panX = 0
let panY = 0

const MAX_ZOOM = 5.0 * ZOOM_BASE
const MIN_ZOOM = 0.5 * ZOOM_BASE
const GRID_CANVAS_SIZE = 601
const MAJOR_GRID_BLOCK = 100

let isPanning = false
let startMouseX = 0
let startMouseY = 0
let startPanX = 0
let startPanY = 0
let isSpacePressed = false

const zoomListeners: Array<(zoom: number) => void> = []

export function subscribeZoom(listener: (zoom: number) => void): void {
  zoomListeners.push(listener)
}

export function getCanvasZoom(): number {
  return currentZoom
}

export function getDefaultCanvasZoom(container: HTMLElement): number {
  if (!window.matchMedia('(max-width: 640px)').matches) return ZOOM_BASE
  const viewW = container.clientWidth || 800
  const viewH = container.clientHeight || 600
  return Math.min(viewW, viewH) / (GRID_CANVAS_SIZE + 2 * MAJOR_GRID_BLOCK)
}

export function getCanvasPan(): { panX: number; panY: number } {
  return { panX, panY }
}

let activeContainer: HTMLElement | null = null
let activeGraphArea: HTMLElement | null = null
let activeStatusEl: HTMLElement | null | undefined = null

let adaptSnapshotZoom = ZOOM_BASE
let adaptSnapshotPanX = 0
let adaptSnapshotPanY = 0
let adaptSnapshotViewW = 0
let adaptSnapshotViewH = 0

export function setCanvasTransition(on: boolean): void {
  if (!window.matchMedia('(max-width: 640px)').matches) return
  if (activeGraphArea) {
    activeGraphArea.style.transition = on ? 'transform 0.28s cubic-bezier(0.32, 0.72, 0, 1)' : 'none'
  }
}

export function snapshotCanvasAdapt(): void {
  if (!activeContainer) return
  adaptSnapshotZoom = currentZoom
  adaptSnapshotPanX = panX
  adaptSnapshotPanY = panY
  adaptSnapshotViewW = activeContainer.clientWidth || 800
  adaptSnapshotViewH = activeContainer.clientHeight || 600
}

export function adaptCanvasToHeight(targetH: number): void {
  if (!window.matchMedia('(max-width: 640px)').matches) return
  if (!activeContainer || !activeGraphArea || adaptSnapshotViewH <= 0) return
  const nextZoom = Math.min(MAX_ZOOM, Math.max(0.1, adaptSnapshotZoom * (targetH / adaptSnapshotViewH)))
  const centerX = (adaptSnapshotViewW / 2 - adaptSnapshotPanX) / adaptSnapshotZoom
  const centerY = (adaptSnapshotViewH / 2 - adaptSnapshotPanY) / adaptSnapshotZoom
  currentZoom = nextZoom
  panX = adaptSnapshotViewW / 2 - centerX * nextZoom
  panY = targetH / 2 - centerY * nextZoom
  clampPan(activeContainer)
  applyTransform(activeGraphArea, activeStatusEl)
}

export function calculateMinZoom(container: HTMLElement): number {
  const viewW = container.clientWidth || 800
  const viewH = container.clientHeight || 600
  const neededW = GRID_CANVAS_SIZE + 2 * MAJOR_GRID_BLOCK
  const neededH = GRID_CANVAS_SIZE + 2 * MAJOR_GRID_BLOCK
  const minW = viewW / neededW
  const minH = viewH / neededH
  return Math.min(minW, minH, MIN_ZOOM)
}

function clampPan(container: HTMLElement): void {
  const viewW = container.clientWidth || 800
  const viewH = container.clientHeight || 600
  const scaledW = GRID_CANVAS_SIZE * currentZoom
  const scaledH = GRID_CANVAS_SIZE * currentZoom

  const minVisible = 150
  const minPanX = minVisible - scaledW
  const maxPanX = viewW - minVisible
  const minPanY = minVisible - scaledH
  const maxPanY = viewH - minVisible

  panX = Math.min(maxPanX, Math.max(minPanX, panX))
  panY = Math.min(maxPanY, Math.max(minPanY, panY))
}

function updateCustomScrollbars(container: HTMLElement): void {
  const vThumb = document.querySelector<HTMLElement>('.scrollbar-v-thumb')
  const vTrack = document.querySelector<HTMLElement>('.scrollbar-v-track')
  const hThumb = document.querySelector<HTMLElement>('.scrollbar-h-thumb')
  const hTrack = document.querySelector<HTMLElement>('.scrollbar-h-track')

  const viewW = container.clientWidth || 800
  const viewH = container.clientHeight || 600
  const scaledW = GRID_CANVAS_SIZE * currentZoom
  const scaledH = GRID_CANVAS_SIZE * currentZoom

  const minVisible = 150
  const minPanX = minVisible - scaledW
  const maxPanX = viewW - minVisible
  const minPanY = minVisible - scaledH
  const maxPanY = viewH - minVisible

  if (vThumb && vTrack) {
    const trackH = vTrack.clientHeight
    if (trackH > 0) {
      const panRangeY = maxPanY - minPanY
      if (panRangeY > 0) {
        const minThumb = Math.min(24, trackH)
        const rawThumbH = Math.round((viewH / (viewH + panRangeY)) * trackH)
        const thumbH = Math.min(trackH, Math.max(minThumb, rawThumbH))
        const ratioY = Math.max(0, Math.min(1, (panY - minPanY) / panRangeY))
        const maxTop = trackH - thumbH
        const thumbTop = Math.max(0, Math.min(maxTop, Math.round((1 - ratioY) * maxTop)))
        vThumb.style.height = `${thumbH}px`
        vThumb.style.top = `${thumbTop}px`
      } else {
        vThumb.style.height = `${trackH}px`
        vThumb.style.top = '0px'
      }
    }
  }

  if (hThumb && hTrack) {
    const trackW = hTrack.clientWidth
    if (trackW > 0) {
      const panRangeX = maxPanX - minPanX
      if (panRangeX > 0) {
        const minThumb = Math.min(24, trackW)
        const rawThumbW = Math.round((viewW / (viewW + panRangeX)) * trackW)
        const thumbW = Math.min(trackW, Math.max(minThumb, rawThumbW))
        const ratioX = Math.max(0, Math.min(1, (panX - minPanX) / panRangeX))
        const maxLeft = trackW - thumbW
        const thumbLeft = Math.max(0, Math.min(maxLeft, Math.round((1 - ratioX) * maxLeft)))
        hThumb.style.width = `${thumbW}px`
        hThumb.style.left = `${thumbLeft}px`
      } else {
        hThumb.style.width = `${trackW}px`
        hThumb.style.left = '0px'
      }
    }
  }
}

function applyTransform(graphAreaEl: HTMLElement, statusEl?: HTMLElement | null): void {
  graphAreaEl.style.transform = `translate(${panX}px, ${panY}px) scale(${currentZoom})`
  graphAreaEl.style.transformOrigin = '0 0'

  const container = graphAreaEl.parentElement || document.body
  updateCustomScrollbars(container)

  if (statusEl) {
    statusEl.textContent = `Zoom: ${Math.round((currentZoom / ZOOM_BASE) * 100)}%`
  }

  zoomListeners.forEach((listener) => listener(currentZoom))
}

export function centerCanvas(
  container: HTMLElement,
  graphAreaEl: HTMLElement,
  statusEl?: HTMLElement | null
): void {
  const viewW = container.clientWidth || 800
  const viewH = container.clientHeight || 600
  panX = (viewW - GRID_CANVAS_SIZE * currentZoom) / 2
  panY = (viewH - GRID_CANVAS_SIZE * currentZoom) / 2
  clampPan(container)
  applyTransform(graphAreaEl, statusEl)
}

function resolveZoomContainer(workspaceOrContainer: HTMLElement): HTMLElement {
  return workspaceOrContainer.classList.contains('workspace-grid')
    ? workspaceOrContainer
    : workspaceOrContainer.querySelector<HTMLElement>('.workspace-grid') || workspaceOrContainer
}

export function setCanvasZoom(
  zoom: number,
  workspaceOrContainer: HTMLElement,
  graphAreaEl: HTMLElement,
  statusEl?: HTMLElement | null
): void {
  const container = resolveZoomContainer(workspaceOrContainer)

  const viewW = container.clientWidth || 800
  const viewH = container.clientHeight || 600
  const centerX = viewW / 2
  const centerY = viewH / 2

  const canvasX = (centerX - panX) / currentZoom
  const canvasY = (centerY - panY) / currentZoom

  const minZoom = calculateMinZoom(container)
  const newZoom = Math.min(MAX_ZOOM, Math.max(minZoom, zoom))

  currentZoom = newZoom
  panX = centerX - canvasX * newZoom
  panY = centerY - canvasY * newZoom

  clampPan(container)
  applyTransform(graphAreaEl, statusEl)
}

export function resetCanvasZoom(
  workspaceOrContainer: HTMLElement,
  graphAreaEl: HTMLElement,
  statusEl?: HTMLElement | null
): void {
  const container = resolveZoomContainer(workspaceOrContainer)
  setCanvasZoom(getDefaultCanvasZoom(container), container, graphAreaEl, statusEl)
}

export function initCanvasZoom(
  workspaceEl: HTMLElement,
  graphAreaEl: HTMLElement,
  statusEl?: HTMLElement | null
): void {
  const container = workspaceEl.classList.contains('workspace-grid')
    ? workspaceEl
    : workspaceEl.querySelector<HTMLElement>('.workspace-grid') || workspaceEl

  activeContainer = container
  activeGraphArea = graphAreaEl
  activeStatusEl = statusEl ?? null

  if (window.matchMedia('(max-width: 640px)').matches) {
    currentZoom = getDefaultCanvasZoom(container)
  }

  centerCanvas(container, graphAreaEl, statusEl)

  graphAreaEl.addEventListener('mousemove', (e: MouseEvent) => {
    const rect = graphAreaEl.getBoundingClientRect()
    const mouseX = (e.clientX - rect.left) / currentZoom
    const mouseY = (e.clientY - rect.top) / currentZoom

    if (mouseX >= 0 && mouseX <= 600 && mouseY >= 0 && mouseY <= 600) {
      const statusX = Math.round(mouseX * 0.5)
      const statusY = Math.round(mouseY * 0.5)
      updateStatusCoords(document.body, statusX, statusY)
    }
  })

  window.addEventListener('resize', () => {
    clampPan(container)
    applyTransform(graphAreaEl, statusEl)
  })

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.code === 'Space' && !isSpacePressed) {
      const activeEl = document.activeElement
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) return
      isSpacePressed = true
      container.style.cursor = 'grab'
    }
  })

  window.addEventListener('keyup', (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      isSpacePressed = false
      if (!isPanning) container.style.cursor = 'default'
    }
  })

  container.addEventListener('mousedown', (e: MouseEvent) => {
    const target = e.target as HTMLElement
    const isScrollbarTarget = target.closest('.scrollbar-v') || target.closest('.scrollbar-h')
    if (isScrollbarTarget) return

    const isMiddleClick = e.button === 1
    const isSpaceClick = e.button === 0 && isSpacePressed

    if (isMiddleClick || isSpaceClick) {
      isPanning = true
      startMouseX = e.clientX
      startMouseY = e.clientY
      startPanX = panX
      startPanY = panY
      container.style.cursor = 'grabbing'
      e.preventDefault()
    }
  })

  window.addEventListener('mousemove', (e: MouseEvent) => {
    if (!isPanning) return
    const dx = e.clientX - startMouseX
    const dy = e.clientY - startMouseY
    panX = startPanX + dx
    panY = startPanY + dy
    clampPan(container)
    applyTransform(graphAreaEl, statusEl)
  })

  window.addEventListener('mouseup', () => {
    if (isPanning) {
      isPanning = false
      container.style.cursor = isSpacePressed ? 'grab' : 'default'
    }
  })

  const btnUp = document.querySelector<HTMLElement>('.scroll-btn-up')
  const btnDown = document.querySelector<HTMLElement>('.scroll-btn-down')
  const btnLeft = document.querySelector<HTMLElement>('.scroll-btn-left')
  const btnRight = document.querySelector<HTMLElement>('.scroll-btn-right')

  btnUp?.addEventListener('click', () => {
    panY += 40
    clampPan(container)
    applyTransform(graphAreaEl, statusEl)
  })

  btnDown?.addEventListener('click', () => {
    panY -= 40
    clampPan(container)
    applyTransform(graphAreaEl, statusEl)
  })

  btnLeft?.addEventListener('click', () => {
    panX += 40
    clampPan(container)
    applyTransform(graphAreaEl, statusEl)
  })

  btnRight?.addEventListener('click', () => {
    panX -= 40
    clampPan(container)
    applyTransform(graphAreaEl, statusEl)
  })

  const vThumb = document.querySelector<HTMLElement>('.scrollbar-v-thumb')
  const vTrack = document.querySelector<HTMLElement>('.scrollbar-v-track')
  const hThumb = document.querySelector<HTMLElement>('.scrollbar-h-thumb')
  const hTrack = document.querySelector<HTMLElement>('.scrollbar-h-track')

  if (vThumb && vTrack) {
    let isVDragging = false
    let dragStartY = 0
    let dragStartPanY = 0

    vThumb.addEventListener('mousedown', (e: MouseEvent) => {
      isVDragging = true
      dragStartY = e.clientY
      dragStartPanY = panY
      e.preventDefault()
      e.stopPropagation()
    })

    window.addEventListener('mousemove', (e: MouseEvent) => {
      if (!isVDragging) return
      const dy = e.clientY - dragStartY
      const trackH = vTrack.clientHeight
      const thumbH = vThumb.clientHeight
      const maxThumbMove = trackH - thumbH
      if (maxThumbMove <= 0) return

      const viewH = container.clientHeight || 600
      const scaledH = GRID_CANVAS_SIZE * currentZoom
      const minVisible = 150
      const minPanY = minVisible - scaledH
      const maxPanY = viewH - minVisible

      const panDelta = -(dy / maxThumbMove) * (maxPanY - minPanY)
      panY = dragStartPanY + panDelta
      clampPan(container)
      applyTransform(graphAreaEl, statusEl)
    })

    window.addEventListener('mouseup', () => {
      isVDragging = false
    })
  }

  if (hThumb && hTrack) {
    let isHDragging = false
    let dragStartX = 0
    let dragStartPanX = 0

    hThumb.addEventListener('mousedown', (e: MouseEvent) => {
      isHDragging = true
      dragStartX = e.clientX
      dragStartPanX = panX
      e.preventDefault()
      e.stopPropagation()
    })

    window.addEventListener('mousemove', (e: MouseEvent) => {
      if (!isHDragging) return
      const dx = e.clientX - dragStartX
      const trackW = hTrack.clientWidth
      const thumbW = hThumb.clientWidth
      const maxThumbMove = trackW - thumbW
      if (maxThumbMove <= 0) return

      const viewW = container.clientWidth || 800
      const scaledW = GRID_CANVAS_SIZE * currentZoom
      const minVisible = 150
      const minPanX = minVisible - scaledW
      const maxPanX = viewW - minVisible

      const panDelta = -(dx / maxThumbMove) * (maxPanX - minPanX)
      panX = dragStartPanX + panDelta
      clampPan(container)
      applyTransform(graphAreaEl, statusEl)
    })

    window.addEventListener('mouseup', () => {
      isHDragging = false
    })
  }

  container.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()

        const rect = container.getBoundingClientRect()
        const mouseX = e.clientX - rect.left
        const mouseY = e.clientY - rect.top

        const canvasX = (mouseX - panX) / currentZoom
        const canvasY = (mouseY - panY) / currentZoom

        const delta = e.deltaY > 0 ? -0.1 : 0.1
        const minZoom = calculateMinZoom(container)
        const targetZoom = currentZoom * (1 + delta)
        const newZoom = Math.min(MAX_ZOOM, Math.max(minZoom, targetZoom))

        currentZoom = newZoom
        panX = mouseX - canvasX * newZoom
        panY = mouseY - canvasY * newZoom

        clampPan(container)
        applyTransform(graphAreaEl, statusEl)
      } else {
        e.preventDefault()
        panX -= e.deltaX
        panY -= e.deltaY
        clampPan(container)
        applyTransform(graphAreaEl, statusEl)
      }
    },
    { passive: false }
  )

  let touchPanStart: {
    midX: number
    midY: number
    panX: number
    panY: number
    startDist: number
    startZoom: number
    canvasX: number
    canvasY: number
  } | null = null

  const getTouchMid = (touches: TouchList): { midX: number; midY: number } => ({
    midX: (touches[0].clientX + touches[1].clientX) / 2,
    midY: (touches[0].clientY + touches[1].clientY) / 2,
  })

  const getTouchDist = (touches: TouchList): number =>
    Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)

  container.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const mid = getTouchMid(e.touches)
        const dist = Math.max(10, getTouchDist(e.touches))
        const canvasX = (mid.midX - panX) / currentZoom
        const canvasY = (mid.midY - panY) / currentZoom
        touchPanStart = {
          midX: mid.midX,
          midY: mid.midY,
          panX,
          panY,
          startDist: dist,
          startZoom: currentZoom,
          canvasX,
          canvasY,
        }
        e.preventDefault()
      }
    },
    { passive: false }
  )

  container.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (!touchPanStart || e.touches.length < 2) return
      e.preventDefault()
      const mid = getTouchMid(e.touches)
      const currentDist = Math.max(10, getTouchDist(e.touches))
      const scale = currentDist / touchPanStart.startDist
      const targetZoom = touchPanStart.startZoom * scale
      const minZoom = calculateMinZoom(container)
      const newZoom = Math.min(MAX_ZOOM, Math.max(minZoom, targetZoom))

      currentZoom = newZoom
      panX = mid.midX - touchPanStart.canvasX * newZoom
      panY = mid.midY - touchPanStart.canvasY * newZoom
      clampPan(container)
      applyTransform(graphAreaEl, statusEl)
    },
    { passive: false }
  )

  container.addEventListener('touchend', (e: TouchEvent) => {
    if (e.touches.length < 2) touchPanStart = null
  })

  container.addEventListener('touchcancel', () => {
    touchPanStart = null
  })
}
