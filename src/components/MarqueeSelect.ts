import { getCanvasZoom } from '../utils/canvasZoom.ts'
import { BORDER_TOL, clearObjectSelection, getPlotSmpDoc, getSelectableObjects, hitTestAxisArea, hitsRectBorder, isMaskingMode, isObjectSelected, isPropertyTabMode, isReadValueMode, isSeriesLegendText, isTrimmingMode, setObjectSelection, toggleObjectSelection } from './plot/index.ts'
import type { SelectableObject } from './plot/index.ts'
import { showRectangleDialog } from './RectangleDialog.ts'
import { showArrowDialog } from './ArrowDialog.ts'
import { isShapeDrawing } from './ShapeDraw.ts'

let globalMarqueeSelectBox: HTMLElement | null = null
let lastClickTime = 0
let lastHitObj: SelectableObject | null = null

export function hitsSelectedObject(gx: number, gy: number): boolean {
  return getSelectableObjects().some((o) => {
    if (!isObjectSelected(o.obj)) return false
    if (o.obj.kind === 'plot') return hitsRectBorder(gx, gy, o.l, o.t, o.w, o.h)
    return o.l <= gx && gx <= o.l + o.w && o.t <= gy && gy <= o.t + o.h
  })
}

function isSeriesLegendObj(obj: SelectableObject): boolean {
  if (obj.kind !== 'legend' || obj.itemIdx === undefined) return false
  const item = getPlotSmpDoc(obj.svg)?.legendItems?.[obj.itemIdx]
  return item ? isSeriesLegendText(item.text) : false
}

export function hitTestPoint(gx: number, gy: number, excludeSeriesLegend = false): SelectableObject | null {
  const all = getSelectableObjects()
  if (!excludeSeriesLegend) {
    for (let i = all.length - 1; i >= 0; i--) {
      const o = all[i]
      if (o.obj.kind !== 'plot' && o.l <= gx && gx <= o.l + o.w && o.t <= gy && gy <= o.t + o.h) {
        return o.obj
      }
    }
    // Frames laid out edge to edge (native multi-frame files stack them with zero gap) share
    // their border bands, so resolve the frame whose interior holds the point before falling back
    // to the band. Without this the topmost frame wins every click in a stack.
    for (let i = all.length - 1; i >= 0; i--) {
      const o = all[i]
      if (
        o.obj.kind === 'plot' &&
        gx > o.l + BORDER_TOL && gx < o.l + o.w - BORDER_TOL &&
        gy > o.t + BORDER_TOL && gy < o.t + o.h - BORDER_TOL
      ) {
        return o.obj
      }
    }
    for (let i = all.length - 1; i >= 0; i--) {
      const o = all[i]
      if (o.obj.kind === 'plot' && hitsRectBorder(gx, gy, o.l, o.t, o.w, o.h)) {
        return o.obj
      }
    }
    return null
  }
  const plotRectOf = new Map<SVGSVGElement, { l: number; t: number; w: number; h: number }>()
  for (const o of all) {
    if (o.obj.kind === 'plot' && !plotRectOf.has(o.obj.svg)) {
      plotRectOf.set(o.obj.svg, { l: o.l, t: o.t, w: o.w, h: o.h })
    }
  }
  const insideOwnInterior = (svg: SVGSVGElement): boolean => {
    const r = plotRectOf.get(svg)
    return !!r && gx > r.l + BORDER_TOL && gx < r.l + r.w - BORDER_TOL && gy > r.t + BORDER_TOL && gy < r.t + r.h - BORDER_TOL
  }
  for (let i = all.length - 1; i >= 0; i--) {
    const o = all[i]
    if (o.obj.kind === 'plot' || isSeriesLegendObj(o.obj)) continue
    if (!insideOwnInterior(o.obj.svg)) continue
    if (o.l <= gx && gx <= o.l + o.w && o.t <= gy && gy <= o.t + o.h) {
      return o.obj
    }
  }
  for (let i = all.length - 1; i >= 0; i--) {
    const o = all[i]
    if (
      o.obj.kind === 'plot' &&
      gx > o.l + BORDER_TOL && gx < o.l + o.w - BORDER_TOL &&
      gy > o.t + BORDER_TOL && gy < o.t + o.h - BORDER_TOL
    ) {
      return o.obj
    }
  }
  for (let i = all.length - 1; i >= 0; i--) {
    const o = all[i]
    if (o.obj.kind === 'plot' || isSeriesLegendObj(o.obj)) continue
    if (o.l <= gx && gx <= o.l + o.w && o.t <= gy && gy <= o.t + o.h) {
      return o.obj
    }
  }
  for (let i = all.length - 1; i >= 0; i--) {
    const o = all[i]
    if (o.obj.kind === 'plot' && hitsRectBorder(gx, gy, o.l, o.t, o.w, o.h)) {
      return o.obj
    }
  }
  return null
}

export function getOrCreateMarqueeSelectBox(graphAreaEl: HTMLElement): HTMLElement {
  if (!globalMarqueeSelectBox) {
    globalMarqueeSelectBox = document.createElement('div')
    globalMarqueeSelectBox.className = 'marquee-selection-box'
    graphAreaEl.appendChild(globalMarqueeSelectBox)
  }
  return globalMarqueeSelectBox
}

export function clearMarqueeSelectBox(): void {
  if (globalMarqueeSelectBox) {
    globalMarqueeSelectBox.remove()
    globalMarqueeSelectBox = null
  }
}

export function updateMarqueeSelectBox(
  graphAreaEl: HTMLElement,
  startGraphX: number,
  startGraphY: number,
  currentGraphX: number,
  currentGraphY: number
): void {
  const mLeft = Math.min(startGraphX, currentGraphX)
  const mTop = Math.min(startGraphY, currentGraphY)
  const mWidth = Math.abs(currentGraphX - startGraphX)
  const mHeight = Math.abs(currentGraphY - startGraphY)

  const box = getOrCreateMarqueeSelectBox(graphAreaEl)
  box.style.left = `${mLeft}px`
  box.style.top = `${mTop}px`
  box.style.width = `${mWidth}px`
  box.style.height = `${mHeight}px`
  box.style.display = 'block'

  const mRight = mLeft + mWidth
  const mBottom = mTop + mHeight
  const hits = getSelectableObjects()
    .filter((o) => o.l < mRight && o.l + o.w > mLeft && o.t < mBottom && o.t + o.h > mTop)
    .map((o) => o.obj)
    .filter((o) => o.kind !== 'plot')
  setObjectSelection(hits)
}

export function handleSelectClickOrTap(startGraphX: number, startGraphY: number, clientX?: number, clientY?: number): void {
  let hit = hitTestPoint(startGraphX, startGraphY, true)
  if (!hit && clientX !== undefined && clientY !== undefined) {
    const objs = getSelectableObjects()
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i]
      if (o.obj.kind === 'plot' && hitTestAxisArea(o.obj.svg, clientX, clientY)) {
        hit = o.obj
        break
      }
    }
  }
  const now = Date.now()

  if (
    hit &&
    lastHitObj &&
    hit.kind === 'annotation' &&
    lastHitObj.kind === 'annotation' &&
    hit.svg === lastHitObj.svg &&
    hit.annotationIdx !== undefined &&
    hit.annotationIdx === lastHitObj.annotationIdx &&
    now - lastClickTime < 450
  ) {
    const aIdx = hit.annotationIdx
    lastClickTime = 0
    lastHitObj = null
    const smpDoc = getPlotSmpDoc(hit.svg)
    const aLine = smpDoc?.annotationLines?.[aIdx]
    if (aLine && (aLine.shape === 'rectangle' || aLine.shape === 'rect')) {
      const rectOverlayEl = document.querySelector<HTMLElement>('#rectangleOverlay')
      if (rectOverlayEl) {
        showRectangleDialog(rectOverlayEl, aIdx, hit.svg)
        return
      }
    } else if (aLine) {
      const arrowOverlayEl = document.querySelector<HTMLElement>('#arrowOverlay')
      if (arrowOverlayEl) {
        showArrowDialog(arrowOverlayEl, aIdx, hit.svg)
        return
      }
    }
  }

  if (hit) {
    lastClickTime = now
    lastHitObj = hit
    setObjectSelection([hit])
  } else {
    lastClickTime = 0
    lastHitObj = null
    clearObjectSelection()
  }
}

export function findSelectableHitAt(gx: number, gy: number): SelectableObject | null {
  const entries = getSelectableObjects()
  const priority = (k: SelectableObject['kind']): number => (k === 'plot' ? 0 : 1)
  const ordered = [...entries].sort((a, b) => priority(b.obj.kind) - priority(a.obj.kind))
  for (const entry of ordered) {
    if (entry.obj.kind === 'plot') {
      if (hitsRectBorder(gx, gy, entry.l, entry.t, entry.w, entry.h)) return entry.obj
    } else if (gx >= entry.l && gx <= entry.l + entry.w && gy >= entry.t && gy <= entry.t + entry.h) {
      return entry.obj
    }
  }
  return null
}

export function initMarqueeSelect(graphAreaEl: HTMLElement): void {
  let isSelecting = false
  let hasMoved = false
  let startClientX = 0
  let startClientY = 0
  let startGraphX = 0
  let startGraphY = 0

  const workspaceEl = graphAreaEl.closest<HTMLElement>('.workspace') || document.body

  workspaceEl.addEventListener('mousedown', (e: MouseEvent) => {
    if (e.button !== 0) return
    if (e.altKey) return
    const target = e.target as HTMLElement
    if (isTrimmingMode() || isMaskingMode()) return
    if (isReadValueMode()) return
    if (isPropertyTabMode()) return
    if (isShapeDrawing()) return
    if (target.closest('.scrollbar-v, .scrollbar-h, .workspace-right, #ctxMenu, #marqueeCtxMenu')) return
    if (target.closest('[data-dir]')) return

    const rect = graphAreaEl.getBoundingClientRect()
    const zoom = getCanvasZoom()
    const gx = (e.clientX - rect.left) / zoom
    const gy = (e.clientY - rect.top) / zoom

    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      const hit = findSelectableHitAt(gx, gy)
      if (hit) {
        e.preventDefault()
        e.stopPropagation()
        toggleObjectSelection(hit)
      }
      return
    }

    graphAreaEl.querySelectorAll('.marquee-selection-box, .marquee-export-box').forEach((el) => el.remove())

    startClientX = e.clientX
    startClientY = e.clientY
    startGraphX = gx
    startGraphY = gy

    if (hitsSelectedObject(startGraphX, startGraphY)) return

    isSelecting = true
    hasMoved = false
    document.body.style.userSelect = 'none'
    window.getSelection()?.removeAllRanges()
  })

  window.addEventListener('mousemove', (e: MouseEvent) => {
    if (!isSelecting) return
    const dx = e.clientX - startClientX
    const dy = e.clientY - startClientY
    if (!hasMoved && Math.hypot(dx, dy) < 4) return

    hasMoved = true
    const rect = graphAreaEl.getBoundingClientRect()
    const zoom = getCanvasZoom()
    const currentGraphX = (e.clientX - rect.left) / zoom
    const currentGraphY = (e.clientY - rect.top) / zoom

    updateMarqueeSelectBox(graphAreaEl, startGraphX, startGraphY, currentGraphX, currentGraphY)
  })

  window.addEventListener('mouseup', () => {
    if (!isSelecting) return
    isSelecting = false
    document.body.style.userSelect = ''
    window.getSelection()?.removeAllRanges()
    clearMarqueeSelectBox()
    if (!hasMoved) {
      handleSelectClickOrTap(startGraphX, startGraphY, startClientX, startClientY)
    }
  })

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && isSelecting) {
      isSelecting = false
      document.body.style.userSelect = ''
      window.getSelection()?.removeAllRanges()
      clearMarqueeSelectBox()
      clearObjectSelection()
    }
  })
}
