import type { Dataset, SmpAxisSpec, SmpMetadata, SmpPlotDoc } from '../../types.ts'
import {
  axisScaleKind,
  createValueScale,
  isInverseScaleType,
  niceAxisBounds,
  niceLogAxisBounds,
  resolveAxisStep,
  type ValueScale,
} from '../../utils/scale.ts'
import { parseSmpMasks } from '../../utils/smpSeriesSpec.ts'
import { getProcessedDataset } from './dataset.ts'
import { getExplicitSelectedPlotSvg, getMultiSelectedSvgs, getSelectedPlotSvg } from './selection.ts'
import { PLOT_MARGIN } from './svg.ts'
import {
  activeSvgs,
  autoScaleSvgs,
  svgBaseScaleMap,
  svgDataMap,
  svgSmpDocMap,
  svgSmpMetaMap,
} from './state.ts'
import { updatePlotVisual } from './drawPlot.ts'

export const SMP_SCALE = 0.02

function styleNumber(value: string, fallback: number): number {
  const parsed = parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function getSvgRectForSmpDoc(doc: SmpPlotDoc): {
  svgLeft: number
  svgTop: number
  svgWidth: number
  svgHeight: number
} {
  const frameLeft = doc.left * SMP_SCALE
  const frameTop = doc.top * SMP_SCALE
  const frameWidth = doc.width * SMP_SCALE
  const frameHeight = doc.height * SMP_SCALE

  const svgLeft = frameLeft - PLOT_MARGIN.l
  const svgTop = frameTop - PLOT_MARGIN.t
  const svgWidth = frameWidth + PLOT_MARGIN.l + PLOT_MARGIN.r
  const svgHeight = frameHeight + PLOT_MARGIN.t + PLOT_MARGIN.b

  return { svgLeft, svgTop, svgWidth, svgHeight }
}

export function computeVisiblePlotCenterMm(svg: SVGSVGElement): {
  xMm: number
  yMm: number
  docWidthMm: number
  docHeightMm: number
} {
  const doc = svgSmpDocMap.get(svg)
  const docWidthMm = ((doc?.width || 14000) / 100) || 140
  const docHeightMm = ((doc?.height || 10000) / 100) || 100
  const fallback = {
    xMm: Number((docWidthMm / 2).toFixed(1)),
    yMm: Number((docHeightMm / 2).toFixed(1)),
    docWidthMm,
    docHeightMm,
  }

  const svgRect = svg.getBoundingClientRect()
  const svgW = svg.clientWidth || parseFloat(svg.style.width) || 400
  const svgH = svg.clientHeight || parseFloat(svg.style.height) || 300
  if (svgRect.width <= 0 || svgRect.height <= 0 || svgW <= 0 || svgH <= 0) return fallback

  const scaleX = svgRect.width / svgW
  const scaleY = svgRect.height / svgH
  const plotL = svgRect.left + PLOT_MARGIN.l * scaleX
  const plotR = svgRect.right - PLOT_MARGIN.r * scaleX
  const plotT = svgRect.top + PLOT_MARGIN.t * scaleY
  const plotB = svgRect.bottom - PLOT_MARGIN.b * scaleY
  if (plotR <= plotL || plotB <= plotT) return fallback

  const wsEl = document.querySelector<HTMLElement>('.workspace-grid')
  const wsRect = wsEl?.getBoundingClientRect()
  const viewL = wsRect ? Math.max(0, wsRect.left) : 0
  const viewR = wsRect ? Math.min(window.innerWidth, wsRect.right) : window.innerWidth
  const viewT = wsRect ? Math.max(0, wsRect.top) : 0
  const viewB = wsRect ? Math.min(window.innerHeight, wsRect.bottom) : window.innerHeight

  const visL = Math.max(plotL, viewL)
  const visR = Math.min(plotR, viewR)
  const visT = Math.max(plotT, viewT)
  const visB = Math.min(plotB, viewB)
  if (visR - visL < 16 || visB - visT < 16) return fallback

  const cxRatio = Math.max(0.08, Math.min(0.92, ((visL + visR) / 2 - plotL) / (plotR - plotL)))
  const cyRatio = Math.max(0.08, Math.min(0.92, ((visT + visB) / 2 - plotT) / (plotB - plotT)))
  return {
    xMm: Number((cxRatio * docWidthMm).toFixed(1)),
    yMm: Number((cyRatio * docHeightMm).toFixed(1)),
    docWidthMm,
    docHeightMm,
  }
}

export function setPlotSmpMeta(svg: SVGSVGElement, meta: SmpMetadata): void {
  svgSmpMetaMap.set(svg, meta)
}

export function setPlotSmpDoc(svg: SVGSVGElement, doc: SmpPlotDoc): void {
  svgSmpDocMap.set(svg, doc)
  autoScaleSvgs.delete(svg)
}

export function getPlotSmpDoc(svg: SVGSVGElement): SmpPlotDoc | undefined {
  return svgSmpDocMap.get(svg)
}

export function setAxisSync(smpDoc: SmpPlotDoc, axis: 'u' | 'r', synced: boolean): void {
  const primary = axis === 'u' ? smpDoc.axisX : smpDoc.axisY
  const secondary = axis === 'u' ? smpDoc.axisTop : smpDoc.axisRight
  const wasSynced = (axis === 'u' ? smpDoc.syncWithU : smpDoc.syncWithR) !== false && primary.isSynced !== false
  if (wasSynced !== synced) {
    delete primary.linkedAxis
    if (secondary) delete secondary.linkedAxis
  }
  if (axis === 'u') {
    if (!smpDoc.axisTop) {
      smpDoc.axisTop = { ...smpDoc.axisX, showLabels: !synced, isSynced: synced }
    }
    smpDoc.syncWithU = synced
    smpDoc.axisX.isSynced = synced
    smpDoc.axisTop.isSynced = synced
    if (synced) {
      smpDoc.axisTop.showLabels = false
      smpDoc.axisTop.logScale = smpDoc.axisX.logScale
      smpDoc.axisTop.scaleType = smpDoc.axisX.scaleType
    }
  } else {
    if (!smpDoc.axisRight) {
      smpDoc.axisRight = { ...smpDoc.axisY, showLabels: !synced, isSynced: synced }
    }
    smpDoc.syncWithR = synced
    smpDoc.axisY.isSynced = synced
    smpDoc.axisRight.isSynced = synced
    if (synced) {
      smpDoc.axisRight.showLabels = false
      smpDoc.axisRight.logScale = smpDoc.axisY.logScale
      smpDoc.axisRight.scaleType = smpDoc.axisY.scaleType
    }
  }
}

export function getPlotDatasets(svg: SVGSVGElement): Dataset[] {
  return svgDataMap.get(svg) || []
}

export function getPlotLimits(svg: SVGSVGElement): { xMin: number; xMax: number; yMin: number; yMax: number } {
  const smpDoc = svgSmpDocMap.get(svg)
  const smpMeta = svgSmpMetaMap.get(svg)
  const baseScale = svgBaseScaleMap.get(svg)
  const rawDatasets = svgDataMap.get(svg) || []
  const masks = parseSmpMasks(smpDoc?.masksLines)
  const datasets = rawDatasets.map((ds, idx) =>
    getProcessedDataset(ds, {
      constants: smpDoc?.analyzeConstants,
      plotDatasets: rawDatasets,
      masks,
      seriesIndex: idx,
    })
  )

  let xMin = smpDoc?.axisX.min ?? smpMeta?.xMin ?? (baseScale ? baseScale.xMin : 0)
  let xMax = smpDoc?.axisX.max ?? smpMeta?.xMax ?? (baseScale ? baseScale.xMax : 10)
  let yMin = smpDoc?.axisY.min ?? smpMeta?.yMin ?? (baseScale ? baseScale.yMin : 0)
  let yMax = smpDoc?.axisY.max ?? smpMeta?.yMax ?? (baseScale ? baseScale.yMax : 10)

  if (!smpDoc && !smpMeta && !baseScale && datasets.length > 0) {
    xMin = Infinity
    xMax = -Infinity
    yMin = Infinity
    yMax = -Infinity
    for (const ds of datasets) {
      for (let i = 0; i < ds.x.length; i++) {
        if (ds.x[i] < xMin) xMin = ds.x[i]
        if (ds.x[i] > xMax) xMax = ds.x[i]
        if (ds.y[i] < yMin) yMin = ds.y[i]
        if (ds.y[i] > yMax) yMax = ds.y[i]
      }
    }
    if (xMin === Infinity) xMin = 0
    if (xMax === -Infinity) xMax = 10
    if (yMin === Infinity) yMin = 0
    if (yMax === -Infinity) yMax = 10
    if (yMin > 0) yMin = 0
  }
  return { xMin, xMax, yMin, yMax }
}

export interface PlotValueScales {
  x: ValueScale
  y: ValueScale
  u: ValueScale
  r: ValueScale
}

export function getPlotValueScales(
  svg: SVGSVGElement,
  plotW: number,
  plotH: number
): PlotValueScales {
  const limits = getPlotLimits(svg)
  const doc = svgSmpDocMap.get(svg)
  const uIndependent = !!doc && !(
    doc.syncWithU !== false &&
    doc.axisX.isSynced !== false &&
    (!doc.axisTop || doc.axisTop.isSynced !== false)
  )
  const rIndependent = !!doc && !(
    doc.syncWithR !== false &&
    doc.axisY.isSynced !== false &&
    (!doc.axisRight || doc.axisRight.isSynced !== false)
  )
  const uSpec = uIndependent && doc?.axisTop ? doc.axisTop : doc?.axisX
  const rSpec = rIndependent && doc?.axisRight ? doc.axisRight : doc?.axisY
  const width = Number.isFinite(plotW) ? plotW : 1
  const height = Number.isFinite(plotH) ? plotH : 1
  return {
    x: createValueScale(limits.xMin, limits.xMax, PLOT_MARGIN.l, PLOT_MARGIN.l + width, axisScaleKind(doc?.axisX.scaleType, doc?.axisX.logScale)),
    y: createValueScale(limits.yMin, limits.yMax, PLOT_MARGIN.t + height, PLOT_MARGIN.t, axisScaleKind(doc?.axisY.scaleType, doc?.axisY.logScale)),
    u: createValueScale(uSpec?.min ?? limits.xMin, uSpec?.max ?? limits.xMax, PLOT_MARGIN.l, PLOT_MARGIN.l + width, axisScaleKind(uSpec?.scaleType, uSpec?.logScale)),
    r: createValueScale(rSpec?.min ?? limits.yMin, rSpec?.max ?? limits.yMax, PLOT_MARGIN.t + height, PLOT_MARGIN.t, axisScaleKind(rSpec?.scaleType, rSpec?.logScale)),
  }
}

const hashF64Buf = new Float64Array(1)
const hashU32Buf = new Uint32Array(hashF64Buf.buffer)

function mixHash(h: number, v: number): number {
  return Math.imul(h ^ v, 16777619) >>> 0
}

function hashStringFast(str: string): number {
  let h = 2166136261
  const step = str.length > 4096 ? Math.ceil(str.length / 2048) : 1
  for (let i = 0; i < str.length; i += step) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h ^ str.length) >>> 0
}

function hashStringFull(str: string): number {
  let h = 2166136261 ^ str.length
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  }
  return h >>> 0
}

function hashNumbersFast(arr: readonly number[]): number {
  let h = 2166136261 ^ arr.length
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i]
    if (Number.isFinite(v)) {
      hashF64Buf[0] = v === 0 ? 0 : v
      h = Math.imul(h ^ hashU32Buf[0], 16777619)
      h = Math.imul(h ^ hashU32Buf[1], 16777619)
    } else {
      h = Math.imul(h ^ 0x7fffffff, 16777619)
    }
  }
  return h >>> 0
}

function hashDatasetContent(ds: Dataset): number {
  let h = 2166136261
  if (ds.rawContent) h = mixHash(h, hashStringFull(ds.rawContent))
  h = mixHash(h, hashNumbersFast(ds.x))
  h = mixHash(h, hashNumbersFast(ds.y))
  return h
}

export function captureWorkspaceDigest(): string {
  return JSON.stringify(
    activeSvgs.map((svg) => {
      const smpMeta = svgSmpMetaMap.get(svg)
      const baseScale = svgBaseScaleMap.get(svg)
      const doc = exportPlotToSmpDoc(svg, svgSmpDocMap.get(svg)?.name || 'PLOT.SMP')
      const datasets = svgDataMap.get(svg) || []

      return {
        left: parseFloat(svg.style.left) || 0,
        top: parseFloat(svg.style.top) || 0,
        width: parseFloat(svg.style.width) || 400,
        height: parseFloat(svg.style.height) || 300,
        baseScale: baseScale
          ? { xMin: baseScale.xMin, xMax: baseScale.xMax, yMin: baseScale.yMin, yMax: baseScale.yMax }
          : null,
        doc: {
          name: doc.name,
          sourceVersion: doc.sourceVersion || null,
          nativeFormatVersion: doc.nativeFormatVersion || null,
          left: doc.left,
          top: doc.top,
          width: doc.width,
          height: doc.height,
          axisX: doc.axisX,
          axisY: doc.axisY,
          axisTop: doc.axisTop || null,
          axisRight: doc.axisRight || null,
          syncWithU: doc.syncWithU ?? true,
          syncWithR: doc.syncWithR ?? true,
          legendItems: doc.legendItems.map((item) => ({
            type: item.type || null,
            text: item.text,
            rawText: item.rawText || null,
            xNorm: item.xNorm,
            yNorm: item.yNorm,
            rotation: item.rotation,
            fontFamily: item.fontFamily,
            fontSize: item.fontSize,
            fontWeight: item.fontWeight,
            showBg: item.showBg ?? null,
            align: item.align || null,
            x2Norm: item.x2Norm ?? null,
            y2Norm: item.y2Norm ?? null,
            rawLine: item.rawLine || null,
          })),
          annotationLines: (doc.annotationLines || []).map((aLine) => ({ ...aLine })),
          legendRawObjects: (doc.legendRawObjects || []).map((r) => ({
            legendType: r.legendType,
            legendOrder: r.legendOrder,
            lines: r.lines,
          })),
          figures: (doc.figures || []).map((f) => ({
            fileName: f.fileName,
            dataHash: hashStringFast(f.dataUrl),
            xMm: f.xMm,
            yMm: f.yMm,
            widthMm: f.widthMm,
            heightMm: f.heightMm,
            absolutePos: !!f.absolutePos,
          })),
          masksLines: doc.masksLines || null,
          frameTitle: doc.frameTitle ? { ...doc.frameTitle } : null,
          xLabel: doc.xLabel || null,
          yLabel: doc.yLabel || null,
          datasets: datasets.map((ds) => ({
            name: ds.name,
            filePath: ds.filePath || null,
            seriesId: ds.seriesId || null,
            dataId: ds.dataId || null,
            color: ds.color,
            xLen: ds.x.length,
            yLen: ds.y.length,
            dataHash: hashDatasetContent(ds),
            options: ds.options || null,
          })),
        },
        meta: smpMeta
          ? {
              xMin: smpMeta.xMin ?? null,
              xMax: smpMeta.xMax ?? null,
              xStep: smpMeta.xStep ?? null,
              yMin: smpMeta.yMin ?? null,
              yMax: smpMeta.yMax ?? null,
              yStep: smpMeta.yStep ?? null,
              xLabel: smpMeta.xLabel ?? null,
              yLabel: smpMeta.yLabel ?? null,
              docsLen: smpMeta.docs?.length ?? 0,
            }
          : null,
      }
    })
  )
}

export function getAllPlotSvgs(graphArea: HTMLElement): SVGSVGElement[] {
  return Array.from(graphArea.querySelectorAll<SVGSVGElement>('.plot-svg'))
}

export function exportPlotToSmpDoc(svg: SVGSVGElement, defaultName = 'FTIR.SMP'): SmpPlotDoc {
  const existingDoc = svgSmpDocMap.get(svg)
  const datasets = svgDataMap.get(svg) || []
  const baseScale = svgBaseScaleMap.get(svg)

  const leftPx = styleNumber(svg.style.left, 40)
  const topPx = styleNumber(svg.style.top, 40)
  const widthPx = parseFloat(svg.style.width) || 500
  const heightPx = parseFloat(svg.style.height) || 350

  const frameLeft = leftPx + PLOT_MARGIN.l
  const frameTop = topPx + PLOT_MARGIN.t
  const frameWidth = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const frameHeight = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)

  const left = Math.round(frameLeft / SMP_SCALE)
  const top = Math.round(frameTop / SMP_SCALE)
  const width = Math.round(frameWidth / SMP_SCALE)
  const height = Math.round(frameHeight / SMP_SCALE)

  const axisX: SmpAxisSpec = existingDoc?.axisX || {
    min: baseScale?.xMin ?? 0,
    max: baseScale?.xMax ?? 10,
    step: baseScale ? Math.round((baseScale.xMax - baseScale.xMin) / 5) || 2 : 2,
    subDivs: 5,
    showTicks: true,
    showSubTicks: true,
    showLabels: true,
    insideTicks: true,
    fontFamily: 'Segoe UI, sans-serif',
    fontSize: 24,
    fontWeight: 400,
  }

  const axisY: SmpAxisSpec = existingDoc?.axisY || {
    min: baseScale?.yMin ?? 0,
    max: baseScale?.yMax ?? 10,
    step: baseScale ? Math.round((baseScale.yMax - baseScale.yMin) / 5) || 2 : 2,
    subDivs: 5,
    showTicks: true,
    showSubTicks: true,
    showLabels: true,
    insideTicks: true,
    fontFamily: 'Segoe UI, sans-serif',
    fontSize: 24,
    fontWeight: 400,
  }

  const syncWithU = existingDoc?.syncWithU ?? (existingDoc?.axisTop ? existingDoc.axisTop.isSynced !== false : true)
  const syncWithR = existingDoc?.syncWithR ?? (existingDoc?.axisRight ? existingDoc.axisRight.isSynced !== false : true)

  const axisTop: SmpAxisSpec = existingDoc?.axisTop || {
    ...axisX,
    showLabels: !syncWithU,
    isSynced: syncWithU,
  }

  const axisRight: SmpAxisSpec = existingDoc?.axisRight || {
    ...axisY,
    showLabels: !syncWithR,
    isSynced: syncWithR,
  }

  return {
    name: existingDoc?.name || defaultName,
    sourceVersion: existingDoc?.sourceVersion,
    nativeFormatVersion: existingDoc?.nativeFormatVersion,
    left,
    top,
    width,
    height,
    datasets,
    analyzeConstants: existingDoc?.analyzeConstants ? [...existingDoc.analyzeConstants] : undefined,
    analyzeLastAction: existingDoc?.analyzeLastAction,
    analyzeLastConfig: existingDoc?.analyzeLastConfig ? { ...existingDoc.analyzeLastConfig, params: { ...existingDoc.analyzeLastConfig.params } } : undefined,
    axisX,
    axisY,
    axisTop,
    axisRight,
    syncWithU,
    syncWithR,
    legendItems: existingDoc?.legendItems || [],
    annotationLines: existingDoc?.annotationLines || [],
    frameTitle: existingDoc?.frameTitle ? { ...existingDoc.frameTitle } : undefined,
    xLabel: existingDoc?.xLabel,
    yLabel: existingDoc?.yLabel,
    frameType: existingDoc?.frameType,
    graphFixed1: existingDoc?.graphFixed1,
    graphFixed2: existingDoc?.graphFixed2,
    frameWidth: existingDoc?.frameWidth,
    frameColor: existingDoc?.frameColor,
    frameBgColor: existingDoc?.frameBgColor,
    mergeZeroLabels: existingDoc?.mergeZeroLabels,
    othersZerosLine: existingDoc?.othersZerosLine,
    othersSymbolLine: existingDoc?.othersSymbolLine,
    pageSetupLine: existingDoc?.pageSetupLine,
    headerLines: existingDoc?.headerLines,
    rawMarker: existingDoc?.rawMarker,
    masksLines: existingDoc?.masksLines,
    legendRawObjects: existingDoc?.legendRawObjects,
    figures: existingDoc?.figures ? existingDoc.figures.map((f) => ({ ...f })) : undefined,
  }
}

export function syncDocGeometry(svg: SVGSVGElement): void {
  const doc = svgSmpDocMap.get(svg)
  if (!doc) return

  const leftPx = styleNumber(svg.style.left, 40)
  const topPx = styleNumber(svg.style.top, 40)
  const widthPx = parseFloat(svg.style.width) || 500
  const heightPx = parseFloat(svg.style.height) || 350

  const frameLeft = leftPx + PLOT_MARGIN.l
  const frameTop = topPx + PLOT_MARGIN.t
  const frameWidth = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const frameHeight = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)

  doc.left = Math.round(frameLeft / SMP_SCALE)
  doc.top = Math.round(frameTop / SMP_SCALE)
  doc.width = Math.round(frameWidth / SMP_SCALE)
  doc.height = Math.round(frameHeight / SMP_SCALE)
}

export function ensureSmpDoc(svg: SVGSVGElement): SmpPlotDoc {
  let doc = svgSmpDocMap.get(svg)
  if (!doc) {
    doc = exportPlotToSmpDoc(svg, svgSmpDocMap.get(svg)?.name || 'PLOT.SMP')
    svgSmpDocMap.set(svg, doc)
  }
  const base = svgBaseScaleMap.get(svg)
  const makeAxis = (min: number, max: number): SmpAxisSpec => ({
    min,
    max,
    step: Math.abs(max - min) / 5 || 2,
    subDivs: 5,
    showTicks: true,
    showSubTicks: true,
    showLabels: true,
    insideTicks: true,
    fontFamily: 'Segoe UI, sans-serif',
    fontSize: 24,
    fontWeight: 400,
  })
  if (!doc.axisX) {
    doc.axisX = makeAxis(base?.xMin ?? 0, base?.xMax ?? 10)
  }
  if (!doc.axisY) {
    doc.axisY = makeAxis(base?.yMin ?? 0, base?.yMax ?? 10)
  }
  if (doc.syncWithU === undefined) {
    doc.syncWithU = doc.axisTop ? doc.axisTop.isSynced !== false : true
  }
  if (doc.syncWithR === undefined) {
    doc.syncWithR = doc.axisRight ? doc.axisRight.isSynced !== false : true
  }
  if (!doc.axisTop) {
    doc.axisTop = { ...doc.axisX, showLabels: !doc.syncWithU, isSynced: doc.syncWithU }
  }
  if (!doc.axisRight) {
    doc.axisRight = { ...doc.axisY, showLabels: !doc.syncWithR, isSynced: doc.syncWithR }
  }
  return doc
}

export function getTargetPlotSvgs(specificSvg?: SVGSVGElement | null): SVGSVGElement[] {
  if (specificSvg && document.body.contains(specificSvg)) {
    return [specificSvg]
  }
  const multiSelected = getMultiSelectedSvgs()
  if (multiSelected.length > 0) {
    return multiSelected
  }
  const explicitSelected = getExplicitSelectedPlotSvg()
  if (explicitSelected && document.body.contains(explicitSelected)) {
    return [explicitSelected]
  }
  const fallbackSvg = getSelectedPlotSvg()
  if (fallbackSvg) {
    return [fallbackSvg]
  }
  return []
}

export function hasIndependentUAxis(svg: SVGSVGElement): boolean {
  const doc = svgSmpDocMap.get(svg)
  if (!doc) return false
  const synced = doc.syncWithU !== false && doc.axisX.isSynced !== false && (!doc.axisTop || doc.axisTop.isSynced !== false)
  return !synced
}

export function hasIndependentRAxis(svg: SVGSVGElement): boolean {
  const doc = svgSmpDocMap.get(svg)
  if (!doc) return false
  const synced = doc.syncWithR !== false && doc.axisY.isSynced !== false && (!doc.axisRight || doc.axisRight.isSynced !== false)
  return !synced
}

export function refreshSyncedSecondaryAxes(doc: SmpPlotDoc): void {
  const copyRange = (src: SmpAxisSpec, dst: SmpAxisSpec): void => {
    dst.min = src.min
    dst.max = src.max
    dst.step = src.step
    dst.subDivs = src.subDivs
    dst.autoStep = src.autoStep
    dst.logScale = src.logScale
    dst.scaleType = src.scaleType
  }
  if (doc.axisTop && doc.syncWithU !== false && doc.axisX.isSynced !== false && doc.axisTop.isSynced !== false) {
    copyRange(doc.axisX, doc.axisTop)
  }
  if (doc.axisRight && doc.syncWithR !== false && doc.axisY.isSynced !== false && doc.axisRight.isSynced !== false) {
    copyRange(doc.axisY, doc.axisRight)
  }
}

export function canClearAxis(kind: 'u' | 'r', specificSvg?: SVGSVGElement | null): boolean {
  const targets = getTargetPlotSvgs(specificSvg)
  if (targets.length === 0) return false
  const hasIndependent = kind === 'u' ? hasIndependentUAxis : hasIndependentRAxis
  return targets.some((svg) => hasIndependent(svg))
}

export function clearPlotScale(
  target: 'all' | 'x' | 'y' | 'u' | 'r' = 'all',
  specificSvg?: SVGSVGElement | null
): void {
  const targetSvgs = getTargetPlotSvgs(specificSvg)

  for (const svg of targetSvgs) {
    const doc = svgSmpDocMap.get(svg)
    const independentU = hasIndependentUAxis(svg)
    const independentR = hasIndependentRAxis(svg)
    const xSpec = target === 'u' ? doc?.axisTop : doc?.axisX
    const ySpec = target === 'r' ? doc?.axisRight : doc?.axisY
    const xLog = !!xSpec?.logScale
    const yLog = !!ySpec?.logScale
    const xInv = isInverseScaleType(xSpec?.scaleType)
    const yInv = isInverseScaleType(ySpec?.scaleType)
    const datasets = svgDataMap.get(svg) || []
    const masks = parseSmpMasks(doc?.masksLines)
    const processed = datasets.map((ds, idx) =>
      getProcessedDataset(ds, {
        constants: doc?.analyzeConstants,
        plotDatasets: datasets,
        masks,
        seriesIndex: idx,
      })
    )

    const xMatches = target === 'u'
      ? processed.filter((ds) => ds.options?.axisX === 'u')
      : target === 'x'
        ? processed.filter((ds) => ds.options?.axisX !== 'u')
        : processed
    const yMatches = target === 'r'
      ? processed.filter((ds) => ds.options?.axisY === 'r')
      : target === 'y'
        ? processed.filter((ds) => ds.options?.axisY !== 'r')
        : processed
    const xSource = xMatches.length > 0 ? xMatches : processed
    const ySource = yMatches.length > 0 ? yMatches : processed

    let xMin = Infinity
    let xMax = -Infinity
    let yMin = Infinity
    let yMax = -Infinity

    for (const ds of xSource) {
      for (let i = 0; i < ds.x.length; i++) {
        const xv = ds.x[i]
        if (Number.isFinite(xv) && (!xLog || xv > 0) && (!xInv || Math.abs(xv) > 1e-100)) {
          const v = xSpec?.scaleType === 2 ? 1 / xv : xv
          if (v < xMin) xMin = v
          if (v > xMax) xMax = v
        }
      }
    }
    for (const ds of ySource) {
      for (let i = 0; i < ds.y.length; i++) {
        const yv = ds.y[i]
        if (Number.isFinite(yv) && (!yLog || yv > 0) && (!yInv || Math.abs(yv) > 1e-100)) {
          const v = ySpec?.scaleType === 2 ? 1 / yv : yv
          if (v < yMin) yMin = v
          if (v > yMax) yMax = v
        }
      }
    }

    if (xMin === Infinity || xMax === -Infinity) {
      const currentMin = target === 'u' ? doc?.axisTop?.min : doc?.axisX.min
      const currentMax = target === 'u' ? doc?.axisTop?.max : doc?.axisX.max
      const useCurrent = xLog && Number.isFinite(currentMin) && Number.isFinite(currentMax) && currentMin! > 0 && currentMax! > 0
      xMin = useCurrent ? currentMin! : (xLog || xSpec?.scaleType === 4) ? 0.1 : 0
      xMax = useCurrent ? currentMax! : 10
    }
    if (yMin === Infinity || yMax === -Infinity) {
      const currentMin = target === 'r' ? doc?.axisRight?.min : doc?.axisY.min
      const currentMax = target === 'r' ? doc?.axisRight?.max : doc?.axisY.max
      const useCurrent = yLog && Number.isFinite(currentMin) && Number.isFinite(currentMax) && currentMin! > 0 && currentMax! > 0
      yMin = useCurrent ? currentMin! : (yLog || ySpec?.scaleType === 4) ? 0.1 : 0
      yMax = useCurrent ? currentMax! : 10
    }
    if (yMin > 0 && !yLog && ySpec?.scaleType !== 4) yMin = 0

    const rawXMin = xMin
    const rawXMax = xMax
    const rawYMin = yMin
    const rawYMax = yMax
    const xBounds = xLog ? niceLogAxisBounds(rawXMin, rawXMax) : niceAxisBounds(rawXMin, rawXMax)
    const yBounds = yLog ? niceLogAxisBounds(rawYMin, rawYMax) : niceAxisBounds(rawYMin, rawYMax)
    xMin = xBounds.min
    xMax = xBounds.max
    yMin = yBounds.min
    yMax = yBounds.max

    const updateAxis = (axis: SmpAxisSpec, rangeMin: number, rangeMax: number, rawMin: number, rawMax: number, logScale: boolean): void => {
      const reversed = axis.min > axis.max
      axis.min = reversed ? rangeMax : rangeMin
      axis.max = reversed ? rangeMin : rangeMax
      axis.autoStep = true
      if (logScale) {
        if (!Number.isFinite(axis.step) || Math.abs(axis.step) <= 0) axis.step = 1
      } else {
        const step = resolveAxisStep(rawMin, rawMax, axis.step, true, false)
        axis.step = step.increment
        axis.subDivs = step.division
      }
    }

    if (doc) {
      if (target === 'all' || target === 'x') {
        updateAxis(doc.axisX, xMin, xMax, rawXMin, rawXMax, !!doc.axisX.logScale)
        if (doc.syncWithU !== false && doc.axisTop) {
          doc.axisTop.min = doc.axisX.min
          doc.axisTop.max = doc.axisX.max
          doc.axisTop.step = doc.axisX.step
          doc.axisTop.subDivs = doc.axisX.subDivs
          doc.axisTop.autoStep = true
          doc.axisTop.logScale = doc.axisX.logScale
          doc.axisTop.scaleType = doc.axisX.scaleType
        }
      }
      if (target === 'all' || target === 'y') {
        updateAxis(doc.axisY, yMin, yMax, rawYMin, rawYMax, !!doc.axisY.logScale)
        if (doc.syncWithR !== false && doc.axisRight) {
          doc.axisRight.min = doc.axisY.min
          doc.axisRight.max = doc.axisY.max
          doc.axisRight.step = doc.axisY.step
          doc.axisRight.subDivs = doc.axisY.subDivs
          doc.axisRight.autoStep = true
          doc.axisRight.logScale = doc.axisY.logScale
          doc.axisRight.scaleType = doc.axisY.scaleType
        }
      }
      if (target === 'u' && doc.axisTop && independentU) {
        updateAxis(doc.axisTop, xMin, xMax, rawXMin, rawXMax, !!doc.axisTop.logScale)
      }
      if (target === 'r' && doc.axisRight && independentR) {
        updateAxis(doc.axisRight, yMin, yMax, rawYMin, rawYMax, !!doc.axisRight.logScale)
      }
    }

    const existing = svgBaseScaleMap.get(svg) || { xMin, xMax, yMin, yMax }
    if (target === 'all') {
      svgBaseScaleMap.set(svg, { xMin, xMax, yMin, yMax })
    } else if (target === 'x' || (target === 'u' && independentU)) {
      svgBaseScaleMap.set(svg, { ...existing, xMin, xMax })
    } else if (target === 'y' || (target === 'r' && independentR)) {
      svgBaseScaleMap.set(svg, { ...existing, yMin, yMax })
    }

    updatePlotVisual(svg)
  }
}

export function getPlotBaseScale(
  svg: SVGSVGElement
): { xMin: number; xMax: number; yMin: number; yMax: number } | undefined {
  return svgBaseScaleMap.get(svg)
}

export function setPlotBaseScale(
  svg: SVGSVGElement,
  base: { xMin: number; xMax: number; yMin: number; yMax: number } | null
): void {
  if (base === null) svgBaseScaleMap.delete(svg)
  else svgBaseScaleMap.set(svg, base)
}

export function makeDefaultPlotDoc(svg: SVGSVGElement): SmpPlotDoc {
  const leftPx = styleNumber(svg.style.left, 40)
  const topPx = styleNumber(svg.style.top, 40)
  const widthPx = parseFloat(svg.style.width) || 500
  const heightPx = parseFloat(svg.style.height) || 350

  const frameLeft = leftPx + PLOT_MARGIN.l
  const frameTop = topPx + PLOT_MARGIN.t
  const frameWidth = Math.max(10, widthPx - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const frameHeight = Math.max(10, heightPx - PLOT_MARGIN.t - PLOT_MARGIN.b)

  const left = Math.round(frameLeft / SMP_SCALE)
  const top = Math.round(frameTop / SMP_SCALE)
  const width = Math.round(frameWidth / SMP_SCALE)
  const height = Math.round(frameHeight / SMP_SCALE)

  const defaultAxis = (shiftRight = 0, shiftDown = 0): SmpAxisSpec => ({
    min: 0,
    max: 10,
    step: 2,
    subDivs: 5,
    autoStep: true,
    showTicks: true,
    showSubTicks: true,
    showLabels: true,
    insideTicks: true,
    fontFamily: 'Times New Roman',
    fontWeight: 400,
    shiftRight,
    shiftDown,
  })

  return {
    name: 'PLOT.SMP',
    left,
    top,
    width,
    height,
    datasets: [],
    axisX: defaultAxis(0, 1),
    axisY: defaultAxis(-1, 0),
    axisTop: { ...defaultAxis(0, -1), showLabels: false, isSynced: true },
    axisRight: { ...defaultAxis(1, 0), showLabels: false, isSynced: true },
    syncWithU: true,
    syncWithR: true,
    mergeZeroLabels: true,
    legendItems: [],
    annotationLines: [],
  }
}