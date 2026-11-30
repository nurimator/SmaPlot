import { bringDialogToFront, flashButtonFeedback, makeDraggable } from '../utils/draggable.ts'
import {
  balanceParens,
  evaluateCalcExpression,
  formatCalcResult,
  FUNCTION_TOKENS,
  isNegatedOperand,
  lastOperandStart,
} from '../utils/calcExpr.ts'
import { getAppSettings, saveAppSettings } from '../utils/appSettings.ts'
import { getPlotSmpDoc, getSelectedPlotSvg } from './plot/index.ts'

function evaluateExpression(expr: string, degrees: boolean): number {
  const svg = getSelectedPlotSvg()
  return evaluateCalcExpression(expr, degrees, svg ? getPlotSmpDoc(svg)?.analyzeConstants : undefined)
}

let refreshCalculator: (() => void) | null = null

// dialog
export function initCalculatorDialog(overlayEl: HTMLElement): void {
  const dialogEl = overlayEl.querySelector<HTMLElement>('#calculatorDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  if (dialogEl && headerEl) makeDraggable(dialogEl, headerEl)

  const input = overlayEl.querySelector<HTMLInputElement>('#calcExprInput')
  const resultEl = overlayEl.querySelector<HTMLElement>('#calcResult')
  const historyEl = overlayEl.querySelector<HTMLElement>('#calcHistory')
  const angleBtn = overlayEl.querySelector<HTMLButtonElement>('#calcAngleBtn')
  if (!input || !resultEl || !historyEl) return

  let ans = 0
  let justEvaluated = false
  const isDegrees = () => getAppSettings().calcAngleMode === 'deg'
  const ansPlain = () => formatCalcResult(ans).replace(/^-/, '−')
  const ansOperand = () => (ans < 0 ? `(${ansPlain()})` : ansPlain())

  const syncAngle = () => {
    if (angleBtn) angleBtn.textContent = isDegrees() ? 'DEG' : 'RAD'
  }

  const preview = () => {
    resultEl.classList.remove('is-error', 'is-final')
    const expr = input.value.trim()
    if (!expr) {
      resultEl.textContent = '0'
      return
    }
    const v = evaluateExpression(expr, isDegrees())
    resultEl.textContent = Number.isFinite(v) ? formatCalcResult(v) : ''
  }

  const setExpr = (value: string, caret = value.length) => {
    input.value = value
    input.setSelectionRange(caret, caret)
    preview()
  }

  const insert = (token: string, operand = false) => {
    let value = input.value
    let start = input.selectionStart ?? value.length
    let end = input.selectionEnd ?? value.length
    if (justEvaluated) {
      justEvaluated = false
      const continues = /^[+×÷−^]/.test(token)
      value = continues ? ansPlain() : ''
      start = end = value.length
    }
    const before = value.slice(0, start)
    const afterNum = /[\d.]$/.test(before)
    const afterSym = /[)π]$|(?:^|[^a-zA-Z0-9.])(?:[a-i]|pi)$/i.test(before)
    const startsSym = operand || /^[a-zπ√(]/.test(token)
    const startsNum = /^[\d.]/.test(token)
    if ((afterNum && startsSym) || (afterSym && (startsSym || startsNum))) token = `×${token}`
    setExpr(before + token + value.slice(end), start + token.length)
  }

  const wrapLastOperand = (wrap: (operand: string) => string, fallback: string) => {
    if (justEvaluated) {
      justEvaluated = false
      setExpr(ansOperand())
    }
    const value = input.value
    const selStart = input.selectionStart ?? value.length
    const selEnd = input.selectionEnd ?? value.length
    const selected = value.slice(selStart, selEnd).trim()
    if (selected) {
      const wrapped = wrap(selected)
      setExpr(value.slice(0, selStart) + wrapped + value.slice(selEnd), selStart + wrapped.length)
      return
    }
    const caret = selEnd
    const before = value.slice(0, caret)
    const idx = lastOperandStart(before)
    if (idx < 0) {
      insert(fallback)
      return
    }
    const wrapped = wrap(before.slice(idx).trimEnd())
    setExpr(before.slice(0, idx) + wrapped + value.slice(caret), idx + wrapped.length)
  }

  const backspace = () => {
    justEvaluated = false
    const value = input.value
    const start = input.selectionStart ?? value.length
    const end = input.selectionEnd ?? value.length
    if (start !== end) {
      setExpr(value.slice(0, start) + value.slice(end), start)
      return
    }
    if (start === 0) return
    const before = value.slice(0, start)
    const token = FUNCTION_TOKENS.find((t) => before.endsWith(t)) ?? (before.endsWith('×10^') ? '×10^' : '')
    const cut = token ? token.length : 1
    setExpr(before.slice(0, -cut) + value.slice(start), start - cut)
  }

  const evaluate = () => {
    const expr = input.value.trim()
    if (!expr) return
    const v = evaluateExpression(expr, isDegrees())
    historyEl.textContent = `${balanceParens(expr)} =`
    resultEl.classList.remove('is-error')
    resultEl.classList.add('is-final')
    if (!Number.isFinite(v)) {
      resultEl.classList.add('is-error')
      resultEl.textContent = 'Error'
      justEvaluated = false
      return
    }
    ans = v
    resultEl.textContent = formatCalcResult(v)
    justEvaluated = true
  }

  const reevaluate = () => {
    if (justEvaluated) evaluate()
    else preview()
  }

  const actions: Record<string, () => void> = {
    angle: () => {
      saveAppSettings({ calcAngleMode: isDegrees() ? 'rad' : 'deg' })
      syncAngle()
      reevaluate()
    },
    back: backspace,
    clear: () => {
      justEvaluated = false
      historyEl.textContent = ''
      setExpr('')
    },
    ans: () => insert(ansOperand(), true),
    recip: () => wrapLastOperand((op) => `(1÷(${op}))`, '1÷('),
    fact: () => wrapLastOperand((op) => `gamma(${op}+1)`, 'gamma('),
    neg: () => wrapLastOperand((op) => (isNegatedOperand(op) ? op.slice(2, -1) : lastOperandStart(op) === 0 ? `(−${op})` : `(−(${op}))`), '−'),
    eval: evaluate,
  }

  overlayEl.querySelector('.calc-keys')?.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.calc-key')) e.preventDefault()
  })
  overlayEl.querySelector('.calc-keys')?.addEventListener('click', (e) => {
    const key = (e.target as HTMLElement).closest<HTMLButtonElement>('.calc-key')
    if (!key) return
    const token = key.dataset.calcInsert
    const action = key.dataset.calcAction
    if (token !== undefined) insert(token)
    else if (action) actions[action]?.()
  })

  input.addEventListener('input', () => {
    justEvaluated = false
    preview()
  })
  input.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault()
      evaluate()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      hide()
    } else if (justEvaluated && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      const pretty = e.key === '*' ? '×' : e.key === '/' ? '÷' : e.key === '-' ? '−' : e.key
      insert(pretty)
    }
  })

  const hide = () => {
    overlayEl.style.display = 'none'
  }
  overlayEl.querySelector('#closeCalculatorBtn')?.addEventListener('click', hide)
  overlayEl.querySelector('#calcCloseBtn')?.addEventListener('click', hide)

  const copyBtn = overlayEl.querySelector<HTMLButtonElement>('#calcCopyBtn')
  copyBtn?.addEventListener('click', () => {
    const txt = resultEl.textContent?.trim() || ''
    if (txt && txt !== 'Error' && navigator.clipboard) {
      void navigator.clipboard.writeText(txt).then(() => flashButtonFeedback(copyBtn)).catch(() => {})
    }
  })

  refreshCalculator = () => {
    syncAngle()
    if (input.value.trim()) reevaluate()
  }
  syncAngle()
}

export function showCalculatorDialog(overlayEl: HTMLElement): void {
  overlayEl.style.display = 'flex'
  const dialogEl = overlayEl.querySelector<HTMLElement>('#calculatorDialog')
  if (dialogEl) bringDialogToFront(dialogEl)
  refreshCalculator?.()
  const input = overlayEl.querySelector<HTMLInputElement>('#calcExprInput')
  if (input) {
    input.focus()
    input.select()
  }
}
