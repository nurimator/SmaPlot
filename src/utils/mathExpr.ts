export type MathVar = 'x' | 'y'

export interface MathEvalContext {
  x: number
  y: number
  constants?: readonly number[]
  row?: readonly string[]
  rawLines?: readonly string[][]
  rowIndex?: number
  allRawLines?: readonly (readonly string[][] | undefined)[]
  seriesX?: readonly number[]
  seriesY?: readonly number[]
  extremumCache?: Map<CompiledSeriesMathExpr, { max?: number; min?: number }>
  integCache?: Map<CompiledSeriesMathExpr, number[]>
}

export type CompiledMathExpr = (value: number, constants?: readonly number[]) => number
export type CompiledSeriesMathExpr = (ctx: MathEvalContext) => number

type Node = (ctx: MathEvalContext) => number

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'id'; name: string }
  | { kind: 'col'; fileIdx: number; colIdx: number }
  | { kind: 'op'; op: string }

// tables
const CONSTANT_NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']

function erfcApprox(x: number): number {
  const z = Math.abs(x)
  const t = 1 / (1 + 0.5 * z)
  const ans = t * Math.exp(
    -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
    t * (-0.82215223 + t * 0.17087277))))))))
  )
  return x >= 0 ? ans : 2 - ans
}

const LANCZOS_COEFFS = [
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
]

function gammaApprox(z: number): number {
  if (!Number.isFinite(z)) return NaN
  if (z < 0.5) {
    const s = Math.sin(Math.PI * z)
    return Math.abs(s) < 1e-15 ? NaN : Math.PI / (s * gammaApprox(1 - z))
  }
  const zm = z - 1
  let x = 0.9999999999998099
  for (let i = 0; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (zm + i + 1)
  }
  const t = zm + LANCZOS_COEFFS.length - 0.5
  return Math.sqrt(2 * Math.PI) * Math.pow(t, zm + 0.5) * Math.exp(-t) * x
}

function betaApprox(a: number, b: number): number {
  const ga = gammaApprox(a)
  const gb = gammaApprox(b)
  const gab = gammaApprox(a + b)
  if (!Number.isFinite(ga) || !Number.isFinite(gb) || !Number.isFinite(gab) || gab === 0) return NaN
  return (ga * gb) / gab
}

const UNARY_FUNCTIONS: Record<string, (v: number) => number> = {
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  sqrt: Math.sqrt,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  abs: Math.abs,
  ceil: Math.ceil,
  floor: Math.floor,
  theta: (v) => (v < 0 ? 0 : 1),
  delta: (v) => (Math.abs(v) < 1e-12 ? 1 : 0),
  erfc: erfcApprox,
  gamma: gammaApprox,
}

const BINARY_FUNCTIONS: Record<string, (a: number, b: number) => number> = {
  pow: power,
  beta: betaApprox,
}

function power(base: number, exponent: number): number {
  if (exponent === 0) return 1
  if (base === 0) return 0
  return Math.pow(base, exponent)
}

function divide(a: number, b: number): number {
  return b === 0 ? NaN : a / b
}

function readColRef(ctx: MathEvalContext, fileIdx: number, colIdx: number): number {
  if (colIdx < 0) return NaN
  const row = fileIdx === 0
    ? (ctx.row ?? ctx.rawLines?.[ctx.rowIndex ?? -1])
    : ctx.allRawLines?.[fileIdx - 1]?.[ctx.rowIndex ?? -1]
  if (!row || colIdx >= row.length) return NaN
  const cell = row[colIdx]
  if (cell === '' || cell === '=') return NaN
  const v = parseFloat(cell)
  return Number.isFinite(v) ? v : NaN
}

function seriesNodeValue(arg: Node, ctx: MathEvalContext, idx: number): number {
  const sx = ctx.seriesX
  const sy = ctx.seriesY
  if (!sx || !sy || idx < 0 || idx >= sx.length) return NaN
  return arg({
    ...ctx,
    x: sx[idx],
    y: sy[idx],
    rowIndex: idx,
    row: ctx.rawLines?.[idx],
  })
}

function seriesExtremum(arg: Node, ctx: MathEvalContext, isMax: boolean): number {
  const sx = ctx.seriesX
  const sy = ctx.seriesY
  if (!sx || !sy || sx.length === 0) return arg(ctx)
  const cached = ctx.extremumCache?.get(arg)
  if (cached) {
    const hit = isMax ? cached.max : cached.min
    if (hit !== undefined) return hit
  }
  let best = isMax ? -Infinity : Infinity
  for (let i = 0; i < sx.length; i++) {
    const v = seriesNodeValue(arg, ctx, i)
    if (!Number.isFinite(v)) continue
    if (isMax ? v > best : v < best) best = v
  }
  const result = Number.isFinite(best) ? best : NaN
  if (ctx.extremumCache) {
    const entry = cached ?? {}
    if (isMax) entry.max = result
    else entry.min = result
    ctx.extremumCache.set(arg, entry)
  }
  return result
}

function seriesDiff(arg: Node, ctx: MathEvalContext): number {
  const sx = ctx.seriesX
  const sy = ctx.seriesY
  const i = ctx.rowIndex ?? -1
  if (!sx || !sy || i < 0 || sx.length < 2) return NaN
  if (i === 0) {
    const dx = sx[1] - sx[0]
    if (dx === 0) return NaN
    return (seriesNodeValue(arg, ctx, 1) - seriesNodeValue(arg, ctx, 0)) / dx
  }
  if (i === sx.length - 1) {
    const dx = sx[i] - sx[i - 1]
    if (dx === 0) return NaN
    return (seriesNodeValue(arg, ctx, i) - seriesNodeValue(arg, ctx, i - 1)) / dx
  }
  const dx = sx[i + 1] - sx[i - 1]
  if (dx === 0) return NaN
  return (seriesNodeValue(arg, ctx, i + 1) - seriesNodeValue(arg, ctx, i - 1)) / dx
}

function seriesInteg(arg: Node, ctx: MathEvalContext): number {
  const sx = ctx.seriesX
  const sy = ctx.seriesY
  const idx = ctx.rowIndex ?? -1
  if (!sx || !sy || idx < 0 || idx >= sx.length) return NaN
  const cache = ctx.integCache
  if (cache) {
    let prefix = cache.get(arg)
    if (!prefix) {
      const len = Math.min(sx.length, sy.length)
      prefix = new Array<number>(len)
      let acc = 0
      prefix[0] = 0
      let prevV = seriesNodeValue(arg, ctx, 0)
      for (let i = 1; i < len; i++) {
        const curV = seriesNodeValue(arg, ctx, i)
        const dx = sx[i] - sx[i - 1]
        if (Number.isFinite(prevV) && Number.isFinite(curV) && Number.isFinite(dx)) {
          acc += 0.5 * (prevV + curV) * dx
        }
        prefix[i] = acc
        prevV = curV
      }
      cache.set(arg, prefix)
    }
    return idx < prefix.length ? prefix[idx] : NaN
  }
  if (idx === 0) return 0
  let acc = 0
  let prevV = seriesNodeValue(arg, ctx, 0)
  for (let i = 1; i <= idx && i < sx.length; i++) {
    const curV = seriesNodeValue(arg, ctx, i)
    const dx = sx[i] - sx[i - 1]
    if (Number.isFinite(prevV) && Number.isFinite(curV) && Number.isFinite(dx)) {
      acc += 0.5 * (prevV + curV) * dx
    }
    prevV = curV
  }
  return acc
}

// tokenize
function tokenize(source: string): Token[] | null {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '#') {
      const ref = /^#(\d{2})(\d{2})/.exec(source.slice(i))
      if (!ref) return null
      tokens.push({
        kind: 'col',
        fileIdx: parseInt(ref[1], 10),
        colIdx: parseInt(ref[2], 10) - 1,
      })
      i += ref[0].length
      continue
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(source.slice(i))
    if (num) {
      tokens.push({ kind: 'num', value: Number(num[0]) })
      i += num[0].length
      continue
    }
    const id = /^[a-z_][a-z0-9_]*/i.exec(source.slice(i))
    if (id) {
      tokens.push({ kind: 'id', name: id[0].toLowerCase() })
      i += id[0].length
      continue
    }
    if ('+-*/^(),'.includes(ch)) {
      tokens.push({ kind: 'op', op: ch })
      i++
      continue
    }
    return null
  }
  return tokens
}

// parse
class ParseError extends Error {}

function parse(tokens: Token[]): Node {
  let pos = 0
  const peekOp = (op: string): boolean => {
    const t = tokens[pos]
    return t !== undefined && t.kind === 'op' && t.op === op
  }
  const expectOp = (op: string): void => {
    if (!peekOp(op)) throw new ParseError(op)
    pos++
  }

  const parseExpr = (): Node => {
    let left = parseTerm()
    while (peekOp('+') || peekOp('-')) {
      const op = (tokens[pos++] as { op: string }).op
      const l = left
      const r = parseTerm()
      left = op === '+' ? (ctx) => l(ctx) + r(ctx) : (ctx) => l(ctx) - r(ctx)
    }
    return left
  }

  const parseTerm = (): Node => {
    let left = parsePower()
    while (peekOp('*') || peekOp('/')) {
      const op = (tokens[pos++] as { op: string }).op
      const l = left
      const r = parsePower()
      left = op === '*' ? (ctx) => l(ctx) * r(ctx) : (ctx) => divide(l(ctx), r(ctx))
    }
    return left
  }

  const parsePower = (): Node => {
    const base = parseUnary()
    if (!peekOp('^')) return base
    pos++
    const exponent = parsePower()
    return (ctx) => power(base(ctx), exponent(ctx))
  }

  const parseUnary = (): Node => {
    if (peekOp('+')) {
      pos++
      return parsePrimary()
    }
    if (peekOp('-')) {
      pos++
      const operand = parsePrimary()
      return (ctx) => -operand(ctx)
    }
    return parsePrimary()
  }

  const parseArgs = (): Node[] => {
    expectOp('(')
    const args = [parseExpr()]
    while (peekOp(',')) {
      pos++
      args.push(parseExpr())
    }
    expectOp(')')
    return args
  }

  const parsePrimary = (): Node => {
    const t = tokens[pos]
    if (!t) throw new ParseError('eof')
    if (t.kind === 'num') {
      pos++
      const value = t.value
      return () => value
    }
    if (t.kind === 'col') {
      pos++
      const { fileIdx, colIdx } = t
      return (ctx) => readColRef(ctx, fileIdx, colIdx)
    }
    if (t.kind === 'op') {
      if (t.op !== '(') throw new ParseError(t.op)
      pos++
      const inner = parseExpr()
      expectOp(')')
      return inner
    }
    pos++
    const name = t.name
    if (name === 'max' || name === 'min') {
      const args = parseArgs()
      if (args.length === 1) {
        const arg = args[0]
        const isMax = name === 'max'
        return (ctx) => seriesExtremum(arg, ctx, isMax)
      }
      if (args.length === 2) {
        const [a, b] = args
        return name === 'max' ? (ctx) => Math.max(a(ctx), b(ctx)) : (ctx) => Math.min(a(ctx), b(ctx))
      }
      throw new ParseError(name)
    }
    if (name === 'dif') {
      const args = parseArgs()
      if (args.length !== 1) throw new ParseError(name)
      const arg = args[0]
      return (ctx) => seriesDiff(arg, ctx)
    }
    if (name === 'integ') {
      const args = parseArgs()
      if (args.length !== 1) throw new ParseError(name)
      const arg = args[0]
      return (ctx) => seriesInteg(arg, ctx)
    }
    const unary = UNARY_FUNCTIONS[name]
    if (unary) {
      const args = parseArgs()
      if (args.length !== 1) throw new ParseError(name)
      const arg = args[0]
      return (ctx) => unary(arg(ctx))
    }
    const binary = BINARY_FUNCTIONS[name]
    if (binary) {
      const args = parseArgs()
      if (args.length !== 2) throw new ParseError(name)
      const [a, b] = args
      return (ctx) => binary(a(ctx), b(ctx))
    }
    if (name === 'x') return (ctx) => ctx.x
    if (name === 'y') return (ctx) => ctx.y
    if (name === 'pi') return () => Math.PI
    const constIndex = CONSTANT_NAMES.indexOf(name)
    if (constIndex >= 0) return (ctx) => ctx.constants?.[constIndex] ?? 0
    throw new ParseError(name)
  }

  const root = parseExpr()
  if (pos !== tokens.length) throw new ParseError('trailing')
  return root
}

// compile
const seriesCompileCache = new Map<string, CompiledSeriesMathExpr | null>()
const scalarCompileCache = new Map<string, CompiledMathExpr | null>()
const NO_CONSTANTS: readonly number[] = []

export function compileSeriesMathExpr(source: string): CompiledSeriesMathExpr | null {
  const cached = seriesCompileCache.get(source)
  if (cached !== undefined) return cached
  let compiled: CompiledSeriesMathExpr | null = null
  const tokens = tokenize(source)
  if (tokens && tokens.length > 0) {
    try {
      compiled = parse(tokens)
    } catch (err) {
      if (!(err instanceof ParseError)) throw err
    }
  }
  seriesCompileCache.set(source, compiled)
  return compiled
}

export function compileMathExpr(source: string, varName: MathVar): CompiledMathExpr | null {
  const key = `${varName}::${source}`
  const cached = scalarCompileCache.get(key)
  if (cached !== undefined) return cached
  const full = compileSeriesMathExpr(source)
  const compiled: CompiledMathExpr | null = full
    ? (value, constants) => full({
        x: varName === 'x' ? value : NaN,
        y: varName === 'y' ? value : NaN,
        constants: constants || NO_CONSTANTS,
      })
    : null
  scalarCompileCache.set(key, compiled)
  return compiled
}
