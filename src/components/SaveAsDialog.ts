import { bringDialogToFront, makeDraggable } from '../utils/draggable.ts'

let saveAsOverlayEl: HTMLElement | null = null
let resolver: ((fileName: string | null) => void) | null = null

function finish(result: string | null): void {
  if (saveAsOverlayEl) saveAsOverlayEl.style.display = 'none'
  const r = resolver
  resolver = null
  if (r) r(result)
}

export function hideSaveAsDialog(overlayEl: HTMLElement): void {
  saveAsOverlayEl = overlayEl
  finish(null)
}

export function initSaveAsDialog(overlayEl: HTMLElement): void {
  saveAsOverlayEl = overlayEl
  const dialogEl = overlayEl.querySelector<HTMLElement>('#saveAsDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  const inputEl = overlayEl.querySelector<HTMLInputElement>('#saveAsFileNameInput')
  const saveBtn = overlayEl.querySelector<HTMLButtonElement>('#saveAsConfirmBtn')
  const cancelBtn = overlayEl.querySelector<HTMLButtonElement>('#saveAsCancelBtn')
  const closeBtn = overlayEl.querySelector<HTMLButtonElement>('#closeSaveAsBtn')

  if (dialogEl && headerEl) {
    makeDraggable(dialogEl, headerEl)
  }

  const handleSave = () => {
    let name = inputEl?.value.trim() || ''
    if (!name) {
      inputEl?.focus()
      return
    }
    if (!name.toLowerCase().endsWith('.smp')) {
      name += '.SMP'
    }
    finish(name)
  }

  saveBtn?.addEventListener('click', handleSave)
  cancelBtn?.addEventListener('click', () => finish(null))
  closeBtn?.addEventListener('click', () => finish(null))

  inputEl?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSave()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      finish(null)
    }
  })
}

export function showSaveAsDialog(defaultName: string = 'untitled.SMP'): Promise<string | null> {
  const overlayEl = document.querySelector<HTMLElement>('#saveAsOverlay')
  if (!overlayEl) return Promise.resolve(null)
  saveAsOverlayEl = overlayEl
  const inputEl = overlayEl.querySelector<HTMLInputElement>('#saveAsFileNameInput')
  if (inputEl) {
    inputEl.value = defaultName
  }
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)

  if (inputEl) {
    inputEl.focus()
    const dotIdx = defaultName.lastIndexOf('.')
    if (dotIdx > 0) {
      inputEl.setSelectionRange(0, dotIdx)
    } else {
      inputEl.select()
    }
  }

  return new Promise<string | null>((resolve) => {
    resolver = resolve
  })
}

export interface SaveDataResult {
  fileName: string
  delimiter: 'tab' | 'comma'
}

let saveDataOverlayEl: HTMLElement | null = null
let saveDataResolver: ((res: SaveDataResult | null) => void) | null = null

function finishSaveData(res: SaveDataResult | null): void {
  if (saveDataOverlayEl) saveDataOverlayEl.style.display = 'none'
  const r = saveDataResolver
  saveDataResolver = null
  if (r) r(res)
}

export function hideSaveDataDialog(overlayEl: HTMLElement): void {
  saveDataOverlayEl = overlayEl
  finishSaveData(null)
}

export function initSaveDataDialog(overlayEl: HTMLElement): void {
  saveDataOverlayEl = overlayEl
  const dialogEl = overlayEl.querySelector<HTMLElement>('#saveDataDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')
  const inputEl = overlayEl.querySelector<HTMLInputElement>('#saveDataFileNameInput')
  const saveBtn = overlayEl.querySelector<HTMLButtonElement>('#saveDataConfirmBtn')
  const cancelBtn = overlayEl.querySelector<HTMLButtonElement>('#saveDataCancelBtn')
  const closeBtn = overlayEl.querySelector<HTMLButtonElement>('#closeSaveDataBtn')
  const delimRadios = overlayEl.querySelectorAll<HTMLInputElement>('input[name="saveDataDelim"]')

  if (dialogEl && headerEl) {
    makeDraggable(dialogEl, headerEl)
  }

  const getDelim = (): 'tab' | 'comma' => {
    const checked = overlayEl.querySelector<HTMLInputElement>('input[name="saveDataDelim"]:checked')
    return checked?.value === 'comma' ? 'comma' : 'tab'
  }

  delimRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!inputEl) return
      const cur = inputEl.value.trim()
      if (!cur) return
      const ext = getDelim() === 'comma' ? '.csv' : '.txt'
      if (/\.(txt|csv|dat)$/i.test(cur)) {
        inputEl.value = cur.replace(/\.(txt|csv|dat)$/i, ext)
      }
    })
  })

  const handleSave = () => {
    let name = inputEl?.value.trim() || ''
    if (!name) {
      inputEl?.focus()
      return
    }
    const delimiter = getDelim()
    const ext = delimiter === 'comma' ? '.csv' : '.txt'
    if (!/\.[a-z0-9]+$/i.test(name)) {
      name += ext
    }
    finishSaveData({ fileName: name, delimiter })
  }

  saveBtn?.addEventListener('click', handleSave)
  cancelBtn?.addEventListener('click', () => finishSaveData(null))
  closeBtn?.addEventListener('click', () => finishSaveData(null))

  inputEl?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSave()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      finishSaveData(null)
    }
  })
}

export function showSaveDataDialog(defaultBaseName: string): Promise<SaveDataResult | null> {
  const overlayEl = document.querySelector<HTMLElement>('#saveDataOverlay')
  if (!overlayEl) return Promise.resolve(null)
  saveDataOverlayEl = overlayEl
  const cleanBase = defaultBaseName.replace(/\.[^.]+$/, '') || 'data'
  const tabRadio = overlayEl.querySelector<HTMLInputElement>('input[name="saveDataDelim"][value="tab"]')
  if (tabRadio) tabRadio.checked = true
  const inputEl = overlayEl.querySelector<HTMLInputElement>('#saveDataFileNameInput')
  if (inputEl) {
    inputEl.value = `${cleanBase}.txt`
  }
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
  if (inputEl) {
    inputEl.focus()
    inputEl.setSelectionRange(0, cleanBase.length)
  }
  return new Promise<SaveDataResult | null>((resolve) => {
    saveDataResolver = resolve
  })
}
