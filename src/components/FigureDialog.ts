import type { SmpFigureItem } from '../types.ts'
import { bindDialogEnterSubmit, bringDialogToFront, makeDraggable } from '../utils/draggable.ts'
import { pushUndoState } from '../utils/undoManager.ts'
import { showNotice } from './Notice.ts'
import {
  clearObjectSelection,
  computeVisiblePlotCenterMm,
  ensureSmpDoc,
  getAllPlotSvgs,
  getSelectedPlotSvg,
  setObjectSelection,
  setSelectedPlotSvg,
  updatePlotVisual,
} from './plot/index.ts'

let overlayRef: HTMLElement | null = null
let currentSvg: SVGSVGElement | null = null
let currentFigIdx = -1
let pendingDataUrl = ''
let pendingFileName = ''
let naturalAspect = 1

function q<T extends HTMLElement>(sel: string): T | null {
  return overlayRef?.querySelector<T>(sel) ?? null
}

function numVal(sel: string, fallback: number): number {
  const el = q<HTMLInputElement>(sel)
  if (!el) return fallback
  const v = parseFloat(el.value)
  return Number.isFinite(v) ? v : fallback
}

function updatePreview(): void {
  const img = q<HTMLImageElement>('#figPreviewImg')
  const empty = q<HTMLElement>('#figPreviewEmpty')
  if (!img || !empty) return
  if (pendingDataUrl) {
    img.src = pendingDataUrl
    img.style.display = 'block'
    empty.style.display = 'none'
  } else {
    img.removeAttribute('src')
    img.style.display = 'none'
    empty.style.display = 'flex'
  }
}

function loadImageFile(file: File): void {
  const reader = new FileReader()
  reader.onload = () => {
    const dataUrl = typeof reader.result === 'string' ? reader.result : ''
    if (!dataUrl) return
    pendingDataUrl = dataUrl
    pendingFileName = file.name
    const nameEl = q<HTMLInputElement>('#figFileName')
    if (nameEl) nameEl.value = file.name

    const probe = new Image()
    probe.onload = () => {
      if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
        naturalAspect = probe.naturalWidth / probe.naturalHeight
        const wEl = q<HTMLInputElement>('#figWidth')
        const hEl = q<HTMLInputElement>('#figHeight')
        const curW = Math.max(5, numVal('#figWidth', 40))
        if (wEl && !wEl.value) wEl.value = String(curW)
        if (hEl) hEl.value = String(Number((curW / naturalAspect).toFixed(1)))
      }
      updatePreview()
    }
    probe.onerror = () => updatePreview()
    probe.src = dataUrl
  }
  reader.readAsDataURL(file)
}

function saveFigure(): boolean {
  if (!currentSvg) return false
  if (!pendingDataUrl) {
    showNotice('Figure', 'Please select an image file first.')
    return false
  }
  const doc = ensureSmpDoc(currentSvg)
  if (!doc.figures) doc.figures = []
  const existing = currentFigIdx >= 0 ? doc.figures[currentFigIdx] : undefined
  const item: SmpFigureItem = {
    ...(existing && existing.dataUrl === pendingDataUrl ? existing : {}),
    fileName: pendingFileName || 'figure.png',
    dataUrl: pendingDataUrl,
    xMm: numVal('#figPosX', 10),
    yMm: numVal('#figPosY', 10),
    widthMm: Math.max(2, numVal('#figWidth', 40)),
    heightMm: Math.max(2, numVal('#figHeight', 30)),
    absolutePos: q<HTMLInputElement>('#figAbsolutePos')?.checked || false,
    aspectRatio: naturalAspect,
  }
  if (currentFigIdx >= 0 && currentFigIdx < doc.figures.length) {
    doc.figures[currentFigIdx] = item
  } else {
    doc.figures.push(item)
    currentFigIdx = doc.figures.length - 1
  }
  setSelectedPlotSvg(currentSvg)
  setObjectSelection([{ kind: 'figure', svg: currentSvg, figureIdx: currentFigIdx }])
  updatePlotVisual(currentSvg)
  pushUndoState()
  return true
}

export function initFigureDialog(overlayEl: HTMLElement): void {
  overlayRef = overlayEl
  const dialogEl = overlayEl.querySelector<HTMLElement>('#figureDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)
  bindDialogEnterSubmit(overlayEl, '#figOkBtn')

  const fileInput = overlayEl.querySelector<HTMLInputElement>('#figFileInput')
  const wInput = overlayEl.querySelector<HTMLInputElement>('#figWidth')
  const hInput = overlayEl.querySelector<HTMLInputElement>('#figHeight')
  const lockCheck = overlayEl.querySelector<HTMLInputElement>('#figLockAspect')

  overlayEl.querySelector('#figBrowseBtn')?.addEventListener('click', () => {
    fileInput?.click()
  })

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (file) loadImageFile(file)
  })

  wInput?.addEventListener('input', () => {
    if (!lockCheck?.checked || !hInput || naturalAspect <= 0) return
    const w = parseFloat(wInput.value)
    if (Number.isFinite(w) && w > 0) {
      hInput.value = String(Number((w / naturalAspect).toFixed(1)))
    }
  })

  hInput?.addEventListener('input', () => {
    if (!lockCheck?.checked || !wInput || naturalAspect <= 0) return
    const h = parseFloat(hInput.value)
    if (Number.isFinite(h) && h > 0) {
      wInput.value = String(Number((h * naturalAspect).toFixed(1)))
    }
  })

  overlayEl.querySelector('#closeFigureDialogBtn')?.addEventListener('click', () => hideFigureDialog(overlayEl))
  overlayEl.querySelector('#figCancelBtn')?.addEventListener('click', () => hideFigureDialog(overlayEl))

  overlayEl.querySelector('#figOkBtn')?.addEventListener('click', () => {
    if (saveFigure()) hideFigureDialog(overlayEl)
  })

  overlayEl.querySelector('#figDeleteBtn')?.addEventListener('click', () => {
    if (!currentSvg || currentFigIdx < 0) {
      hideFigureDialog(overlayEl)
      return
    }
    const doc = ensureSmpDoc(currentSvg)
    if (doc.figures && currentFigIdx < doc.figures.length) {
      doc.figures.splice(currentFigIdx, 1)
      currentFigIdx = -1
      clearObjectSelection()
      updatePlotVisual(currentSvg)
      pushUndoState()
    }
    hideFigureDialog(overlayEl)
  })
}

export function showFigureDialog(overlayEl: HTMLElement, figureIdx = -1, svg?: SVGSVGElement): void {
  overlayRef = overlayEl
  const graphArea = document.querySelector<HTMLElement>('.graph-area')
  const resolved = svg || getSelectedPlotSvg() || (graphArea ? getAllPlotSvgs(graphArea)[0] : null)
  if (!resolved) {
    showNotice('Figure', 'No plot available in workspace.')
    return
  }
  currentSvg = resolved
  currentFigIdx = figureIdx

  const doc = ensureSmpDoc(resolved)
  const existing = figureIdx >= 0 ? doc.figures?.[figureIdx] : undefined

  const nameEl = q<HTMLInputElement>('#figFileName')
  const xEl = q<HTMLInputElement>('#figPosX')
  const yEl = q<HTMLInputElement>('#figPosY')
  const wEl = q<HTMLInputElement>('#figWidth')
  const hEl = q<HTMLInputElement>('#figHeight')
  const absEl = q<HTMLInputElement>('#figAbsolutePos')
  const delBtn = q<HTMLElement>('#figDeleteBtn')

  if (existing) {
    pendingDataUrl = existing.dataUrl
    pendingFileName = existing.fileName
    naturalAspect = existing.aspectRatio || (existing.widthMm / Math.max(0.1, existing.heightMm))
    if (nameEl) nameEl.value = existing.fileName
    if (xEl) xEl.value = String(Number(existing.xMm.toFixed(1)))
    if (yEl) yEl.value = String(Number(existing.yMm.toFixed(1)))
    if (wEl) wEl.value = String(Number(existing.widthMm.toFixed(1)))
    if (hEl) hEl.value = String(Number(existing.heightMm.toFixed(1)))
    if (absEl) absEl.checked = !!existing.absolutePos
    if (delBtn) delBtn.style.display = ''
  } else {
    pendingDataUrl = ''
    pendingFileName = ''
    naturalAspect = 4 / 3
    const center = computeVisiblePlotCenterMm(resolved)
    const defW = 40
    const defH = 30
    if (nameEl) nameEl.value = ''
    if (xEl) xEl.value = String(Number(Math.max(2, center.xMm - defW / 2).toFixed(1)))
    if (yEl) yEl.value = String(Number(Math.max(2, center.yMm - defH / 2).toFixed(1)))
    if (wEl) wEl.value = String(defW)
    if (hEl) hEl.value = String(defH)
    if (absEl) absEl.checked = false
    if (delBtn) delBtn.style.display = 'none'
  }

  updatePreview()
  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#figureDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
}

export function hideFigureDialog(overlayEl: HTMLElement): void {
  overlayEl.style.display = 'none'
}
