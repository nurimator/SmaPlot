import { createOverlayEl, createSVGElement } from './svg.ts'
import type { PlotRenderContext } from './svg.ts'
import { getPlotOverlay } from './state.ts'
import { isMaskingMode, isReadValueMode, isTrimmingMode } from './modes.ts'
import {
  getSelectedObjects,
  isObjectSelected,
  setObjectSelection,
  setSelectedAnnotationIndex,
  setSelectedLegendIndex,
  setSelectedPlotSvg,
  toggleObjectSelection,
} from './selection.ts'
import type { SelectableObject } from './selection.ts'
import { isPropertyTabMode } from './transform.ts'
import { buildGroupDragItems, capturePointerForDrag, setActiveGroupDrag, startGroupDrag } from './drag.ts'
import { updatePlotVisual } from './drawPlot.ts'
import { showArrowDialog } from './../ArrowDialog.ts'
import { showRectangleDialog } from './../RectangleDialog.ts'
import { DOT_LINE_CODE_TO_NAME, dotLogBrushToName, showDotDialog } from './../DotDialog.ts'
import { showFigureDialog } from './../FigureDialog.ts'
import { createSeriesSymbol, getLineDashArray, resolveBrushFill } from './symbols.ts'
import { SYM_CODE_TO_PLOT } from '../../utils/smpMarkerCodes.ts'
import { bgrToHex } from '../../utils/smpParser.ts'
import { getAppSettings } from '../../utils/appSettings.ts'
import { pushUndoState } from '../../utils/undoManager.ts'
import { applySnap, clearSnapGuides, createInPlotSnap, registerAnnotationBox, resetAnnotationBoxes } from './snapping.ts'

const HEAD_OUTLINE_PX = 0.02

type AnnotationDragTarget = 'start' | 'end' | 'line' | 'x1y2' | 'x2y1'
type AxisLock = { x: boolean; y: boolean }
type MoveMmHandler = (dxMm: number, dyMm: number, altKey: boolean, liveEl: SVGElement | null, lock: AxisLock) => { dxPx: number; dyPx: number }

function snapMmVal(val: number, altKey: boolean): number {
  if (altKey) return val
  const step = getAppSettings().snapMm
  return step > 0 ? Math.round(val / step) * step : val
}

function objOverlayTag(selObj: SelectableObject): string {
  return `${selObj.kind}:${selObj.dotIdx ?? ''}:${selObj.figureIdx ?? ''}`
}

let lastObjClickTime = 0
let lastObjClickTag = ''
let lastObjClickSvg: SVGSVGElement | null = null

function wireSelectableObjectDrag(
  el: Element,
  svg: SVGSVGElement,
  selObj: SelectableObject,
  scaleX: number,
  scaleY: number,
  onMoveMm: MoveMmHandler,
  onDblClick: () => void
): void {
  ;(el as HTMLElement | SVGElement).style.cursor = 'move'
  el.addEventListener('pointerdown', (ev) => {
    const e = ev as PointerEvent
    if (e.button !== 0) return
    if (isTrimmingMode() || isMaskingMode() || isReadValueMode() || isPropertyTabMode()) return
    e.stopPropagation()

    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      e.preventDefault()
      toggleObjectSelection(selObj)
      return
    }

    const tag = objOverlayTag(selObj)
    const now = Date.now()
    if (lastObjClickSvg === svg && lastObjClickTag === tag && now - lastObjClickTime < 400) {
      lastObjClickTime = 0
      lastObjClickTag = ''
      lastObjClickSvg = null
      e.preventDefault()
      onDblClick()
      return
    }
    lastObjClickTime = now
    lastObjClickTag = tag
    lastObjClickSvg = svg

    const alreadySelected = isObjectSelected(selObj)
    if (!alreadySelected) {
      setObjectSelection([selObj])
    } else if (getSelectedObjects().length > 1) {
      e.preventDefault()
      startGroupDrag(e.clientX, e.clientY)
      return
    }

    const rect = svg.getBoundingClientRect()
    const svgW = svg.clientWidth || parseFloat(svg.style.width) || 400
    const svgH = svg.clientHeight || parseFloat(svg.style.height) || 300
    const pxScaleX = rect.width > 0 ? svgW / rect.width : 1
    const pxScaleY = rect.height > 0 ? svgH / rect.height : 1
    const startX = e.clientX
    const startY = e.clientY
    let moved = false

    const liveEl = svg.querySelector<SVGElement>(`[data-obj-tag="${tag}"]`)
    const snapKey = selObj.kind === 'dot' ? `dot:${selObj.dotIdx}` : selObj.kind === 'figure' ? `figure:${selObj.figureIdx}` : ''
    const snapCtx = snapKey ? createInPlotSnap(svg, [snapKey]) : null
    const ov = getPlotOverlay(svg)
    const ovEls = Array.from(ov.querySelectorAll<HTMLElement>(`[data-obj-tag="${tag}"]`)).map((node) => ({
      node,
      left: parseFloat(node.style.left) || 0,
      top: parseFloat(node.style.top) || 0,
    }))

    const onMove = (moveEv: PointerEvent) => {
      let dxPx = (moveEv.clientX - startX) * pxScaleX
      let dyPx = (moveEv.clientY - startY) * pxScaleY
      if (!moved && Math.hypot(dxPx, dyPx) < 3) return
      moved = true
      const lock: AxisLock = { x: false, y: false }
      if (snapCtx && !moveEv.altKey) {
        const r = applySnap(snapCtx, dxPx, dyPx)
        dxPx = r.dx
        dyPx = r.dy
        lock.x = r.lockX
        lock.y = r.lockY
      } else {
        clearSnapGuides()
      }
      const applied = onMoveMm(dxPx / scaleX, dyPx / scaleY, moveEv.altKey, liveEl, lock)
      for (const item of ovEls) {
        item.node.style.left = `${item.left + applied.dxPx}px`
        item.node.style.top = `${item.top + applied.dyPx}px`
      }
    }

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', cleanup)
      window.removeEventListener('pointercancel', cleanup)
      clearSnapGuides()
      if (moved) {
        updatePlotVisual(svg)
        pushUndoState()
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', cleanup)
    window.addEventListener('pointercancel', cleanup)
  })
}

function appendTransformHandles(
  svg: SVGSVGElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  selObj: SelectableObject,
  scaleX: number,
  scaleY: number,
  onMoveMm: MoveMmHandler,
  onCornerDrag: (corner: 'nw' | 'ne' | 'sw' | 'se', dxMm: number, dyMm: number, shiftKey: boolean) => void,
  onDblClick: () => void
): void {
  const ov = getPlotOverlay(svg)
  const tag = objOverlayTag(selObj)

  const highlightEl = createOverlayEl('ov-box-multi')
  highlightEl.setAttribute('data-obj-tag', tag)
  highlightEl.style.left = `${boxX}px`
  highlightEl.style.top = `${boxY}px`
  highlightEl.style.width = `${Math.max(4, boxW)}px`
  highlightEl.style.height = `${Math.max(4, boxH)}px`
  wireSelectableObjectDrag(highlightEl, svg, selObj, scaleX, scaleY, onMoveMm, onDblClick)
  ov.appendChild(highlightEl)

  const corners: Array<{ id: 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number; cursor: string }> = [
    { id: 'nw', x: boxX, y: boxY, cursor: 'nwse-resize' },
    { id: 'ne', x: boxX + boxW, y: boxY, cursor: 'nesw-resize' },
    { id: 'sw', x: boxX, y: boxY + boxH, cursor: 'nesw-resize' },
    { id: 'se', x: boxX + boxW, y: boxY + boxH, cursor: 'nwse-resize' },
  ]

  for (const c of corners) {
    const hEl = createOverlayEl('ov-box-corner')
    hEl.setAttribute('data-obj-tag', tag)
    hEl.style.left = `${c.x}px`
    hEl.style.top = `${c.y}px`
    hEl.style.cursor = c.cursor
    hEl.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return
      if (isTrimmingMode() || isMaskingMode() || isReadValueMode() || isPropertyTabMode()) return
      e.stopPropagation()
      e.preventDefault()

      const rect = svg.getBoundingClientRect()
      const svgW = svg.clientWidth || parseFloat(svg.style.width) || 400
      const svgH = svg.clientHeight || parseFloat(svg.style.height) || 300
      const pxScaleX = rect.width > 0 ? svgW / rect.width : 1
      const pxScaleY = rect.height > 0 ? svgH / rect.height : 1
      const startX = e.clientX
      const startY = e.clientY
      let moved = false
      let resizeRafId: number | null = null
      let pendingResize: { dxMm: number; dyMm: number; shiftKey: boolean } | null = null

      const flushResize = () => {
        resizeRafId = null
        if (!pendingResize) return
        const p = pendingResize
        pendingResize = null
        onCornerDrag(c.id, p.dxMm, p.dyMm, p.shiftKey)
      }

      const onMove = (ev: PointerEvent) => {
        const dxPx = (ev.clientX - startX) * pxScaleX
        const dyPx = (ev.clientY - startY) * pxScaleY
        if (!moved && Math.hypot(dxPx, dyPx) < 2) return
        moved = true
        pendingResize = { dxMm: dxPx / scaleX, dyMm: dyPx / scaleY, shiftKey: ev.shiftKey }
        if (resizeRafId === null) {
          resizeRafId = requestAnimationFrame(flushResize)
        }
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', cleanup)
        window.removeEventListener('pointercancel', cleanup)
        if (resizeRafId !== null) {
          cancelAnimationFrame(resizeRafId)
          resizeRafId = null
        }
        if (pendingResize) flushResize()
        if (moved) {
          updatePlotVisual(svg)
          pushUndoState()
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', cleanup)
      window.addEventListener('pointercancel', cleanup)
    })
    ov.appendChild(hEl)
  }
}

// figures
export function renderFigureObjects(ctx: PlotRenderContext): void {
  const { svg, smpDoc, margin, scaleX, scaleY } = ctx
  const figures = smpDoc?.figures || []
  if (figures.length === 0) return
  const svgLeft = parseFloat(svg.style.left) || 0
  const svgTop = parseFloat(svg.style.top) || 0

  figures.forEach((fig, figIdx) => {
    if (!fig.dataUrl || fig.widthMm <= 0 || fig.heightMm <= 0) return
    const x = fig.absolutePos ? fig.xMm * scaleX - svgLeft : margin.l + fig.xMm * scaleX
    const y = fig.absolutePos ? fig.yMm * scaleY - svgTop : margin.t + fig.yMm * scaleY
    const w = Math.max(4, fig.widthMm * scaleX)
    const h = Math.max(4, fig.heightMm * scaleY)

    const img = createSVGElement('image')
    img.setAttribute('href', fig.dataUrl)
    img.setAttribute('x', String(x))
    img.setAttribute('y', String(y))
    img.setAttribute('width', String(w))
    img.setAttribute('height', String(h))
    img.setAttribute('preserveAspectRatio', 'none')
    img.setAttribute('class', 'smp-figure-obj')

    const selObj: SelectableObject = { kind: 'figure', svg, figureIdx: figIdx }
    img.setAttribute('data-obj-tag', objOverlayTag(selObj))
    const origX = fig.xMm
    const origY = fig.yMm
    const origW = fig.widthMm
    const origH = fig.heightMm
    const aspect = fig.aspectRatio || (origW / Math.max(0.1, origH))

    const onMove: MoveMmHandler = (dxMm, dyMm, altKey, liveEl, lock) => {
      const nextX = snapMmVal(origX + dxMm, altKey || lock.x)
      const nextY = snapMmVal(origY + dyMm, altKey || lock.y)
      fig.xMm = Number(nextX.toFixed(2))
      fig.yMm = Number(nextY.toFixed(2))
      const nx = fig.absolutePos ? fig.xMm * scaleX - svgLeft : margin.l + fig.xMm * scaleX
      const ny = fig.absolutePos ? fig.yMm * scaleY - svgTop : margin.t + fig.yMm * scaleY
      const target = liveEl || img
      target.setAttribute('x', String(nx))
      target.setAttribute('y', String(ny))
      return { dxPx: nx - x, dyPx: ny - y }
    }
    const onDblClick = () => {
      const figOverlay = document.querySelector<HTMLElement>('#figureOverlay')
      if (figOverlay) showFigureDialog(figOverlay, figIdx, svg)
    }

    wireSelectableObjectDrag(img, svg, selObj, scaleX, scaleY, onMove, onDblClick)
    svg.appendChild(img)

    if (isObjectSelected(selObj)) {
      appendTransformHandles(
        svg,
        x,
        y,
        w,
        h,
        selObj,
        scaleX,
        scaleY,
        onMove,
        (corner, dxMm, dyMm, shiftKey) => {
          let nx = origX
          let ny = origY
          let nw = origW
          let nh = origH
          if (corner === 'se') {
            nw = Math.max(2, origW + dxMm)
            nh = shiftKey ? Math.max(2, nw / aspect) : Math.max(2, origH + dyMm)
          } else if (corner === 'sw') {
            nw = Math.max(2, origW - dxMm)
            nx = origX + (origW - nw)
            nh = shiftKey ? Math.max(2, nw / aspect) : Math.max(2, origH + dyMm)
          } else if (corner === 'ne') {
            nw = Math.max(2, origW + dxMm)
            nh = shiftKey ? Math.max(2, nw / aspect) : Math.max(2, origH - dyMm)
            ny = origY + (origH - nh)
          } else {
            nw = Math.max(2, origW - dxMm)
            nx = origX + (origW - nw)
            nh = shiftKey ? Math.max(2, nw / aspect) : Math.max(2, origH - dyMm)
            ny = origY + (origH - nh)
          }
          fig.xMm = Number(nx.toFixed(2))
          fig.yMm = Number(ny.toFixed(2))
          fig.widthMm = Number(nw.toFixed(2))
          fig.heightMm = Number(nh.toFixed(2))
          updatePlotVisual(svg)
        },
        onDblClick
      )
    }
  })
}

// dots
export function renderDotObjects(ctx: PlotRenderContext): void {
  const { svg, smpDoc, margin, scaleX, scaleY } = ctx
  const rawObjs = smpDoc?.legendRawObjects || []
  rawObjs.forEach((obj, rawIdx) => {
    if (obj.legendType !== 9 || obj.lines.length === 0) return
    const t = obj.lines[0].trim().split(/\s+/).map((v) => parseFloat(v))
    if (t.length < 9 || !Number.isFinite(t[0]) || !Number.isFinite(t[1])) return
    const plotType = SYM_CODE_TO_PLOT[Math.round(t[2])] || 'no_dot'
    const lineCode = Math.round(t[5] || 0)
    const lineType = DOT_LINE_CODE_TO_NAME[lineCode] || 'no_line'
    const lengthMm = Math.max(0, (t[4] || 0) / 100)
    if (plotType === 'no_dot' && (lineType === 'no_line' || lengthMm <= 0)) return

    const cx = margin.l + (t[0] / 100) * scaleX
    const cy = margin.t + (t[1] / 100) * scaleY
    const radius = ((t[6] || 300) / 100) * (scaleX / 2)
    const strokePx = Math.max(0.4, ((t[3] || 40) / 100) * scaleX)
    const lineColor = bgrToHex(Math.max(0, t[7] || 0))
    const dotColor = bgrToHex(Math.max(0, t[8] || 0))
    const pitchPx = Math.max(0.5, ((t[9] || 300) / 100) * scaleX)
    const lbStyle = t.length > 10 && Number.isFinite(t[10]) ? t[10] : 0
    const paintColor = t.length > 11 && Number.isFinite(t[11]) ? bgrToHex(Math.max(0, t[11])) : '#ffffff'
    const lbHatch = t.length > 12 && Number.isFinite(t[12]) ? t[12] : 5
    const fill = resolveBrushFill(svg, dotLogBrushToName(lbStyle, lbHatch, paintColor), paintColor, dotColor)

    const g = createSVGElement('g')
    g.setAttribute('class', 'smp-dot-obj')

    if (lineType !== 'no_line' && lengthMm > 0) {
      const halfLen = (lengthMm * scaleX) / 2
      const line = createSVGElement('line')
      line.setAttribute('x1', String(cx - halfLen))
      line.setAttribute('y1', String(cy))
      line.setAttribute('x2', String(cx + halfLen))
      line.setAttribute('y2', String(cy))
      line.setAttribute('stroke', lineColor)
      line.setAttribute('stroke-width', String(strokePx))
      const dash = getLineDashArray(lineType, strokePx, pitchPx)
      if (dash !== 'none') line.setAttribute('stroke-dasharray', dash)
      g.appendChild(line)
    }

    if (plotType !== 'no_dot') {
      const symbol = createSeriesSymbol(plotType, cx, cy, radius, dotColor, fill, strokePx)
      if (symbol) g.appendChild(symbol)
    }

    const boxW = Math.max(radius * 2 + 6, lineType !== 'no_line' ? lengthMm * scaleX + 6 : 0, 14)
    const boxH = Math.max(radius * 2 + 6, 14)
    const hit = createSVGElement('rect')
    hit.setAttribute('x', String(cx - boxW / 2))
    hit.setAttribute('y', String(cy - boxH / 2))
    hit.setAttribute('width', String(boxW))
    hit.setAttribute('height', String(boxH))
    hit.setAttribute('fill', 'transparent')
    g.appendChild(hit)

    const selObj: SelectableObject = { kind: 'dot', svg, dotIdx: rawIdx }
    g.setAttribute('data-obj-tag', objOverlayTag(selObj))
    const origX100 = t[0]
    const origY100 = t[1]
    const origSize100 = t[6] || 300
    const origLen100 = t[4] || 0

    const onMove: MoveMmHandler = (dxMm, dyMm, altKey, liveEl, lock) => {
      const nextXMm = snapMmVal(origX100 / 100 + dxMm, altKey || lock.x)
      const nextYMm = snapMmVal(origY100 / 100 + dyMm, altKey || lock.y)
      const parts = obj.lines[0].trim().split(/\s+/)
      parts[0] = String(Math.round(nextXMm * 100))
      parts[1] = String(Math.round(nextYMm * 100))
      obj.lines[0] = parts.join(' ')
      const appliedDxPx = (nextXMm - origX100 / 100) * scaleX
      const appliedDyPx = (nextYMm - origY100 / 100) * scaleY
      ;(liveEl || g).setAttribute('transform', `translate(${appliedDxPx.toFixed(2)}, ${appliedDyPx.toFixed(2)})`)
      return { dxPx: appliedDxPx, dyPx: appliedDyPx }
    }
    const onDblClick = () => {
      const dotOverlay = document.querySelector<HTMLElement>('#dotOverlay')
      if (dotOverlay) showDotDialog(dotOverlay, rawIdx, svg)
    }

    wireSelectableObjectDrag(g, svg, selObj, scaleX, scaleY, onMove, onDblClick)
    svg.appendChild(g)

    if (isObjectSelected(selObj)) {
      appendTransformHandles(
        svg,
        cx - boxW / 2,
        cy - boxH / 2,
        boxW,
        boxH,
        selObj,
        scaleX,
        scaleY,
        onMove,
        (corner, dxMm, dyMm) => {
          const sxSign = corner === 'ne' || corner === 'se' ? 1 : -1
          const sySign = corner === 'sw' || corner === 'se' ? 1 : -1
          const deltaMm = (sxSign * dxMm + sySign * dyMm)
          const nextSize = Math.max(50, Math.round(origSize100 + deltaMm * 100))
          const parts = obj.lines[0].trim().split(/\s+/)
          parts[6] = String(nextSize)
          if (lineType !== 'no_line' && origLen100 > 0) {
            parts[4] = String(Math.max(100, Math.round(origLen100 + sxSign * dxMm * 200)))
          }
          obj.lines[0] = parts.join(' ')
          updatePlotVisual(svg)
        },
        onDblClick
      )
    }
  })
}

let lastAnnotationClickTime = 0
let lastAnnotationClickKey = ''

export function renderAnnotations(ctx: PlotRenderContext): void {
  const { svg, smpDoc, margin, scaleX, scaleY, sx, sy, su, sr } = ctx

  const annotationLines = smpDoc?.annotationLines || []
  resetAnnotationBoxes(svg)
  annotationLines.forEach((aLine, aIdx) => {
    let x1: number, y1: number, x2: number, y2: number

    if (aLine.unitX === 'xa') {
      x1 = sx(aLine.x1Norm)
      x2 = sx(aLine.x2Norm)
    } else if (aLine.unitX === 'ua') {
      x1 = su(aLine.x1Norm)
      x2 = su(aLine.x2Norm)
    } else {
      x1 = margin.l + aLine.x1Norm * scaleX
      x2 = margin.l + aLine.x2Norm * scaleX
    }

    if (aLine.unitY === 'ya') {
      y1 = sy(aLine.y1Norm)
      y2 = sy(aLine.y2Norm)
    } else if (aLine.unitY === 'ra') {
      y1 = sr(aLine.y1Norm)
      y2 = sr(aLine.y2Norm)
    } else {
      y1 = margin.t + aLine.y1Norm * scaleY
      y2 = margin.t + aLine.y2Norm * scaleY
    }
    registerAnnotationBox(svg, aIdx, x1, y1, x2, y2)

    const isSelected = isObjectSelected({ kind: 'annotation', svg, annotationIdx: aIdx })

    const handleMouseDown = (targetType: AnnotationDragTarget) => (e: PointerEvent) => {
      if (e.button !== 0) return
      if (isTrimmingMode() || isMaskingMode() || isReadValueMode() || isPropertyTabMode()) return
      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        e.preventDefault()
        e.stopPropagation()
        toggleObjectSelection({ kind: 'annotation', svg, annotationIdx: aIdx })
        return
      }
      const wasSelected = isObjectSelected({ kind: 'annotation', svg, annotationIdx: aIdx })

      if (!wasSelected) {
        return
      }

      const now = Date.now()
      const clickKey = `annot-${aIdx}`
      if (lastAnnotationClickKey === clickKey && now - lastAnnotationClickTime < 450) {
        lastAnnotationClickTime = 0
        lastAnnotationClickKey = ''
        e.stopPropagation()
        e.preventDefault()
        setSelectedPlotSvg(svg)
        setSelectedAnnotationIndex(aIdx)
        setSelectedLegendIndex(-1)
        updatePlotVisual(svg)
        if (isRect) {
          const rectOverlayEl = document.querySelector<HTMLElement>('#rectangleOverlay')
          if (rectOverlayEl) showRectangleDialog(rectOverlayEl, aIdx, svg)
        } else {
          const arrowOverlayEl = document.querySelector<HTMLElement>('#arrowOverlay')
          if (arrowOverlayEl) showArrowDialog(arrowOverlayEl, aIdx, svg)
        }
        return
      }
      lastAnnotationClickTime = now
      lastAnnotationClickKey = clickKey

      e.stopPropagation()
      setSelectedPlotSvg(svg)
      setSelectedAnnotationIndex(aIdx)
      setSelectedLegendIndex(-1)
      updatePlotVisual(svg)

      const selection = getSelectedObjects()
      if (selection.length > 1) {
        setActiveGroupDrag({
          items: buildGroupDragItems(selection).map((it) =>
            it.kind === 'annotation' && it.svg === svg && it.annotationIdx === aIdx ? { ...it, targetType } : it
          ),
          startX: e.clientX,
          startY: e.clientY,
        })
        capturePointerForDrag(e.pointerId, svg)
        document.body.style.userSelect = 'none'
        return
      }

      setActiveGroupDrag({
        items: [
          {
            kind: 'annotation',
            svg,
            annotationIdx: aIdx,
            targetType,
            startX1Norm: aLine.x1Norm,
            startY1Norm: aLine.y1Norm,
            startX2Norm: aLine.x2Norm,
            startY2Norm: aLine.y2Norm,
          },
        ],
        startX: e.clientX,
        startY: e.clientY,
      })
      capturePointerForDrag(e.pointerId, svg)
      document.body.style.userSelect = 'none'
    }

    const isRect = aLine.shape === 'rectangle' || aLine.shape === 'rect' || aLine.rawType === '3'

    if (isRect) {
      const rx1 = Math.min(x1, x2)
      const ry1 = Math.min(y1, y2)
      const rw = Math.max(1, Math.abs(x2 - x1))
      const rh = Math.max(1, Math.abs(y2 - y1))

      const shadeDepth = aLine.shadeDepth ?? 0
      if (shadeDepth > 0) {
        const shadePx = shadeDepth * scaleX
        const shadowElem = createSVGElement('rect')
        shadowElem.setAttribute('x', String(rx1 + shadePx))
        shadowElem.setAttribute('y', String(ry1 + shadePx))
        shadowElem.setAttribute('width', String(rw))
        shadowElem.setAttribute('height', String(rh))
        if (aLine.roundX) {
          const rxPx = aLine.roundX * scaleX
          shadowElem.setAttribute('rx', String(rxPx))
        }
        if (aLine.roundY) {
          const ryPx = aLine.roundY * scaleY
          shadowElem.setAttribute('ry', String(ryPx))
        }
        shadowElem.setAttribute('fill', aLine.shadeColor || '#000000')
        shadowElem.setAttribute('stroke', 'none')
        shadowElem.setAttribute('pointer-events', 'all')
        shadowElem.style.cursor = 'pointer'
        shadowElem.addEventListener('pointerdown', handleMouseDown('line'))
        shadowElem.addEventListener('dblclick', (e: MouseEvent) => {
          e.stopPropagation()
          e.preventDefault()
          setSelectedPlotSvg(svg)
          setSelectedAnnotationIndex(aIdx)
          setSelectedLegendIndex(-1)
          updatePlotVisual(svg)
          const rectOverlayEl = document.querySelector<HTMLElement>('#rectangleOverlay')
          if (rectOverlayEl) {
            showRectangleDialog(rectOverlayEl, aIdx, svg)
          }
        })
        svg.appendChild(shadowElem)
      }

      const rectElem = createSVGElement('rect')
      rectElem.setAttribute('x', String(rx1))
      rectElem.setAttribute('y', String(ry1))
      rectElem.setAttribute('width', String(rw))
      rectElem.setAttribute('height', String(rh))
      if (aLine.roundX) {
        const rxPx = aLine.roundX * scaleX
        rectElem.setAttribute('rx', String(rxPx))
      }
      if (aLine.roundY) {
        const ryPx = aLine.roundY * scaleY
        rectElem.setAttribute('ry', String(ryPx))
      }
      rectElem.setAttribute('fill', aLine.faceColor && aLine.faceColor !== 'none' ? aLine.faceColor : 'transparent')
      rectElem.setAttribute('stroke', aLine.shadeColor || aLine.color || '#000000')
      const aWidthMm = aLine.thickness || aLine.width || 0.4
      rectElem.setAttribute('stroke-width', String(Math.max(0.4, Number((aWidthMm * scaleX).toFixed(2)))))
      rectElem.setAttribute('pointer-events', 'all')
      const rectDash = getLineDashArray(aLine.style, Math.max(0.4, Number((aWidthMm * scaleX).toFixed(2))), (aLine.pitch ?? 3) * scaleX)
      if (rectDash !== 'none') rectElem.setAttribute('stroke-dasharray', rectDash)
      rectElem.style.cursor = 'pointer'
      rectElem.addEventListener('pointerdown', handleMouseDown('line'))
      rectElem.addEventListener('dblclick', (e: MouseEvent) => {
        e.stopPropagation()
        e.preventDefault()
        setSelectedPlotSvg(svg)
        setSelectedAnnotationIndex(aIdx)
        setSelectedLegendIndex(-1)
        updatePlotVisual(svg)
        const rectOverlayEl = document.querySelector<HTMLElement>('#rectangleOverlay')
        if (rectOverlayEl) {
          showRectangleDialog(rectOverlayEl, aIdx, svg)
        }
      })
      svg.appendChild(rectElem)
    } else {
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.hypot(dx, dy)
      const aColor = aLine.color || '#000000'
      const aWidthMm = aLine.width ?? 0.4
      const aStrokeW = Math.max(0.4, Number((aWidthMm * scaleX).toFixed(2)))
      const aLineStyle = aLine.style || 'solid'

      const dashArray = getLineDashArray(aLineStyle, aStrokeW, (aLine.pitch ?? 3) * scaleX)

      const isMeasureLine = aLine.shape === 'measure_line' || aLine.rawType === '2'
      const mode = aLine.arrowMode !== undefined ? aLine.arrowMode : (
        aLine.shape === 'arrow_start' ? 2 :
        aLine.shape === 'arrow_both' ? 3 :
        aLine.shape === 'line' || isMeasureLine ? 0 :
        (aLine.shape === 'arrow' || aLine.arrowhead ? 1 : 0)
      )

      const handleArrowDblClick = (e: MouseEvent) => {
        e.stopPropagation()
        setSelectedPlotSvg(svg)
        setSelectedAnnotationIndex(aIdx)
        setSelectedLegendIndex(-1)
        updatePlotVisual(svg)
        const arrowOverlayEl = document.querySelector<HTMLElement>('#arrowOverlay')
        if (arrowOverlayEl) {
          showArrowDialog(arrowOverlayEl, aIdx, svg)
        }
      }

      if (isMeasureLine && len > 1e-4) {
        const ux = dx / len
        const uy = dy / len
        const px = -uy
        const py = ux
        const capLen = ((aLine.arrowhead ?? 5.0) * scaleX)

        const cap1_x1 = x1 - (capLen / 2) * px
        const cap1_y1 = y1 - (capLen / 2) * py
        const cap1_x2 = x1 + (capLen / 2) * px
        const cap1_y2 = y1 + (capLen / 2) * py

        const cap2_x1 = x2 - (capLen / 2) * px
        const cap2_y1 = y2 - (capLen / 2) * py
        const cap2_x2 = x2 + (capLen / 2) * px
        const cap2_y2 = y2 + (capLen / 2) * py

        const capPathD = `M${cap1_x1.toFixed(1)},${cap1_y1.toFixed(1)}L${cap1_x2.toFixed(1)},${cap1_y2.toFixed(1)}M${cap2_x1.toFixed(1)},${cap2_y1.toFixed(1)}L${cap2_x2.toFixed(1)},${cap2_y2.toFixed(1)}`
        const dimCaps = createSVGElement('path')
        dimCaps.setAttribute('d', capPathD)
        dimCaps.setAttribute('stroke', aColor)
        dimCaps.setAttribute('stroke-width', String(aStrokeW))
        dimCaps.setAttribute('fill', 'none')
        dimCaps.setAttribute('stroke-linecap', 'round')
        dimCaps.setAttribute('stroke-linejoin', 'round')
        dimCaps.style.cursor = 'pointer'
        dimCaps.addEventListener('pointerdown', handleMouseDown('line'))
        dimCaps.addEventListener('dblclick', handleArrowDblClick)
        svg.appendChild(dimCaps)

        const linePathD = `M${x1.toFixed(1)},${y1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}`
        const dimLine = createSVGElement('path')
        dimLine.setAttribute('d', linePathD)
        dimLine.setAttribute('stroke', aColor)
        dimLine.setAttribute('stroke-width', String(aStrokeW))
        dimLine.setAttribute('fill', 'none')
        dimLine.setAttribute('stroke-linecap', 'round')
        dimLine.setAttribute('stroke-linejoin', 'round')
        if (dashArray !== 'none') dimLine.setAttribute('stroke-dasharray', dashArray)
        dimLine.style.cursor = 'pointer'
        dimLine.addEventListener('pointerdown', handleMouseDown('line'))
        dimLine.addEventListener('dblclick', handleArrowDblClick)
        svg.appendChild(dimLine)
      } else if (len > 1e-4) {
        const ux = dx / len
        const uy = dy / len
        const px = -uy
        const py = ux

        const headLenPx = (aLine.arrowhead ?? 5.0) * scaleX
        const spreadVal = aLine.spread ?? 30
        const halfWidthPx = Math.abs(headLenPx * (spreadVal / 100) - (aWidthMm * scaleX) / 2)
        const shutPct = (aLine.shut !== undefined ? aLine.shut : 100) / 100
        const notchDist = headLenPx * shutPct

        let startX = x1
        let startY = y1
        let endX = x2
        let endY = y2

        if (mode === 1 || mode === 3) {
          const tipX = x2
          const tipY = y2
          const baseX = tipX - headLenPx * ux
          const baseY = tipY - headLenPx * uy
          const notchX = tipX - notchDist * ux
          const notchY = tipY - notchDist * uy
          const c1X = baseX + halfWidthPx * px
          const c1Y = baseY + halfWidthPx * py
          const c2X = baseX - halfWidthPx * px
          const c2Y = baseY - halfWidthPx * py

          const headElem = createSVGElement('path')
          headElem.setAttribute('d', `M${c1X.toFixed(1)},${c1Y.toFixed(1)}L${tipX.toFixed(1)},${tipY.toFixed(1)}L${c2X.toFixed(1)},${c2Y.toFixed(1)}L${notchX.toFixed(1)},${notchY.toFixed(1)}Z`)
          headElem.setAttribute('fill', aColor)
          headElem.setAttribute('stroke', aColor)
          headElem.setAttribute('stroke-width', String(HEAD_OUTLINE_PX))
          headElem.setAttribute('stroke-linejoin', 'miter')
          headElem.setAttribute('stroke-miterlimit', '10')
          headElem.setAttribute('stroke-linecap', 'butt')
          headElem.style.cursor = 'pointer'
          headElem.addEventListener('pointerdown', handleMouseDown('end'))
          headElem.addEventListener('dblclick', handleArrowDblClick)
          svg.appendChild(headElem)

          endX = notchX
          endY = notchY
        }

        if (mode === 2 || mode === 3) {
          const tipX = x1
          const tipY = y1
          const baseX = tipX + headLenPx * ux
          const baseY = tipY + headLenPx * uy
          const notchX = tipX + notchDist * ux
          const notchY = tipY + notchDist * uy
          const c1X = baseX + halfWidthPx * px
          const c1Y = baseY + halfWidthPx * py
          const c2X = baseX - halfWidthPx * px
          const c2Y = baseY - halfWidthPx * py

          const headElem = createSVGElement('path')
          headElem.setAttribute('d', `M${c1X.toFixed(1)},${c1Y.toFixed(1)}L${tipX.toFixed(1)},${tipY.toFixed(1)}L${c2X.toFixed(1)},${c2Y.toFixed(1)}L${notchX.toFixed(1)},${notchY.toFixed(1)}Z`)
          headElem.setAttribute('fill', aColor)
          headElem.setAttribute('stroke', aColor)
          headElem.setAttribute('stroke-width', String(HEAD_OUTLINE_PX))
          headElem.setAttribute('stroke-linejoin', 'miter')
          headElem.setAttribute('stroke-miterlimit', '10')
          headElem.setAttribute('stroke-linecap', 'butt')
          headElem.style.cursor = 'pointer'
          headElem.addEventListener('pointerdown', handleMouseDown('start'))
          headElem.addEventListener('dblclick', handleArrowDblClick)
          svg.appendChild(headElem)

          startX = notchX
          startY = notchY
        }

        const lineElem = createSVGElement('path')
        lineElem.setAttribute('d', `M${endX.toFixed(2)},${endY.toFixed(2)}L${startX.toFixed(2)},${startY.toFixed(2)}`)
        lineElem.setAttribute('stroke', aColor)
        lineElem.setAttribute('stroke-width', String(aStrokeW))
        lineElem.setAttribute('stroke-linecap', 'round')
        lineElem.setAttribute('stroke-linejoin', 'round')
        lineElem.setAttribute('fill', 'none')
        if (dashArray !== 'none') lineElem.setAttribute('stroke-dasharray', dashArray)
        lineElem.style.cursor = 'pointer'
        lineElem.addEventListener('pointerdown', handleMouseDown('line'))
        lineElem.addEventListener('dblclick', handleArrowDblClick)
        svg.appendChild(lineElem)
      } else {
        const l = createSVGElement('line')
        l.setAttribute('x1', String(x1))
        l.setAttribute('y1', String(y1))
        l.setAttribute('x2', String(x2))
        l.setAttribute('y2', String(y2))
        l.setAttribute('stroke', aColor)
        l.setAttribute('stroke-width', String(aStrokeW))
        l.setAttribute('stroke-linecap', 'round')
        if (dashArray !== 'none') l.setAttribute('stroke-dasharray', dashArray)
        l.style.cursor = 'pointer'
        l.addEventListener('pointerdown', handleMouseDown('line'))
        l.addEventListener('dblclick', handleArrowDblClick)
        svg.appendChild(l)
      }
    }

    if (isSelected) {
      if (isRect) {
        const rx1 = Math.min(x1, x2)
        const ry1 = Math.min(y1, y2)
        const rw = Math.max(1, Math.abs(x2 - x1))
        const rh = Math.max(1, Math.abs(y2 - y1))
        const ov = getPlotOverlay(svg)

        const highlightEl = createOverlayEl('ov-box-multi')
        highlightEl.style.left = `${rx1}px`
        highlightEl.style.top = `${ry1}px`
        highlightEl.style.width = `${rw}px`
        highlightEl.style.height = `${rh}px`
        highlightEl.addEventListener('pointerdown', handleMouseDown('line'))
        highlightEl.addEventListener('dblclick', (e: MouseEvent) => {
          e.stopPropagation()
          const rectOverlayEl = document.querySelector<HTMLElement>('#rectangleOverlay')
          if (rectOverlayEl) showRectangleDialog(rectOverlayEl, aIdx, svg)
        })
        ov.appendChild(highlightEl)

        const leftIdx = x1 <= x2 ? 1 : 2
        const topIdx = y1 <= y2 ? 1 : 2
        const cornerTarget = (xi: number, yi: number): AnnotationDragTarget =>
          xi === yi ? (xi === 1 ? 'start' : 'end') : xi === 1 ? 'x1y2' : 'x2y1'
        const corners: Array<[number, number, number, number]> = [
          [rx1, ry1, leftIdx, topIdx],
          [rx1 + rw, ry1, 3 - leftIdx, topIdx],
          [rx1, ry1 + rh, leftIdx, 3 - topIdx],
          [rx1 + rw, ry1 + rh, 3 - leftIdx, 3 - topIdx],
        ]
        corners.forEach(([hx, hy, xi, yi]) => {
          const handle = createOverlayEl('ov-handle')
          handle.style.left = `${hx}px`
          handle.style.top = `${hy}px`
          handle.addEventListener('pointerdown', handleMouseDown(cornerTarget(xi, yi)))
          ov.appendChild(handle)
        })
      } else {
        const len = Math.hypot(x2 - x1, y2 - y1) || 1
        const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
        const ov = getPlotOverlay(svg)

        const cyanLineEl = createOverlayEl('ov-line')
        cyanLineEl.style.left = `${x1}px`
        cyanLineEl.style.top = `${y1}px`
        cyanLineEl.style.width = `${len}px`
        cyanLineEl.style.transformOrigin = '0 50%'
        cyanLineEl.style.transform = `rotate(${angle}deg)`
        cyanLineEl.addEventListener('pointerdown', handleMouseDown('line'))
        cyanLineEl.addEventListener('dblclick', (e: MouseEvent) => {
          e.stopPropagation()
          const arrowOverlayEl = document.querySelector<HTMLElement>('#arrowOverlay')
          if (arrowOverlayEl) showArrowDialog(arrowOverlayEl, aIdx, svg)
        })
        ov.appendChild(cyanLineEl)

        const handle1 = createOverlayEl('ov-handle')
        handle1.style.left = `${x1}px`
        handle1.style.top = `${y1}px`
        handle1.addEventListener('pointerdown', handleMouseDown('start'))
        ov.appendChild(handle1)

        const handle2 = createOverlayEl('ov-handle')
        handle2.style.left = `${x2}px`
        handle2.style.top = `${y2}px`
        handle2.addEventListener('pointerdown', handleMouseDown('end'))
        ov.appendChild(handle2)
      }
    }
  })
}
