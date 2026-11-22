import type { SmpMaskRegion } from '../types.ts'

export interface SmpSeriesCountSpec {
  kind: number
  errorBarX: number
  errorBarY: number
  columnX: number
  columnY: number
  rowCount: number
  startRow: number
  endRow: number
}

export interface SmpSeriesStyleSpec {
  width: number
  colorBgr: number
  pitch: number
  tabAsSpace: boolean
  absoluteLineNum: boolean
  ignoreComments: boolean
  considerOutOfRange: boolean
}

export interface SmpSeriesFillSpec {
  useUAxis: boolean
  useRAxis: boolean
  rowStep: number
  xAvg: number
  yAvg: number
  lbStyle: number
  lbColor: number
  lbHatch: number
}

const COUNT_FIELD_KIND = 0
const COUNT_FIELD_ERR_X = 2
const COUNT_FIELD_ERR_Y = 3
const COUNT_FIELD_COL_X = 4
const COUNT_FIELD_COL_Y = 5
const COUNT_FIELD_ROWS = 6
const COUNT_FIELD_START = 7
const COUNT_FIELD_END = 8

function intField(tokens: string[], idx: number, fallback: number): number {
  const v = parseInt(tokens[idx] ?? '', 10)
  return Number.isFinite(v) ? v : fallback
}

export function resolveColumnIndex(optCol: number | undefined, specCol: number | undefined, fallback: number): number {
  if (optCol !== undefined) return optCol === 0 ? -1 : Math.max(0, optCol - 1)
  return specCol ?? fallback
}

// count line
export function parseSeriesCountLine(line: string | undefined): SmpSeriesCountSpec | null {
  if (!line || !line.trim()) return null
  const tokens = line.trim().split(/\s+/)
  if (tokens.length <= COUNT_FIELD_COL_Y) return null
  return {
    kind: intField(tokens, COUNT_FIELD_KIND, 0),
    errorBarX: intField(tokens, COUNT_FIELD_ERR_X, 0),
    errorBarY: intField(tokens, COUNT_FIELD_ERR_Y, 0),
    columnX: intField(tokens, COUNT_FIELD_COL_X, 0),
    columnY: intField(tokens, COUNT_FIELD_COL_Y, 1),
    rowCount: intField(tokens, COUNT_FIELD_ROWS, 0),
    startRow: Math.max(0, intField(tokens, COUNT_FIELD_START, 0)),
    endRow: intField(tokens, COUNT_FIELD_END, -1),
  }
}

function patchLineTokens(line: string, updates: ReadonlyArray<[number, string]>): string {
  const lead = line.match(/^\s*/)?.[0] ?? ''
  const trail = line.match(/\s*$/)?.[0] ?? ''
  const tokens = line.trim().split(/\s+/)
  let changed = false
  for (const [idx, val] of updates) {
    while (tokens.length <= idx) tokens.push('0')
    if (tokens[idx] !== val) {
      tokens[idx] = val
      changed = true
    }
  }
  return changed ? `${lead}${tokens.join(' ')}${trail}` : line
}

export function withSeriesColumns(line: string, columnX: number, columnY: number): string {
  const spec = parseSeriesCountLine(line)
  if (!spec || (spec.columnX === columnX && spec.columnY === columnY)) return line
  return patchLineTokens(line, [
    [COUNT_FIELD_COL_X, String(columnX)],
    [COUNT_FIELD_COL_Y, String(columnY)],
  ])
}

export function withSeriesErrorBars(line: string, errorBarX: number, errorBarY: number): string {
  const spec = parseSeriesCountLine(line)
  if (!spec || (spec.errorBarX === errorBarX && spec.errorBarY === errorBarY)) return line
  return patchLineTokens(line, [
    [COUNT_FIELD_ERR_X, String(errorBarX)],
    [COUNT_FIELD_ERR_Y, String(errorBarY)],
  ])
}

// style line
export function parseSeriesStyleLine(line: string | undefined): SmpSeriesStyleSpec | null {
  if (!line || !line.trim()) return null
  const tokens = line.trim().split(/\s+/)
  if (tokens.length < 2) return null
  return {
    width: intField(tokens, 0, 60) / 100,
    colorBgr: intField(tokens, 1, 0),
    pitch: intField(tokens, 2, 300) / 100,
    tabAsSpace: intField(tokens, 3, 0) !== 0,
    absoluteLineNum: intField(tokens, 4, 0) !== 0,
    ignoreComments: intField(tokens, 5, 0) !== 0,
    considerOutOfRange: intField(tokens, 6, 0) !== 0,
  }
}

export function withSeriesOutrange(line: string | undefined, outrange: boolean): string | undefined {
  if (!line || !line.trim()) return outrange ? '60 0 300 0 0 0 1' : line
  const tokens = line.trim().split(/\s+/)
  if (tokens.length < 7 && !outrange) return line
  return patchLineTokens(line, [[6, outrange ? '1' : '0']])
}

export function withSeriesBarOrigin(
  line: string,
  barOrigin: number | undefined,
  formatVal: (v: number) => string
): string {
  if (barOrigin === undefined || !Number.isFinite(barOrigin)) return line
  const tokens = line.trim().split(/\s+/)
  if (tokens.length < 9 && barOrigin === 0) return line
  if (tokens.length >= 9) {
    const existing = parseFloat(tokens[8])
    if (Number.isFinite(existing) && Math.abs(existing - barOrigin) <= 1e-12) return line
  }
  return patchLineTokens(line, [[8, formatVal(barOrigin)]])
}

// fill line
export function parseSeriesFillLine(line: string | undefined): SmpSeriesFillSpec | null {
  if (!line || !line.trim()) return null
  const tokens = line.trim().split(/\s+/)
  if (tokens.length < 2) return null
  return {
    useUAxis: intField(tokens, 0, 0) !== 0,
    useRAxis: intField(tokens, 1, 0) !== 0,
    rowStep: Math.max(1, intField(tokens, 2, 1)),
    xAvg: Math.max(0, intField(tokens, 3, 0)),
    yAvg: Math.max(0, intField(tokens, 4, 0)),
    lbStyle: intField(tokens, 5, 0),
    lbColor: intField(tokens, 6, 0xffffff),
    lbHatch: intField(tokens, 7, 5),
  }
}

export function brushFromFillSpec(spec: SmpSeriesFillSpec | null): string {
  if (!spec) return 'filled'
  if (spec.lbStyle === 1) return 'empty'
  if (spec.lbStyle === 2) {
    const idx = Math.max(0, Math.min(5, spec.lbHatch)) + 1
    return `hatch${idx}`
  }
  return 'filled'
}

export function brushToFillTokens(brush: string | undefined, paintColorBgr: number): { lbStyle: number; lbColor: number; lbHatch: number } {
  if (brush === 'empty') return { lbStyle: 1, lbColor: paintColorBgr, lbHatch: 5 }
  if (brush === 'white') return { lbStyle: 0, lbColor: 0xffffff, lbHatch: 5 }
  const hatchMatch = /^hatch([1-6])$/.exec(brush || '')
  if (hatchMatch) return { lbStyle: 2, lbColor: paintColorBgr, lbHatch: parseInt(hatchMatch[1], 10) - 1 }
  return { lbStyle: 0, lbColor: paintColorBgr, lbHatch: 5 }
}

export function withSeriesFillUpdates(
  line: string | undefined,
  useUAxis: boolean,
  useRAxis: boolean,
  brush: string | undefined,
  paintColorBgr: number
): string {
  if (!line || !line.trim()) {
    const b = brushToFillTokens(brush, paintColorBgr)
    return `${useUAxis ? 1 : 0} ${useRAxis ? 1 : 0} 1 0 0 ${b.lbStyle} ${b.lbColor} ${b.lbHatch}`
  }
  const tokens = line.trim().split(/\s+/)
  const updates: Array<[number, string]> = [
    [0, useUAxis ? '1' : '0'],
    [1, useRAxis ? '1' : '0'],
  ]
  if (tokens.length >= 7) {
    const parsed = parseSeriesFillLine(line)
    const curBrush = brushFromFillSpec(parsed)
    const targetBrush = brush || curBrush
    const b = brushToFillTokens(targetBrush, paintColorBgr)
    if (targetBrush !== curBrush || (parsed && parsed.lbColor !== b.lbColor)) {
      updates.push([5, String(b.lbStyle)], [6, String(b.lbColor)])
      if (tokens.length >= 8) updates.push([7, String(b.lbHatch)])
    }
  }
  return patchLineTokens(line, updates)
}

// fixed5 show flag
export function parseSeriesShowFlag(fixed5: string | undefined): boolean {
  if (!fixed5 || !fixed5.trim()) return true
  const tokens = fixed5.trim().split(/\s+/)
  if (tokens.length < 5) return true
  return tokens[4] !== '0'
}

export function withSeriesShowFlag(fixed5: string | undefined, show: boolean): string {
  const base = fixed5 && fixed5.trim() ? fixed5 : '1 40 0 300 1'
  const tokens = base.trim().split(/\s+/)
  if (tokens.length < 5 && show) return base
  return patchLineTokens(base, [[4, show ? '1' : '0']])
}

// expr flags
const EXPR_FLAG_PATTERN = /^\s*([01])\s+([01])\s+(\S+)\s*$/

export function parseExprTransformFlags(line: string | undefined): [boolean, boolean] | null {
  const match = EXPR_FLAG_PATTERN.exec(line || '')
  return match ? [match[1] === '1', match[2] === '1'] : null
}

export function withExprTransformFlags(line: string | undefined, xTrans: boolean, yTrans: boolean): string {
  const match = EXPR_FLAG_PATTERN.exec(line || '')
  if (!line || !match) return `${xTrans ? 1 : 0} ${yTrans ? 1 : 0} 0`
  if ((match[1] === '1') === xTrans && (match[2] === '1') === yTrans) return line
  return `${xTrans ? 1 : 0} ${yTrans ? 1 : 0} ${match[3]}`
}

// masks
export function parseSmpMasks(masksLines: readonly string[] | undefined): SmpMaskRegion[] {
  if (!masksLines || masksLines.length === 0) return []
  const count = parseInt((masksLines[0] || '').trim().split(/\s+/)[0] || '0', 10)
  if (!Number.isFinite(count) || count <= 0) return []
  const regions: SmpMaskRegion[] = []
  for (let i = 1; i <= count && i < masksLines.length; i++) {
    const parts = masksLines[i].trim().split(/\s+/)
    if (parts.length < 5) continue
    const seriesIndex = parseInt(parts[0], 10)
    const x1 = parseFloat(parts[1])
    const x2 = parseFloat(parts[2])
    const y1 = parseFloat(parts[3])
    const y2 = parseFloat(parts[4])
    if (!Number.isFinite(seriesIndex) || !Number.isFinite(x1) || !Number.isFinite(x2) || !Number.isFinite(y1) || !Number.isFinite(y2)) {
      continue
    }
    regions.push({
      seriesIndex,
      xMin: Math.min(x1, x2),
      xMax: Math.max(x1, x2),
      yMin: Math.min(y1, y2),
      yMax: Math.max(y1, y2),
    })
  }
  return regions
}

export function formatSmpMasks(regions: readonly SmpMaskRegion[]): string[] {
  if (regions.length === 0) return ['0', '0', '0']
  return [
    String(regions.length),
    ...regions.map((r) => `${r.seriesIndex} ${r.xMin} ${r.xMax} ${r.yMin} ${r.yMax}`),
    '0',
    '0',
  ]
}
