import type { Dataset, PlotVisualOptions } from '../types.ts'
import { bringDialogToFront, makeDraggable } from '../utils/draggable.ts'
import { parseDatasetContent } from '../utils/dataset.ts'
import {
  addDatasetToPlot,
  datasetMatchesIdentifier,
  exportPlotToSmpDoc,
  getNextAutoRenewColor,
  getPlotDatasets,
  getSelectedPlotSvg,
  invalidateDatasetCache,
  setPropertyDialogTarget,
  setSelectedPlotSvg,
  updatePlotVisual,
} from './plot/index.ts'
import { globalDataManager, showDataManagerDialog } from './DataManager.ts'
import { downloadFile, hexToBgr, serializeSmpDoc } from '../utils/smpExporter.ts'
import { countUnsavedFigures, prepareFiguresForSave } from '../utils/smpFigure.ts'
import { showNotice } from './Notice.ts'
import { getAppSettings } from '../utils/appSettings.ts'
import { bgrToHex } from '../utils/smpParser.ts'
import {
  analyzeTypeName,
  buildFixed5,
  buildZerosLine,
  curveLineToName,
  curveNameToCode,
  fixed5HasExtra,
  parseCurveParams,
} from '../utils/analyze/curveParams.ts'
import type { CurveParams } from '../utils/analyze/curveParams.ts'
import { parseSeriesCountLine, parseSeriesShowFlag, withSeriesOutrange } from '../utils/smpSeriesSpec.ts'
import { pushUndoState } from '../utils/undoManager.ts'
import { createSeriesIconFromOpts } from './plot/symbols.ts'

let currentActiveDataset: Dataset | undefined
let currentTargetSvg: SVGSVGElement | null = null
let isCreateMode = false
let tableGrid: string[][] = []
let tableColCount = 2
let tableShowAll = false
const TABLE_RENDER_LIMIT = 200

function parseDelimitedPaste(text: string): string[][] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  if (lines.length === 0) return []
  const hasTab = lines.some((l) => l.includes('\t'))
  const hasComma = !hasTab && lines.some((l) => l.includes(','))
  return lines.map((line) => {
    if (hasTab) return line.split('\t').map((c) => c.trim())
    if (hasComma) return line.split(',').map((c) => c.trim())
    const trimmed = line.trim()
    return trimmed ? trimmed.split(/\s+/) : ['']
  })
}

function normalizePropGrid(minRows: number, minCols: number): void {
  const rows = Math.max(minRows, tableGrid.length)
  let cols = Math.max(minCols, tableColCount)
  for (const r of tableGrid) {
    if (r.length > cols) cols = r.length
  }
  tableColCount = cols
  while (tableGrid.length < rows) tableGrid.push(Array(cols).fill(''))
  for (let i = 0; i < tableGrid.length; i++) {
    while (tableGrid[i].length < cols) tableGrid[i].push('')
  }
}

function buildGridContent(): { text: string; lines: string[] } {
  const lines: string[] = []
  for (const row of tableGrid) {
    let last = row.length - 1
    while (last >= 0 && row[last].trim() === '') last--
    if (last < 0) continue
    lines.push(row.slice(0, last + 1).map((c) => c.trim()).join('\t'))
  }
  return { text: lines.join('\r\n'), lines }
}

function updateColumnSelects(overlayEl: HTMLElement, maxCols: number): void {
  const xColSelect = overlayEl.querySelector<HTMLSelectElement>('#propXColumn')
  const yColSelect = overlayEl.querySelector<HTMLSelectElement>('#propYColumn')
  if (!xColSelect || !yColSelect) return
  const prevX = parseInt(xColSelect.value, 10)
  const prevY = parseInt(yColSelect.value, 10)
  xColSelect.innerHTML = '<option value="0">Numbering</option>'
  yColSelect.innerHTML = '<option value="0">Numbering</option>'
  for (let i = 1; i <= maxCols; i++) {
    const optX = document.createElement('option')
    optX.value = String(i)
    optX.textContent = `Col ${i}`
    xColSelect.appendChild(optX)
    const optY = document.createElement('option')
    optY.value = String(i)
    optY.textContent = `Col ${i}`
    yColSelect.appendChild(optY)
  }
  xColSelect.value = Number.isFinite(prevX) && prevX >= 0 && prevX <= maxCols ? String(prevX) : '1'
  yColSelect.value = Number.isFinite(prevY) && prevY >= 0 && prevY <= maxCols ? String(prevY) : (maxCols >= 2 ? '2' : '1')
}

let tableSyncTimer: number | null = null

function syncTableToActiveDataset(): void {
  if (tableSyncTimer !== null) {
    window.clearTimeout(tableSyncTimer)
    tableSyncTimer = null
  }
  if (!currentActiveDataset || isCreateMode) return
  const { text, lines } = buildGridContent()
  if (lines.length === 0) return
  const parsed = parseDatasetContent(text, currentActiveDataset.fileName || `${currentActiveDataset.name || 'Data'}.txt`)
  if (parsed.x.length === 0) return
  currentActiveDataset.rawContent = text
  currentActiveDataset.rawLines = parsed.rawLines
  currentActiveDataset.x = parsed.x
  currentActiveDataset.y = parsed.y
  currentActiveDataset.smpDataRawText = lines
  currentActiveDataset.dataFingerprint = undefined
  invalidateDatasetCache(currentActiveDataset)
  const svg = currentTargetSvg || getSelectedPlotSvg()
  if (svg) updatePlotVisual(svg)
}

function scheduleTableSync(): void {
  if (tableSyncTimer !== null) window.clearTimeout(tableSyncTimer)
  tableSyncTimer = window.setTimeout(() => {
    tableSyncTimer = null
    syncTableToActiveDataset()
  }, 120)
}

function syncFilePathToActiveDataset(overlayEl: HTMLElement): void {
  if (!currentActiveDataset || isCreateMode) return
  const pathInput = overlayEl.querySelector<HTMLInputElement>('#propFilePathInput')
  const rawVal = pathInput?.value.trim() || ''
  if (!rawVal) return
  const baseName = rawVal.split(/[\\/]/).pop() || rawVal
  currentActiveDataset.filePath = rawVal
  currentActiveDataset.fileName = baseName
  currentActiveDataset.name = baseName.replace(/\.[^.]+$/, '') || baseName
  const fileBanner2 = overlayEl.querySelector('#propPlotFilePathText')
  if (fileBanner2) fileBanner2.textContent = rawVal
  const svg = currentTargetSvg || getSelectedPlotSvg()
  if (svg) updatePlotVisual(svg)
}

function focusPropCell(overlayEl: HTMLElement, r: number, c: number): void {
  const input = overlayEl.querySelector<HTMLInputElement>(`input.prop-dt-cell[data-r="${r}"][data-c="${c}"]`)
  if (input) {
    input.focus()
    input.select()
  }
}

function applyPropTablePaste(overlayEl: HTMLElement, text: string, startR: number, startC: number): void {
  const parsed = parseDelimitedPaste(text)
  if (parsed.length === 0) return
  const maxPasteCols = parsed.reduce((m, r) => Math.max(m, r.length), 1)
  normalizePropGrid(startR + parsed.length, startC + maxPasteCols)
  for (let r = 0; r < parsed.length; r++) {
    for (let c = 0; c < parsed[r].length; c++) {
      tableGrid[startR + r][startC + c] = parsed[r][c]
    }
  }
  updateColumnSelects(overlayEl, tableColCount)
  renderPropTable(overlayEl)
  syncTableToActiveDataset()
}

function renderPropTable(overlayEl: HTMLElement): void {
  const thead = overlayEl.querySelector<HTMLElement>('#propTableHead')
  const tbody = overlayEl.querySelector<HTMLElement>('#propTableBody')
  const moreEl = overlayEl.querySelector<HTMLElement>('#propTableMore')
  if (!thead || !tbody) return

  const xCol = parseInt(overlayEl.querySelector<HTMLSelectElement>('#propXColumn')?.value || '1', 10)
  const yCol = parseInt(overlayEl.querySelector<HTMLSelectElement>('#propYColumn')?.value || '2', 10)

  thead.innerHTML = ''
  const htr = document.createElement('tr')
  const corner = document.createElement('th')
  corner.className = 'prop-row-num'
  corner.textContent = '#'
  htr.appendChild(corner)
  for (let c = 0; c < tableColCount; c++) {
    const th = document.createElement('th')
    th.textContent = `Col ${c + 1}`
    if (xCol === c + 1) {
      const b = document.createElement('span')
      b.className = 'prop-col-badge prop-col-badge-x'
      b.textContent = 'X'
      th.appendChild(b)
    }
    if (yCol === c + 1) {
      const b = document.createElement('span')
      b.className = 'prop-col-badge prop-col-badge-y'
      b.textContent = 'Y'
      th.appendChild(b)
    }
    htr.appendChild(th)
  }
  const addColTh = document.createElement('th')
  addColTh.className = 'prop-add-col-th'
  addColTh.title = 'Add column'
  addColTh.textContent = '+'
  addColTh.addEventListener('click', () => {
    tableColCount += 1
    for (const r of tableGrid) r.push('')
    updateColumnSelects(overlayEl, tableColCount)
    renderPropTable(overlayEl)
  })
  htr.appendChild(addColTh)
  thead.appendChild(htr)

  const renderCount = tableShowAll ? tableGrid.length : Math.min(tableGrid.length, TABLE_RENDER_LIMIT)
  const frag = document.createDocumentFragment()
  for (let r = 0; r < renderCount; r++) {
    const tr = document.createElement('tr')
    const numTd = document.createElement('td')
    numTd.className = 'prop-row-num'
    numTd.textContent = String(r + 1)
    tr.appendChild(numTd)

    for (let c = 0; c < tableColCount; c++) {
      const td = document.createElement('td')
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'prop-dt-cell'
      input.value = tableGrid[r][c] ?? ''
      input.dataset.r = String(r)
      input.dataset.c = String(c)

      input.addEventListener('input', () => {
        tableGrid[r][c] = input.value
        if (r === tableGrid.length - 1 && input.value.trim() !== '') {
          tableGrid.push(Array(tableColCount).fill(''))
        }
        scheduleTableSync()
      })
      input.addEventListener('paste', (e: ClipboardEvent) => {
        const txt = e.clipboardData?.getData('text/plain') || ''
        if (txt.includes('\n') || txt.includes('\t') || txt.includes(',')) {
          e.preventDefault()
          applyPropTablePaste(overlayEl, txt, r, c)
          focusPropCell(overlayEl, r, c)
        }
      })
      input.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === 'ArrowDown') {
          e.preventDefault()
          if (r + 1 >= tableGrid.length) {
            tableGrid.push(Array(tableColCount).fill(''))
          }
          if (!overlayEl.querySelector(`input.prop-dt-cell[data-r="${r + 1}"][data-c="${c}"]`)) {
            if (!tableShowAll && r + 1 >= TABLE_RENDER_LIMIT) tableShowAll = true
            renderPropTable(overlayEl)
          }
          focusPropCell(overlayEl, r + 1, c)
        } else if (e.key === 'ArrowUp' && r > 0) {
          e.preventDefault()
          focusPropCell(overlayEl, r - 1, c)
        }
      })
      td.appendChild(input)
      tr.appendChild(td)
    }
    const padTd = document.createElement('td')
    tr.appendChild(padTd)
    frag.appendChild(tr)
  }
  tbody.innerHTML = ''
  tbody.appendChild(frag)

  if (moreEl) {
    if (!tableShowAll && tableGrid.length > TABLE_RENDER_LIMIT) {
      moreEl.style.display = 'block'
      moreEl.innerHTML = `Showing ${TABLE_RENDER_LIMIT} of ${tableGrid.length} rows`
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.textContent = 'Load all'
      btn.addEventListener('click', () => {
        tableShowAll = true
        renderPropTable(overlayEl)
      })
      moreEl.appendChild(btn)
    } else {
      moreEl.style.display = 'none'
    }
  }
}

export function initPropertyDialog(overlayEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#propertyDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')

  if (dialogEl && headerEl) {
    makeDraggable(dialogEl, headerEl)
  }

  const closeBtn = overlayEl.querySelector('#closePropDialogBtn')
  const cancelBtn = overlayEl.querySelector('#cancelPropBtn')
  const applyBtn = overlayEl.querySelector('#applyPropBtn')
  const tabs = overlayEl.querySelectorAll<HTMLButtonElement>('.tab-btn')

  const fileShow = overlayEl.querySelector<HTMLInputElement>('#propFileShow')
  const plotType = overlayEl.querySelector<HTMLSelectElement>('#propPlotType')
  const lineType = overlayEl.querySelector<HTMLSelectElement>('#propLineType')
  const dotColor = overlayEl.querySelector<HTMLInputElement>('#propDotColor')
  const paintColor = overlayEl.querySelector<HTMLInputElement>('#propPaintColor')
  const lineColor = overlayEl.querySelector<HTMLInputElement>('#propLineColor')
  const sizeInput = overlayEl.querySelector<HTMLInputElement>('#propSizeInput')
  const widthInput = overlayEl.querySelector<HTMLInputElement>('#propWidthInput')
  const pitchInput = overlayEl.querySelector<HTMLInputElement>('#propPitchInput')
  const brushSelect = overlayEl.querySelector<HTMLSelectElement>('#propBrushSelect')

  const xTransCheck = overlayEl.querySelector<HTMLInputElement>('#propXTransCheck')
  const xTransExpr = overlayEl.querySelector<HTMLInputElement>('#propXTransExpr')
  const yTransCheck = overlayEl.querySelector<HTMLInputElement>('#propYTransCheck')
  const yTransExpr = overlayEl.querySelector<HTMLInputElement>('#propYTransExpr')

  const xColSelect = overlayEl.querySelector<HTMLSelectElement>('#propXColumn')
  const yColSelect = overlayEl.querySelector<HTMLSelectElement>('#propYColumn')
  const axisXSelect = overlayEl.querySelector<HTMLSelectElement>('#propAxisX')
  const axisYSelect = overlayEl.querySelector<HTMLSelectElement>('#propAxisY')
  const barOriginInput = overlayEl.querySelector<HTMLInputElement>('#propBarOrigin')

  const readErrorBarRadio = (name: string): number => {
    const val = overlayEl.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value
    if (val === 'plus_plus') return 1
    if (val === 'plus_minus') return 2
    return 0
  }

  const applyVisualOptions = (recordUndo = false) => {
    const parsedOrigin = parseFloat(barOriginInput?.value || '0')
    const parsedXCol = parseInt(xColSelect?.value ?? '1', 10)
    const parsedYCol = parseInt(yColSelect?.value ?? '2', 10)
    const opts: PlotVisualOptions = {
      ...(currentActiveDataset?.options || {}),
      show: fileShow?.checked,
      plotType: plotType?.value,
      lineType: lineType?.value,
      dotColor: dotColor?.value,
      paintColor: paintColor?.value,
      lineColor: lineColor?.value,
      size: parseInt(sizeInput?.value || '3', 10),
      width: parseFloat(widthInput?.value || '1'),
      pitch: parseInt(pitchInput?.value || '1', 10),
      brush: brushSelect?.value,
      xTransCheck: xTransCheck?.checked,
      xExpr: xTransExpr?.value,
      yTransCheck: yTransCheck?.checked,
      yExpr: yTransExpr?.value,
      xColumn: Number.isFinite(parsedXCol) ? parsedXCol : 1,
      yColumn: Number.isFinite(parsedYCol) ? parsedYCol : 2,
      errorBarX: readErrorBarRadio('errorBarX'),
      errorBarY: readErrorBarRadio('errorBarY'),
      axisX: axisXSelect?.value === 'u' ? 'u' : 'x',
      axisY: axisYSelect?.value === 'r' ? 'r' : 'y',
      barOrigin: Number.isFinite(parsedOrigin) ? parsedOrigin : 0,
    }

    if (currentActiveDataset) {
      if (lineColor?.value) currentActiveDataset.color = lineColor.value
      currentActiveDataset.options = opts
    }

    const svg = currentTargetSvg || getSelectedPlotSvg()
    if (svg) {
      updatePlotVisual(svg)
    }
    if (recordUndo) pushUndoState()
  }

  const hide = () => hidePropertyDialog(overlayEl)

  closeBtn?.addEventListener('click', hide)
  cancelBtn?.addEventListener('click', hide)
  applyBtn?.addEventListener('click', () => {
    if (isCreateMode) {
      const svg = currentTargetSvg || getSelectedPlotSvg()
      const { text, lines } = buildGridContent()
      if (!svg || lines.length === 0) {
        alert('Please enter or paste at least one row of numeric data.')
        return
      }
      const pathInput = overlayEl.querySelector<HTMLInputElement>('#propFilePathInput')
      const rawName = (pathInput?.value.trim() || 'NewData').replace(/\.txt$/i, '')
      const parsed = parseDatasetContent(text, `${rawName}.txt`)
      if (parsed.x.length === 0) {
        alert('No valid numeric data found in the table.')
        return
      }
      parsed.smpDataRawText = lines
      isCreateMode = false
      currentActiveDataset = addDatasetToPlot(svg, parsed)
      setSelectedPlotSvg(svg)
      applyVisualOptions(true)
      hide()
      return
    }
    syncFilePathToActiveDataset(overlayEl)
    syncTableToActiveDataset()
    applyVisualOptions(true)
    hide()
  })

  overlayEl.querySelector<HTMLInputElement>('#propFilePathInput')?.addEventListener('change', () => {
    syncFilePathToActiveDataset(overlayEl)
  })

  const propSaveBtn1 = overlayEl.querySelector('#propSaveBtn1')
  const propSaveBtn2 = overlayEl.querySelector('#propSaveBtn2')
  const propSaveBtn3 = overlayEl.querySelector('#propSaveBtn3')

  const handleSave = async () => {
    const svg = currentTargetSvg || getSelectedPlotSvg()
    if (svg) {
      const doc = exportPlotToSmpDoc(svg, currentActiveDataset?.name ? `${currentActiveDataset.name}.SMP` : 'FTIR.SMP')
      const fileName = currentActiveDataset?.fileName?.endsWith('.SMP') ? currentActiveDataset.fileName : (currentActiveDataset?.name ? `${currentActiveDataset.name}.SMP` : 'Project.SMP')
      try {
        await prepareFiguresForSave([doc], getAppSettings().figureSaveFormat === 'bmp')
        downloadFile(serializeSmpDoc(doc), fileName)
      } catch (err) {
        showNotice('Could not save', `${fileName}: ${(err as Error).message}`, 8000)
        return
      }
      const unsaved = countUnsavedFigures([doc])
      if (unsaved > 0) {
        showNotice(`Saved without ${unsaved === 1 ? '1 figure' : `${unsaved} figures`}`, `${fileName}: figures cannot be stored in the Sma4Win 1.3/1.4 layout, or their image could not be read.`, 8000)
      }
    } else {
      alert('No active plot to save.')
    }
  }

  propSaveBtn1?.addEventListener('click', handleSave)
  propSaveBtn2?.addEventListener('click', handleSave)
  propSaveBtn3?.addEventListener('click', handleSave)

  const handleBrowse = () => {
    const dmOverlay = document.querySelector<HTMLElement>('#dataManagerOverlay')
    if (!dmOverlay || !currentActiveDataset) return
    showDataManagerDialog(dmOverlay, (selectedId) => {
      const svg = currentTargetSvg || getSelectedPlotSvg()
      const pool = svg ? getPlotDatasets(svg) : globalDataManager.getDatasets()
      const src = pool.find((d) => datasetMatchesIdentifier(d, selectedId)) || globalDataManager.getDatasets().find((d) => datasetMatchesIdentifier(d, selectedId))
      if (!src || !currentActiveDataset || src === currentActiveDataset) return
      const sOpts = src.options || {}
      currentActiveDataset.options = {
        ...(currentActiveDataset.options || {}),
        plotType: sOpts.plotType,
        lineType: sOpts.lineType,
        dotColor: sOpts.dotColor,
        paintColor: sOpts.paintColor,
        lineColor: sOpts.lineColor || src.color,
        size: sOpts.size,
        width: sOpts.width,
        pitch: sOpts.pitch,
        brush: sOpts.brush,
      }
      if (sOpts.lineColor || src.color) currentActiveDataset.color = sOpts.lineColor || src.color
      showPropertyDialog(overlayEl, currentActiveDataset, svg || undefined)
      if (svg) updatePlotVisual(svg)
      pushUndoState()
    })
  }
  overlayEl.querySelector('#propBrowseBtn1')?.addEventListener('click', handleBrowse)
  overlayEl.querySelector('#propBrowseBtn2')?.addEventListener('click', handleBrowse)

  const curveInputs = [
    '#propCurveFrom',
    '#propCurveTo',
    '#propCurveDivision',
    '#propCurveWidth',
    '#propCurvePitch',
    '#propCurveColor',
    '#propCurveLineType',
    '#propCurveOutrange',
  ]
  for (const sel of curveInputs) {
    overlayEl.querySelector(sel)?.addEventListener('input', () => applyCurveForm(overlayEl))
    overlayEl.querySelector(sel)?.addEventListener('change', () => applyCurveForm(overlayEl))
  }
  overlayEl.querySelectorAll('input[name="propCurveIncrement"]').forEach((r) => {
    r.addEventListener('change', () => applyCurveForm(overlayEl))
  })

  fileShow?.addEventListener('change', () => applyVisualOptions())
  plotType?.addEventListener('change', () => applyVisualOptions())
  lineType?.addEventListener('change', () => applyVisualOptions())

  dotColor?.addEventListener('input', () => applyVisualOptions())
  paintColor?.addEventListener('input', () => applyVisualOptions())
  lineColor?.addEventListener('input', () => applyVisualOptions())

  sizeInput?.addEventListener('input', () => applyVisualOptions())
  widthInput?.addEventListener('input', () => applyVisualOptions())
  pitchInput?.addEventListener('input', () => applyVisualOptions())

  brushSelect?.addEventListener('change', () => applyVisualOptions())

  xTransCheck?.addEventListener('change', () => applyVisualOptions())
  xTransExpr?.addEventListener('input', () => applyVisualOptions())
  yTransCheck?.addEventListener('change', () => applyVisualOptions())
  yTransExpr?.addEventListener('input', () => applyVisualOptions())

  xColSelect?.addEventListener('change', () => {
    renderPropTable(overlayEl)
    applyVisualOptions()
  })
  yColSelect?.addEventListener('change', () => {
    renderPropTable(overlayEl)
    applyVisualOptions()
  })
  axisXSelect?.addEventListener('change', () => applyVisualOptions())
  axisYSelect?.addEventListener('change', () => applyVisualOptions())
  barOriginInput?.addEventListener('input', () => applyVisualOptions())
  overlayEl.querySelectorAll<HTMLInputElement>('input[name="errorBarX"], input[name="errorBarY"]').forEach((r) => {
    r.addEventListener('change', () => applyVisualOptions())
  })

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'))
      tab.classList.add('active')
      const targetTab = tab.getAttribute('data-tab')
      const contents = overlayEl.querySelectorAll('.tab-content')
      contents.forEach((c) => c.classList.remove('active'))
      const targetContent = overlayEl.querySelector(`#tab-${targetTab}`)
      targetContent?.classList.add('active')

      const svg = currentTargetSvg || getSelectedPlotSvg()
      if (targetTab === 'plot' && svg) {
        setPropertyDialogTarget({ svg, dataset: currentActiveDataset })
        updatePlotVisual(svg)
      } else {
        setPropertyDialogTarget(null)
        if (svg) updatePlotVisual(svg)
      }
    })
  })

  lineColor?.addEventListener('input', () => renderSamplePreview(overlayEl))
  widthInput?.addEventListener('input', () => renderSamplePreview(overlayEl))
  lineType?.addEventListener('change', () => renderSamplePreview(overlayEl))
  plotType?.addEventListener('change', () => renderSamplePreview(overlayEl))
  dotColor?.addEventListener('input', () => renderSamplePreview(overlayEl))
  paintColor?.addEventListener('input', () => renderSamplePreview(overlayEl))
  sizeInput?.addEventListener('input', () => renderSamplePreview(overlayEl))

  const sampleContainer = overlayEl.querySelector<HTMLElement>('#propLineSamplePreview')
  if (sampleContainer) {
    const sampleObserver = new ResizeObserver(() => renderSamplePreview(overlayEl))
    sampleObserver.observe(sampleContainer)
  }
}

function readCurveForm(overlayEl: HTMLElement): CurveParams {
  const fromEl = overlayEl.querySelector<HTMLInputElement>('#propCurveFrom')
  const toEl = overlayEl.querySelector<HTMLInputElement>('#propCurveTo')
  const divEl = overlayEl.querySelector<HTMLInputElement>('#propCurveDivision')
  const widthEl = overlayEl.querySelector<HTMLInputElement>('#propCurveWidth')
  const pitchEl = overlayEl.querySelector<HTMLInputElement>('#propCurvePitch')
  const colorEl = overlayEl.querySelector<HTMLInputElement>('#propCurveColor')
  const lineEl = overlayEl.querySelector<HTMLSelectElement>('#propCurveLineType')
  const outEl = overlayEl.querySelector<HTMLInputElement>('#propCurveOutrange')
  const incrEl = overlayEl.querySelector<HTMLInputElement>('input[name="propCurveIncrement"]:checked')
  const num = (el: HTMLInputElement | null, fallback: number): number => {
    if (!el) return fallback
    const v = parseFloat(el.value)
    return isNaN(v) ? fallback : v
  }
  const division = Math.max(1, Math.min(4999, Math.round(num(divEl, 100))))
  const base = parseCurveParams(
    currentActiveDataset?.smpSeriesZerosLine,
    currentActiveDataset?.smpSeriesFixed5,
    currentActiveDataset?.smpSeriesStyleLine
  )
  return {
    ...base,
    count: division + 1,
    increment: incrEl ? parseInt(incrEl.value, 10) || 0 : 0,
    from: num(fromEl, 0),
    to: num(toEl, 10),
    line: curveNameToCode(lineEl?.value || 'solid'),
    width: Math.max(0.1, num(widthEl, 0.4)),
    colorBgr: colorEl && /^#[0-9a-f]{6}$/i.test(colorEl.value) ? hexToBgr(colorEl.value) : 0,
    pitch: Math.max(0.5, num(pitchEl, 3)),
    outrange: outEl?.checked || false,
  }
}

function populateCurveForm(overlayEl: HTMLElement, dataset?: Dataset): void {
  const cp = parseCurveParams(dataset?.smpSeriesZerosLine, dataset?.smpSeriesFixed5, dataset?.smpSeriesStyleLine)
  const set = (sel: string, value: string): void => {
    const el = overlayEl.querySelector<HTMLInputElement>(sel)
    if (el) el.value = value
  }
  set('#propCurveFrom', String(cp.from))
  set('#propCurveTo', String(cp.to))
  set('#propCurveDivision', String(Math.max(1, cp.count - 1)))
  set('#propCurveWidth', String(cp.width))
  set('#propCurvePitch', String(cp.pitch))
  const colorEl = overlayEl.querySelector<HTMLInputElement>('#propCurveColor')
  if (colorEl) colorEl.value = bgrToHex(cp.colorBgr)
  const lineEl = overlayEl.querySelector<HTMLSelectElement>('#propCurveLineType')
  if (lineEl) lineEl.value = curveLineToName(cp.line)
  const outEl = overlayEl.querySelector<HTMLInputElement>('#propCurveOutrange')
  if (outEl) outEl.checked = cp.outrange
  overlayEl.querySelectorAll<HTMLInputElement>('input[name="propCurveIncrement"]').forEach((r) => {
    r.checked = (parseInt(r.value, 10) || 0) === cp.increment
  })
  const modelEl = overlayEl.querySelector<HTMLElement>('#propCurveModel')
  if (modelEl) {
    const countKind = parseSeriesCountLine(dataset?.smpSeriesCountLine)?.kind
    let label = analyzeTypeName(cp.analyzeType, countKind)
    if ((countKind === 7 || cp.analyzeType === 6) && dataset?.smpUserFunction) {
      label += `: ${dataset.smpUserFunction.expr}`
    }
    modelEl.textContent = label
  }
  const banner = overlayEl.querySelector('#propCurveFilePathText')
  if (banner) {
    banner.textContent = dataset
      ? dataset.filePath || dataset.fileName || `${dataset.name}.txt`
      : 'No file loaded'
  }
}

function applyCurveForm(overlayEl: HTMLElement): void {
  if (!currentActiveDataset) return
  const cp = readCurveForm(overlayEl)
  const hadExtra = fixed5HasExtra(currentActiveDataset.smpSeriesFixed5)
  const show = currentActiveDataset.options?.show ?? parseSeriesShowFlag(currentActiveDataset.smpSeriesFixed5)
  currentActiveDataset.smpSeriesZerosLine = buildZerosLine(cp)
  currentActiveDataset.smpSeriesFixed5 = buildFixed5(cp, hadExtra, show)
  currentActiveDataset.smpSeriesStyleLine = withSeriesOutrange(currentActiveDataset.smpSeriesStyleLine, cp.outrange)
  const svg = currentTargetSvg || getSelectedPlotSvg()
  if (svg) updatePlotVisual(svg)
}

function renderSamplePreview(overlayEl: HTMLElement): void {
  const container = overlayEl.querySelector<HTMLElement>('#propLineSamplePreview')
  if (!container) return
  const lineColor = overlayEl.querySelector<HTMLInputElement>('#propLineColor')
  const widthInput = overlayEl.querySelector<HTMLInputElement>('#propWidthInput')
  const lineType = overlayEl.querySelector<HTMLSelectElement>('#propLineType')
  const plotType = overlayEl.querySelector<HTMLSelectElement>('#propPlotType')
  const dotColor = overlayEl.querySelector<HTMLInputElement>('#propDotColor')
  const paintColor = overlayEl.querySelector<HTMLInputElement>('#propPaintColor')
  const sizeInput = overlayEl.querySelector<HTMLInputElement>('#propSizeInput')

  const widthMm = parseFloat(widthInput?.value || '0.6') || 0.6
  const icon = createSeriesIconFromOpts({
    color: lineColor?.value || '#10b981',
    lineWidthPx: Math.max(1, Math.round(widthMm * 2)),
    lineType: lineType?.value || 'solid',
    plotType: plotType?.value || 'no_dot',
    dotColor: dotColor?.value || '#000000',
    paintColor: paintColor?.value || '#ffffff',
    size: parseFloat(sizeInput?.value || '3') || 3,
    markerCount: 3,
    viewBoxWidth: Math.max(72, container.clientWidth / 2),
  })
  container.innerHTML = ''
  container.appendChild(icon)
}

function renderDatasetPreview(overlayEl: HTMLElement, dataset?: Dataset): void {
  const lineColorInput = overlayEl.querySelector<HTMLInputElement>('#propLineColor')
  const filePathInput = overlayEl.querySelector<HTMLInputElement>('#propFilePathInput')
  const fileBanner2 = overlayEl.querySelector('#propPlotFilePathText')

  tableShowAll = false

  if (!dataset) {
    if (filePathInput) filePathInput.value = 'NewData.txt'
    if (fileBanner2) fileBanner2.textContent = 'NewData.txt'
    tableGrid = []
    tableColCount = 2
    normalizePropGrid(10, 2)
    updateColumnSelects(overlayEl, tableColCount)
    renderPropTable(overlayEl)
    return
  }

  const displayName = dataset.filePath || dataset.fileName || `${dataset.name}.txt`
  if (filePathInput) filePathInput.value = displayName
  if (fileBanner2) fileBanner2.textContent = displayName

  if (lineColorInput && dataset.color) {
    lineColorInput.value = dataset.color
  }

  if (dataset.rawLines && dataset.rawLines.length > 0) {
    tableGrid = dataset.rawLines.map((parts) => [...parts])
  } else if (dataset.x && dataset.y) {
    const len = Math.min(dataset.x.length, dataset.y.length)
    tableGrid = []
    for (let i = 0; i < len; i++) {
      tableGrid.push([String(dataset.x[i]), String(dataset.y[i])])
    }
  } else {
    tableGrid = []
  }

  tableColCount = 2
  normalizePropGrid(Math.max(8, tableGrid.length), 2)
  updateColumnSelects(overlayEl, tableColCount)
  renderPropTable(overlayEl)
}

export function showPropertyDialogForNewData(
  overlayEl: HTMLElement,
  targetSvg: SVGSVGElement,
  initialText?: string
): void {
  isCreateMode = true
  currentTargetSvg = targetSvg
  currentActiveDataset = undefined
  tableShowAll = false

  const tabs = overlayEl.querySelectorAll<HTMLButtonElement>('.tab-btn')
  tabs.forEach((t) => t.classList.toggle('active', t.getAttribute('data-tab') === 'file'))
  overlayEl.querySelectorAll('.tab-content').forEach((c) => c.classList.toggle('active', c.id === 'tab-file'))

  const filePathInput = overlayEl.querySelector<HTMLInputElement>('#propFilePathInput')
  const fileBanner2 = overlayEl.querySelector('#propPlotFilePathText')
  if (filePathInput) filePathInput.value = 'NewData.txt'
  if (fileBanner2) fileBanner2.textContent = 'NewData.txt'

  tableGrid = initialText ? parseDelimitedPaste(initialText) : []
  tableColCount = 2
  normalizePropGrid(Math.max(10, tableGrid.length + 2), 2)
  updateColumnSelects(overlayEl, tableColCount)
  renderPropTable(overlayEl)

  const defaultColor = getNextAutoRenewColor(targetSvg) || '#0000ff'
  const fileShow = overlayEl.querySelector<HTMLInputElement>('#propFileShow')
  const plotType = overlayEl.querySelector<HTMLSelectElement>('#propPlotType')
  const lineType = overlayEl.querySelector<HTMLSelectElement>('#propLineType')
  const dotColor = overlayEl.querySelector<HTMLInputElement>('#propDotColor')
  const paintColor = overlayEl.querySelector<HTMLInputElement>('#propPaintColor')
  const lineColor = overlayEl.querySelector<HTMLInputElement>('#propLineColor')
  const sizeInput = overlayEl.querySelector<HTMLInputElement>('#propSizeInput')
  const widthInput = overlayEl.querySelector<HTMLInputElement>('#propWidthInput')
  const pitchInput = overlayEl.querySelector<HTMLInputElement>('#propPitchInput')
  const brushSelect = overlayEl.querySelector<HTMLSelectElement>('#propBrushSelect')
  const xTransCheck = overlayEl.querySelector<HTMLInputElement>('#propXTransCheck')
  const xTransExpr = overlayEl.querySelector<HTMLInputElement>('#propXTransExpr')
  const yTransCheck = overlayEl.querySelector<HTMLInputElement>('#propYTransCheck')
  const yTransExpr = overlayEl.querySelector<HTMLInputElement>('#propYTransExpr')
  const axisXSelect = overlayEl.querySelector<HTMLSelectElement>('#propAxisX')
  const axisYSelect = overlayEl.querySelector<HTMLSelectElement>('#propAxisY')
  const barOriginInput = overlayEl.querySelector<HTMLInputElement>('#propBarOrigin')
  if (fileShow) fileShow.checked = true
  if (plotType) plotType.value = 'no_dot'
  if (lineType) lineType.value = 'solid'
  if (dotColor) dotColor.value = defaultColor
  if (paintColor) paintColor.value = '#ffffff'
  if (lineColor) lineColor.value = defaultColor
  if (sizeInput) sizeInput.value = '3'
  if (widthInput) widthInput.value = '0.6'
  if (pitchInput) pitchInput.value = '1'
  if (brushSelect) brushSelect.value = 'filled'
  if (xTransCheck) xTransCheck.checked = false
  if (xTransExpr) xTransExpr.value = 'x'
  if (yTransCheck) yTransCheck.checked = false
  if (yTransExpr) yTransExpr.value = 'y'
  if (axisXSelect) axisXSelect.value = 'x'
  if (axisYSelect) axisYSelect.value = 'y'
  if (barOriginInput) barOriginInput.value = '0'
  for (const name of ['errorBarX', 'errorBarY']) {
    overlayEl.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((r) => {
      r.checked = r.value === 'none'
    })
  }
  populateCurveForm(overlayEl, undefined)

  setPropertyDialogTarget(null)
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
  renderSamplePreview(overlayEl)
  focusPropCell(overlayEl, 0, 0)
}

export function showPropertyDialog(
  overlayEl: HTMLElement,
  datasetOrName?: Dataset | string,
  targetSvg?: SVGSVGElement
): void {
  isCreateMode = false
  const svg = targetSvg || getSelectedPlotSvg()
  currentTargetSvg = svg

  let dataset: Dataset | undefined

  if (typeof datasetOrName === 'string') {
    dataset = globalDataManager.getDatasets().find((d) => datasetMatchesIdentifier(d, datasetOrName))
  } else if (datasetOrName) {
    dataset = datasetOrName
  } else {
    if (svg) {
      const svgDatasets = getPlotDatasets(svg)
      if (svgDatasets.length > 0) {
        dataset = svgDatasets[0]
      }
    }
    if (!dataset) {
      dataset = globalDataManager.getDatasets()[0]
    }
  }

  currentActiveDataset = dataset
  renderDatasetPreview(overlayEl, dataset)

  if (dataset) {
    const existingOpts = dataset.options || {}
    const fileShow = overlayEl.querySelector<HTMLInputElement>('#propFileShow')
    const plotType = overlayEl.querySelector<HTMLSelectElement>('#propPlotType')
    const lineType = overlayEl.querySelector<HTMLSelectElement>('#propLineType')
    const dotColor = overlayEl.querySelector<HTMLInputElement>('#propDotColor')
    const paintColor = overlayEl.querySelector<HTMLInputElement>('#propPaintColor')
    const lineColor = overlayEl.querySelector<HTMLInputElement>('#propLineColor')
    const sizeInput = overlayEl.querySelector<HTMLInputElement>('#propSizeInput')
    const widthInput = overlayEl.querySelector<HTMLInputElement>('#propWidthInput')
    const pitchInput = overlayEl.querySelector<HTMLInputElement>('#propPitchInput')
    const brushSelect = overlayEl.querySelector<HTMLSelectElement>('#propBrushSelect')

    const xTransCheck = overlayEl.querySelector<HTMLInputElement>('#propXTransCheck')
    const xTransExpr = overlayEl.querySelector<HTMLInputElement>('#propXTransExpr')
    const yTransCheck = overlayEl.querySelector<HTMLInputElement>('#propYTransCheck')
    const yTransExpr = overlayEl.querySelector<HTMLInputElement>('#propYTransExpr')

    const xColSelect = overlayEl.querySelector<HTMLSelectElement>('#propXColumn')
    const yColSelect = overlayEl.querySelector<HTMLSelectElement>('#propYColumn')
    const axisXSelect = overlayEl.querySelector<HTMLSelectElement>('#propAxisX')
    const axisYSelect = overlayEl.querySelector<HTMLSelectElement>('#propAxisY')
    const barOriginInput = overlayEl.querySelector<HTMLInputElement>('#propBarOrigin')

    if (fileShow) fileShow.checked = existingOpts.show !== false
    if (plotType) plotType.value = existingOpts.plotType || 'no_dot'
    if (lineType) lineType.value = existingOpts.lineType || 'solid'
    if (dotColor) dotColor.value = existingOpts.dotColor || '#000000'
    if (paintColor) paintColor.value = existingOpts.paintColor || '#ffffff'
    if (lineColor && (existingOpts.lineColor || dataset?.color)) {
      lineColor.value = existingOpts.lineColor || dataset?.color || '#10b981'
    }
    if (sizeInput) sizeInput.value = String(existingOpts.size || 3)
    if (widthInput) widthInput.value = String(existingOpts.width ?? (dataset?.smpSeriesStylePrefix ? dataset.smpSeriesStylePrefix / 100 : 0.6))
    if (pitchInput) pitchInput.value = String(existingOpts.pitch || 1)
    const validBrushes = ['filled', 'empty', 'white', 'hatch1', 'hatch2', 'hatch3', 'hatch4', 'hatch5', 'hatch6']
    if (brushSelect) brushSelect.value = validBrushes.includes(existingOpts.brush || '') ? existingOpts.brush! : 'filled'

    if (xTransCheck) xTransCheck.checked = !!existingOpts.xTransCheck
    if (xTransExpr) xTransExpr.value = existingOpts.xExpr || 'x'
    if (yTransCheck) yTransCheck.checked = !!existingOpts.yTransCheck
    if (yTransExpr) yTransExpr.value = existingOpts.yExpr || 'y'

    if (xColSelect) xColSelect.value = String(existingOpts.xColumn ?? 1)
    if (yColSelect) yColSelect.value = String(existingOpts.yColumn ?? 2)
    renderPropTable(overlayEl)
    if (axisXSelect) axisXSelect.value = existingOpts.axisX === 'u' ? 'u' : 'x'
    if (axisYSelect) axisYSelect.value = existingOpts.axisY === 'r' ? 'r' : 'y'
    const cp = parseCurveParams(dataset.smpSeriesZerosLine, dataset.smpSeriesFixed5, dataset.smpSeriesStyleLine)
    if (barOriginInput) barOriginInput.value = String(existingOpts.barOrigin ?? cp.barOrigin ?? 0)
    const setErrRadio = (name: string, mode: number) => {
      const targetVal = mode === 1 ? 'plus_plus' : mode === 2 ? 'plus_minus' : 'none'
      overlayEl.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((r) => {
        r.checked = r.value === targetVal
      })
    }
    const countSpec = parseSeriesCountLine(dataset.smpSeriesCountLine)
    setErrRadio('errorBarX', existingOpts.errorBarX ?? countSpec?.errorBarX ?? 0)
    setErrRadio('errorBarY', existingOpts.errorBarY ?? countSpec?.errorBarY ?? 0)

    populateCurveForm(overlayEl, dataset)
  } else {
    populateCurveForm(overlayEl, undefined)
  }

  const activeTabBtn = overlayEl.querySelector('.tab-btn.active')
  const activeTab = activeTabBtn?.getAttribute('data-tab') || 'file'
  if (activeTab === 'plot' && svg) {
    setPropertyDialogTarget({ svg, dataset })
    updatePlotVisual(svg)
  } else {
    setPropertyDialogTarget(null)
    if (svg) updatePlotVisual(svg)
  }
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
  renderSamplePreview(overlayEl)
}

export function hidePropertyDialog(overlayEl: HTMLElement): void {
  if (tableSyncTimer !== null) {
    window.clearTimeout(tableSyncTimer)
    tableSyncTimer = null
  }
  isCreateMode = false
  overlayEl.style.display = 'none'
  const svg = currentTargetSvg
  setPropertyDialogTarget(null)
  if (svg) updatePlotVisual(svg)
  currentTargetSvg = null
  currentActiveDataset = undefined
}
