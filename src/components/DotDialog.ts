import type { SmpLegendRawObject } from '../types.ts'
import { bindDialogEnterSubmit, bringDialogToFront, makeDraggable } from '../utils/draggable.ts'
import { PLOT_TO_SYM_CODE, SYM_CODE_TO_PLOT } from '../utils/smpMarkerCodes.ts'
import { bgrToHex } from '../utils/smpParser.ts'
import { hexToBgr } from '../utils/smpExporter.ts'
import { pushUndoState } from '../utils/undoManager.ts'
import { showNotice } from './Notice.ts'
import {
  clearObjectSelection,
  computeVisiblePlotCenterMm,
  ensureSmpDoc,
  getAllPlotSvgs,
  getSelectedPlotSvg,
  PLOT_MARGIN,
  setObjectSelection,
  setSelectedPlotSvg,
  updatePlotVisual,
} from './plot/index.ts'

const LINE_NAME_TO_CODE: Record<string, number> = {
  no_line: 0,
  solid: 1,
  dash: 2,
  dotted: 3,
  dash_dot: 4,
  dash_dot_dot: 5,
}

export const DOT_LINE_CODE_TO_NAME: Record<number, string> = {
  0: 'no_line',
  1: 'solid',
  2: 'dash',
  3: 'dotted',
  4: 'dash_dot',
  5: 'dash_dot_dot',
}

const BRUSH_TO_LOGBRUSH: Record<string, { style: number; hatch: number }> = {
  filled: { style: 0, hatch: 5 },
  empty: { style: 1, hatch: 5 },
  white: { style: 0, hatch: 5 },
  hatch1: { style: 2, hatch: 0 },
  hatch2: { style: 2, hatch: 1 },
  hatch3: { style: 2, hatch: 2 },
  hatch4: { style: 2, hatch: 3 },
  hatch5: { style: 2, hatch: 4 },
  hatch6: { style: 2, hatch: 5 },
}

export function dotLogBrushToName(lbStyle: number, lbHatch: number, paintHex?: string): string {
  if (lbStyle === 1) return 'empty'
  if (lbStyle === 2) {
    const idx = Math.max(0, Math.min(5, Math.round(lbHatch)))
    return `hatch${idx + 1}`
  }
  if (paintHex && paintHex.toLowerCase() === '#ffffff') return 'white'
  return 'filled'
}

let overlayRef: HTMLElement | null = null
let currentSvg: SVGSVGElement | null = null
let currentRawIdx = -1
let isPickingPos = false

function q<T extends HTMLElement>(sel: string): T | null {
  return overlayRef?.querySelector<T>(sel) ?? null
}

function numVal(sel: string, fallback: number): number {
  const el = q<HTMLInputElement>(sel)
  if (!el) return fallback
  const v = parseFloat(el.value)
  return Number.isFinite(v) ? v : fallback
}

function nextLegendOrder(doc: { legendItems?: { legendOrder?: number }[]; annotationLines?: { legendOrder?: number }[]; legendRawObjects?: SmpLegendRawObject[] }): number {
  let maxOrder = 0
  for (const it of doc.legendItems || []) maxOrder = Math.max(maxOrder, it.legendOrder || 0)
  for (const a of doc.annotationLines || []) maxOrder = Math.max(maxOrder, a.legendOrder || 0)
  for (const r of doc.legendRawObjects || []) maxOrder = Math.max(maxOrder, r.legendOrder || 0)
  return maxOrder + 1
}

function buildDotRawLines(existingLines?: readonly string[]): string[] {
  const xMm = numVal('#dotPosX', 50)
  const yMm = numVal('#dotPosY', 50)
  const plotType = q<HTMLSelectElement>('#dotPlotType')?.value || 'filled_circle'
  const lineType = q<HTMLSelectElement>('#dotLineType')?.value || 'no_line'
  const dotColor = q<HTMLInputElement>('#dotColor')?.value || '#000000'
  const paintColor = q<HTMLInputElement>('#dotPaintColor')?.value || '#ffffff'
  const lineColor = q<HTMLInputElement>('#dotLineColor')?.value || '#000000'
  const sizeMm = Math.max(0.5, numVal('#dotSize', 3))
  const widthMm = Math.max(0.1, numVal('#dotWidth', 0.4))
  const lengthMm = Math.max(0, numVal('#dotLength', 10))
  const pitchMm = Math.max(0.5, numVal('#dotPitch', 3))
  const brush = q<HTMLSelectElement>('#dotBrush')?.value || 'filled'

  const plotCode = PLOT_TO_SYM_CODE[plotType] ?? 1
  const lineCode = LINE_NAME_TO_CODE[lineType] ?? 0
  const lb = BRUSH_TO_LOGBRUSH[brush] || BRUSH_TO_LOGBRUSH.filled
  const paintBgr = brush === 'white' ? 16777215 : hexToBgr(paintColor)

  const paramLine = [
    Math.round(xMm * 100),
    Math.round(yMm * 100),
    plotCode,
    Math.round(widthMm * 100),
    Math.round(lengthMm * 100),
    lineCode,
    Math.round(sizeMm * 100),
    hexToBgr(lineColor),
    hexToBgr(dotColor),
    Math.round(pitchMm * 100),
    lb.style,
    paintBgr,
    lb.hatch,
  ].join(' ')

  const tail = existingLines && existingLines.length > 1 ? existingLines.slice(1) : ['1', '0 0 0.0 0.0']
  return [paramLine, ...tail]
}

function populateFromRawObj(obj?: SmpLegendRawObject): void {
  const setVal = (sel: string, val: string) => {
    const el = q<HTMLInputElement | HTMLSelectElement>(sel)
    if (el) el.value = val
  }

  if (!obj || obj.lines.length === 0) {
    setVal('#dotPlotType', 'filled_circle')
    setVal('#dotLineType', 'no_line')
    setVal('#dotColor', '#000000')
    setVal('#dotPaintColor', '#ffffff')
    setVal('#dotLineColor', '#000000')
    setVal('#dotSize', '3')
    setVal('#dotWidth', '0.4')
    setVal('#dotLength', '10')
    setVal('#dotPitch', '3')
    setVal('#dotBrush', 'filled')
    setVal('#dotPosX', '50')
    setVal('#dotPosY', '50')
    return
  }

  const t = obj.lines[0].trim().split(/\s+/).map((v) => parseFloat(v))
  setVal('#dotPosX', Number.isFinite(t[0]) ? String(Number((t[0] / 100).toFixed(2))) : '50')
  setVal('#dotPosY', Number.isFinite(t[1]) ? String(Number((t[1] / 100).toFixed(2))) : '50')
  setVal('#dotPlotType', SYM_CODE_TO_PLOT[Math.round(t[2])] || 'filled_circle')
  setVal('#dotWidth', Number.isFinite(t[3]) ? String(Number((t[3] / 100).toFixed(2))) : '0.4')
  setVal('#dotLength', Number.isFinite(t[4]) ? String(Number((t[4] / 100).toFixed(2))) : '10')
  setVal('#dotLineType', DOT_LINE_CODE_TO_NAME[Math.round(t[5])] || 'no_line')
  setVal('#dotSize', Number.isFinite(t[6]) ? String(Number((t[6] / 100).toFixed(2))) : '3')
  setVal('#dotLineColor', Number.isFinite(t[7]) ? bgrToHex(Math.max(0, t[7])) : '#000000')
  setVal('#dotColor', Number.isFinite(t[8]) ? bgrToHex(Math.max(0, t[8])) : '#000000')
  setVal('#dotPitch', Number.isFinite(t[9]) ? String(Number((t[9] / 100).toFixed(2))) : '3')
  const lbStyle = Number.isFinite(t[10]) ? t[10] : 0
  const paintHex = Number.isFinite(t[11]) ? bgrToHex(Math.max(0, t[11])) : '#ffffff'
  const lbHatch = Number.isFinite(t[12]) ? t[12] : 5
  setVal('#dotPaintColor', paintHex)
  setVal('#dotBrush', dotLogBrushToName(lbStyle, lbHatch, paintHex))
}

function saveDot(commitUndo: boolean): void {
  if (!currentSvg) return
  const doc = ensureSmpDoc(currentSvg)
  if (!doc.legendRawObjects) doc.legendRawObjects = []
  if (currentRawIdx >= 0 && currentRawIdx < doc.legendRawObjects.length) {
    const existing = doc.legendRawObjects[currentRawIdx]
    const lines = buildDotRawLines(existing.lines)
    doc.legendRawObjects[currentRawIdx] = {
      ...existing,
      legendType: 9,
      lines,
    }
  } else {
    const lines = buildDotRawLines()
    doc.legendRawObjects.push({
      legendType: 9,
      lines,
      legendOrder: nextLegendOrder(doc),
    })
    currentRawIdx = doc.legendRawObjects.length - 1
  }
  setSelectedPlotSvg(currentSvg)
  setObjectSelection([{ kind: 'dot', svg: currentSvg, dotIdx: currentRawIdx }])
  updatePlotVisual(currentSvg)
  if (commitUndo) pushUndoState()
}

function cancelMousePick(): void {
  if (!isPickingPos) return
  isPickingPos = false
  document.body.style.cursor = ''
  window.removeEventListener('pointerdown', onPickPointerDown, true)
  window.removeEventListener('keydown', onPickKeyDown, true)
  if (overlayRef) {
    overlayRef.style.display = 'flex'
    bringDialogToFront(overlayRef)
  }
}

function onPickKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    cancelMousePick()
  }
}

function onPickPointerDown(e: PointerEvent): void {
  if (!isPickingPos || !currentSvg || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()

  const doc = ensureSmpDoc(currentSvg)
  const w = currentSvg.clientWidth || parseFloat(currentSvg.style.width) || 400
  const h = currentSvg.clientHeight || parseFloat(currentSvg.style.height) || 300
  const rect = currentSvg.getBoundingClientRect()
  const localX = rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * w : 0
  const localY = rect.height > 0 ? ((e.clientY - rect.top) / rect.height) * h : 0
  const plotW = Math.max(10, w - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const plotH = Math.max(10, h - PLOT_MARGIN.t - PLOT_MARGIN.b)
  const docW = (doc.width || 14000) / 100
  const docH = (doc.height || 10000) / 100
  const xMm = ((localX - PLOT_MARGIN.l) / plotW) * docW
  const yMm = ((localY - PLOT_MARGIN.t) / plotH) * docH

  const xEl = q<HTMLInputElement>('#dotPosX')
  const yEl = q<HTMLInputElement>('#dotPosY')
  if (xEl) xEl.value = String(Number(xMm.toFixed(1)))
  if (yEl) yEl.value = String(Number(yMm.toFixed(1)))

  cancelMousePick()
  saveDot(true)
  if (overlayRef) overlayRef.style.display = 'none'
}

export function initDotDialog(overlayEl: HTMLElement): void {
  overlayRef = overlayEl
  const dialogEl = overlayEl.querySelector<HTMLElement>('#dotDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)
  bindDialogEnterSubmit(overlayEl, '#dotOkBtn')

  const propPlotSelect = document.querySelector<HTMLSelectElement>('#propPlotType')
  const dotPlotSelect = overlayEl.querySelector<HTMLSelectElement>('#dotPlotType')
  if (propPlotSelect && dotPlotSelect && dotPlotSelect.options.length === 0) {
    dotPlotSelect.innerHTML = propPlotSelect.innerHTML
  }

  overlayEl.querySelector('#closeDotDialogBtn')?.addEventListener('click', () => hideDotDialog(overlayEl))
  overlayEl.querySelector('#dotCancelBtn')?.addEventListener('click', () => hideDotDialog(overlayEl))

  overlayEl.querySelector('#dotOkBtn')?.addEventListener('click', () => {
    saveDot(true)
    hideDotDialog(overlayEl)
  })

  overlayEl.querySelector('#dotDeleteBtn')?.addEventListener('click', () => {
    if (!currentSvg || currentRawIdx < 0) {
      hideDotDialog(overlayEl)
      return
    }
    const doc = ensureSmpDoc(currentSvg)
    if (doc.legendRawObjects && currentRawIdx < doc.legendRawObjects.length) {
      doc.legendRawObjects.splice(currentRawIdx, 1)
      currentRawIdx = -1
      clearObjectSelection()
      updatePlotVisual(currentSvg)
      pushUndoState()
    }
    hideDotDialog(overlayEl)
  })

  overlayEl.querySelector('#dotMouseBtn')?.addEventListener('click', () => {
    if (!currentSvg) return
    overlayEl.style.display = 'none'
    isPickingPos = true
    document.body.style.cursor = 'crosshair'
    window.addEventListener('pointerdown', onPickPointerDown, true)
    window.addEventListener('keydown', onPickKeyDown, true)
  })
}

export function showDotDialog(overlayEl: HTMLElement, rawObjIdx = -1, svg?: SVGSVGElement): void {
  overlayRef = overlayEl
  const graphArea = document.querySelector<HTMLElement>('.graph-area')
  const resolved = svg || getSelectedPlotSvg() || (graphArea ? getAllPlotSvgs(graphArea)[0] : null)
  if (!resolved) {
    showNotice('Dot', 'No plot available in workspace.')
    return
  }
  currentSvg = resolved
  currentRawIdx = rawObjIdx

  const doc = ensureSmpDoc(resolved)
  const existing = rawObjIdx >= 0 ? doc.legendRawObjects?.[rawObjIdx] : undefined
  populateFromRawObj(existing)
  if (!existing) {
    const center = computeVisiblePlotCenterMm(resolved)
    const xEl = q<HTMLInputElement>('#dotPosX')
    const yEl = q<HTMLInputElement>('#dotPosY')
    if (xEl) xEl.value = String(center.xMm)
    if (yEl) yEl.value = String(center.yMm)
  }

  const delBtn = overlayEl.querySelector<HTMLElement>('#dotDeleteBtn')
  if (delBtn) delBtn.style.display = rawObjIdx >= 0 ? '' : 'none'

  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#dotDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
  q<HTMLInputElement>('#dotPosX')?.focus()
}

export function hideDotDialog(overlayEl: HTMLElement): void {
  cancelMousePick()
  overlayEl.style.display = 'none'
}
