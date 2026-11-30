import { compileMathExpr } from './mathExpr.ts'

const PRETTY_TO_ASCII: Array<[RegExp, string]> = [
  [/×/g, '*'],
  [/÷/g, '/'],
  [/−/g, '-'],
  [/π/g, 'pi'],
  [/√/g, 'sqrt'],
]
const DEGREE_IN = ['sin', 'cos', 'tan']
const DEGREE_OUT = ['asin', 'acos', 'atan']
export const FUNCTION_TOKENS = ['asin(', 'acos(', 'atan(', 'sin(', 'cos(', 'tan(', 'exp(', 'abs(', 'ln(', 'log(', '√(', 'gamma(']

function toAscii(expr: string): string {
  return PRETTY_TO_ASCII.reduce((s, [re, rep]) => s.replace(re, rep), expr)
}

function matchingParen(s: string, open: number): number {
  let depth = 0
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')' && --depth === 0) return i
  }
  return s.length
}

const TRIG_ZERO_TOL = 1e-14

function evalTrigCall(name: string, arg: number, degrees: boolean): number {
  if (!Number.isFinite(arg)) return NaN
  const rad = degrees ? (Math.PI / 180) * arg : arg
  if (name === 'sin') {
    const v = Math.sin(rad)
    return Math.abs(rad) > 1e-12 && Math.abs(v) < TRIG_ZERO_TOL ? 0 : v
  }
  if (name === 'cos') {
    const v = Math.cos(rad)
    return Math.abs(v) < TRIG_ZERO_TOL ? 0 : v
  }
  if (Math.abs(Math.cos(rad)) < TRIG_ZERO_TOL) return NaN
  const v = Math.tan(rad)
  return Math.abs(rad) > 1e-12 && Math.abs(v) < TRIG_ZERO_TOL ? 0 : v
}

function resolveTrigCalls(expr: string, degrees: boolean, constants?: readonly number[]): string | null {
  const re = /\b(asin|acos|atan|sin|cos|tan)\s*\(/g
  const hits: Array<{ name: string; start: number; open: number }> = []
  for (let m = re.exec(expr); m; m = re.exec(expr)) {
    hits.push({ name: m[1], start: m.index, open: m.index + m[0].length - 1 })
  }
  let out = expr
  for (const h of hits.reverse()) {
    const close = matchingParen(out, h.open)
    const inner = out.slice(h.open + 1, close)
    const head = out.slice(0, h.start)
    const tail = out.slice(close + 1)
    if (DEGREE_IN.includes(h.name)) {
      const compiled = compileMathExpr(inner, 'x')
      if (!compiled) return null
      const res = evalTrigCall(h.name, compiled(0, constants), degrees)
      if (!Number.isFinite(res)) return null
      out = `${head}(${res})${tail}`
    } else if (degrees && DEGREE_OUT.includes(h.name)) {
      out = `${head}((180/pi)*${h.name}(${inner}))${tail}`
    }
  }
  return out
}

export function balanceParens(expr: string): string {
  let depth = 0
  for (const ch of expr) {
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
  }
  return expr + ')'.repeat(depth)
}

export function evaluateCalcExpression(expr: string, degrees: boolean, constants?: readonly number[]): number {
  const ascii = balanceParens(toAscii(expr.trim()).toLowerCase())
  if (!ascii) return NaN
  const resolved = resolveTrigCalls(ascii, degrees, constants)
  if (!resolved) return NaN
  const compiled = compileMathExpr(resolved, 'x')
  return compiled ? compiled(0, constants) : NaN
}

export function formatCalcResult(v: number): string {
  if (!Number.isFinite(v)) return 'Error'
  if (v === 0) return '0'
  const abs = Math.abs(v)
  if (abs >= 1e12 || abs < 1e-9) {
    const [mant, exp] = v.toExponential(10).split('e')
    return `${mant.replace(/\.?0+$/, '')}e${exp}`
  }
  return String(parseFloat(v.toPrecision(12)))
}

export function lastOperandStart(input: string): number {
  const s = input.trimEnd()
  if (s.endsWith(')')) {
    let depth = 0
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === ')') depth++
      else if (s[i] === '(' && --depth === 0) {
        let j = i
        while (j > 0 && /[a-zA-Z√]/.test(s[j - 1])) j--
        return j
      }
    }
    return -1
  }
  const m = /(\d*\.?\d+(?:[eE][+\-−]?\d+)?|\d+\.|[a-zA-Zπ]+)$/.exec(s)
  return m ? m.index : -1
}

export function isNegatedOperand(op: string): boolean {
  if (!/^\([−-]/.test(op) || matchingParen(op, 0) !== op.length - 1) return false
  const inner = op.slice(2, -1)
  return inner.length > 0 && lastOperandStart(inner) === 0
}
