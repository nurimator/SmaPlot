import { bindDialogEnterSubmit, bringDialogToFront, makeDraggable } from '../utils/draggable.ts'
import {
  applyAppSettings,
  DEFAULT_APP_SETTINGS,
  getAppSettings,
  normalizeAppSettings,
  saveAppSettings,
} from '../utils/appSettings.ts'
import type { AppSettings, ExportFormat } from '../utils/appSettings.ts'
import { getCurrentProjectFileName } from '../utils/projectState.ts'
import { exportPlotRegion, getPlotExportBounds } from './MarqueeExport.ts'
import { getSelectedPlotSvg } from './plot/index.ts'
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
    const format = (overlayEl.querySelector<HTMLSelectElement>('#exportFormat')?.value || 'svg') as ExportFormat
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
    saveAppSettings({
      exportFormat: format,
      exportScope: scope === 'all' ? 'all' : 'selected',
      exportMargin: marginPx,
      exportScale: scale,
    })
    hide()
  })
}

export function showExportDialog(overlayEl: HTMLElement): void {
  const s = getAppSettings()
  const formatEl = overlayEl.querySelector<HTMLSelectElement>('#exportFormat')
  const scopeEl = overlayEl.querySelector<HTMLSelectElement>('#exportScope')
  const marginEl = overlayEl.querySelector<HTMLInputElement>('#exportMargin')
  const scaleEl = overlayEl.querySelector<HTMLInputElement>('#exportScale')
  if (formatEl) formatEl.value = s.exportFormat
  if (scopeEl) scopeEl.value = s.exportScope
  if (marginEl) marginEl.value = String(s.exportMargin)
  if (scaleEl) scaleEl.value = String(s.exportScale)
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
const SETUP_CHECKS = {
  showToolbar: '#setupShowToolbar',
  showStatusbar: '#setupShowStatusbar',
  autoUpdate: '#setupAutoUpdate',
  showGrid: '#setupShowGrid',
  autoRenewColors: '#setupAutoRenewColors',
  snapGrid: '#setupSnapGrid',
  snapFrameCenter: '#setupSnapFrameCenter',
  snapObjects: '#setupSnapObjects',
  snapPage: '#setupSnapPage',
  showSnapGuides: '#setupShowSnapGuides',
} as const

const SETUP_VALUES = {
  canvasBgColor: '#setupBgColor',
  gridMajorColor: '#setupGridMajorColor',
  gridMinorColor: '#setupGridMinorColor',
  gridStyle: '#setupGridStyle',
  figureSaveFormat: '#setupFigureFormat',
  snapPoints: '#setupSnapPoints',
} as const

const SETUP_NUMBERS = {
  gridMajorCells: '#setupGridMajor',
  gridMinorDivs: '#setupGridMinor',
  snapMm: '#setupSnapMm',
  snapDistance: '#setupSnapDistance',
  nudgePx: '#setupNudgePx',
  recentFilesLimit: '#setupRecentLimit',
} as const

type SetupField = HTMLInputElement | HTMLSelectElement

function readSetupForm(overlayEl: HTMLElement): AppSettings {
  const next: Partial<Record<keyof AppSettings, unknown>> = {}
  for (const [key, sel] of Object.entries(SETUP_CHECKS)) {
    const el = overlayEl.querySelector<HTMLInputElement>(sel)
    if (el) next[key as keyof AppSettings] = el.checked
  }
  for (const [key, sel] of Object.entries(SETUP_VALUES)) {
    const el = overlayEl.querySelector<SetupField>(sel)
    if (el) next[key as keyof AppSettings] = el.value
  }
  for (const [key, sel] of Object.entries(SETUP_NUMBERS)) {
    const el = overlayEl.querySelector<SetupField>(sel)
    const v = el ? parseFloat(el.value) : NaN
    if (Number.isFinite(v)) next[key as keyof AppSettings] = v
  }
  return normalizeAppSettings({ ...getAppSettings(), ...(next as Partial<AppSettings>) })
}

function syncSetupDerived(overlayEl: HTMLElement): void {
  const gridOn = overlayEl.querySelector<HTMLInputElement>('#setupShowGrid')?.checked ?? true
  overlayEl.querySelectorAll<SetupField>('.setup-grid-ctrl').forEach((el) => {
    el.disabled = !gridOn
  })
  const minorOn = overlayEl.querySelector<HTMLSelectElement>('#setupGridMinor')?.value !== '0'
  const minorColor = overlayEl.querySelector<HTMLInputElement>('#setupGridMinorColor')
  if (minorColor) minorColor.disabled = !gridOn || !minorOn
  const objSnapOn = ['#setupSnapObjects', '#setupSnapPage'].some((sel) => overlayEl.querySelector<HTMLInputElement>(sel)?.checked)
  overlayEl.querySelectorAll<SetupField>('.setup-snap-obj-ctrl').forEach((el) => {
    el.disabled = !objSnapOn
  })
}

function fillSetupForm(overlayEl: HTMLElement, s: AppSettings): void {
  for (const [key, sel] of Object.entries(SETUP_CHECKS)) {
    const el = overlayEl.querySelector<HTMLInputElement>(sel)
    if (el) el.checked = !!s[key as keyof AppSettings]
  }
  for (const [key, sel] of [...Object.entries(SETUP_VALUES), ...Object.entries(SETUP_NUMBERS)]) {
    const el = overlayEl.querySelector<SetupField>(sel)
    if (el) el.value = String(s[key as keyof AppSettings])
  }
  syncSetupDerived(overlayEl)
}

export function initSetupDialog(overlayEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#setupDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)

  const preview = () => {
    if (overlayEl.style.display === 'none') return
    syncSetupDerived(overlayEl)
    applyAppSettings(readSetupForm(overlayEl))
  }
  const close = () => {
    overlayEl.style.display = 'none'
  }
  const cancel = () => {
    close()
    applyAppSettings()
  }
  overlayEl.querySelector('#closeSetupDialogBtn')?.addEventListener('click', cancel)
  overlayEl.querySelector('#setupCancelBtn')?.addEventListener('click', cancel)
  overlayEl.querySelector('.dialog-body')?.addEventListener('input', preview)

  overlayEl.querySelector('#setupResetBtn')?.addEventListener('click', () => {
    fillSetupForm(overlayEl, { ...DEFAULT_APP_SETTINGS })
    preview()
  })

  overlayEl.querySelector('#setupOkBtn')?.addEventListener('click', () => {
    saveAppSettings(readSetupForm(overlayEl))
    close()
  })
}

export function showSetupDialog(overlayEl: HTMLElement): void {
  fillSetupForm(overlayEl, getAppSettings())
  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#setupDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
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
