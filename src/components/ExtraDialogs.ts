import { bindDialogEnterSubmit, bringDialogToFront, flashButtonFeedback, makeDraggable } from '../utils/draggable.ts'
import { compileMathExpr } from '../utils/mathExpr.ts'
import { getAppSettings, saveAppSettings } from '../utils/appSettings.ts'
import { getCurrentProjectFileName } from '../utils/projectState.ts'
import { exportPlotRegion, getPlotExportBounds } from './MarqueeExport.ts'
import { getPlotSmpDoc, getSelectedPlotSvg } from './plot/index.ts'
import { showNotice } from './Notice.ts'

// export dialog
export function initExportDialog(overlayEl: HTMLElement, graphAreaEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#exportDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)
  bindDialogEnterSubmit(overlayEl, '#exportConfirmBtn')

  const hide = () => {
    overlayEl.style.display = 'none'
  }
  overlayEl.querySelector('#closeExportDialogBtn')?.addEventListener('click', hide)
  overlayEl.querySelector('#exportCancelBtn')?.addEventListener('click', hide)

  overlayEl.querySelector('#exportConfirmBtn')?.addEventListener('click', async () => {
    const scope = overlayEl.querySelector<HTMLSelectElement>('#exportScope')?.value || 'selected'
    const format = (overlayEl.querySelector<HTMLSelectElement>('#exportFormat')?.value || 'svg') as 'svg' | 'png' | 'jpg' | 'clipboard'
    const rawMargin = parseFloat(overlayEl.querySelector<HTMLInputElement>('#exportMargin')?.value ?? '')
    const marginPx = Number.isFinite(rawMargin) ? Math.max(0, rawMargin) : 12
    const rawScale = parseFloat(overlayEl.querySelector<HTMLInputElement>('#exportScale')?.value ?? '')
    const scale = Number.isFinite(rawScale) ? Math.max(1, Math.min(12, rawScale)) : 4
    const fileName = overlayEl.querySelector<HTMLInputElement>('#exportFileName')?.value.trim() || 'plot'

    const targetSvg = scope === 'selected' ? getSelectedPlotSvg() : null
    const bounds = getPlotExportBounds(graphAreaEl, targetSvg, marginPx)
    if (!bounds) {
      showNotice('Export failed', 'No plot available in workspace to export.')
      return
    }
    const ok = await exportPlotRegion(graphAreaEl, bounds, format, scale, fileName, targetSvg)
    if (!ok) {
      showNotice('Export failed', 'Could not export the selected plot region.')
      return
    }
    hide()
  })
}

export function showExportDialog(overlayEl: HTMLElement): void {
  const nameEl = overlayEl.querySelector<HTMLInputElement>('#exportFileName')
  if (nameEl) {
    nameEl.value = getCurrentProjectFileName().replace(/\.smp$/i, '') || 'plot'
  }
  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#exportDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
  if (nameEl) {
    nameEl.focus()
    nameEl.select()
  }
}

// setup dialog
export function initSetupDialog(overlayEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#setupDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)

  const hide = () => {
    overlayEl.style.display = 'none'
  }
  overlayEl.querySelector('#closeSetupDialogBtn')?.addEventListener('click', hide)
  overlayEl.querySelector('#setupCancelBtn')?.addEventListener('click', hide)

  overlayEl.querySelector('#setupOkBtn')?.addEventListener('click', () => {
    saveAppSettings({
      showToolbar: overlayEl.querySelector<HTMLInputElement>('#setupShowToolbar')?.checked ?? true,
      showStatusbar: overlayEl.querySelector<HTMLInputElement>('#setupShowStatusbar')?.checked ?? true,
      showGrid: overlayEl.querySelector<HTMLInputElement>('#setupShowGrid')?.checked ?? true,
      canvasBgColor: overlayEl.querySelector<HTMLInputElement>('#setupBgColor')?.value || '#ffffff',
      autoRenewColors: overlayEl.querySelector<HTMLInputElement>('#setupAutoRenewColors')?.checked ?? false,
      snapMm: parseFloat(overlayEl.querySelector<HTMLSelectElement>('#setupSnapMm')?.value || '0') || 0,
      figureSaveFormat: overlayEl.querySelector<HTMLSelectElement>('#setupFigureFormat')?.value === 'original' ? 'original' : 'bmp',
    })
    hide()
  })
}

export function showSetupDialog(overlayEl: HTMLElement): void {
  const s = getAppSettings()
  const tb = overlayEl.querySelector<HTMLInputElement>('#setupShowToolbar')
  const sb = overlayEl.querySelector<HTMLInputElement>('#setupShowStatusbar')
  const gr = overlayEl.querySelector<HTMLInputElement>('#setupShowGrid')
  const bg = overlayEl.querySelector<HTMLInputElement>('#setupBgColor')
  const ar = overlayEl.querySelector<HTMLInputElement>('#setupAutoRenewColors')
  const sn = overlayEl.querySelector<HTMLSelectElement>('#setupSnapMm')
  if (tb) tb.checked = s.showToolbar
  if (sb) sb.checked = s.showStatusbar
  if (gr) gr.checked = s.showGrid
  if (bg) bg.value = s.canvasBgColor
  if (ar) ar.checked = s.autoRenewColors
  if (sn) sn.value = String(s.snapMm)
  const ff = overlayEl.querySelector<HTMLSelectElement>('#setupFigureFormat')
  if (ff) ff.value = s.figureSaveFormat
  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#setupDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
}

// arithmetic dialog
export function initArithmeticDialog(overlayEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#arithmeticDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)

  const exprInput = overlayEl.querySelector<HTMLInputElement>('#arithExprInput')
  const resultEl = overlayEl.querySelector<HTMLElement>('#arithResultText')

  const hide = () => {
    overlayEl.style.display = 'none'
  }

  const evaluate = () => {
    const expr = exprInput?.value.trim() || ''
    if (!expr || !resultEl) return
    const compiled = compileMathExpr(expr, 'x')
    if (!compiled) {
      resultEl.textContent = 'Error / Overflow'
      return
    }
    const svg = getSelectedPlotSvg()
    const constants = svg ? getPlotSmpDoc(svg)?.analyzeConstants : undefined
    const val = compiled(0, constants)
    if (!Number.isFinite(val)) {
      resultEl.textContent = 'Error / Overflow'
    } else {
      resultEl.textContent = String(val)
    }
  }

  overlayEl.querySelector('#closeArithmeticBtn')?.addEventListener('click', hide)
  overlayEl.querySelector('#arithCloseBtn')?.addEventListener('click', hide)
  overlayEl.querySelector('#arithCalcBtn')?.addEventListener('click', evaluate)
  const arithCopyBtn = overlayEl.querySelector<HTMLButtonElement>('#arithCopyBtn')
  arithCopyBtn?.addEventListener('click', () => {
    const txt = resultEl?.textContent?.trim() || ''
    if (txt && txt !== '—' && txt !== 'Error / Overflow' && navigator.clipboard) {
      void navigator.clipboard.writeText(txt).then(() => flashButtonFeedback(arithCopyBtn)).catch(() => {})
    }
  })
  exprInput?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      evaluate()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      hide()
    }
  })
}

export function showArithmeticDialog(overlayEl: HTMLElement): void {
  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#arithmeticDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
  const exprInput = overlayEl.querySelector<HTMLInputElement>('#arithExprInput')
  if (exprInput) {
    exprInput.focus()
    exprInput.select()
  }
}

// help dialog
export function initHelpDialog(overlayEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#helpDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)

  const hide = () => {
    overlayEl.style.display = 'none'
  }
  overlayEl.querySelector('#closeHelpDialogBtn')?.addEventListener('click', hide)
  overlayEl.querySelector('#helpCloseBtn')?.addEventListener('click', hide)
}

export function showHelpDialog(overlayEl: HTMLElement): void {
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
}
