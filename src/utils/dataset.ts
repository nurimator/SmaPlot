import type { Dataset } from '../types.ts'
import { compileMathExpr, compileSeriesMathExpr } from './mathExpr.ts'
import type { MathEvalContext, MathVar } from './mathExpr.ts'

export async function loadDataset(path: string): Promise<Dataset> {
  const res = await fetch(path)
  const text = await res.text()
  const fileName = path.split('/').pop() || 'Dataset.txt'
  return parseDatasetContent(text, fileName, path)
}

// data rows
const MISSING_CELL = '='
const SKIP_CELL = '|'

export function isCommentDataRow(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.startsWith('#') || trimmed.startsWith('%')
}

export function splitDataFields(line: string, tabAsSpace = false): string[] {
  const trimmed = line.trim()
  if (!trimmed) return []
  const cells: string[] = []
  const strictSep = tabAsSpace ? /,/ : /[,\t]/
  const collapseSep = tabAsSpace ? /[ \t]+/ : / +/
  for (const field of trimmed.split(strictSep)) {
    cells.push(...field.trim().split(collapseSep))
  }
  return cells
}

function isMissingCell(cell: string): boolean {
  return cell === '' || cell === MISSING_CELL
}

function cellNumber(cell: string): number {
  return parseFloat(cell)
}

export type DataCellPair = { x: number; y: number } | null

export function readDataCellPair(cells: string[], xIdx: number, yIdx: number, rowNumber = 0): DataCellPair {
  const cx = xIdx < 0 ? String(rowNumber) : cells[xIdx]
  const cy = yIdx < 0 ? String(rowNumber) : cells[yIdx]
  if (cx === undefined || cy === undefined) return null
  if (cx === SKIP_CELL || cy === SKIP_CELL) return null
  const vx = cellNumber(cx)
  const vy = cellNumber(cy)
  const okX = Number.isFinite(vx)
  const okY = Number.isFinite(vy)
  if (okX && okY) return { x: vx, y: vy }
  if ((okX || isMissingCell(cx)) && (okY || isMissingCell(cy))) {
    return { x: okX ? vx : NaN, y: okY ? vy : NaN }
  }
  return null
}

export interface ReadDataOptions {
  startRow?: number
  endRow?: number
  rowStep?: number
  absoluteLineNum?: boolean
  ignoreComments?: boolean
  tabAsSpace?: boolean
  rawText?: readonly string[]
}

export function readDataColumns(
  rows: string[][],
  xIdx: number,
  yIdx: number,
  opts?: ReadDataOptions
): { x: number[]; y: number[]; keptRows: string[][] } {
  const x: number[] = []
  const y: number[] = []
  const keptRows: string[][] = []
  const startRow = Math.max(0, opts?.startRow ?? 0)
  const endRow = opts?.endRow ?? -1
  const rowStep = Math.max(1, opts?.rowStep ?? 1)
  const absolute = opts?.absoluteLineNum ?? false
  const ignoreComments = opts?.ignoreComments ?? false
  const tabAsSpace = opts?.tabAsSpace ?? false
  const rawText = opts?.rawText

  let validSeen = 0
  let absRow = 0
  let keptIndex = 0
  for (let i = 0; i < rows.length; i++) {
    const rawLine = rawText?.[i]
    const cells = rawLine !== undefined && tabAsSpace ? splitDataFields(rawLine, true) : rows[i]
    const firstToken = cells[0] || ''
    if (isCommentDataRow(firstToken)) {
      if (!ignoreComments) absRow++
      continue
    }
    const lineIndex = absolute ? absRow : validSeen
    absRow++
    const pair = readDataCellPair(cells, xIdx, yIdx, validSeen)
    if (!pair) continue
    validSeen++
    if (lineIndex < startRow) continue
    if (endRow >= 0 && lineIndex > endRow) break
    if ((keptIndex % rowStep) !== 0) {
      keptIndex++
      continue
    }
    keptIndex++
    x.push(pair.x)
    y.push(pair.y)
    keptRows.push(cells)
  }
  return { x, y, keptRows }
}

export function applyMovingAverage(values: number[], radius: number): number[] {
  const n = Math.floor(radius)
  if (n <= 0 || values.length === 0) return values
  const out: number[] = new Array(values.length)
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      out[i] = NaN
      continue
    }
    let sum = 0
    let count = 0
    const lo = Math.max(0, i - n)
    const hi = Math.min(values.length - 1, i + n)
    for (let j = lo; j <= hi; j++) {
      if (Number.isFinite(values[j])) {
        sum += values[j]
        count++
      }
    }
    out[i] = count > 0 ? sum / count : NaN
  }
  return out
}

export function parseDatasetContent(text: string, fileName: string, filePath?: string): Dataset {
  const rawLines: string[][] = []

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    if (isCommentDataRow(line)) {
      rawLines.push([line.trim()])
      continue
    }
    rawLines.push(splitDataFields(line))
  }
  const { x, y } = readDataColumns(rawLines, 0, 1)

  const cleanName = fileName.replace(/\.txt$/i, '')
  const color = '#000000'

  return {
    name: cleanName,
    color,
    x,
    y,
    rawContent: text,
    rawLines,
    fileName,
    filePath: filePath || fileName,
  }
}

export function evaluateMathExprWithConstants(
  expr: string,
  val: number,
  varName: MathVar,
  constants?: readonly number[]
): number {
  const source = expr ? expr.trim() : ''
  if (!source) return val
  const compiled = compileMathExpr(source, varName)
  if (!compiled) return val
  const res = compiled(val, constants)
  return Number.isFinite(res) ? res : NaN
}

export function evaluateMathExpr(expr: string, val: number, varName: MathVar): number {
  return evaluateMathExprWithConstants(expr, val, varName)
}

export function evaluateSeriesMathExpr(
  expr: string,
  xs: readonly number[],
  ys: readonly number[],
  varName: MathVar,
  constants?: readonly number[],
  keptRows?: readonly string[][],
  allRawLines?: readonly (readonly string[][] | undefined)[]
): number[] {
  const fallback = varName === 'x' ? [...xs] : [...ys]
  const source = expr ? expr.trim() : ''
  if (!source) return fallback
  const compiled = compileSeriesMathExpr(source)
  if (!compiled) return fallback
  const n = Math.min(xs.length, ys.length)
  const out: number[] = new Array(n)
  const extremumCache: NonNullable<MathEvalContext['extremumCache']> = new Map()
  const integCache: NonNullable<MathEvalContext['integCache']> = new Map()
  for (let i = 0; i < n; i++) {
    const ctx: MathEvalContext = {
      x: xs[i],
      y: ys[i],
      constants,
      row: keptRows?.[i],
      rawLines: keptRows,
      rowIndex: i,
      allRawLines,
      seriesX: xs,
      seriesY: ys,
      extremumCache,
      integCache,
    }
    const res = compiled(ctx)
    out[i] = Number.isFinite(res) ? res : NaN
  }
  return out
}
