import { createSVGElement } from './svg.ts'
import type { PlotRenderContext } from './svg.ts'
import { createSeriesSymbol, getLineDashArray, resolveBrushFill } from './symbols.ts'
import { resolveErrorBars } from '../../utils/analyze/errorBars.ts'
import { parseCurveParams } from '../../utils/analyze/curveParams.ts'
import { computeCurvePoints, getCurveDrawStyle, shouldDrawCurve } from '../../utils/analyze/curveRender.ts'
import { evaluateMathExprWithConstants } from '../../utils/dataset.ts'
import { parseSeriesCountLine, parseSmpMasks, resolveColumnIndex } from '../../utils/smpSeriesSpec.ts'
import type { ValueScale } from '../../utils/scale.ts'
import { getRawDatasetCoords } from './dataset.ts'
import type { DatasetProcessContext } from './dataset.ts'
import { markerAnchorMap } from './state.ts'
import type { Dataset, PlotVisualOptions } from '../../types.ts'

function buildStepOverlayPath(
  xs: number[],
  ys: number[],
  dsSx: (v: number) => number,
  dsSy: (v: number) => number,
  mode: 'step_h' | 'step_v'
): string {
  let d = `M ${dsSx(xs[0]).toFixed(1)},${dsSy(ys[0]).toFixed(1)}`
  for (let i = 1; i < xs.length; i++) {
    const px = dsSx(xs[i]).toFixed(1)
    const py = dsSy(ys[i]).toFixed(1)
    const prevPx = dsSx(xs[i - 1]).toFixed(1)
    const prevPy = dsSy(ys[i - 1]).toFixed(1)
    if (mode === 'step_h') d += ` L ${prevPx},${py} L ${px},${py}`
    else d += ` L ${px},${prevPy} L ${px},${py}`
  }
  return d
}

function renderErrorBars(
  ds: Dataset,
  opts: PlotVisualOptions,
  dsSx: (v: number) => number,
  dsSy: (v: number) => number,
  xScale: ValueScale,
  yScale: ValueScale,
  dsScaleGroup: SVGElement,
  strokeColor: string,
  constants?: readonly number[]
): void {
  const errBars = resolveErrorBars(ds)
  if (!errBars) return
  const raw = getRawDatasetCoords(ds)
  const xTrans = opts.xTransCheck && opts.xExpr && opts.xExpr !== 'x'
  const yTrans = opts.yTransCheck && opts.yExpr && opts.yExpr !== 'y'
  const capHalf = 5

  const addLine = (x1: number, y1: number, x2: number, y2: number) => {
    const el = createSVGElement('line')
    el.setAttribute('x1', String(x1))
    el.setAttribute('y1', String(y1))
    el.setAttribute('x2', String(x2))
    el.setAttribute('y2', String(y2))
    el.setAttribute('stroke', strokeColor)
    el.setAttribute('stroke-width', '1')
    el.setAttribute('vector-effect', 'non-scaling-stroke')
    dsScaleGroup.appendChild(el)
  }

  for (let i = 0; i < ds.x.length; i++) {
    if (!xScale.isValid(ds.x[i]) || !yScale.isValid(ds.y[i])) continue
    const px = dsSx(ds.x[i])
    const py = dsSy(ds.y[i])

    if (errBars.yPlus && errBars.yMinus) {
      const up = errBars.yPlus[i]
      const dn = errBars.yMinus[i]
      if (typeof up === 'number' && typeof dn === 'number' && Number.isFinite(up) && Number.isFinite(dn)) {
        const rawY = raw.y[i] ?? ds.y[i]
        let topV = ds.y[i] + up
        let botV = ds.y[i] + dn
        if (yTrans) {
          const baseT = evaluateMathExprWithConstants(opts.yExpr as string, rawY, 'y', constants)
          topV = baseT + (evaluateMathExprWithConstants(opts.yExpr as string, rawY + up, 'y', constants) - baseT)
          botV = baseT + (evaluateMathExprWithConstants(opts.yExpr as string, rawY + dn, 'y', constants) - baseT)
        }
        if (yScale.isValid(topV) && yScale.isValid(botV)) {
          const pyTop = dsSy(topV)
          const pyBot = dsSy(botV)
          addLine(px, pyTop, px, pyBot)
          addLine(px - capHalf, pyTop, px + capHalf, pyTop)
          addLine(px - capHalf, pyBot, px + capHalf, pyBot)
        }
      }
    }

    if (errBars.xPlus && errBars.xMinus) {
      const rt = errBars.xPlus[i]
      const lt = errBars.xMinus[i]
      if (typeof rt === 'number' && typeof lt === 'number' && Number.isFinite(rt) && Number.isFinite(lt)) {
        const rawX = raw.x[i] ?? ds.x[i]
        let hiV = ds.x[i] + rt
        let loV = ds.x[i] + lt
        if (xTrans) {
          const baseT = evaluateMathExprWithConstants(opts.xExpr as string, rawX, 'x', constants)
          hiV = baseT + (evaluateMathExprWithConstants(opts.xExpr as string, rawX + rt, 'x', constants) - baseT)
          loV = baseT + (evaluateMathExprWithConstants(opts.xExpr as string, rawX + lt, 'x', constants) - baseT)
        }
        if (xScale.isValid(hiV) && xScale.isValid(loV)) {
          const pxHi = dsSx(hiV)
          const pxLo = dsSx(loV)
          addLine(pxLo, py, pxHi, py)
          addLine(pxLo, py - capHalf, pxLo, py + capHalf)
          addLine(pxHi, py - capHalf, pxHi, py + capHalf)
        }
      }
    }
  }
}

function renderCurveOverlay(
  ds: Dataset,
  dsSx: (v: number) => number,
  dsSy: (v: number) => number,
  xScale: ValueScale,
  yScale: ValueScale,
  dsScaleGroup: SVGElement,
  scaleX: number,
  processCtx: DatasetProcessContext
): void {
  if (!shouldDrawCurve(ds)) return
  const curve = computeCurvePoints(ds, processCtx, yScale.kind === 'log')
  if (!curve || curve.x.length <= 1) return
  const style = getCurveDrawStyle(ds)
  const curveWidthPx = Math.max(0.4, Number((style.width * scaleX).toFixed(2)))
  const segments: string[][] = []
  let cur: string[] = []
  for (let i = 0; i < curve.x.length; i++) {
    const cx = curve.x[i]
    const cy = curve.y[i]
    if (!xScale.isValid(cx) || !yScale.isValid(cy)) {
      if (cur.length > 1) segments.push(cur)
      cur = []
      continue
    }
    cur.push(`${dsSx(cx).toFixed(1)},${dsSy(cy).toFixed(1)}`)
  }
  if (cur.length > 1) segments.push(cur)
  const dash = getLineDashArray(style.lineType, curveWidthPx, style.pitch * scaleX)
  for (const pts of segments) {
    const path = createSVGElement('polyline')
    path.setAttribute('points', pts.join(' '))
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', style.color)
    path.setAttribute('stroke-width', String(curveWidthPx))
    if (dash && dash !== 'none') path.setAttribute('stroke-dasharray', dash)
    path.setAttribute('vector-effect', 'non-scaling-stroke')
    dsScaleGroup.appendChild(path)
  }
}

const FRAME_TOLERANCE_PX = 0.5

export function seriesPitchMm(ds: Dataset): number {
  const token = (ds.smpSeriesStyleLine || '').trim().split(/\s+/)[2]
  const pitch = parseFloat(token || '')
  return Number.isFinite(pitch) && pitch > 0 ? pitch / 100 : 3
}

export function renderSeries(ctx: PlotRenderContext): void {
  const { svg, smpDoc, datasets, processedDatasets, seriesGroup, markerGroup, margin, plotW, plotH, scaleX, sx, sy, su, sr, xValueScale, yValueScale, uValueScale, rValueScale } = ctx
  const masks = parseSmpMasks(smpDoc?.masksLines)
  const constants = smpDoc?.analyzeConstants
  const insideFrame = (px: number, py: number): boolean =>
    px >= margin.l - FRAME_TOLERANCE_PX && px <= margin.l + plotW + FRAME_TOLERANCE_PX &&
    py >= margin.t - FRAME_TOLERANCE_PX && py <= margin.t + plotH + FRAME_TOLERANCE_PX

  for (let dIdx = 0; dIdx < processedDatasets.length; dIdx++) {
    const ds = processedDatasets[dIdx]
    const opts = ds.options || {}
    const isShow = opts.show !== false
    if (!isShow) continue

    const dsGroup = createSVGElement('g')
    dsGroup.setAttribute('data-series', String(dIdx))
    seriesGroup.appendChild(dsGroup)

    const dsScaleGroup = createSVGElement('g')
    dsScaleGroup.setAttribute('data-scale-group', '1')
    dsGroup.appendChild(dsScaleGroup)

    const dsSx = opts.axisX === 'u' ? su : sx
    const dsSy = opts.axisY === 'r' ? sr : sy
    const xScale = opts.axisX === 'u' ? uValueScale : xValueScale
    const yScale = opts.axisY === 'r' ? rValueScale : yValueScale
    const isValidPoint = (index: number): boolean =>
      xScale.isValid(ds.x[index]) && yScale.isValid(ds.y[index])

    const strokeColor = opts.lineColor || ds.color
    const seriesWidthMm = opts.width ?? (ds.smpSeriesStylePrefix ? ds.smpSeriesStylePrefix / 100 : 0.6)
    const strokeWidth = String(Math.max(0.4, Number((seriesWidthMm * scaleX).toFixed(2))))
    const dotColor = opts.dotColor || '#000000'
    const paintColor = opts.paintColor || '#ffffff'
    const brushFill = resolveBrushFill(svg, opts.brush, paintColor, dotColor)
    const dotSize = opts.size || 3
    const plotType = opts.plotType || 'no_dot'
    const lineType = opts.lineType || 'solid'
    const cp = parseCurveParams(ds.smpSeriesZerosLine, ds.smpSeriesFixed5, ds.smpSeriesStyleLine)
    const barOrigin = opts.barOrigin ?? cp.barOrigin ?? 0

    const dashArray = getLineDashArray(lineType, parseFloat(strokeWidth), seriesPitchMm(ds) * scaleX)
    const processCtx: DatasetProcessContext = {
      constants,
      plotDatasets: datasets,
      masks,
      seriesIndex: dIdx,
    }

    if (plotType === 'bar') {
      const barW = Math.max(2, Math.floor(plotW / (ds.x.length || 1) - 2))
      const zeroY = yScale.isValid(barOrigin) ? Math.max(margin.t, Math.min(margin.t + plotH, dsSy(barOrigin))) : margin.t + plotH
      for (let i = 0; i < ds.x.length; i++) {
        if (!xScale.isValid(ds.x[i]) || !yScale.isValid(ds.y[i])) continue
        const px = dsSx(ds.x[i])
        const py = dsSy(ds.y[i])
        const bar = createSVGElement('rect')
        bar.setAttribute('x', String(px - barW / 2))
        bar.setAttribute('y', String(Math.min(py, zeroY)))
        bar.setAttribute('width', String(barW))
        bar.setAttribute('height', String(Math.abs(py - zeroY)))
        bar.setAttribute('fill', brushFill)
        bar.setAttribute('stroke', strokeColor)
        bar.setAttribute('stroke-width', strokeWidth)
        bar.setAttribute('vector-effect', 'non-scaling-stroke')
        dsScaleGroup.appendChild(bar)
      }
    } else {
      if (lineType !== 'no_line' && ds.x.length > 0) {
        const segments: string[][] = []
        let current: string[] = []
        for (let i = 0; i < ds.x.length; i++) {
          if (!isValidPoint(i)) {
            if (current.length > 1) segments.push(current)
            current = []
            continue
          }
          current.push(`${dsSx(ds.x[i]).toFixed(1)},${dsSy(ds.y[i]).toFixed(1)}`)
        }
        if (current.length > 1) segments.push(current)

        if (lineType === 'face') {
          const baseVal = yScale.isValid(barOrigin) ? dsSy(barOrigin) : margin.t + plotH
          const zeroY = Math.max(margin.t, Math.min(margin.t + plotH, baseVal)).toFixed(1)
          const areaFill = opts.brush && opts.brush !== 'filled'
            ? resolveBrushFill(svg, opts.brush, strokeColor)
            : strokeColor
          segments.forEach((points) => {
            const firstPoint = points[0].split(',')
            const lastPoint = points[points.length - 1].split(',')
            const areaPathD = `M ${firstPoint[0]},${zeroY} L ${points.join(' L ')} L ${lastPoint[0]},${zeroY} Z`
            const areaPath = createSVGElement('path')
            areaPath.setAttribute('d', areaPathD)
            areaPath.setAttribute('fill', areaFill)
            areaPath.setAttribute('stroke', 'none')
            dsScaleGroup.appendChild(areaPath)
          })
        }

        segments.forEach((points) => {
          const path = createSVGElement('path')
          path.setAttribute('d', `M ${points.join(' ')}`)
          path.setAttribute('fill', 'none')
          path.setAttribute('stroke', strokeColor)
          path.setAttribute('stroke-width', strokeWidth)
          path.setAttribute('vector-effect', 'non-scaling-stroke')
          if (dashArray !== 'none') path.setAttribute('stroke-dasharray', dashArray)
          path.setAttribute('stroke-linejoin', 'round')
          path.setAttribute('stroke-linecap', 'round')
          dsScaleGroup.appendChild(path)
        })
      }

      // vbar / hbar charts
      if (plotType === 'vbar') {
        const basePx = yScale.isValid(barOrigin)
          ? Math.max(margin.t, Math.min(margin.t + plotH, dsSy(barOrigin)))
          : margin.t + plotH
        const halfW = Math.max(1, dotSize)
        const step = Math.max(1, opts.pitch || 1)
        for (let i = 0; i < ds.x.length; i += step) {
          if (!isValidPoint(i)) continue
          const px = dsSx(ds.x[i])
          const py = dsSy(ds.y[i])
          const bar = createSVGElement('rect')
          bar.setAttribute('x', String(px - halfW))
          bar.setAttribute('y', String(Math.min(py, basePx)))
          bar.setAttribute('width', String(halfW * 2))
          bar.setAttribute('height', String(Math.abs(py - basePx)))
          bar.setAttribute('fill', brushFill)
          bar.setAttribute('stroke', dotColor)
          bar.setAttribute('stroke-width', strokeWidth)
          bar.setAttribute('vector-effect', 'non-scaling-stroke')
          dsScaleGroup.appendChild(bar)
        }
      } else if (plotType === 'hbar') {
        const basePx = xScale.isValid(barOrigin)
          ? Math.max(margin.l, Math.min(margin.l + plotW, dsSx(barOrigin)))
          : margin.l
        const halfH = Math.max(1, dotSize)
        const step = Math.max(1, opts.pitch || 1)
        for (let i = 0; i < ds.x.length; i += step) {
          if (!isValidPoint(i)) continue
          const px = dsSx(ds.x[i])
          const py = dsSy(ds.y[i])
          const bar = createSVGElement('rect')
          bar.setAttribute('x', String(Math.min(px, basePx)))
          bar.setAttribute('y', String(py - halfH))
          bar.setAttribute('width', String(Math.abs(px - basePx)))
          bar.setAttribute('height', String(halfH * 2))
          bar.setAttribute('fill', brushFill)
          bar.setAttribute('stroke', dotColor)
          bar.setAttribute('stroke-width', strokeWidth)
          bar.setAttribute('vector-effect', 'non-scaling-stroke')
          dsScaleGroup.appendChild(bar)
        }
      } else if (plotType === 'box_error' || plotType === 'diag_error') {
        const raw = getRawDatasetCoords(ds)
        const countSpec = parseSeriesCountLine(ds.smpSeriesCountLine)
        const xIdx = resolveColumnIndex(opts.xColumn, countSpec?.columnX, 0)
        const yIdx = resolveColumnIndex(opts.yColumn, countSpec?.columnY, 1)
        const c3 = Math.max(xIdx, yIdx) + 1
        const c4 = c3 + 1
        let drewRange = false
        if (raw.keptRows.length === ds.x.length) {
          const step = Math.max(1, opts.pitch || 1)
          for (let i = 0; i < ds.x.length; i += step) {
            if (!isValidPoint(i)) continue
            const row = raw.keptRows[i]
            if (!row || row.length <= c4) continue
            const x2Val = parseFloat(row[c3])
            const y2Val = parseFloat(row[c4])
            if (!xScale.isValid(x2Val) || !yScale.isValid(y2Val)) continue
            drewRange = true
            const px1 = dsSx(ds.x[i])
            const py1 = dsSy(ds.y[i])
            const px2 = dsSx(x2Val)
            const py2 = dsSy(y2Val)
            if (plotType === 'box_error') {
              const rect = createSVGElement('rect')
              rect.setAttribute('x', String(Math.min(px1, px2)))
              rect.setAttribute('y', String(Math.min(py1, py2)))
              rect.setAttribute('width', String(Math.abs(px2 - px1)))
              rect.setAttribute('height', String(Math.abs(py2 - py1)))
              rect.setAttribute('fill', brushFill)
              rect.setAttribute('stroke', dotColor)
              rect.setAttribute('stroke-width', strokeWidth)
              rect.setAttribute('vector-effect', 'non-scaling-stroke')
              dsScaleGroup.appendChild(rect)
            } else {
              const line = createSVGElement('line')
              line.setAttribute('x1', String(px1))
              line.setAttribute('y1', String(py1))
              line.setAttribute('x2', String(px2))
              line.setAttribute('y2', String(py2))
              line.setAttribute('stroke', dotColor)
              line.setAttribute('stroke-width', strokeWidth)
              line.setAttribute('vector-effect', 'non-scaling-stroke')
              dsScaleGroup.appendChild(line)
            }
          }
        }
        if (!drewRange) {
          const step = Math.max(1, opts.pitch || 1)
          const markerSw = parseFloat(strokeWidth)
          const markerParent = markerGroup ? createSVGElement('g') : dsGroup
          if (markerGroup) {
            markerParent.setAttribute('data-series-markers', String(dIdx))
            markerGroup.appendChild(markerParent)
          }
          for (let i = 0; i < ds.x.length; i += step) {
            if (!isValidPoint(i)) continue
            const px = dsSx(ds.x[i])
            const py = dsSy(ds.y[i])
            if (markerGroup && !insideFrame(px, py)) continue
            const symbol = createSeriesSymbol(plotType, px, py, dotSize, dotColor, brushFill, markerSw)
            if (!symbol) continue
            markerAnchorMap.set(symbol, { px, py })
            markerParent.appendChild(symbol)
          }
        }
      }

      // step
      if ((plotType === 'step_h' || plotType === 'step_v') && ds.x.length > 1) {
        const stepIndices: number[] = []
        for (let i = 0; i < ds.x.length; i++) if (isValidPoint(i)) stepIndices.push(i)
        if (stepIndices.length >= 2) {
          const stepX = stepIndices.map((index) => ds.x[index])
          const stepY = stepIndices.map((index) => ds.y[index])
          const markerSw = parseFloat(strokeWidth)
          const overlay = createSVGElement('path')
          overlay.setAttribute('d', buildStepOverlayPath(stepX, stepY, dsSx, dsSy, plotType))
          overlay.setAttribute('fill', 'none')
          overlay.setAttribute('stroke', dotColor)
          overlay.setAttribute('stroke-width', String(markerSw))
          overlay.setAttribute('vector-effect', 'non-scaling-stroke')
          overlay.setAttribute('stroke-linejoin', 'round')
          overlay.setAttribute('stroke-linecap', 'round')
          dsScaleGroup.appendChild(overlay)
        }
      }

      if (
        plotType !== 'no_dot' &&
        plotType !== 'none' &&
        plotType !== 'bar' &&
        plotType !== 'vbar' &&
        plotType !== 'hbar' &&
        plotType !== 'box_error' &&
        plotType !== 'diag_error' &&
        plotType !== 'step_h' &&
        plotType !== 'step_v'
      ) {
        const step = Math.max(1, opts.pitch || 1)
        const markerSw = parseFloat(strokeWidth)
        const markerParent = markerGroup ? createSVGElement('g') : dsGroup
        if (markerGroup) {
          markerParent.setAttribute('data-series-markers', String(dIdx))
          markerGroup.appendChild(markerParent)
        }
        for (let i = 0; i < ds.x.length; i += step) {
          if (!isValidPoint(i)) continue
          const px = dsSx(ds.x[i])
          const py = dsSy(ds.y[i])
          if (markerGroup && !insideFrame(px, py)) continue
          const symbol = createSeriesSymbol(plotType, px, py, dotSize, dotColor, brushFill, markerSw)
          if (!symbol) continue
          markerAnchorMap.set(symbol, { px, py })
          markerParent.appendChild(symbol)
        }
      }

      renderErrorBars(ds, opts, dsSx, dsSy, xScale, yScale, dsScaleGroup, strokeColor, constants)
      renderCurveOverlay(datasets[dIdx] ?? ds, dsSx, dsSy, xScale, yScale, dsScaleGroup, scaleX, processCtx)
    }
  }
}