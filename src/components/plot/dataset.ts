import type { Dataset, SmpMaskRegion } from '../../types.ts'
import {
  applyMovingAverage,
  evaluateMathExpr,
  evaluateSeriesMathExpr,
  readDataColumns,
} from '../../utils/dataset.ts'
import {
  parseSeriesCountLine,
  parseSeriesFillLine,
  parseSeriesStyleLine,
  resolveColumnIndex,
} from '../../utils/smpSeriesSpec.ts'

export interface DatasetProcessContext {
  constants?: readonly number[]
  plotDatasets?: readonly Dataset[]
  masks?: readonly SmpMaskRegion[]
  seriesIndex?: number
}

const processedCache = new WeakMap<Dataset, { key: string; x: number[]; y: number[] }>()

export function invalidateDatasetCache(ds: Dataset): void {
  processedCache.delete(ds)
}

export function getRawDatasetCoords(ds: Dataset): { x: number[]; y: number[]; keptRows: string[][] } {
  const opts = ds.options || {}
  let sourceX = ds.x
  let sourceY = ds.y
  let keptRows: string[][] = []

  const countSpec = parseSeriesCountLine(ds.smpSeriesCountLine)
  const styleSpec = parseSeriesStyleLine(ds.smpSeriesStyleLine)
  const fillSpec = parseSeriesFillLine(ds.smpSeriesFillLine)

  if (ds.rawLines && ds.rawLines.length > 0) {
    const xIdx = resolveColumnIndex(opts.xColumn, countSpec?.columnX, 0)
    const yIdx = resolveColumnIndex(opts.yColumn, countSpec?.columnY, 1)
    const picked = readDataColumns(ds.rawLines, xIdx, yIdx, {
      startRow: countSpec?.startRow,
      endRow: countSpec?.endRow,
      rowStep: fillSpec?.rowStep,
      absoluteLineNum: styleSpec?.absoluteLineNum,
      ignoreComments: styleSpec?.ignoreComments,
      tabAsSpace: styleSpec?.tabAsSpace,
      rawText: ds.smpDataRawText,
    })
    if (picked.x.length > 0 && picked.y.length > 0) {
      sourceX = picked.x
      sourceY = picked.y
      keptRows = picked.keptRows
    }
  }
  if (fillSpec && fillSpec.xAvg > 0) sourceX = applyMovingAverage(sourceX, fillSpec.xAvg)
  if (fillSpec && fillSpec.yAvg > 0) sourceY = applyMovingAverage(sourceY, fillSpec.yAvg)
  return { x: sourceX, y: sourceY, keptRows }
}

function formatNumber(num: number): string {
  if (num === 0) return '0'
  const abs = Math.abs(num)
  const roundInt = Math.round(num)
  if (Math.abs(num - roundInt) < 1e-6) {
    return roundInt.toString()
  }

  if (abs >= 0.01 && abs < 1e7) {
    const fixed2 = parseFloat(num.toFixed(2)).toString()
    if (fixed2 !== '0') {
      return fixed2
    }
  }

  if (abs >= 0.0001 && abs < 0.01) {
    let decimals = 4
    if (abs < 0.001) decimals = 5
    return parseFloat(num.toFixed(decimals)).toString()
  }

  return parseFloat(num.toPrecision(3)).toString()
}

export function extractLinearParams(expr: string | undefined, varName: 'x' | 'y'): { a: number; b: number } {
  if (!expr || !expr.trim()) return { a: 1, b: 0 }
  const b = evaluateMathExpr(expr, 0, varName)
  const f1 = evaluateMathExpr(expr, 1, varName)
  const f100 = evaluateMathExpr(expr, 100, varName)
  let a = f1 - b
  if (Math.abs(a) < 1e-7 || isNaN(a) || !isFinite(a)) {
    a = (f100 - b) / 100
  }
  if (isNaN(a) || !isFinite(a) || isNaN(b) || !isFinite(b)) {
    return { a: 1, b: 0 }
  }
  return { a, b }
}

export function formatLinearExpr(a: number, b: number, varName: 'x' | 'y'): string {
  if (Math.abs(a) < 1e-12) {
    a = a < 0 ? -1e-12 : 1e-12
  }

  const roundA = Math.round(a)
  if (roundA !== 0 && Math.abs(a - roundA) < 0.02) {
    a = roundA
  }

  const absA = Math.abs(a)

  if (Math.abs(b) < 1e-5) {
    b = 0
  } else {
    const roundB = Math.round(b)
    if (roundB !== 0 && Math.abs(b - roundB) < 0.02) {
      b = roundB
    }
  }

  let termA = ''
  if (Math.abs(absA - 1) < 0.01) {
    termA = a < 0 ? `-${varName}` : varName
  } else if (absA < 1) {
    const invA = 1 / absA
    const roundInvA = Math.round(invA)
    const divisorStr = Math.abs(invA - roundInvA) < 0.02 ? roundInvA.toString() : formatNumber(invA)
    termA = a < 0 ? `-${varName}/${divisorStr}` : `${varName}/${divisorStr}`
  } else {
    const aStr = formatNumber(absA)
    termA = a < 0 ? `-${varName}*${aStr}` : `${varName}*${aStr}`
  }

  if (b === 0) {
    return termA
  }

  const bAbs = Math.abs(b)
  const bStr = formatNumber(bAbs)
  if (b > 0) {
    return `${termA}+${bStr}`
  } else {
    return `${termA}-${bStr}`
  }
}

export function getDatasetRawMinMax(ds: Dataset): {
  rawXMin: number
  rawXMax: number
  rawYMin: number
  rawYMax: number
} {
  const { x, y } = getRawDatasetCoords(ds)
  let rawXMin = Infinity,
    rawXMax = -Infinity
  let rawYMin = Infinity,
    rawYMax = -Infinity

  for (let i = 0; i < x.length; i++) {
    const vx = x[i]
    if (!isNaN(vx)) {
      if (vx < rawXMin) rawXMin = vx
      if (vx > rawXMax) rawXMax = vx
    }
  }
  for (let i = 0; i < y.length; i++) {
    const vy = y[i]
    if (!isNaN(vy)) {
      if (vy < rawYMin) rawYMin = vy
      if (vy > rawYMax) rawYMax = vy
    }
  }
  if (rawXMin === Infinity || rawXMax === -Infinity) {
    rawXMin = 0
    rawXMax = 10
  }
  if (rawYMin === Infinity || rawYMax === -Infinity) {
    rawYMin = 0
    rawYMax = 10
  }
  return { rawXMin, rawXMax, rawYMin, rawYMax }
}

function applyMasks(
  xs: number[],
  ys: number[],
  masks: readonly SmpMaskRegion[] | undefined,
  seriesIndex: number | undefined
): { x: number[]; y: number[] } {
  if (!masks || masks.length === 0) return { x: xs, y: ys }
  const active = masks.filter(
    (m) => m.seriesIndex === 0 || (seriesIndex !== undefined && m.seriesIndex === seriesIndex + 1)
  )
  if (active.length === 0) return { x: xs, y: ys }
  const outX = [...xs]
  const outY = [...ys]
  const n = Math.min(outX.length, outY.length)
  for (let i = 0; i < n; i++) {
    const px = outX[i]
    const py = outY[i]
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue
    for (const m of active) {
      if (px > m.xMin && px < m.xMax && py > m.yMin && py < m.yMax) {
        outX[i] = NaN
        outY[i] = NaN
        break
      }
    }
  }
  return { x: outX, y: outY }
}

function datasetDependencySignature(datasets: readonly Dataset[] | undefined): string {
  if (!datasets || datasets.length === 0) return ''
  return datasets
    .map((d) => {
      const o = d.options || {}
      const n = d.rawLines?.length ?? d.x.length
      const last = Math.max(0, d.x.length - 1)
      return [
        n, o.xColumn ?? '', o.yColumn ?? '',
        d.smpSeriesCountLine || '', d.smpSeriesStyleLine || '', d.smpSeriesFillLine || '',
        d.x[0] ?? '', d.y[0] ?? '', d.x[last] ?? '', d.y[last] ?? '',
      ].join(',')
    })
    .join(';')
}

export function getProcessedDataset(ds: Dataset, ctx?: DatasetProcessContext): Dataset {
  const opts = ds.options || {}
  const needsColRef =
    (!!opts.xTransCheck && !!opts.xExpr && opts.xExpr.includes('#')) ||
    (!!opts.yTransCheck && !!opts.yExpr && opts.yExpr.includes('#'))
  const constKey = ctx?.constants ? ctx.constants.join(',') : ''
  const maskKey = ctx?.masks
    ? ctx.masks.map((m) => `${m.seriesIndex}:${m.xMin}:${m.xMax}:${m.yMin}:${m.yMax}`).join(';')
    : ''
  const crossKey = needsColRef ? datasetDependencySignature(ctx?.plotDatasets) : ''
  const sIdx = ctx?.seriesIndex ?? ds.seriesIndex
  const key = [
    opts.xColumn ?? '', opts.yColumn ?? '',
    opts.xTransCheck ? 1 : 0, opts.xExpr || '',
    opts.yTransCheck ? 1 : 0, opts.yExpr || '',
    ds.smpSeriesCountLine || '', ds.smpSeriesStyleLine || '', ds.smpSeriesFillLine || '',
    constKey, maskKey, sIdx ?? '', crossKey,
  ].join('|')
  const cached = processedCache.get(ds)

  let sourceX: number[]
  let sourceY: number[]
  if (cached && cached.key === key) {
    sourceX = cached.x
    sourceY = cached.y
  } else {
    const rawCoords = getRawDatasetCoords(ds)
    const rawX = rawCoords.x
    const rawY = rawCoords.y
    const allRawLines = needsColRef
      ? ctx?.plotDatasets?.map((d) => getRawDatasetCoords(d).keptRows)
      : undefined

    const transX = opts.xTransCheck && opts.xExpr
      ? evaluateSeriesMathExpr(opts.xExpr, rawX, rawY, 'x', ctx?.constants, rawCoords.keptRows, allRawLines)
      : rawX
    const transY = opts.yTransCheck && opts.yExpr
      ? evaluateSeriesMathExpr(opts.yExpr, rawX, rawY, 'y', ctx?.constants, rawCoords.keptRows, allRawLines)
      : rawY

    const masked = applyMasks(transX, transY, ctx?.masks, sIdx)
    processedCache.set(ds, { key, x: masked.x, y: masked.y })
    sourceX = masked.x
    sourceY = masked.y
  }

  return { ...ds, x: sourceX, y: sourceY, options: opts }
}

export function datasetIdentifier(ds: Dataset): string {
  if (ds.seriesId) return ds.seriesId
  const base = ds.filePath || ds.fileName || `${ds.name}.txt`
  const seriesName = ds.smpSeriesName || ds.name
  const seriesIndex = ds.seriesIndex !== undefined ? `#${ds.seriesIndex}` : ''
  if (ds.dataId || ds.smpSeriesName || ds.seriesIndex !== undefined) {
    return `${base}::${seriesName}${seriesIndex}::${ds.dataId || ''}`
  }
  return base
}

export function datasetMatchesIdentifier(ds: Dataset, identifier: string): boolean {
  if (!identifier) return false
  if (datasetIdentifier(ds) === identifier) return true
  if (ds.seriesId && identifier === ds.seriesId) return true
  return ds.filePath === identifier ||
    ds.fileName === identifier ||
    ds.name === identifier ||
    `${ds.name}.txt` === identifier ||
    (ds.smpSeriesName || '') === identifier
}

export function isSeriesLegendText(text: string): boolean {
  return /^%\d+[EFef]/.test((text || '').trim())
}
