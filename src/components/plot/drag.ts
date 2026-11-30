import type { ActiveDrag } from '../../types.ts'
import { getAppSettings } from '../../utils/appSettings.ts'
import { getCanvasZoom } from '../../utils/canvasZoom.ts'
import { getPlotSmpDoc, SMP_SCALE, syncDocGeometry } from './smpDoc.ts'
import { PLOT_MARGIN } from './svg.ts'
import {
  applySnap,
  clearSnapGuides,
  createInPlotSnap,
  createPlotMoveSnap,
  createPlotTargets,
  snapResizeEdges,
  snapToCanvasGrid,
} from './snapping.ts'
import type { SnapContext, SnapTargets } from './snapping.ts'
import { svgDataMap, syncPlotOverlay, getPlotOverlay } from './state.ts'
import { endTransDrag, getActiveTransDrag, isPropertyTabMode, moveTransDrag } from './transform.ts'
import { isMaskingMode, isReadValueMode, isTrimmingMode } from './modes.ts'
import { updatePlotVisual, drawPlot } from './drawPlot.ts'
import { isShapeDrawing } from './../ShapeDraw.ts'
import { showTitleDialog } from './../TitleDialog.ts'
import { showArrowDialog } from './../ArrowDialog.ts'
import type { SelectableObject } from './selection.ts'
import { getSelectedObjects } from './selection.ts'
import { svgSmpDocMap } from './state.ts'

let activeDrag: ActiveDrag | null = null
let rafId: number | null = null

let activePointerId: number | null = null
let capturedSvg: SVGSVGElement | null = null

function releaseCapturedPointer(): void {
  if (capturedSvg && activePointerId !== null) {
    try {
      if (capturedSvg.hasPointerCapture(activePointerId)) {
        capturedSvg.releasePointerCapture(activePointerId)
      }
    } catch {
    }
  }
  capturedSvg = null
  activePointerId = null
}

let pendingResizeGeom: { svg: SVGSVGElement; left: number; top: number; width: number; height: number } | null = null

export function getActiveDrag(): ActiveDrag | null {
  return activeDrag
}

export interface GroupDragItem {
  kind: 'plot' | 'legend' | 'annotation' | 'dot' | 'figure'
  svg: SVGSVGElement
  startLeft?: number
  startTop?: number
  itemIdx?: number
  startXNorm?: number
  startYNorm?: number
  annotationIdx?: number
  startX1Norm?: number
  startY1Norm?: number
  startX2Norm?: number
  startY2Norm?: number
  dotIdx?: number
  startDotX100?: number
  startDotY100?: number
  figureIdx?: number
  startFigXMm?: number
  startFigYMm?: number
  targetType?: 'start' | 'end' | 'line' | 'x1y2' | 'x2y1'
  geom?: Array<{ el: HTMLElement; left: number; top: number }>
}

let activeGroupDrag:
  | { items: GroupDragItem[]; startX: number; startY: number; lastDx?: number; lastDy?: number }
  | null = null

export function setActiveGroupDrag(
  drag: { items: GroupDragItem[]; startX: number; startY: number; lastDx?: number; lastDy?: number } | null
): void {
  activeGroupDrag = drag
}

export function isGroupDragActive(): boolean {
  return activeGroupDrag !== null
}

export function capturePointerForDrag(pointerId: number, svg: SVGSVGElement): void {
  activePointerId = pointerId
  capturedSvg = svg
  try {
    if (!svg.hasPointerCapture(pointerId)) svg.setPointerCapture(pointerId)
  } catch {
  }
}

// snapping
const groupSnaps = new WeakMap<object, SnapContext | null>()
const resizeSnapTargets = new WeakMap<ActiveDrag, SnapTargets>()

function itemSnapKey(it: GroupDragItem): string | null {
  if (it.kind === 'legend') return `legend:${it.itemIdx}`
  if (it.kind === 'annotation') return it.targetType && it.targetType !== 'line' ? null : `annotation:${it.annotationIdx}`
  if (it.kind === 'dot') return `dot:${it.dotIdx}`
  if (it.kind === 'figure') return `figure:${it.figureIdx}`
  return null
}

function getGroupSnap(dragRef: { items: GroupDragItem[] }): SnapContext | null {
  if (groupSnaps.has(dragRef)) return groupSnaps.get(dragRef) ?? null
  let ctx: SnapContext | null = null
  const plots = dragRef.items.filter((it) => it.kind === 'plot').map((it) => it.svg)
  if (plots.length > 0) {
    ctx = createPlotMoveSnap(plots)
  } else {
    const svg = dragRef.items[0]?.svg
    const keys = dragRef.items.map(itemSnapKey)
    if (svg && dragRef.items.every((it) => it.svg === svg) && keys.every((k): k is string => k !== null)) {
      ctx = createInPlotSnap(svg, keys)
    }
  }
  groupSnaps.set(dragRef, ctx)
  return ctx
}

function getResizeSnapTargets(drag: ActiveDrag): SnapTargets {
  let targets = resizeSnapTargets.get(drag)
  if (!targets) {
    targets = createPlotTargets(new Set([drag.svg]))
    resizeSnapTargets.set(drag, targets)
  }
  return targets
}

let _cachedTitleOverlay: HTMLElement | null = null
let _cachedArrowOverlay: HTMLElement | null = null
function getCachedTitleOverlay(): HTMLElement | null {
  if (!_cachedTitleOverlay) _cachedTitleOverlay = document.querySelector<HTMLElement>('#titleOverlay')
  return _cachedTitleOverlay
}
function getCachedArrowOverlay(): HTMLElement | null {
  if (!_cachedArrowOverlay) _cachedArrowOverlay = document.querySelector<HTMLElement>('#arrowOverlay')
  return _cachedArrowOverlay
}

export function buildGroupDragItems(selection: SelectableObject[]): GroupDragItem[] {
  const selectedPlots = new Set<SVGSVGElement>()
  selection.forEach((o) => {
    if (o.kind === 'plot') selectedPlots.add(o.svg)
  })

  const items: GroupDragItem[] = []
  for (const o of selection) {
    if (o.kind === 'plot') {
      items.push({
        kind: 'plot',
        svg: o.svg,
        startLeft: parseFloat(o.svg.style.left) || 0,
        startTop: parseFloat(o.svg.style.top) || 0,
      })
      continue
    }
    if (selectedPlots.has(o.svg)) continue

    if (o.kind === 'legend') {
      const item = svgSmpDocMap.get(o.svg)?.legendItems[o.itemIdx!]
      if (item) {
        items.push({
          kind: 'legend',
          svg: o.svg,
          itemIdx: o.itemIdx,
          startXNorm: item.xNorm,
          startYNorm: item.yNorm,
        })
      }
    } else if (o.kind === 'annotation') {
      const aLine = svgSmpDocMap.get(o.svg)?.annotationLines?.[o.annotationIdx!]
      if (aLine) {
        items.push({
          kind: 'annotation',
          svg: o.svg,
          annotationIdx: o.annotationIdx,
          startX1Norm: aLine.x1Norm,
          startY1Norm: aLine.y1Norm,
          startX2Norm: aLine.x2Norm,
          startY2Norm: aLine.y2Norm,
        })
      }
    } else if (o.kind === 'dot' && o.dotIdx !== undefined) {
      const raw = svgSmpDocMap.get(o.svg)?.legendRawObjects?.[o.dotIdx]
      if (raw && raw.lines.length > 0) {
        const parts = raw.lines[0].trim().split(/\s+/)
        const x100 = parseFloat(parts[0])
        const y100 = parseFloat(parts[1])
        if (Number.isFinite(x100) && Number.isFinite(y100)) {
          items.push({
            kind: 'dot',
            svg: o.svg,
            dotIdx: o.dotIdx,
            startDotX100: x100,
            startDotY100: y100,
          })
        }
      }
    } else if (o.kind === 'figure' && o.figureIdx !== undefined) {
      const fig = svgSmpDocMap.get(o.svg)?.figures?.[o.figureIdx]
      if (fig) {
        items.push({
          kind: 'figure',
          svg: o.svg,
          figureIdx: o.figureIdx,
          startFigXMm: fig.xMm,
          startFigYMm: fig.yMm,
        })
      }
    }
  }
  return items
}

export function startGroupDrag(startX: number, startY: number): void {
  const items = buildGroupDragItems(getSelectedObjects())

  for (const item of items) {
    if (item.kind !== 'legend') continue
    const ov = getPlotOverlay(item.svg)
    const geom: Array<{ el: HTMLElement; left: number; top: number }> = []
    for (const child of Array.from(ov.children)) {
      const el = child as HTMLElement
      if (el.getAttribute('data-legend-item') !== String(item.itemIdx)) continue
      geom.push({ el, left: parseFloat(el.style.left) || 0, top: parseFloat(el.style.top) || 0 })
    }
    if (geom.length > 0) item.geom = geom
  }

  activeGroupDrag = {
    items,
    startX,
    startY,
  }
  document.body.style.userSelect = 'none'
}

export function startPlotDrag(svg: SVGSVGElement, dir: string, clientX: number, clientY: number): void {
  const graphArea = svg.parentElement || document.body
  const rect = svg.getBoundingClientRect()
  const parentRect = graphArea.getBoundingClientRect()

  const smpDoc = getPlotSmpDoc(svg)
  const margin = PLOT_MARGIN
  const curW = parseFloat(svg.style.width) || rect.width
  const curH = parseFloat(svg.style.height) || rect.height
  const startPlotW = Math.max(10, curW - margin.l - margin.r)
  const startPlotH = Math.max(10, curH - margin.t - margin.b)
  const initialItemPositions = smpDoc?.legendItems.map((item) => ({
    xPx: (item.xNorm / 10000) * startPlotW,
    yPx: (item.yNorm / 10000) * startPlotH,
    x2Px: item.x2Norm !== undefined ? (item.x2Norm / 10000) * startPlotW : undefined,
    y2Px: item.y2Norm !== undefined ? (item.y2Norm / 10000) * startPlotH : undefined,
  }))

  activeDrag = {
    svg,
    dir,
    startX: clientX,
    startY: clientY,
    startLeft: parseFloat(svg.style.left) || rect.left - parentRect.left,
    startTop: parseFloat(svg.style.top) || rect.top - parentRect.top,
    startWidth: curW,
    startHeight: curH,
    initialItemPositions,
  }
  document.body.style.userSelect = 'none'
}

function applyResizeFrame(dragRef?: ActiveDrag): void {
  rafId = null
  const geom = pendingResizeGeom
  if (!geom) return
  pendingResizeGeom = null
  const drag = dragRef ?? activeDrag
  if (!drag) return
  const svg = geom.svg

  svg.style.left = `${geom.left}px`
  svg.style.top = `${geom.top}px`
  svg.style.width = `${geom.width}px`
  svg.style.height = `${geom.height}px`
  syncPlotOverlay(svg)

  const ds = svgDataMap.get(svg)
  const smpDoc = getPlotSmpDoc(svg)

  const newPlotW = Math.max(10, geom.width - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const newPlotH = Math.max(10, geom.height - PLOT_MARGIN.t - PLOT_MARGIN.b)

  if (smpDoc && drag.initialItemPositions && smpDoc.legendItems) {
    smpDoc.legendItems.forEach((item, idx) => {
      const initPos = drag.initialItemPositions?.[idx]
      if (initPos) {
        item.xNorm = Math.round((initPos.xPx / newPlotW) * 10000)
        item.yNorm = Math.round((initPos.yPx / newPlotH) * 10000)
        if (item.x2Norm !== undefined && initPos.x2Px !== undefined) {
          item.x2Norm = Math.round((initPos.x2Px / newPlotW) * 10000)
        }
        if (item.y2Norm !== undefined && initPos.y2Px !== undefined) {
          item.y2Norm = Math.round((initPos.y2Px / newPlotH) * 10000)
        }
      }
    })
  }

  syncDocGeometry(svg)

  if (ds) drawPlot(svg, ds, geom.width, geom.height)
}

const pendingVisualRedraws = new Set<SVGSVGElement>()
let pendingVisualRaf: number | null = null
let pendingLegendSync: { svg: SVGSVGElement; itemIdx: number } | null = null
let pendingAnnotationSync: { svg: SVGSVGElement; annotationIdx: number } | null = null

function schedulePlotVisualSync(
  svg: SVGSVGElement,
  legendSync?: { svg: SVGSVGElement; itemIdx: number } | null,
  annotationSync?: { svg: SVGSVGElement; annotationIdx: number } | null
): void {
  pendingVisualRedraws.add(svg)
  if (legendSync) pendingLegendSync = legendSync
  if (annotationSync) pendingAnnotationSync = annotationSync
  if (pendingVisualRaf !== null) return
  pendingVisualRaf = requestAnimationFrame(() => {
    pendingVisualRaf = null
    pendingVisualRedraws.forEach((s) => updatePlotVisual(s))
    pendingVisualRedraws.clear()
    if (pendingLegendSync) {
      const { svg: ls, itemIdx } = pendingLegendSync
      pendingLegendSync = null
      const titleOverlayEl = getCachedTitleOverlay()
      if (titleOverlayEl && titleOverlayEl.style.display !== 'none') {
        showTitleDialog(titleOverlayEl, itemIdx, ls)
      }
    }
    if (pendingAnnotationSync) {
      const { svg: as, annotationIdx } = pendingAnnotationSync
      pendingAnnotationSync = null
      const arrowOverlayEl = getCachedArrowOverlay()
      if (arrowOverlayEl && arrowOverlayEl.style.display !== 'none') {
        showArrowDialog(arrowOverlayEl, annotationIdx, as)
      }
    }
  })
}

export function initPlotDragListeners(onDragCommit?: () => void): void {
  const handleDragMove = (clientX: number, clientY: number, shiftKey: boolean, altKey = false) => {
    if (getActiveTransDrag()) {
      moveTransDrag(clientX, clientY)
      return
    }

    if (activeGroupDrag) {
      const dragRef = activeGroupDrag
      const zoom = getCanvasZoom()
      let dx = (clientX - dragRef.startX) / zoom
      let dy = (clientY - dragRef.startY) / zoom
      const touchedSvgs = new Set<SVGSVGElement>()

      const liveLegendDrag = dragRef.items.every((it) => it.kind === 'legend' || it.kind === 'plot')
      let lockX = false
      let lockY = false
      const snapCtx = getGroupSnap(dragRef)
      if (snapCtx && !altKey) ({ dx, dy, lockX, lockY } = applySnap(snapCtx, dx, dy))
      else clearSnapGuides()

      const isMultiItemDrag = dragRef.items.length > 1
      const snapMm = altKey ? 0 : getAppSettings().snapMm
      const snapPx = snapMm > 0 ? snapMm * 100 * SMP_SCALE : 0
      const snapMmVal = (v: number) => (snapMm > 0 ? Math.round(v / snapMm) * snapMm : v)
      const snapMmX = (v: number) => (lockX ? v : snapMmVal(v))
      const snapMmY = (v: number) => (lockY ? v : snapMmVal(v))
      const groupDx = isMultiItemDrag && snapPx > 0 && !lockX ? Math.round(dx / snapPx) * snapPx : dx
      const groupDy = isMultiItemDrag && snapPx > 0 && !lockY ? Math.round(dy / snapPx) * snapPx : dy

      for (const item of dragRef.items) {
        if (item.kind === 'plot') {
          const rawL = item.startLeft! + PLOT_MARGIN.l + groupDx
          const rawT = item.startTop! + PLOT_MARGIN.t + groupDy
          const snappedLeft =
            (lockX || altKey
              ? rawL
              : snapPx > 0
                ? isMultiItemDrag
                  ? rawL
                  : Math.round(rawL / snapPx) * snapPx
                : snapToCanvasGrid(rawL)) - PLOT_MARGIN.l
          const snappedTop =
            (lockY || altKey
              ? rawT
              : snapPx > 0
                ? isMultiItemDrag
                  ? rawT
                  : Math.round(rawT / snapPx) * snapPx
                : snapToCanvasGrid(rawT)) - PLOT_MARGIN.t
          item.svg.style.left = `${snappedLeft}px`
          item.svg.style.top = `${snappedTop}px`
          syncPlotOverlay(item.svg)
          const smpDoc = getPlotSmpDoc(item.svg)
          if (smpDoc?.figures?.some((f) => f.absolutePos)) {
            const widthPx = parseFloat(item.svg.style.width) || 500
            const heightPx = parseFloat(item.svg.style.height) || 350
            const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
            const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
            const scaleX = plotW / ((smpDoc.width || 10000) / 100)
            const scaleY = plotH / ((smpDoc.height || 10000) / 100)
            smpDoc.figures.forEach((fig, figIdx) => {
              if (!fig.absolutePos) return
              const imgEl = item.svg.querySelector<SVGElement>(`[data-obj-tag="figure::${figIdx}"]`)
              if (imgEl) {
                imgEl.setAttribute('x', String(fig.xMm * scaleX - snappedLeft))
                imgEl.setAttribute('y', String(fig.yMm * scaleY - snappedTop))
              }
            })
          }
        } else if (item.kind === 'legend') {
          let legDx = groupDx
          let legDy = groupDy
          if (!isMultiItemDrag && snapMm > 0) {
            const smpDoc = getPlotSmpDoc(item.svg)
            const widthPx = parseFloat(item.svg.style.width) || 500
            const heightPx = parseFloat(item.svg.style.height) || 350
            const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
            const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
            const docWidthMm = (smpDoc?.width || 10000) / 100
            const docHeightMm = (smpDoc?.height || 10000) / 100
            const scaleX = plotW / (docWidthMm || 100)
            const scaleY = plotH / (docHeightMm || 100)
            const startMmX = (item.startXNorm! / 10000) * docWidthMm
            const startMmY = (item.startYNorm! / 10000) * docHeightMm
            legDx = (snapMmX(startMmX + dx / scaleX) - startMmX) * scaleX
            legDy = (snapMmY(startMmY + dy / scaleY) - startMmY) * scaleY
          }
          if (liveLegendDrag) {
            const legGroup = item.svg.querySelector<SVGGElement>(`g[data-legend-item="${item.itemIdx}"]`)
            if (legGroup) legGroup.setAttribute('transform', `translate(${legDx}, ${legDy})`)
            if (item.geom) {
              for (const g of item.geom) {
                g.el.style.left = `${g.left + legDx}px`
                g.el.style.top = `${g.top + legDy}px`
              }
            }
            dragRef.lastDx = legDx
            dragRef.lastDy = legDy
          } else {
            const smpDoc = getPlotSmpDoc(item.svg)
            const legendItem = smpDoc?.legendItems[item.itemIdx!]
            if (!smpDoc || !legendItem) continue
            const widthPx = parseFloat(item.svg.style.width) || 500
            const heightPx = parseFloat(item.svg.style.height) || 350
            const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
            const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
            legendItem.xNorm = Math.round(item.startXNorm! + (legDx / plotW) * 10000)
            legendItem.yNorm = Math.round(item.startYNorm! + (legDy / plotH) * 10000)
            touchedSvgs.add(item.svg)
          }
        } else if (item.kind === 'annotation') {
          const smpDoc = getPlotSmpDoc(item.svg)
          const aLine = smpDoc?.annotationLines?.[item.annotationIdx!]
          if (!smpDoc || !aLine) continue
          const widthPx = parseFloat(item.svg.style.width) || 500
          const heightPx = parseFloat(item.svg.style.height) || 350
          const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
          const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
          const docWidthMm = (smpDoc.width || 14000) / 100
          const docHeightMm = (smpDoc.height || 10000) / 100
          const scaleX = plotW / (docWidthMm || 140)
          const scaleY = plotH / (docHeightMm || 100)

          let dxNorm: number
          if (aLine.unitX === 'xa') {
            const xRange = (smpDoc.axisX?.max ?? 100) - (smpDoc.axisX?.min ?? 0) || 100
            dxNorm = (groupDx / plotW) * xRange
          } else if (aLine.unitX === 'ua') {
            const uRange = (smpDoc.axisTop?.max ?? 100) - (smpDoc.axisTop?.min ?? 0) || 100
            dxNorm = (groupDx / plotW) * uRange
          } else if (isMultiItemDrag) {
            dxNorm = groupDx / scaleX
          } else {
            const anchorX = item.targetType === 'end' || item.targetType === 'x2y1' ? item.startX2Norm! : item.startX1Norm!
            dxNorm = snapMmX(anchorX + dx / scaleX) - anchorX
          }

          let dyNorm: number
          if (aLine.unitY === 'ya') {
            const yRange = (smpDoc.axisY?.max ?? 100) - (smpDoc.axisY?.min ?? 0) || 100
            dyNorm = -(groupDy / plotH) * yRange
          } else if (aLine.unitY === 'ra') {
            const rRange = (smpDoc.axisRight?.max ?? 100) - (smpDoc.axisRight?.min ?? 0) || 100
            dyNorm = -(groupDy / plotH) * rRange
          } else if (isMultiItemDrag) {
            dyNorm = groupDy / scaleY
          } else {
            const anchorY = item.targetType === 'end' || item.targetType === 'x1y2' ? item.startY2Norm! : item.startY1Norm!
            dyNorm = snapMmY(anchorY + dy / scaleY) - anchorY
          }

          if (item.targetType === 'start') {
            const rawX1 = item.startX1Norm! + dxNorm
            const rawY1 = item.startY1Norm! + dyNorm
            if (shiftKey) {
              const dxPx = (rawX1 - item.startX2Norm!) * scaleX
              const dyPx = (rawY1 - item.startY2Norm!) * scaleY
              const angle = Math.atan2(dyPx, dxPx) * (180 / Math.PI)
              const snappedAngle = Math.round(angle / 90) * 90
              if (snappedAngle % 180 === 0) {
                aLine.y1Norm = item.startY2Norm!
                aLine.x1Norm = rawX1
              } else {
                aLine.x1Norm = item.startX2Norm!
                aLine.y1Norm = rawY1
              }
            } else {
              aLine.x1Norm = rawX1
              aLine.y1Norm = rawY1
            }
          } else if (item.targetType === 'end') {
            const rawX2 = item.startX2Norm! + dxNorm
            const rawY2 = item.startY2Norm! + dyNorm
            if (shiftKey) {
              const dxPx = (rawX2 - item.startX1Norm!) * scaleX
              const dyPx = (rawY2 - item.startY1Norm!) * scaleY
              const angle = Math.atan2(dyPx, dxPx) * (180 / Math.PI)
              const snappedAngle = Math.round(angle / 90) * 90
              if (snappedAngle % 180 === 0) {
                aLine.y2Norm = item.startY1Norm!
                aLine.x2Norm = rawX2
              } else {
                aLine.x2Norm = item.startX1Norm!
                aLine.y2Norm = rawY2
              }
            } else {
              aLine.x2Norm = rawX2
              aLine.y2Norm = rawY2
            }
          } else if (item.targetType === 'x1y2') {
            aLine.x1Norm = item.startX1Norm! + dxNorm
            aLine.y2Norm = item.startY2Norm! + dyNorm
          } else if (item.targetType === 'x2y1') {
            aLine.x2Norm = item.startX2Norm! + dxNorm
            aLine.y1Norm = item.startY1Norm! + dyNorm
          } else {
            aLine.x1Norm = item.startX1Norm! + dxNorm
            aLine.y1Norm = item.startY1Norm! + dyNorm
            aLine.x2Norm = item.startX2Norm! + dxNorm
            aLine.y2Norm = item.startY2Norm! + dyNorm
          }
          touchedSvgs.add(item.svg)
        } else if (item.kind === 'dot' && item.dotIdx !== undefined) {
          const smpDoc = getPlotSmpDoc(item.svg)
          const raw = smpDoc?.legendRawObjects?.[item.dotIdx]
          if (!smpDoc || !raw || raw.lines.length === 0) continue
          const widthPx = parseFloat(item.svg.style.width) || 500
          const heightPx = parseFloat(item.svg.style.height) || 350
          const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
          const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
          const scaleX = plotW / ((smpDoc.width || 10000) / 100)
          const scaleY = plotH / ((smpDoc.height || 10000) / 100)
          const nextXMm = isMultiItemDrag
            ? (item.startDotX100 ?? 0) / 100 + groupDx / scaleX
            : snapMmX((item.startDotX100 ?? 0) / 100 + dx / scaleX)
          const nextYMm = isMultiItemDrag
            ? (item.startDotY100 ?? 0) / 100 + groupDy / scaleY
            : snapMmY((item.startDotY100 ?? 0) / 100 + dy / scaleY)
          const parts = raw.lines[0].trim().split(/\s+/)
          parts[0] = String(Math.round(nextXMm * 100))
          parts[1] = String(Math.round(nextYMm * 100))
          raw.lines[0] = parts.join(' ')
          touchedSvgs.add(item.svg)
        } else if (item.kind === 'figure' && item.figureIdx !== undefined) {
          const smpDoc = getPlotSmpDoc(item.svg)
          const fig = smpDoc?.figures?.[item.figureIdx]
          if (!smpDoc || !fig) continue
          const widthPx = parseFloat(item.svg.style.width) || 500
          const heightPx = parseFloat(item.svg.style.height) || 350
          const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
          const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
          const scaleX = plotW / ((smpDoc.width || 10000) / 100)
          const scaleY = plotH / ((smpDoc.height || 10000) / 100)
          const nextXMm = isMultiItemDrag
            ? (item.startFigXMm ?? 0) + groupDx / scaleX
            : snapMmX((item.startFigXMm ?? 0) + dx / scaleX)
          const nextYMm = isMultiItemDrag
            ? (item.startFigYMm ?? 0) + groupDy / scaleY
            : snapMmY((item.startFigYMm ?? 0) + dy / scaleY)
          fig.xMm = Number(nextXMm.toFixed(2))
          fig.yMm = Number(nextYMm.toFixed(2))
          touchedSvgs.add(item.svg)
        }
      }

      if (liveLegendDrag) {
        const titleOverlayEl = getCachedTitleOverlay()
        if (titleOverlayEl && titleOverlayEl.style.display !== 'none') {
          const legendItem = dragRef.items.find((it) => it.kind === 'legend')
          if (legendItem) {
            const widthPx = parseFloat(legendItem.svg.style.width) || 500
            const heightPx = parseFloat(legendItem.svg.style.height) || 350
            const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
            const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
            const smpDoc = getPlotSmpDoc(legendItem.svg)
            const docWidthMm = ((smpDoc?.width || 10000) / 100) || 100
            const docHeightMm = ((smpDoc?.height || 10000) / 100) || 100
            const posXEl = titleOverlayEl.querySelector<HTMLInputElement>('#titlePosX')
            const posYEl = titleOverlayEl.querySelector<HTMLInputElement>('#titlePosY')
            const effDx = dragRef.lastDx ?? groupDx
            const effDy = dragRef.lastDy ?? groupDy
            if (posXEl) {
              posXEl.value = String(Math.round((((legendItem.startXNorm! + (effDx / plotW) * 10000) / 10000) * docWidthMm)))
            }
            if (posYEl) {
              posYEl.value = String(Math.round((((legendItem.startYNorm! + (effDy / plotH) * 10000) / 10000) * docHeightMm)))
            }
          }
        }
      } else {
        const firstLegend = dragRef.items.find((it) => it.kind === 'legend')
        const firstAnnotation = dragRef.items.find((it) => it.kind === 'annotation')
        const legendSync = firstLegend ? { svg: firstLegend.svg, itemIdx: firstLegend.itemIdx! } : null
        const annotationSync = firstAnnotation
          ? { svg: firstAnnotation.svg, annotationIdx: firstAnnotation.annotationIdx! }
          : null

        for (const svg of touchedSvgs) {
          schedulePlotVisualSync(svg, legendSync, annotationSync)
        }
      }
      return
    }

    if (!activeDrag) return
    const { svg, dir, startX, startY, startLeft, startTop, startWidth, startHeight } = activeDrag
    const zoom = getCanvasZoom()
    const dx = (clientX - startX) / zoom
    const dy = (clientY - startY) / zoom
    let newLeft = startLeft
    let newTop = startTop
    let newWidth = startWidth
    let newHeight = startHeight

    const margin = PLOT_MARGIN
    const minPlotW = 50
    const minPlotH = 50

    const startPlotW = startWidth - margin.l - margin.r
    const startPlotH = startHeight - margin.t - margin.b

    const edgeX = dir.includes('right') ? 'r' : dir.includes('left') ? 'l' : null
    const edgeY = dir.includes('bottom') ? 'b' : dir.includes('top') ? 't' : null
    const rawFrame = {
      l: startLeft + margin.l + (edgeX === 'l' ? dx : 0),
      t: startTop + margin.t + (edgeY === 't' ? dy : 0),
      r: startLeft + margin.l + startPlotW + (edgeX === 'r' ? dx : 0),
      b: startTop + margin.t + startPlotH + (edgeY === 'b' ? dy : 0),
    }
    const targets = getResizeSnapTargets(activeDrag)
    const edgeSnap = altKey ? { x: null, y: null } : snapResizeEdges(targets, rawFrame, edgeX, edgeY)
    if (altKey) clearSnapGuides()
    const snapEdgeX = (v: number) => edgeSnap.x ?? (altKey ? v : snapToCanvasGrid(v))
    const snapEdgeY = (v: number) => edgeSnap.y ?? (altKey ? v : snapToCanvasGrid(v))

    if (dir.includes('right')) {
      const rawRight = startLeft + margin.l + startPlotW + dx
      const snappedRight = snapEdgeX(rawRight)
      const currentLeftFrame = startLeft + margin.l
      const newPlotW = Math.max(minPlotW, snappedRight - currentLeftFrame)
      newWidth = newPlotW + margin.l + margin.r
    }

    if (dir.includes('left')) {
      const rawLeftFrame = startLeft + margin.l + dx
      const snappedLeftFrame = snapEdgeX(rawLeftFrame)
      const currentRightFrame = startLeft + margin.l + startPlotW
      newLeft = snappedLeftFrame - margin.l
      const newPlotW = Math.max(minPlotW, currentRightFrame - snappedLeftFrame)
      newWidth = newPlotW + margin.l + margin.r
    }

    if (dir.includes('bottom')) {
      const rawBottom = startTop + margin.t + startPlotH + dy
      const snappedBottom = snapEdgeY(rawBottom)
      const currentTopFrame = startTop + margin.t
      const newPlotH = Math.max(minPlotH, snappedBottom - currentTopFrame)
      newHeight = newPlotH + margin.t + margin.b
    }

    if (dir.includes('top')) {
      const rawTopFrame = startTop + margin.t + dy
      const snappedTopFrame = snapEdgeY(rawTopFrame)
      const currentBottomFrame = startTop + margin.t + startPlotH
      newTop = snappedTopFrame - margin.t
      const newPlotH = Math.max(minPlotH, currentBottomFrame - snappedTopFrame)
      newHeight = newPlotH + margin.t + margin.b
    }

    pendingResizeGeom = { svg, left: newLeft, top: newTop, width: newWidth, height: newHeight }
    if (rafId === null) {
      rafId = requestAnimationFrame(() => applyResizeFrame())
    }
  }

  const handleDragEnd = () => {
    let wasDragging = false
    clearSnapGuides()
    if (getActiveTransDrag()) {
      endTransDrag()
      wasDragging = true
    }

    if (activeGroupDrag) {
      const dragRef = activeGroupDrag

      const liveLegendDrag =
        dragRef.items.some((it) => it.kind === 'legend') &&
        dragRef.items.every((it) => it.kind === 'legend' || it.kind === 'plot')
      if (liveLegendDrag) {
        const committedSvgs = new Set<SVGSVGElement>()
        for (const item of dragRef.items) {
          if (item.kind !== 'legend') continue
          const smpDoc = getPlotSmpDoc(item.svg)
          const legendItem = smpDoc?.legendItems[item.itemIdx!]
          if (!smpDoc || !legendItem) continue
          const widthPx = parseFloat(item.svg.style.width) || 500
          const heightPx = parseFloat(item.svg.style.height) || 350
          const plotW = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
          const plotH = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)
          legendItem.xNorm = Math.round(item.startXNorm! + ((dragRef.lastDx ?? 0) / plotW) * 10000)
          legendItem.yNorm = Math.round(item.startYNorm! + ((dragRef.lastDy ?? 0) / plotH) * 10000)
          committedSvgs.add(item.svg)
        }
        const firstLegend = dragRef.items.find((it) => it.kind === 'legend')
        for (const svg of committedSvgs) {
          updatePlotVisual(svg)
          const titleOverlayEl = getCachedTitleOverlay()
          if (titleOverlayEl && titleOverlayEl.style.display !== 'none' && firstLegend) {
            showTitleDialog(titleOverlayEl, firstLegend.itemIdx!, svg)
          }
        }
      }

      activeGroupDrag = null
      document.body.style.userSelect = ''
      wasDragging = true
    }

    if (activeDrag) {
      const dragRef = activeDrag
      activeDrag = null
      document.body.style.userSelect = ''
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      if (pendingResizeGeom) {
        applyResizeFrame(dragRef)
      } else {
        const ds = svgDataMap.get(dragRef.svg)
        if (ds) {
          const w = parseFloat(dragRef.svg.style.width) || dragRef.svg.getBoundingClientRect().width
          const h = parseFloat(dragRef.svg.style.height) || dragRef.svg.getBoundingClientRect().height
          drawPlot(dragRef.svg, ds, w, h)
        }
      }
      wasDragging = true
    }

    if (wasDragging) {
      onDragCommit?.()
    }
  }

  document.addEventListener('mousemove', (e: MouseEvent) => {
    if (activePointerId === null) handleDragMove(e.clientX, e.clientY, e.shiftKey, e.altKey)
  })

  document.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (activePointerId === null && e.touches.length === 1 && (getActiveTransDrag() || activeGroupDrag || activeDrag)) {
        if (e.cancelable) e.preventDefault()
        const touch = e.touches[0]
        handleDragMove(touch.clientX, touch.clientY, e.shiftKey)
      }
    },
    { passive: false }
  )

  document.addEventListener('mouseup', () => {
    if (activePointerId === null) handleDragEnd()
  })

  document.addEventListener('touchend', () => {
    if (activePointerId === null) handleDragEnd()
  })

  document.addEventListener('touchcancel', () => {
    if (activePointerId === null) handleDragEnd()
  })

  document.addEventListener('pointerdown', (e: PointerEvent) => {
    if (isTrimmingMode() || isMaskingMode() || isReadValueMode() || isPropertyTabMode() || isShapeDrawing()) return
    const target = e.target as SVGElement
    const dir = target.getAttribute('data-dir')
    const svg = target.closest<SVGSVGElement>('.plot-svg')
    if (!dir || !svg) return
    if (dir === 'move') {
      startGroupDrag(e.clientX, e.clientY)
    } else {
      startPlotDrag(svg, dir, e.clientX, e.clientY)
    }
    activePointerId = e.pointerId
    capturedSvg = svg
    try {
      svg.setPointerCapture(e.pointerId)
    } catch {
    }
    e.preventDefault()
    e.stopPropagation()
  })

  document.addEventListener('pointermove', (e: PointerEvent) => {
    if (activePointerId !== null && e.pointerId === activePointerId) {
      handleDragMove(e.clientX, e.clientY, e.shiftKey, e.altKey)
    }
  })

  document.addEventListener('pointerup', (e: PointerEvent) => {
    if (activePointerId !== null && e.pointerId === activePointerId) {
      handleDragEnd()
      releaseCapturedPointer()
    }
  })

  document.addEventListener('pointercancel', (e: PointerEvent) => {
    if (activePointerId !== null && e.pointerId === activePointerId) {
      handleDragEnd()
      releaseCapturedPointer()
    }
  })
}