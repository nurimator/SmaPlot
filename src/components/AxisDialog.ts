import type { SmpAxisSpec, SmpPlotDoc } from '../types.ts'
import { bindDialogEnterSubmit, bringDialogToFront, makeDraggable } from '../utils/draggable.ts'
import { AXIS_SCALE_TYPE_CODES, axisScaleTypeName, computeAutoStep, computeLogAutoStep, isLogScaleType } from '../utils/scale.ts'
import { readAxisLabelFormat, readAxisRange, writeAxisLabelFormat, writeAxisRange } from '../utils/axisLabels.ts'
import { activeSvgs, clearPlotScale, getPlotSmpDoc, getSelectedPlotSvg, setAxisSync, updatePlotVisual } from './plot/index.ts'
import { pushUndoState } from '../utils/undoManager.ts'

type AxisTarget = 'x' | 'y' | 'u' | 'r'

let currentAxisTarget: AxisTarget = 'x'
let currentTargetSvg: SVGSVGElement | null = null
const linkOtherGraph: Record<AxisTarget, boolean> = { x: false, y: false, u: false, r: false }

function parseIntOr(raw: string | undefined, fallback: number): number {
  const v = parseInt(raw ?? '', 10)
  return Number.isFinite(v) ? v : fallback
}

function parseFloatOr(raw: string | undefined, fallback: number): number {
  const v = parseFloat(raw ?? '')
  return Number.isFinite(v) ? v : fallback
}

function syncAxisPair(source: SmpAxisSpec, target: SmpAxisSpec): void {
  target.min = source.min
  target.max = source.max
  target.step = source.step
  target.subDivs = source.subDivs
  target.autoStep = source.autoStep
  target.logScale = source.logScale
  target.scaleType = source.scaleType

  target.showTicks = source.showTicks

  target.showSubTicks = source.showSubTicks
  target.insideTicks = source.insideTicks

  target.majorIn = source.majorIn
  target.majorOut = source.majorOut
  target.majorLength = source.majorLength
  target.majorWidth = source.majorWidth
  target.majorColor = source.majorColor
  target.majorStyle = source.majorStyle

  target.minorIn = source.minorIn
  target.minorOut = source.minorOut
  target.minorLength = source.minorLength
  target.minorWidth = source.minorWidth
  target.minorColor = source.minorColor
  target.minorStyle = source.minorStyle

  target.fontSize = source.fontSize
  target.fontFamily = source.fontFamily
  target.fontWeight = source.fontWeight
  target.fontStyle = source.fontStyle
  target.labelColor = source.labelColor
  target.labelColorCode = source.labelColorCode
  target.addPlusSign = source.addPlusSign

  target.rawFormatSci = source.rawFormatSci
  target.rawFixedTail = source.rawFixedTail
  target.rawLine2Tail = source.rawLine2Tail
  target.rawFontExtra = source.rawFontExtra
  target.hasLabelFormula = source.hasLabelFormula
  target.labelFormula = source.labelFormula
}

export function initAxisDialog(overlayEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#axisDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')

  if (dialogEl && headerEl) {
    makeDraggable(dialogEl, headerEl)
  }
  bindDialogEnterSubmit(overlayEl, '#applyAxisBtn')

  const closeBtn = overlayEl.querySelector('#closeAxisDialogBtn')
  const cancelBtn = overlayEl.querySelector('#cancelAxisBtn')
  const applyBtn = overlayEl.querySelector('#applyAxisBtn')
  const tabs = overlayEl.querySelectorAll<HTMLButtonElement>('.tab-btn')

  const axisDraw = overlayEl.querySelector<HTMLInputElement>('#axisDraw')
  const axisAutoStep = overlayEl.querySelector<HTMLInputElement>('#axisAutoStep')
  const axisFrom = overlayEl.querySelector<HTMLInputElement>('#axisFrom')
  const axisTo = overlayEl.querySelector<HTMLInputElement>('#axisTo')
  const axisIncrement = overlayEl.querySelector<HTMLInputElement>('#axisIncrement')
  const axisDivision = overlayEl.querySelector<HTMLInputElement>('#axisDivision')
  const axisSync = overlayEl.querySelector<HTMLInputElement>('#axisSync')
  const axisLinkOther = overlayEl.querySelector<HTMLInputElement>('#axisLinkOther')
  const axisTypeInputs = Array.from(overlayEl.querySelectorAll<HTMLInputElement>('input[name="axisType"]'))

  const axisMajorIn = overlayEl.querySelector<HTMLInputElement>('#axisMajorIn')

  const axisMajorOut = overlayEl.querySelector<HTMLInputElement>('#axisMajorOut')
  const axisMajorColor = overlayEl.querySelector<HTMLInputElement>('#axisMajorColor')
  const axisMajorWidth = overlayEl.querySelector<HTMLInputElement>('#axisMajorWidth')
  const axisMajorStyle = overlayEl.querySelector<HTMLSelectElement>('#axisMajorStyle')
  const axisMajorLength = overlayEl.querySelector<HTMLInputElement>('#axisMajorLength')
  const axisDrawLimitation = overlayEl.querySelector<HTMLInputElement>('#axisDrawLimitation')
  const axisRangeMin = overlayEl.querySelector<HTMLInputElement>('#axisRangeMin')
  const axisRangeMax = overlayEl.querySelector<HTMLInputElement>('#axisRangeMax')
  const axisCrossingPoint = overlayEl.querySelector<HTMLSelectElement>('#axisCrossingPoint')

  const axisMinorIn = overlayEl.querySelector<HTMLInputElement>('#axisMinorIn')
  const axisMinorOut = overlayEl.querySelector<HTMLInputElement>('#axisMinorOut')
  const axisMinorColor = overlayEl.querySelector<HTMLInputElement>('#axisMinorColor')
  const axisMinorWidth = overlayEl.querySelector<HTMLInputElement>('#axisMinorWidth')
  const axisMinorStyle = overlayEl.querySelector<HTMLSelectElement>('#axisMinorStyle')
  const axisMinorLength = overlayEl.querySelector<HTMLInputElement>('#axisMinorLength')

  const axisDrawLabels = overlayEl.querySelector<HTMLInputElement>('#axisDrawLabels')
  const axisZeroDraw = overlayEl.querySelector<HTMLInputElement>('#axisZeroDraw')
  const axisDrawExponent = overlayEl.querySelector<HTMLInputElement>('#axisDrawExponent')
  const axisZeroAsZero = overlayEl.querySelector<HTMLInputElement>('#axisZeroAsZero')
  const axisFontFamily = overlayEl.querySelector<HTMLSelectElement>('#axisFontFamily')
  const axisLabelColor = overlayEl.querySelector<HTMLInputElement>('#axisLabelColor')
  const axisFontStyle = overlayEl.querySelector<HTMLSelectElement>('#axisFontStyle')
  const axisFontSize = overlayEl.querySelector<HTMLInputElement>('#axisFontSize')
  const axisShiftRight = overlayEl.querySelector<HTMLInputElement>('#axisShiftRight')
  const axisShiftDown = overlayEl.querySelector<HTMLInputElement>('#axisShiftDown')
  const axisAddPlusSign = overlayEl.querySelector<HTMLInputElement>('#axisAddPlusSign')
  const axisMergeZeroLabels = overlayEl.querySelector<HTMLInputElement>('#axisMergeZeroLabels')
  const axisLabel1 = overlayEl.querySelector<HTMLInputElement>('#axisLabel1')
  const axisLabel2 = overlayEl.querySelector<HTMLInputElement>('#axisLabel2')
  const axisInterval = overlayEl.querySelector<HTMLInputElement>('#axisInterval')
  const axisFigures = overlayEl.querySelector<HTMLInputElement>('#axisFigures')
  const axisDecimals = overlayEl.querySelector<HTMLInputElement>('#axisDecimals')

  const ensureTopAxis = (smpDoc: SmpPlotDoc): SmpAxisSpec => {
    if (!smpDoc.axisTop) {
      smpDoc.axisTop = { ...smpDoc.axisX, showLabels: false, isSynced: smpDoc.syncWithU !== false }
    }
    return smpDoc.axisTop
  }

  const ensureRightAxis = (smpDoc: SmpPlotDoc): SmpAxisSpec => {
    if (!smpDoc.axisRight) {
      smpDoc.axisRight = { ...smpDoc.axisY, showLabels: false, isSynced: smpDoc.syncWithR !== false }
    }
    return smpDoc.axisRight
  }

  const resolveTargetSpec = (smpDoc: SmpPlotDoc): SmpAxisSpec => {
    if (currentAxisTarget === 'x') return smpDoc.axisX
    if (currentAxisTarget === 'y') return smpDoc.axisY
    if (currentAxisTarget === 'u') return ensureTopAxis(smpDoc)
    return ensureRightAxis(smpDoc)
  }

  // Runs on change (blur/Enter/radio toggle) only: writing back to #axisFrom/#axisTo
  // during input would overwrite the field the user is still typing into.
  const sanitizeLogAxisRange = (): void => {
    const svg = currentTargetSvg || getSelectedPlotSvg()
    if (!svg) return
    const smpDoc = getPlotSmpDoc(svg)
    if (!smpDoc) return
    const targetSpec = resolveTargetSpec(smpDoc)
    if (!targetSpec.logScale) return
    if (!Number.isFinite(targetSpec.min) || targetSpec.min <= 0) {
      targetSpec.min = Number.isFinite(targetSpec.max) && targetSpec.max > 0 ? targetSpec.max / 1000 : 0.1
    }
    if (!Number.isFinite(targetSpec.max) || targetSpec.max <= targetSpec.min) {
      targetSpec.max = targetSpec.min * 100
    }
    if (axisFrom) axisFrom.value = String(targetSpec.min)
    if (axisTo) axisTo.value = String(targetSpec.max)
  }

  const applyAxisOptions = (sanitizeInputs = false): void => {
    const svg = currentTargetSvg || getSelectedPlotSvg()
    if (!svg) return
    const smpDoc = getPlotSmpDoc(svg)
    if (!smpDoc) return

    const targetSpec = resolveTargetSpec(smpDoc)

    const selectedAxisType = axisTypeInputs.find((input) => input.checked)?.value
    if (selectedAxisType) {
      const scaleType = AXIS_SCALE_TYPE_CODES[selectedAxisType]
      if (scaleType !== undefined) targetSpec.scaleType = scaleType
      targetSpec.logScale = isLogScaleType(scaleType)
    }

    if (axisDraw) targetSpec.showTicks = axisDraw.checked
    if (axisFrom && axisFrom.value !== '') targetSpec.min = parseFloat(axisFrom.value)
    if (axisTo && axisTo.value !== '') targetSpec.max = parseFloat(axisTo.value)
    if (sanitizeInputs) sanitizeLogAxisRange()

    if (axisAutoStep) {
      targetSpec.autoStep = axisAutoStep.checked
    }

    if (targetSpec.logScale) {
      if (targetSpec.autoStep) {
        targetSpec.step = computeLogAutoStep(targetSpec.min, targetSpec.max).increment
        if (axisIncrement) axisIncrement.value = String(Math.abs(targetSpec.step))
      } else {
        const typed = Math.abs(parseFloat(axisIncrement?.value ?? ''))
        if (Number.isFinite(typed) && typed > 0) targetSpec.step = typed
        else if (!Number.isFinite(targetSpec.step) || Math.abs(targetSpec.step) <= 0) targetSpec.step = 1
      }
    } else if (targetSpec.autoStep) {
      const auto = computeAutoStep(targetSpec.min, targetSpec.max)
      targetSpec.step = auto.increment
      targetSpec.subDivs = auto.division
      if (axisIncrement) axisIncrement.value = String(auto.increment)
      if (axisDivision) axisDivision.value = String(auto.division)
    } else if (axisIncrement && axisIncrement.value !== '') {
      targetSpec.step = Math.abs(parseFloat(axisIncrement.value)) || 1
    }

    if (axisDivision && axisDivision.value !== '') targetSpec.subDivs = parseInt(axisDivision.value, 10) || 5

    if (axisMajorIn) targetSpec.majorIn = axisMajorIn.checked
    if (axisMajorOut) targetSpec.majorOut = axisMajorOut.checked
    if (axisMajorColor) targetSpec.majorColor = axisMajorColor.value
    if (axisMajorWidth && axisMajorWidth.value !== '') targetSpec.majorWidth = parseFloat(axisMajorWidth.value) || 0.4
    if (axisMajorStyle) targetSpec.majorStyle = axisMajorStyle.value
    if (axisMajorLength && axisMajorLength.value !== '') targetSpec.majorLength = parseFloat(axisMajorLength.value) || 6

    if (axisMinorIn) targetSpec.minorIn = axisMinorIn.checked
    if (axisMinorOut) targetSpec.minorOut = axisMinorOut.checked
    if (axisMinorColor) targetSpec.minorColor = axisMinorColor.value
    if (axisMinorWidth && axisMinorWidth.value !== '') targetSpec.minorWidth = parseFloat(axisMinorWidth.value) || 0.4
    if (axisMinorStyle) targetSpec.minorStyle = axisMinorStyle.value
    if (axisMinorLength && axisMinorLength.value !== '') targetSpec.minorLength = parseFloat(axisMinorLength.value) || 3

    if (axisDrawLabels) targetSpec.showLabels = axisDrawLabels.checked
    if (axisFontFamily) targetSpec.fontFamily = axisFontFamily.value
    if (axisLabelColor) targetSpec.labelColor = axisLabelColor.value
    if (axisFontStyle) {
      targetSpec.fontStyle = axisFontStyle.value
      targetSpec.fontWeight = axisFontStyle.value === 'bold' ? 700 : 400
    }
    if (axisFontSize && axisFontSize.value !== '') targetSpec.fontSize = parseInt(axisFontSize.value, 10) || 24
    if (axisShiftRight && axisShiftRight.value !== '') targetSpec.shiftRight = parseFloat(axisShiftRight.value) || 0
    if (axisShiftDown && axisShiftDown.value !== '') targetSpec.shiftDown = parseFloat(axisShiftDown.value) || 0
    if (axisAddPlusSign) targetSpec.addPlusSign = axisAddPlusSign.checked
    if (axisMergeZeroLabels) smpDoc.mergeZeroLabels = axisMergeZeroLabels.checked
    if (axisLinkOther) linkOtherGraph[currentAxisTarget] = axisLinkOther.checked

    const crossVal = axisCrossingPoint?.value || 'auto'
    const crossPos = crossVal === 'auto' ? -1 : parseIntOr(crossVal, -1)

    writeAxisRange(targetSpec, {
      limited: axisDrawLimitation?.checked ?? false,
      startRatio: parseFloatOr(axisRangeMin?.value, 0) / 100,
      endRatio: parseFloatOr(axisRangeMax?.value, 100) / 100,
      crossPos,
    })

    const rawLabelCount = parseIntOr(axisLabel2?.value, -1)
    writeAxisLabelFormat(targetSpec, {
      addPlus: axisAddPlusSign?.checked ?? false,
      zeroAsInt: axisZeroDraw?.checked ?? true,
      keepZeros: axisZeroAsZero?.checked ?? false,
      drawExponent: axisDrawExponent?.checked ?? true,
      labelStart: Math.max(0, parseIntOr(axisLabel1?.value, 1) - 1),
      labelCount: rawLabelCount < 0 ? -1 : rawLabelCount,
      labelInterval: Math.max(1, parseIntOr(axisInterval?.value, 1)),
      intDigits: Math.max(1, parseIntOr(axisFigures?.value, 5)),
      fracDigits: Math.max(0, parseIntOr(axisDecimals?.value, 5)),
    })

    if (currentAxisTarget === 'x' || currentAxisTarget === 'u') {
      const isSynced = axisSync ? axisSync.checked : true
      const axisTop = ensureTopAxis(smpDoc)
      if (isSynced) {
        if (currentAxisTarget === 'x') {
          syncAxisPair(smpDoc.axisX, axisTop)
        } else {
          syncAxisPair(axisTop, smpDoc.axisX)
        }
      }
      setAxisSync(smpDoc, 'u', isSynced)
    } else if (currentAxisTarget === 'y' || currentAxisTarget === 'r') {
      const isSynced = axisSync ? axisSync.checked : true
      const axisRight = ensureRightAxis(smpDoc)
      if (isSynced) {
        if (currentAxisTarget === 'y') {
          syncAxisPair(smpDoc.axisY, axisRight)
        } else {
          syncAxisPair(axisRight, smpDoc.axisY)
        }
      }
      setAxisSync(smpDoc, 'r', isSynced)
    }

    if (linkOtherGraph[currentAxisTarget]) {
      for (const otherSvg of activeSvgs) {
        if (otherSvg === svg) continue
        const otherDoc = getPlotSmpDoc(otherSvg)
        if (!otherDoc) continue
        const otherSpec =
          currentAxisTarget === 'x' ? otherDoc.axisX
            : currentAxisTarget === 'y' ? otherDoc.axisY
              : currentAxisTarget === 'u' ? ensureTopAxis(otherDoc)
                : ensureRightAxis(otherDoc)
        otherSpec.autoStep = targetSpec.autoStep
        otherSpec.min = targetSpec.min
        otherSpec.max = targetSpec.max
        otherSpec.step = targetSpec.step
        otherSpec.subDivs = targetSpec.subDivs
        otherSpec.scaleType = targetSpec.scaleType
        otherSpec.logScale = targetSpec.logScale
        if (currentAxisTarget === 'x' && otherDoc.syncWithU !== false && otherDoc.axisTop) {
          syncAxisPair(otherDoc.axisX, otherDoc.axisTop)
        } else if (currentAxisTarget === 'y' && otherDoc.syncWithR !== false && otherDoc.axisRight) {
          syncAxisPair(otherDoc.axisY, otherDoc.axisRight)
        } else if (currentAxisTarget === 'u' && otherDoc.syncWithU !== false) {
          syncAxisPair(otherSpec, otherDoc.axisX)
        } else if (currentAxisTarget === 'r' && otherDoc.syncWithR !== false) {
          syncAxisPair(otherSpec, otherDoc.axisY)
        }
        updatePlotVisual(otherSvg)
      }
    }

    updatePlotVisual(svg)
    pushUndoState()
  }

  const hide = () => hideAxisDialog(overlayEl)

  closeBtn?.addEventListener('click', hide)
  cancelBtn?.addEventListener('click', hide)
  applyBtn?.addEventListener('click', () => {
    applyAxisOptions()
    hide()
  })

  const allControls = [
    axisDraw, axisFrom, axisTo, axisDivision, axisSync, axisLinkOther, ...axisTypeInputs,

    axisMajorIn, axisMajorOut, axisMajorColor, axisMajorWidth, axisMajorStyle, axisMajorLength,
    axisDrawLimitation, axisRangeMin, axisRangeMax, axisCrossingPoint,
    axisMinorIn, axisMinorOut, axisMinorColor, axisMinorWidth, axisMinorStyle, axisMinorLength,
    axisDrawLabels, axisZeroDraw, axisDrawExponent, axisZeroAsZero,
    axisFontFamily, axisLabelColor, axisFontStyle, axisFontSize, axisShiftRight, axisShiftDown,
    axisAddPlusSign, axisMergeZeroLabels, axisLabel1, axisLabel2, axisInterval, axisFigures, axisDecimals
  ]
  allControls.forEach(ctrl => {
    ctrl?.addEventListener('change', () => applyAxisOptions(true))
    ctrl?.addEventListener('input', () => applyAxisOptions(false))
  })

  axisAutoStep?.addEventListener('change', () => {
    const logSelected = axisTypeInputs.some((input) => input.checked && (input.value === 'log10' || input.value === 'log10_normal'))
    if (axisAutoStep && axisAutoStep.checked) {
      if (!logSelected && axisFrom && axisTo) {
        const minVal = parseFloat(axisFrom.value) || 0
        const maxVal = parseFloat(axisTo.value) || 100
        const autoSt = computeAutoStep(minVal, maxVal)
        if (axisIncrement) {
          axisIncrement.value = String(autoSt.increment)
        }
        if (axisDivision) {
          axisDivision.value = String(autoSt.division)
        }
      }
    }
    applyAxisOptions()
  })

  overlayEl.querySelector<HTMLButtonElement>('#axisAutoRangeBtn')?.addEventListener('click', () => {
    const svg = currentTargetSvg || getSelectedPlotSvg()
    if (!svg) return
    const doc = getPlotSmpDoc(svg)
    const syncedU = currentAxisTarget === 'u' && !!doc && doc.syncWithU !== false && doc.axisTop?.isSynced !== false
    const syncedR = currentAxisTarget === 'r' && !!doc && doc.syncWithR !== false && doc.axisRight?.isSynced !== false
    clearPlotScale(syncedU ? 'x' : syncedR ? 'y' : currentAxisTarget, svg)
    showAxisDialog(overlayEl, currentAxisTarget, svg)
    pushUndoState()
  })

  axisIncrement?.addEventListener('input', () => {
    if (axisAutoStep) axisAutoStep.checked = false
    applyAxisOptions()
  })

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'))
      tab.classList.add('active')

      const tabName = tab.getAttribute('data-tab')
      const tabContents = overlayEl.querySelectorAll('.tab-content')
      tabContents.forEach((tc) => tc.classList.remove('active'))

      const targetContent = overlayEl.querySelector(`#tab-${tabName}`)
      targetContent?.classList.add('active')
    })
  })
}

export function showAxisDialog(
  overlayEl: HTMLElement,
  axisType: AxisTarget = 'x',
  targetSvg?: SVGSVGElement | null
): void {
  currentAxisTarget = axisType
  currentTargetSvg = targetSvg || getSelectedPlotSvg()

  const titleEl = overlayEl.querySelector<HTMLElement>('#axisDialogTitle')
  if (titleEl) {
    titleEl.textContent = `${axisType.toUpperCase()}-axis`
  }
  const syncLabelEl = overlayEl.querySelector<HTMLElement>('#axisSyncLabel')
  if (syncLabelEl) {
    if (axisType === 'x') syncLabelEl.textContent = 'Sync with U-axis'
    else if (axisType === 'u') syncLabelEl.textContent = 'Sync with X-axis'
    else if (axisType === 'y') syncLabelEl.textContent = 'Sync with R-axis'
    else syncLabelEl.textContent = 'Sync with Y-axis'
  }

  // Populate values from active plot's SmpDoc
  const svg = currentTargetSvg
  if (svg) {
    const smpDoc = getPlotSmpDoc(svg)
    if (smpDoc) {
      let spec: SmpAxisSpec
      let isSynced: boolean

      if (axisType === 'x') {
        spec = smpDoc.axisX
        isSynced = smpDoc.syncWithU !== false && smpDoc.axisX.isSynced !== false
      } else if (axisType === 'y') {
        spec = smpDoc.axisY
        isSynced = smpDoc.syncWithR !== false && smpDoc.axisY.isSynced !== false
      } else if (axisType === 'u') {
        if (!smpDoc.axisTop) {
          smpDoc.axisTop = { ...smpDoc.axisX, showLabels: false, isSynced: smpDoc.syncWithU !== false }
        }
        spec = smpDoc.axisTop
        isSynced = smpDoc.syncWithU !== false && smpDoc.axisTop.isSynced !== false
      } else {
        if (!smpDoc.axisRight) {
          smpDoc.axisRight = { ...smpDoc.axisY, showLabels: false, isSynced: smpDoc.syncWithR !== false }
        }
        spec = smpDoc.axisRight
        isSynced = smpDoc.syncWithR !== false && smpDoc.axisRight.isSynced !== false
      }

      const axisDraw = overlayEl.querySelector<HTMLInputElement>('#axisDraw')
      const axisSync = overlayEl.querySelector<HTMLInputElement>('#axisSync')
      const axisFrom = overlayEl.querySelector<HTMLInputElement>('#axisFrom')
      const axisTo = overlayEl.querySelector<HTMLInputElement>('#axisTo')
      const axisAutoStep = overlayEl.querySelector<HTMLInputElement>('#axisAutoStep')
      const axisIncrement = overlayEl.querySelector<HTMLInputElement>('#axisIncrement')
      const axisDivision = overlayEl.querySelector<HTMLInputElement>('#axisDivision')
      const axisTypeInputs = Array.from(overlayEl.querySelectorAll<HTMLInputElement>('input[name="axisType"]'))

      const axisMajorIn = overlayEl.querySelector<HTMLInputElement>('#axisMajorIn')

      const axisMajorOut = overlayEl.querySelector<HTMLInputElement>('#axisMajorOut')
      const axisMajorColor = overlayEl.querySelector<HTMLInputElement>('#axisMajorColor')
      const axisMajorWidth = overlayEl.querySelector<HTMLInputElement>('#axisMajorWidth')
      const axisMajorStyle = overlayEl.querySelector<HTMLSelectElement>('#axisMajorStyle')
      const axisMajorLength = overlayEl.querySelector<HTMLInputElement>('#axisMajorLength')

      const axisMinorIn = overlayEl.querySelector<HTMLInputElement>('#axisMinorIn')
      const axisMinorOut = overlayEl.querySelector<HTMLInputElement>('#axisMinorOut')
      const axisMinorColor = overlayEl.querySelector<HTMLInputElement>('#axisMinorColor')
      const axisMinorWidth = overlayEl.querySelector<HTMLInputElement>('#axisMinorWidth')
      const axisMinorStyle = overlayEl.querySelector<HTMLSelectElement>('#axisMinorStyle')
      const axisMinorLength = overlayEl.querySelector<HTMLInputElement>('#axisMinorLength')

      const axisDrawLabels = overlayEl.querySelector<HTMLInputElement>('#axisDrawLabels')
      const axisFontFamily = overlayEl.querySelector<HTMLSelectElement>('#axisFontFamily')
      const axisLabelColor = overlayEl.querySelector<HTMLInputElement>('#axisLabelColor')
      const axisFontStyle = overlayEl.querySelector<HTMLSelectElement>('#axisFontStyle')
      const axisFontSize = overlayEl.querySelector<HTMLInputElement>('#axisFontSize')
      const axisShiftRight = overlayEl.querySelector<HTMLInputElement>('#axisShiftRight')
      const axisShiftDown = overlayEl.querySelector<HTMLInputElement>('#axisShiftDown')
      const axisAddPlusSign = overlayEl.querySelector<HTMLInputElement>('#axisAddPlusSign')
      const axisMergeZeroLabels = overlayEl.querySelector<HTMLInputElement>('#axisMergeZeroLabels')

      const rangeSpec = isSynced && axisType === 'u' ? smpDoc.axisX : isSynced && axisType === 'r' ? smpDoc.axisY : spec

      if (axisSync) axisSync.checked = isSynced
      axisTypeInputs.forEach((input) => { input.checked = false })
      const typeInput = axisTypeInputs.find((input) => input.value === axisScaleTypeName(rangeSpec.scaleType, rangeSpec.logScale))
      if (typeInput) typeInput.checked = true
      if (axisDraw) axisDraw.checked = spec.showTicks !== false

      if (axisFrom) axisFrom.value = String(rangeSpec.min)
      if (axisTo) axisTo.value = String(rangeSpec.max)
      if (axisAutoStep) axisAutoStep.checked = rangeSpec.autoStep ?? false
      if (axisIncrement) axisIncrement.value = String(Math.abs(rangeSpec.step))
      if (axisDivision) axisDivision.value = String(rangeSpec.subDivs || 5)

      if (axisMajorIn) axisMajorIn.checked = spec.majorIn ?? (spec.insideTicks !== false)
      if (axisMajorOut) axisMajorOut.checked = spec.majorOut ?? false
      if (axisMajorColor) axisMajorColor.value = spec.majorColor || '#000000'
      if (axisMajorWidth) axisMajorWidth.value = String(spec.majorWidth ?? 0.4)
      if (axisMajorStyle) axisMajorStyle.value = spec.majorStyle || 'solid'
      if (axisMajorLength) axisMajorLength.value = String(spec.majorLength ?? 6)

      if (axisMinorIn) axisMinorIn.checked = spec.minorIn ?? (spec.insideTicks !== false)
      if (axisMinorOut) axisMinorOut.checked = spec.minorOut ?? false
      if (axisMinorColor) axisMinorColor.value = spec.minorColor || '#000000'
      if (axisMinorWidth) axisMinorWidth.value = String(spec.minorWidth ?? 0.4)
      if (axisMinorStyle) axisMinorStyle.value = spec.minorStyle || 'solid'
      if (axisMinorLength) axisMinorLength.value = String(spec.minorLength ?? 3)

      if (axisDrawLabels) axisDrawLabels.checked = spec.showLabels !== false
      if (axisFontFamily) axisFontFamily.value = spec.fontFamily || 'Times New Roman'
      if (axisLabelColor) axisLabelColor.value = spec.labelColor || '#000000'
      if (axisFontStyle) axisFontStyle.value = spec.fontStyle || (spec.fontWeight >= 600 ? 'bold' : 'regular')
      if (axisFontSize) {
        axisFontSize.value = String(spec.fontSize || 24)
      }
      if (axisShiftRight) axisShiftRight.value = String(spec.shiftRight || 0)
      if (axisShiftDown) axisShiftDown.value = String(spec.shiftDown || 0)
      if (axisAddPlusSign) axisAddPlusSign.checked = spec.addPlusSign ?? false
      if (axisMergeZeroLabels) axisMergeZeroLabels.checked = !!smpDoc.mergeZeroLabels

      const axisLinkOther = overlayEl.querySelector<HTMLInputElement>('#axisLinkOther')
      const axisDrawLimitation = overlayEl.querySelector<HTMLInputElement>('#axisDrawLimitation')
      const axisRangeMin = overlayEl.querySelector<HTMLInputElement>('#axisRangeMin')
      const axisRangeMax = overlayEl.querySelector<HTMLInputElement>('#axisRangeMax')
      const axisCrossingPoint = overlayEl.querySelector<HTMLSelectElement>('#axisCrossingPoint')
      const axisZeroDraw = overlayEl.querySelector<HTMLInputElement>('#axisZeroDraw')
      const axisDrawExponent = overlayEl.querySelector<HTMLInputElement>('#axisDrawExponent')
      const axisZeroAsZero = overlayEl.querySelector<HTMLInputElement>('#axisZeroAsZero')
      const axisLabel1 = overlayEl.querySelector<HTMLInputElement>('#axisLabel1')
      const axisLabel2 = overlayEl.querySelector<HTMLInputElement>('#axisLabel2')
      const axisInterval = overlayEl.querySelector<HTMLInputElement>('#axisInterval')
      const axisFigures = overlayEl.querySelector<HTMLInputElement>('#axisFigures')
      const axisDecimals = overlayEl.querySelector<HTMLInputElement>('#axisDecimals')

      const range = readAxisRange(spec)
      const fmt = readAxisLabelFormat(spec)
      if (axisLinkOther) axisLinkOther.checked = linkOtherGraph[axisType]
      if (axisDrawLimitation) axisDrawLimitation.checked = range.limited
      if (axisRangeMin) axisRangeMin.value = String(Math.round(range.startRatio * 100))
      if (axisRangeMax) axisRangeMax.value = String(Math.round(range.endRatio * 100))
      if (axisCrossingPoint) {
        axisCrossingPoint.querySelectorAll('option[data-custom="1"]').forEach((o) => o.remove())
        const crossStr = range.crossPos < 0 ? 'auto' : String(range.crossPos)
        if (!Array.from(axisCrossingPoint.options).some((o) => o.value === crossStr)) {
          const opt = document.createElement('option')
          opt.value = crossStr
          opt.dataset.custom = '1'
          opt.textContent = `${Number((range.crossPos / 100).toFixed(2))}%`
          axisCrossingPoint.appendChild(opt)
        }
        axisCrossingPoint.value = crossStr
      }
      if (axisZeroDraw) axisZeroDraw.checked = fmt.zeroAsInt
      if (axisZeroAsZero) axisZeroAsZero.checked = fmt.keepZeros
      if (axisDrawExponent) axisDrawExponent.checked = fmt.drawExponent
      if (axisLabel1) axisLabel1.value = String(fmt.labelStart + 1)
      if (axisLabel2) axisLabel2.value = String(fmt.labelCount)
      if (axisInterval) axisInterval.value = String(fmt.labelInterval)
      if (axisFigures) axisFigures.value = String(fmt.intDigits)
      if (axisDecimals) axisDecimals.value = String(fmt.fracDigits)
    }
  }

  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#axisDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
  const fromEl = overlayEl.querySelector<HTMLInputElement>('#axisFrom')
  if (fromEl && overlayEl.querySelector('#tab-axis-scale')?.classList.contains('active')) {
    fromEl.focus()
    fromEl.select()
  }
}

export function hideAxisDialog(overlayEl: HTMLElement): void {
  overlayEl.style.display = 'none'
}

