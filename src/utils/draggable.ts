let topDialogZIndex = 1005
const trackedDialogs = new Set<HTMLElement>()
let resizeBound = false

export function getTopDialogZIndex(): number {
  return topDialogZIndex
}

export function bringDialogToFront(dialogEl: HTMLElement): void {
  const overlay = dialogEl.closest<HTMLElement>('.modal-overlay') || dialogEl
  if (overlay.style.zIndex === String(topDialogZIndex)) return
  overlay.style.zIndex = String(++topDialogZIndex)
}

function clampVisibleDialogs(): void {
  if (window.matchMedia('(max-width: 640px)').matches) return
  for (const dialogEl of trackedDialogs) {
    const overlay = dialogEl.closest<HTMLElement>('.modal-overlay')
    if (overlay && (overlay.style.display === 'none' || getComputedStyle(overlay).display === 'none')) continue
    if (!dialogEl.style.left && !dialogEl.style.top) continue
    const rect = dialogEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    const maxLeft = Math.max(0, window.innerWidth - rect.width)
    const maxTop = Math.max(0, window.innerHeight - rect.height)
    const nextLeft = Math.max(0, Math.min(maxLeft, rect.left))
    const nextTop = Math.max(0, Math.min(maxTop, rect.top))
    if (Math.abs(nextLeft - rect.left) > 1) dialogEl.style.left = `${Math.round(nextLeft)}px`
    if (Math.abs(nextTop - rect.top) > 1) dialogEl.style.top = `${Math.round(nextTop)}px`
  }
}

export function bindDialogEnterSubmit(overlayEl: HTMLElement, submitBtnSelector: string): void {
  overlayEl.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.isComposing || e.defaultPrevented || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
    const target = e.target as HTMLElement | null
    if (!target || target.closest('[data-no-enter-submit]')) return
    const tag = target.tagName.toLowerCase()
    if (tag !== 'input') return
    const type = (target as HTMLInputElement).type
    if (type === 'button' || type === 'submit' || type === 'checkbox' || type === 'radio' || type === 'color') return
    const btn = overlayEl.querySelector<HTMLButtonElement>(submitBtnSelector)
    if (btn && !btn.disabled) {
      e.preventDefault()
      target.blur()
      btn.click()
    }
  })
}

export function flashButtonFeedback(btn: HTMLElement | null, label = 'Copied ✓', ms = 1000): void {
  if (!btn) return
  const orig = btn.dataset.origLabel ?? btn.textContent ?? ''
  btn.dataset.origLabel = orig
  btn.textContent = label
  const prevTimer = Number(btn.dataset.flashTimer || '0')
  if (prevTimer) window.clearTimeout(prevTimer)
  const id = window.setTimeout(() => {
    btn.textContent = orig
    delete btn.dataset.flashTimer
    delete btn.dataset.origLabel
  }, ms)
  btn.dataset.flashTimer = String(id)
}

export function makeDraggable(dialogEl: HTMLElement, handleEl: HTMLElement): void {
  trackedDialogs.add(dialogEl)
  if (!resizeBound) {
    resizeBound = true
    window.addEventListener('resize', clampVisibleDialogs)
  }

  dialogEl.addEventListener('mousedown', () => bringDialogToFront(dialogEl), true)
  dialogEl.addEventListener('touchstart', () => bringDialogToFront(dialogEl), { capture: true, passive: true })

  let isDragging = false
  let startX = 0
  let startY = 0
  let initialLeft = 0
  let initialTop = 0
  let rect: DOMRect

  handleEl.style.touchAction = 'none'

  const startDrag = (clientX: number, clientY: number, target: HTMLElement): boolean => {
    if (window.matchMedia('(max-width: 640px)').matches) {
      return false
    }
    if (target.closest('.dialog-close-btn, button, input, select, textarea')) {
      return false
    }

    isDragging = true
    rect = dialogEl.getBoundingClientRect()
    startX = clientX
    startY = clientY
    initialLeft = rect.left
    initialTop = rect.top

    dialogEl.style.position = 'fixed'
    dialogEl.style.left = `${initialLeft}px`
    dialogEl.style.top = `${initialTop}px`
    dialogEl.style.transform = 'none'

    document.body.style.userSelect = 'none'
    return true
  }

  const moveDrag = (clientX: number, clientY: number) => {
    if (!isDragging) return
    const dx = clientX - startX
    const dy = clientY - startY

    const newLeft = Math.max(0, Math.min(window.innerWidth - rect.width, initialLeft + dx))
    const newTop = Math.max(0, Math.min(window.innerHeight - rect.height, initialTop + dy))

    dialogEl.style.left = `${newLeft}px`
    dialogEl.style.top = `${newTop}px`
  }

  const endDrag = () => {
    if (isDragging) {
      isDragging = false
      document.body.style.userSelect = ''
    }
  }

  handleEl.addEventListener('mousedown', (e: MouseEvent) => {
    if (e.button !== 0) return
    if (startDrag(e.clientX, e.clientY, e.target as HTMLElement)) {
      e.preventDefault()

      const onMouseMove = (moveEvent: MouseEvent) => {
        moveDrag(moveEvent.clientX, moveEvent.clientY)
      }

      const onMouseUp = () => {
        endDrag()
        document.removeEventListener('mousemove', onMouseMove)
        document.removeEventListener('mouseup', onMouseUp)
      }

      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup', onMouseUp)
    }
  })

  handleEl.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches.length !== 1) return
      const touch = e.touches[0]
      if (startDrag(touch.clientX, touch.clientY, e.target as HTMLElement)) {
        e.preventDefault()

        const onTouchMove = (moveEvent: TouchEvent) => {
          if (!isDragging || moveEvent.touches.length !== 1) return
          moveEvent.preventDefault()
          const t = moveEvent.touches[0]
          moveDrag(t.clientX, t.clientY)
        }

        const onTouchEnd = () => {
          endDrag()
          document.removeEventListener('touchmove', onTouchMove)
          document.removeEventListener('touchend', onTouchEnd)
          document.removeEventListener('touchcancel', onTouchEnd)
        }

        document.addEventListener('touchmove', onTouchMove, { passive: false })
        document.addEventListener('touchend', onTouchEnd)
        document.addEventListener('touchcancel', onTouchEnd)
      }
    },
    { passive: false }
  )
}
