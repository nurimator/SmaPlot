import type { Dataset } from '../../types.ts'
import { getRawDatasetCoords } from '../../components/plot/dataset.ts'
import { parseSeriesCountLine, resolveColumnIndex } from '../smpSeriesSpec.ts'

export interface ErrorBarData {
  xPlus?: number[]
  xMinus?: number[]
  yPlus?: number[]
  yMinus?: number[]
}

function readAxisErrorCols(
  rows: readonly string[][],
  baseColIdx: number,
  mode: number
): { plus: number[]; minus: number[] } | null {
  if (mode <= 0 || baseColIdx < 0 || rows.length === 0) return null
  const plus: number[] = []
  const minus: number[] = []
  let found = false
  for (const parts of rows) {
    if (mode === 2) {
      const val = parseFloat(parts[baseColIdx + 1] ?? '')
      if (Number.isFinite(val)) {
        const mag = Math.abs(val)
        plus.push(mag)
        minus.push(-mag)
        found = true
      } else {
        plus.push(NaN)
        minus.push(NaN)
      }
    } else {
      const up = parseFloat(parts[baseColIdx + 1] ?? '')
      const dn = parseFloat(parts[baseColIdx + 2] ?? '')
      if (Number.isFinite(up) && Number.isFinite(dn)) {
        plus.push(up)
        minus.push(dn)
        found = true
      } else {
        plus.push(NaN)
        minus.push(NaN)
      }
    }
  }
  return found ? { plus, minus } : null
}

export function extractErrorBars(ds: Dataset): ErrorBarData | null {
  const countSpec = parseSeriesCountLine(ds.smpSeriesCountLine)
  const errXMode = ds.options?.errorBarX ?? countSpec?.errorBarX ?? 0
  const errYMode = ds.options?.errorBarY ?? countSpec?.errorBarY ?? 0
  if (errXMode <= 0 && errYMode <= 0) return null

  const { keptRows } = getRawDatasetCoords(ds)
  if (keptRows.length === 0) return null

  const xIdx = resolveColumnIndex(ds.options?.xColumn, countSpec?.columnX, 0)
  const yIdx = resolveColumnIndex(ds.options?.yColumn, countSpec?.columnY, 1)

  const xErr = readAxisErrorCols(keptRows, xIdx, errXMode)
  const yErr = readAxisErrorCols(keptRows, yIdx, errYMode)
  if (!xErr && !yErr) return null
  return {
    ...(xErr ? { xPlus: xErr.plus, xMinus: xErr.minus } : {}),
    ...(yErr ? { yPlus: yErr.plus, yMinus: yErr.minus } : {}),
  }
}

export function resolveErrorBars(ds: Dataset): ErrorBarData | null {
  if (ds.yPlus && ds.yMinus && ds.yPlus.length > 0) {
    return { yPlus: ds.yPlus, yMinus: ds.yMinus }
  }
  return extractErrorBars(ds)
}
