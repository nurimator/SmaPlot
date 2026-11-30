import type { Dataset } from '../../types.ts'
import {
  axisScaleKind,
  createValueScale,
  niceAxisBounds,
  niceLogAxisBounds,
  resolveAxisStep,
} from '../../utils/scale.ts'
import { readAxisRange } from '../../utils/axisLabels.ts'
import { parseSmpMasks } from '../../utils/smpSeriesSpec.ts'
import { renderAnnotations, renderDotObjects, renderFigureObjects } from './annotations.ts'
import { renderAxes } from './axes.ts'
import { renderPlotCrossbar } from './crossbar.ts'
import { getProcessedDataset } from './dataset.ts'
import { renderLegend } from './legend.ts'
import { renderSeries } from './series.ts'
import { isMultiSelected, updateSelectionBorder } from './selection.ts'
import { isTransformModeFor, renderDatasetTransformOverlays } from './transform.ts'
import { createOverlayEl, createSVGElement, PLOT_MARGIN } from './svg.ts'
import type { PlotRenderContext } from './svg.ts'
import {
  getPlotOverlay,
  svgBaseScaleMap,
  svgCrossbarMap,
  svgDataMap,
  svgSmpDocMap,
  svgSmpMetaMap,
  syncPlotOverlay,
} from './state.ts'

export function drawPlot(
  svg: SVGSVGElement,
  datasets: Dataset[] = [],
  explicitW?: number,
  explicitH?: number
): void {
  const w = explicitW || svg.clientWidth || parseFloat(svg.style.width) || 400
  const h = explicitH || svg.clientHeight || parseFloat(svg.style.height) || 300
  if (w <= 0 || h <= 0) return

  const smpDoc = svgSmpDocMap.get(svg)
  const smpMeta = svgSmpMetaMap.get(svg)
  const masks = parseSmpMasks(smpDoc?.masksLines)
  const processedDatasets: Dataset[] = datasets.map((ds, idx) =>
    getProcessedDataset(ds, {
      constants: smpDoc?.analyzeConstants,
      plotDatasets: datasets,
      masks,
      seriesIndex: idx,
    })
  )
  const xLogScale = smpDoc?.axisX.logScale === true
  const yLogScale = smpDoc?.axisY.logScale === true

  if (!svgBaseScaleMap.has(svg) && datasets.length > 0) {
    let origXMin = Infinity
    let origXMax = -Infinity
    let origYMin = Infinity
    let origYMax = -Infinity

    for (const ds of datasets) {
      for (let i = 0; i < ds.x.length; i++) {
        const xv = ds.x[i]
        const yv = ds.y[i]
        if (Number.isFinite(xv) && (!xLogScale || xv > 0)) {
          if (xv < origXMin) origXMin = xv
          if (xv > origXMax) origXMax = xv
        }
        if (Number.isFinite(yv) && (!yLogScale || yv > 0)) {
          if (yv < origYMin) origYMin = yv
          if (yv > origYMax) origYMax = yv
        }
      }
    }
    if (origXMin === Infinity || origXMax === -Infinity) {
      origXMin = xLogScale ? 0.1 : 0
      origXMax = 10
    }
    if (origYMin === Infinity || origYMax === -Infinity) {
      origYMin = yLogScale ? 0.1 : 0
      origYMax = 10
    }
    if (origYMin > 0 && !yLogScale) origYMin = 0

    const niceX = xLogScale ? niceLogAxisBounds(origXMin, origXMax) : niceAxisBounds(origXMin, origXMax)
    const niceY = yLogScale ? niceLogAxisBounds(origYMin, origYMax) : niceAxisBounds(origYMin, origYMax)

    svgBaseScaleMap.set(svg, {
      xMin: niceX.min,
      xMax: niceX.max,
      yMin: niceY.min,
      yMax: niceY.max,
    })
  }

  svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
  svg.replaceChildren()
  getPlotOverlay(svg).replaceChildren()

  const margin = PLOT_MARGIN
  const plotW = Math.max(10, w - margin.l - margin.r)
  const plotH = Math.max(10, h - margin.t - margin.b)

  const baseScale = svgBaseScaleMap.get(svg)
  let xMin = smpDoc?.axisX.min ?? smpMeta?.xMin ?? (baseScale ? baseScale.xMin : 0)
  let xMax = smpDoc?.axisX.max ?? smpMeta?.xMax ?? (baseScale ? baseScale.xMax : 10)
  let yMin = smpDoc?.axisY.min ?? smpMeta?.yMin ?? (baseScale ? baseScale.yMin : 0)
  let yMax = smpDoc?.axisY.max ?? smpMeta?.yMax ?? (baseScale ? baseScale.yMax : 10)

  if (!smpDoc && !smpMeta && !baseScale && processedDatasets.length > 0) {
    xMin = Infinity
    xMax = -Infinity
    yMin = Infinity
    yMax = -Infinity
    for (const ds of processedDatasets) {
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

  const syncWithU = smpDoc ? !(
    smpDoc.syncWithU === false ||
    smpDoc.axisX.isSynced === false ||
    smpDoc.axisTop?.isSynced === false
  ) : true
  const syncWithR = smpDoc ? !(
    smpDoc.syncWithR === false ||
    smpDoc.axisY.isSynced === false ||
    smpDoc.axisRight?.isSynced === false
  ) : true
  const xStepResult = resolveAxisStep(
    xMin,
    xMax,
    Math.abs(smpDoc?.axisX.step || smpMeta?.xStep || 0),
    smpDoc?.axisX.autoStep === true,
    xLogScale
  )
  const yStepResult = resolveAxisStep(
    yMin,
    yMax,
    Math.abs(smpDoc?.axisY.step || smpMeta?.yStep || 0),
    smpDoc?.axisY.autoStep === true,
    yLogScale
  )
  const xStep = xStepResult.increment
  const yStep = yStepResult.increment
  const autoSubDivsX: number | null = xStepResult.automatic ? xStepResult.division : null
  const autoSubDivsY: number | null = yStepResult.automatic ? yStepResult.division : null
  const xValueScale = createValueScale(xMin, xMax, margin.l, margin.l + plotW, axisScaleKind(smpDoc?.axisX.scaleType, xLogScale))
  const yValueScale = createValueScale(yMin, yMax, margin.t + plotH, margin.t, axisScaleKind(smpDoc?.axisY.scaleType, yLogScale))
  const uSpec = !syncWithU && smpDoc?.axisTop ? smpDoc.axisTop : smpDoc?.axisX
  const rSpec = !syncWithR && smpDoc?.axisRight ? smpDoc.axisRight : smpDoc?.axisY
  const uMin = uSpec?.min ?? xMin
  const uMax = uSpec?.max ?? xMax
  const rMin = rSpec?.min ?? yMin
  const rMax = rSpec?.max ?? yMax
  const uValueScale = createValueScale(uMin, uMax, margin.l, margin.l + plotW, axisScaleKind(uSpec?.scaleType, uSpec?.logScale))
  const rValueScale = createValueScale(rMin, rMax, margin.t + plotH, margin.t, axisScaleKind(rSpec?.scaleType, rSpec?.logScale))
  const sx = xValueScale.valueToPixel
  const sy = yValueScale.valueToPixel
  const su = uValueScale.valueToPixel
  const sr = rValueScale.valueToPixel

  const docWidthMm = (smpDoc?.width || 10000) / 100
  const docHeightMm = (smpDoc?.height || 10000) / 100
  const scaleX = plotW / (docWidthMm || 100)
  const scaleY = plotH / (docHeightMm || 100)

  const frameWidthMm = smpDoc?.frameWidth ?? 0.4
  const frameStrokeWidth = Math.max(0.4, Number((frameWidthMm * scaleX).toFixed(2)))
  const frameColor = smpDoc?.frameColor || '#000000'
  const frameType = smpDoc?.frameType ?? 1
  const isAxisOnly = frameType === 3
  const isFramePlain = frameType === 2

  const bgLower = (smpDoc?.frameBgColor || '').toLowerCase().trim()
  const isBgWhiteOrTransparent = !bgLower || bgLower === '#ffffff' || bgLower === '#fff' || bgLower === 'white' || bgLower === 'transparent'

  if (smpDoc?.frameBgColor && !isBgWhiteOrTransparent) {
    const bgRect = createSVGElement('rect')
    bgRect.setAttribute('x', String(margin.l))
    bgRect.setAttribute('y', String(margin.t))
    bgRect.setAttribute('width', String(plotW))
    bgRect.setAttribute('height', String(plotH))
    bgRect.setAttribute('fill', smpDoc.frameBgColor)
    svg.appendChild(bgRect)
  }

  const drawEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const edge = createSVGElement('line')
    edge.setAttribute('x1', String(x1))
    edge.setAttribute('y1', String(y1))
    edge.setAttribute('x2', String(x2))
    edge.setAttribute('y2', String(y2))
    edge.setAttribute('stroke', frameColor)
    edge.setAttribute('stroke-width', String(frameStrokeWidth))
    edge.setAttribute('stroke-linecap', 'butt')
    svg.appendChild(edge)
  }

  const showXTicks = smpDoc?.axisX.showTicks !== false
  const showYTicks = smpDoc?.axisY.showTicks !== false
  const showUTicks = !isAxisOnly && !isFramePlain && (smpDoc?.axisTop?.showTicks ?? showXTicks)
  const showRTicks = !isAxisOnly && !isFramePlain && (smpDoc?.axisRight?.showTicks ?? showYTicks)

  const xRange = readAxisRange(smpDoc?.axisX)
  const yRange = readAxisRange(smpDoc?.axisY)
  const uRange = readAxisRange(uSpec)
  const rRange = readAxisRange(rSpec)

  const xEdgeLo = margin.l + xRange.startRatio * plotW
  const xEdgeHi = margin.l + xRange.endRatio * plotW
  const uEdgeLo = margin.l + uRange.startRatio * plotW
  const uEdgeHi = margin.l + uRange.endRatio * plotW
  const yEdgeBot = margin.t + plotH - yRange.startRatio * plotH
  const yEdgeTop = margin.t + plotH - yRange.endRatio * plotH
  const rEdgeBot = margin.t + plotH - rRange.startRatio * plotH
  const rEdgeTop = margin.t + plotH - rRange.endRatio * plotH

  if (isAxisOnly) {
    const xLo = Math.min(xMin, xMax)
    const yLo = Math.min(yMin, yMax)
    const zeroY = sy(0)
    const axisYPos = xRange.crossPos >= 0
      ? margin.t + plotH - (Math.min(10000, xRange.crossPos) / 10000) * plotH
      : (yValueScale.contains(0) ? zeroY : yLo > 0 ? margin.t + plotH : margin.t)
    const zeroX = sx(0)
    const axisXPos = yRange.crossPos >= 0
      ? margin.l + (Math.min(10000, yRange.crossPos) / 10000) * plotW
      : (xValueScale.contains(0) ? zeroX : xLo > 0 ? margin.l : margin.l + plotW)

    if (showYTicks) drawEdge(axisXPos, yEdgeTop, axisXPos, yEdgeBot)
    if (showXTicks) drawEdge(xEdgeLo, axisYPos, xEdgeHi, axisYPos)
  } else {
    if (showYTicks) drawEdge(margin.l, yEdgeTop, margin.l, yEdgeBot)
    if (showXTicks) drawEdge(xEdgeLo, margin.t + plotH, xEdgeHi, margin.t + plotH)
    if (showUTicks) drawEdge(uEdgeLo, margin.t, uEdgeHi, margin.t)
    if (showRTicks) drawEdge(margin.l + plotW, rEdgeTop, margin.l + plotW, rEdgeBot)
  }

  const clipId = `plot-clip-${Math.random().toString(36).substring(2, 9)}`
  const defs = createSVGElement('defs')
  const clipPath = createSVGElement('clipPath')
  clipPath.setAttribute('id', clipId)
  const clipRect = createSVGElement('rect')
  clipRect.setAttribute('x', String(margin.l))
  clipRect.setAttribute('y', String(margin.t))
  clipRect.setAttribute('width', String(plotW))
  clipRect.setAttribute('height', String(plotH))
  clipPath.appendChild(clipRect)
  defs.appendChild(clipPath)
  svg.appendChild(defs)

  const seriesGroup = createSVGElement('g')
  seriesGroup.setAttribute('clip-path', `url(#${clipId})`)
  svg.appendChild(seriesGroup)
  const markerGroup = createSVGElement('g')
  svg.appendChild(markerGroup)

  const ctx: PlotRenderContext = {
    svg,
    smpDoc,
    smpMeta,
    margin,
    plotW,
    plotH,
    scaleX,
    scaleY,
    sx,
    sy,
    su,
    sr,
    xValueScale,
    yValueScale,
    uValueScale,
    rValueScale,
    xMin,
    xMax,
    yMin,
    yMax,
    uMin,
    uMax,
    rMin,
    rMax,
    xStep,
    yStep,
    autoSubDivsX,
    autoSubDivsY,
    syncWithU,
    syncWithR,
    datasets,
    processedDatasets,
    seriesGroup,
    markerGroup,
  }

  renderAxes(ctx)
  renderSeries(ctx)
  renderAnnotations(ctx)
  renderFigureObjects(ctx)
  renderDotObjects(ctx)
  renderLegend(ctx)

  if (isMultiSelected(svg) && !isTransformModeFor(svg)) {
    const hs = 10
    const addHandle = (x: number, y: number, width: number, height: number, dir: string) => {
      const r = createSVGElement('rect')
      r.setAttribute('x', String(x))
      r.setAttribute('y', String(y))
      r.setAttribute('width', String(Math.max(1, width)))
      r.setAttribute('height', String(Math.max(1, height)))
      r.setAttribute('fill', 'transparent')
      r.setAttribute('data-dir', dir)
      r.setAttribute('class', `handle handle-${dir}`)
      svg.appendChild(r)
    }

    const fx = margin.l
    const fy = margin.t
    const fw = plotW
    const fh = plotH

    const topQuarterW = Math.max(1, fw * 0.25 - hs)
    const moveZoneW = Math.max(1, fw * 0.5)
    addHandle(fx + hs, fy - hs / 2, topQuarterW, hs, 'top')
    addHandle(fx + fw * 0.25, fy - hs / 2, moveZoneW, hs, 'move')
    addHandle(fx + fw * 0.75, fy - hs / 2, topQuarterW, hs, 'top')
    addHandle(fx + hs, fy + fh - hs / 2, fw - 2 * hs, hs, 'bottom')
    addHandle(fx - hs / 2, fy + hs, hs, fh - 2 * hs, 'left')
    addHandle(fx + fw - hs / 2, fy + hs, hs, fh - 2 * hs, 'right')

    addHandle(fx - hs / 2, fy - hs / 2, hs, hs, 'top-left')
    addHandle(fx + fw - hs / 2, fy - hs / 2, hs, hs, 'top-right')
    addHandle(fx - hs / 2, fy + fh - hs / 2, hs, hs, 'bottom-left')
    addHandle(fx + fw - hs / 2, fy + fh - hs / 2, hs, hs, 'bottom-right')

    const ov = getPlotOverlay(svg)
    const addVisualHandle = (cx: number, cy: number) => {
      const dot = createOverlayEl('ov-dot')
      dot.style.left = `${cx}px`
      dot.style.top = `${cy}px`
      ov.appendChild(dot)
    }

    addVisualHandle(fx, fy)
    addVisualHandle(fx + fw, fy)
    addVisualHandle(fx, fy + fh)
    addVisualHandle(fx + fw, fy + fh)

    addVisualHandle(fx + fw / 2, fy)
    addVisualHandle(fx + fw / 2, fy + fh)
    addVisualHandle(fx, fy + fh / 2)
    addVisualHandle(fx + fw, fy + fh / 2)
  }

  renderDatasetTransformOverlays(
    svg,
    datasets,
    processedDatasets,
    plotW,
    plotH,
    margin,
    sx,
    sy,
    ctx.su,
    ctx.sr,
    xMin,
    xMax,
    yMin,
    yMax,
    ctx.uMin,
    ctx.uMax,
    ctx.rMin,
    ctx.rMax,
    xValueScale,
    yValueScale,
    uValueScale,
    rValueScale
  )

  syncPlotOverlay(svg)
  updateSelectionBorder(svg)
  const cb = svgCrossbarMap.get(svg)
  if (cb) {
    renderPlotCrossbar(svg, cb.xVal, cb.yVal)
  }
}

export function updatePlotVisual(svg: SVGSVGElement): void {
  const ds = svgDataMap.get(svg) || []
  const w = parseFloat(svg.style.width) || svg.getBoundingClientRect().width
  const h = parseFloat(svg.style.height) || svg.getBoundingClientRect().height
  drawPlot(svg, ds, w, h)
}