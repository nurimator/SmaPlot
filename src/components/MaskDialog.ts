import type { SmpMaskRegion } from '../types.ts'
import { bringDialogToFront, makeDraggable } from '../utils/draggable.ts'
import { getCanvasZoom } from '../utils/canvasZoom.ts'
import { formatSmpMasks, parseSmpMasks } from '../utils/smpSeriesSpec.ts'
import { showDataManagerForLegend } from './DataManager.ts'
import {
  activeSvgs,
  datasetMatchesIdentifier,
  ensureSmpDoc,
  getPlotDatasets,
  getSelectedPlotSvg,
  isMaskingMode,
  PLOT_MARGIN,
  setMaskingMode,
  setSelectedPlotSvg,
  updatePlotVisual,
} from './plot/index.ts'
import { getPlotValueScales } from './plot/smpDoc.ts'

interface PlotFrame {
  svg: SVGSVGElement
  l: number
  t: number
  w: number
  h: number
}

let maskOverlayEl: HTMLElement | null = null
let graphAreaRef: HTMLElement | null = null
let dmOverlayRef: HTMLElement | null = null
let currentSvg: SVGSVGElement | null = null
let onCommitCb: (() => void) | null = null

let isDragging = false
let hasMoved = false
let startClientX = 0
let startClientY = 0
let startGraphX = 0
let startGraphY = 0
let lastGraphX = 0
let lastGraphY = 0
let dragFrame: PlotFrame | null = null
let maskBoxEl: HTMLElement | null = null

function makePlotFrame(svg: SVGSVGElement): PlotFrame {
  const left = parseFloat(svg.style.left) || 0
  const top = parseFloat(svg.style.top) || 0
  const width = parseFloat(svg.style.width) || 400
  const height = parseFloat(svg.style.height) || 300
  return {
    svg,
    l: left + PLOT_MARGIN.l,
    t: top + PLOT_MARGIN.t,
    w: Math.max(10, width - PLOT_MARGIN.l - PLOT_MARGIN.r),
    h: Math.max(10, height - PLOT_MARGIN.t - PLOT_MARGIN.b),
  }
}

function findPlotFrameAt(gx: number, gy: number): PlotFrame | null {
  const visible = activeSvgs.filter((s) => s.style.display !== 'none')
  for (let i = visible.length - 1; i >= 0; i--) {
    const frame = makePlotFrame(visible[i])
    if (gx >= frame.l && gx <= frame.l + frame.w && gy >= frame.t && gy <= frame.t + frame.h) {
      return frame
    }
  }
  const sel = getSelectedPlotSvg()
  if (sel && visible.includes(sel)) return makePlotFrame(sel)
  return visible.length > 0 ? makePlotFrame(visible[0]) : null
}

function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return '0'
  const abs = Math.abs(v)
  if (abs !== 0 && (abs >= 1e5 || abs < 1e-3)) return v.toExponential(3)
  return Number(v.toPrecision(5)).toString()
}

function renderMaskList(): void {
  if (!maskOverlayEl || !currentSvg) return
  const listEl = maskOverlayEl.querySelector<HTMLElement>('#maskListBox')
  if (!listEl) return
  const doc = ensureSmpDoc(currentSvg)
  const regions = parseSmpMasks(doc.masksLines)
  const datasets = getPlotDatasets(currentSvg)

  listEl.innerHTML = ''
  if (regions.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'mask-empty'
    empty.textContent = 'No mask regions defined. Click "New" to drag a mask box on the plot.'
    listEl.appendChild(empty)
    return
  }

  regions.forEach((m, idx) => {
    const row = document.createElement('div')
    row.className = `mask-list-item${idx === 0 ? ' selected' : ''}`
    row.dataset.index = String(idx)

    const targetName =
      m.seriesIndex === 0
        ? 'All'
        : datasets[m.seriesIndex - 1]?.name || `#${m.seriesIndex}`

    row.innerHTML = `
      <span class="mask-col-target"></span>
      <span class="mask-col-num">${fmtNum(m.xMin)}</span>
      <span class="mask-col-num">${fmtNum(m.xMax)}</span>
      <span class="mask-col-num">${fmtNum(m.yMin)}</span>
      <span class="mask-col-num">${fmtNum(m.yMax)}</span>
    `
    const targetSpan = row.querySelector<HTMLElement>('.mask-col-target')
    if (targetSpan) targetSpan.textContent = targetName

    row.addEventListener('click', () => {
      row.classList.toggle('selected')
    })
    listEl.appendChild(row)
  })
}

export function enterMaskDragMode(svg?: SVGSVGElement | null): void {
  if (svg) currentSvg = svg
  if (maskOverlayEl) maskOverlayEl.style.display = 'none'
  setMaskingMode(true)
  graphAreaRef?.classList.add('masking-mode')
}

export function exitMaskDragMode(): void {
  if (isDragging) {
    isDragging = false
    document.body.style.userSelect = ''
    maskBoxEl?.remove()
    maskBoxEl = null
    dragFrame = null
  }
  setMaskingMode(false)
  graphAreaRef?.classList.remove('masking-mode')
}

function appendMasks(svg: SVGSVGElement, xMin: number, xMax: number, yMin: number, yMax: number, seriesIndices: number[]): void {
  const doc = ensureSmpDoc(svg)
  const existing = parseSmpMasks(doc.masksLines)
  const added: SmpMaskRegion[] = seriesIndices.map((seriesIndex) => ({
    seriesIndex,
    xMin,
    xMax,
    yMin,
    yMax,
  }))
  doc.masksLines = formatSmpMasks([...existing, ...added])
  setSelectedPlotSvg(svg)
  updatePlotVisual(svg)
  onCommitCb?.()
}

function finishDrag(): void {
  if (!isDragging || !dragFrame) return
  isDragging = false
  document.body.style.userSelect = ''
  maskBoxEl?.remove()
  maskBoxEl = null

  const f = dragFrame
  dragFrame = null
  exitMaskDragMode()
  if (!hasMoved) return

  const cl = Math.max(f.l, Math.min(startGraphX, lastGraphX))
  const cr = Math.min(f.l + f.w, Math.max(startGraphX, lastGraphX))
  const ct = Math.max(f.t, Math.min(startGraphY, lastGraphY))
  const cb = Math.min(f.t + f.h, Math.max(startGraphY, lastGraphY))
  if (cr - cl < 2 || cb - ct < 2) return

  const scales = getPlotValueScales(f.svg, f.w, f.h)
  const x1 = scales.x.pixelToValue(cl - f.l + PLOT_MARGIN.l)
  const x2 = scales.x.pixelToValue(cr - f.l + PLOT_MARGIN.l)
  const y1 = scales.y.pixelToValue(cb - f.t + PLOT_MARGIN.t)
  const y2 = scales.y.pixelToValue(ct - f.t + PLOT_MARGIN.t)
  const xMin = Math.min(x1, x2)
  const xMax = Math.max(x1, x2)
  const yMin = Math.min(y1, y2)
  const yMax = Math.max(y1, y2)
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || !Number.isFinite(yMin) || !Number.isFinite(yMax)) return

  const datasets = getPlotDatasets(f.svg)
  if (datasets.length <= 1) {
    appendMasks(f.svg, xMin, xMax, yMin, yMax, [datasets.length === 1 ? 1 : 0])
    return
  }

  if (dmOverlayRef) {
    setSelectedPlotSvg(f.svg)
    showDataManagerForLegend(dmOverlayRef, (identifiers) => {
      const indices: number[] = []
      identifiers.forEach((id) => {
        const idx = datasets.findIndex((d) => datasetMatchesIdentifier(d, id))
        if (idx >= 0 && !indices.includes(idx + 1)) indices.push(idx + 1)
      })
      if (indices.length === 0) return
      const finalIndices = indices.length === datasets.length ? [0] : indices
      appendMasks(f.svg, xMin, xMax, yMin, yMax, finalIndices)
    })
  } else {
    appendMasks(f.svg, xMin, xMax, yMin, yMax, [0])
  }
}

export function initMaskDialog(
  overlayEl: HTMLElement,
  graphAreaEl: HTMLElement,
  dmOverlayEl: HTMLElement,
  onCommit: () => void
): void {
  maskOverlayEl = overlayEl
  graphAreaRef = graphAreaEl
  dmOverlayRef = dmOverlayEl
  onCommitCb = onCommit

  const dialogEl = overlayEl.querySelector<HTMLElement>('#maskDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)

  overlayEl.querySelector('#closeMaskDialogBtn')?.addEventListener('click', () => hideMaskDialog(overlayEl))
  overlayEl.querySelector('#maskCancelBtn')?.addEventListener('click', () => hideMaskDialog(overlayEl))

  overlayEl.querySelector('#maskNewBtn')?.addEventListener('click', () => {
    enterMaskDragMode(currentSvg)
  })

  overlayEl.querySelector('#maskDeleteBtn')?.addEventListener('click', () => {
    if (!currentSvg) return
    const selected = overlayEl.querySelectorAll<HTMLElement>('#maskListBox .mask-list-item.selected')
    if (selected.length === 0) return
    const toRemove = new Set(Array.from(selected).map((el) => parseInt(el.dataset.index || '-1', 10)))
    const doc = ensureSmpDoc(currentSvg)
    const remaining = parseSmpMasks(doc.masksLines).filter((_, idx) => !toRemove.has(idx))
    doc.masksLines = formatSmpMasks(remaining)
    updatePlotVisual(currentSvg)
    onCommitCb?.()
    renderMaskList()
  })

  const workspaceEl = graphAreaEl.closest<HTMLElement>('.workspace') || document.body
  workspaceEl.addEventListener('mousedown', (e: MouseEvent) => {
    if (!isMaskingMode() || e.button !== 0 || !graphAreaRef) return
    const target = e.target as HTMLElement
    if (target.closest('.scrollbar-v, .scrollbar-h, .workspace-right, #ctxMenu, #marqueeCtxMenu, [data-dir], .modal-overlay')) {
      return
    }
    const rect = graphAreaRef.getBoundingClientRect()
    const zoom = getCanvasZoom()
    const gx = (e.clientX - rect.left) / zoom
    const gy = (e.clientY - rect.top) / zoom
    const hit = findPlotFrameAt(gx, gy)
    if (!hit) return

    isDragging = true
    hasMoved = false
    dragFrame = hit
    startClientX = e.clientX
    startClientY = e.clientY
    startGraphX = gx
    startGraphY = gy
    lastGraphX = gx
    lastGraphY = gy
    document.body.style.userSelect = 'none'
    e.preventDefault()
    e.stopPropagation()
  })

  window.addEventListener('mousemove', (e: MouseEvent) => {
    if (!isDragging || !dragFrame || !graphAreaRef) return
    if (!hasMoved && Math.hypot(e.clientX - startClientX, e.clientY - startClientY) < 4) return
    const rect = graphAreaRef.getBoundingClientRect()
    const zoom = getCanvasZoom()
    lastGraphX = (e.clientX - rect.left) / zoom
    lastGraphY = (e.clientY - rect.top) / zoom

    if (!hasMoved) {
      hasMoved = true
      maskBoxEl = document.createElement('div')
      maskBoxEl.className = 'mask-selection-box'
      graphAreaRef.appendChild(maskBoxEl)
    }
    if (maskBoxEl) {
      maskBoxEl.style.left = `${Math.min(startGraphX, lastGraphX)}px`
      maskBoxEl.style.top = `${Math.min(startGraphY, lastGraphY)}px`
      maskBoxEl.style.width = `${Math.abs(lastGraphX - startGraphX)}px`
      maskBoxEl.style.height = `${Math.abs(lastGraphY - startGraphY)}px`
      maskBoxEl.style.display = 'block'
    }
  })

  window.addEventListener('mouseup', () => {
    finishDrag()
  })

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && isMaskingMode()) {
      exitMaskDragMode()
    }
  })
}

export function showMaskDialog(overlayEl: HTMLElement, svg: SVGSVGElement): void {
  maskOverlayEl = overlayEl
  currentSvg = svg
  const doc = ensureSmpDoc(svg)
  const existing = parseSmpMasks(doc.masksLines)
  if (existing.length === 0) {
    enterMaskDragMode(svg)
    return
  }
  renderMaskList()
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
}

export function hideMaskDialog(overlayEl: HTMLElement): void {
  overlayEl.style.display = 'none'
}
