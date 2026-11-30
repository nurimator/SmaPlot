import type { SmpAxisSpec } from '../types.ts'

export interface AxisLabelFormat {
  labelCount: number
  labelStart: number
  labelInterval: number
  addPlus: boolean
  keepZeros: boolean
  zeroAsInt: boolean
  intDigits: number
  fracDigits: number
  drawExponent: boolean
}

const DEFAULT_FORMAT: AxisLabelFormat = {
  labelCount: -1,
  labelStart: 0,
  labelInterval: 1,
  addPlus: false,
  keepZeros: false,
  zeroAsInt: true,
  intDigits: 5,
  fracDigits: 5,
  drawExponent: true,
}

const MODERN_TAIL_LENGTH = 14

const LOG_MAJOR_MANTISSAS: Record<number, number[]> = {
  1: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  2: [1, 2, 4],
  3: [1, 3],
  4: [1, 2, 5],
  5: [1, 5],
  10: [1],
}

export interface AxisRangeSpec {
  limited: boolean
  startRatio: number
  endRatio: number
  crossPos: number
}

// range and cross position
export function readAxisRange(spec: SmpAxisSpec | undefined): AxisRangeSpec {
  const tail = (spec?.rawFixedTail || '').trim().split(/\s+/).filter(Boolean)
  if (tail.length < 4) return { limited: false, startRatio: 0, endRatio: 1, crossPos: -1 }
  const limited = parseInt(tail[0], 10) !== 0
  const startRaw = parseInt(tail[1], 10)
  const endRaw = parseInt(tail[2], 10)
  const crossPos = parseInt(tail[3], 10)
  const startRatio = Number.isFinite(startRaw) ? Math.max(0, Math.min(1, startRaw / 10000)) : 0
  const endRatio = Number.isFinite(endRaw) ? Math.max(0, Math.min(1, endRaw / 10000)) : 1
  return {
    limited,
    startRatio: limited ? Math.min(startRatio, endRatio) : 0,
    endRatio: limited ? Math.max(startRatio, endRatio) : 1,
    crossPos: Number.isFinite(crossPos) ? crossPos : -1,
  }
}

// format
export function readAxisLabelFormat(spec: SmpAxisSpec | undefined): AxisLabelFormat {
  const tail = (spec?.rawFixedTail || '').trim().split(/\s+/).filter(Boolean)
  if (tail.length < 13) return { ...DEFAULT_FORMAT, addPlus: !!spec?.addPlusSign }
  const int = (index: number, fallback: number): number => {
    const value = parseInt(tail[index], 10)
    return Number.isFinite(value) ? value : fallback
  }
  return {
    labelCount: int(4, DEFAULT_FORMAT.labelCount),
    labelStart: Math.max(0, int(5, DEFAULT_FORMAT.labelStart)),
    labelInterval: Math.max(1, int(6, DEFAULT_FORMAT.labelInterval)),
    addPlus: !!spec?.addPlusSign,
    keepZeros: int(8, 0) !== 0,
    zeroAsInt: int(9, 1) !== 0,
    intDigits: int(10, DEFAULT_FORMAT.intDigits),
    fracDigits: Math.min(20, Math.max(0, int(11, DEFAULT_FORMAT.fracDigits))),
    drawExponent: tail.length >= MODERN_TAIL_LENGTH ? int(13, 1) !== 0 : true,
  }
}

function ensureFixedTailTokens(spec: SmpAxisSpec): string[] {
  const existing = (spec.rawFixedTail || '').trim().split(/\s+/).filter(Boolean)
  const defaults = ['0', '0', '10000', '-1', '-1', '0', '1', '0', '0', '1', '5', '5', '1.000000e+00', '1']
  const out = [...defaults]
  for (let i = 0; i < existing.length; i++) {
    out[i] = existing[i]
  }
  return out
}

export function writeAxisRange(spec: SmpAxisSpec, range: Partial<AxisRangeSpec>): void {
  const tok = ensureFixedTailTokens(spec)
  if (range.limited !== undefined) tok[0] = range.limited ? '1' : '0'
  if (range.startRatio !== undefined && Number.isFinite(range.startRatio)) {
    tok[1] = String(Math.round(Math.max(0, Math.min(1, range.startRatio)) * 10000))
  }
  if (range.endRatio !== undefined && Number.isFinite(range.endRatio)) {
    tok[2] = String(Math.round(Math.max(0, Math.min(1, range.endRatio)) * 10000))
  }
  if (range.crossPos !== undefined && Number.isFinite(range.crossPos)) {
    tok[3] = String(Math.round(range.crossPos))
  }
  spec.rawFixedTail = tok.join(' ')
}

export function writeAxisLabelFormat(spec: SmpAxisSpec, fmt: Partial<AxisLabelFormat>): void {
  const tok = ensureFixedTailTokens(spec)
  if (fmt.labelCount !== undefined && Number.isFinite(fmt.labelCount)) {
    tok[4] = String(fmt.labelCount < 0 ? -1 : Math.round(fmt.labelCount))
  }
  if (fmt.labelStart !== undefined && Number.isFinite(fmt.labelStart)) {
    tok[5] = String(Math.max(0, Math.round(fmt.labelStart)))
  }
  if (fmt.labelInterval !== undefined && Number.isFinite(fmt.labelInterval)) {
    tok[6] = String(Math.max(1, Math.round(fmt.labelInterval)))
  }
  if (fmt.addPlus !== undefined) {
    spec.addPlusSign = fmt.addPlus
    tok[7] = fmt.addPlus ? '1' : '0'
  }
  if (fmt.keepZeros !== undefined) tok[8] = fmt.keepZeros ? '1' : '0'
  if (fmt.zeroAsInt !== undefined) tok[9] = fmt.zeroAsInt ? '1' : '0'
  if (fmt.intDigits !== undefined && Number.isFinite(fmt.intDigits)) {
    tok[10] = String(Math.max(1, Math.min(12, Math.round(fmt.intDigits))))
  }
  if (fmt.fracDigits !== undefined && Number.isFinite(fmt.fracDigits)) {
    tok[11] = String(Math.max(0, Math.min(12, Math.round(fmt.fracDigits))))
  }
  if (fmt.drawExponent !== undefined) tok[13] = fmt.drawExponent ? '1' : '0'
  spec.rawFixedTail = tok.join(' ')
}

export function axisLabelExponent(min: number, max: number, format: AxisLabelFormat): number {
  const peak = Math.max(Math.abs(min), Math.abs(max))
  if (!Number.isFinite(peak) || peak <= 0) return 0
  const order = Math.floor(Math.log10(peak))
  if (order < 1) return format.fracDigits <= -order ? -order : 0
  return format.intDigits <= order ? -order : 0
}

export function formatAxisValue(value: number, format: AxisLabelFormat, exponent = 0): string {
  const scaled = exponent === 0 ? value : value * Math.pow(10, exponent)
  const epsilon = Math.pow(10, -(format.fracDigits + 2))
  if (format.zeroAsInt && Math.abs(scaled) < epsilon) return '0'
  let text = scaled.toFixed(format.fracDigits)
  if (/^-0(\.0*)?$/.test(text)) text = text.slice(1)
  if (!format.keepZeros && text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '')
  if (format.addPlus && !text.startsWith('-')) text = `+${text}`
  return text
}

// selection
export function selectAxisLabelIndices(count: number, format: AxisLabelFormat): Set<number> {
  const picked = new Set<number>()
  for (let index = 0; index < count; index++) {
    if (index < format.labelStart) continue
    const offset = index - format.labelStart
    if (format.labelCount >= 0 && offset >= format.labelCount * format.labelInterval) break
    if (offset % format.labelInterval === 0) picked.add(index)
  }
  return picked
}

// log
export function logMajorMantissas(increment: number): number[] {
  const key = Math.round(increment)
  return LOG_MAJOR_MANTISSAS[key] || LOG_MAJOR_MANTISSAS[10]
}

export function logDecadeExponent(value: number): number | null {
  if (!(value > 0)) return null
  const exponent = Math.round(Math.log10(value))
  return Math.abs(value / Math.pow(10, exponent) - 1) < 1e-9 ? exponent : null
}
