import type { Dataset } from '../types.ts'
import { bringDialogToFront, makeDraggable } from '../utils/draggable.ts'
import { createSeriesIcon } from './plot/symbols.ts'
import { datasetIdentifier } from './plot/dataset.ts'

export class DataManager {
  private datasets: Dataset[] = []
  private listeners: (() => void)[] = []

  public getDatasets(): Dataset[] {
    return [...this.datasets]
  }

  public addDataset(ds: Dataset): void {
    const identifier = datasetIdentifier(ds)
    if (!this.datasets.some((d) => datasetIdentifier(d) === identifier)) {
      this.datasets.push(ds)
      this.notify()
    }
  }

  public clearDatasets(): void {
    this.datasets = []
    this.notify()
  }

  public removeDataset(index: number): void {
    if (index >= 0 && index < this.datasets.length) {
      this.datasets.splice(index, 1)
      this.notify()
    }
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.push(fn)
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn)
    }
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn())
  }
}

export const globalDataManager = new DataManager()

let activeSelectCallback: ((fileName: string) => void) | null = null
let legendSelectCallback: ((identifiers: string[]) => void) | null = null
let multiSelectMode = false
let viewSwitchState: {
  datasets: Dataset[]
  originalShow: boolean[]
  onUpdate: () => void
  onCommit: () => void
} | null = null

let dmDatasetsProvider: () => Dataset[] = () => globalDataManager.getDatasets()
let dmOverlayEl: HTMLElement | null = null
let dmListBoxEl: HTMLElement | null = null
let dmOnOpenProperty: ((selectedFileName?: string) => void) | undefined
let dmOnDeleteDataset: ((identifier: string) => void) | undefined

let dmTitleEl: HTMLElement | null = null
let dmSidebarEl: HTMLElement | null = null
let dmGroupTopEl: HTMLElement | null = null
let dmGroupBottomEl: HTMLElement | null = null
let dmLegendGroupEl: HTMLElement | null = null
let dmUpBtnEl: HTMLElement | null = null
let dmDownBtnEl: HTMLElement | null = null
let dmAllBtnEl: HTMLElement | null = null
let dmOkBtnEl: HTMLElement | null = null
let dmCancelBtnEl: HTMLElement | null = null
let dmDeleteBtnEl: HTMLElement | null = null

function restoreDefaultButtonLayout(): void {
  dmGroupTopEl?.appendChild(dmUpBtnEl as Node)
  dmGroupTopEl?.appendChild(dmDownBtnEl as Node)
  dmGroupTopEl?.appendChild(dmAllBtnEl as Node)
  dmGroupBottomEl?.appendChild(dmOkBtnEl as Node)
  dmGroupBottomEl?.appendChild(dmCancelBtnEl as Node)
  dmGroupBottomEl?.appendChild(dmDeleteBtnEl as Node)
}

function setLegendMode(on: boolean): void {
  if (!dmTitleEl) return
  if (on) {
    dmTitleEl.textContent = 'Select File'
    dmGroupTopEl?.style.setProperty('display', 'none')
    dmGroupBottomEl?.style.setProperty('display', 'none')
    if (!dmLegendGroupEl) {
      dmLegendGroupEl = document.createElement('div')
      dmLegendGroupEl.className = 'dm-btn-group'
      dmLegendGroupEl.id = 'dmLegendBtns'
      dmSidebarEl?.appendChild(dmLegendGroupEl)
    }
    dmLegendGroupEl.appendChild(dmOkBtnEl as Node)
    dmLegendGroupEl.appendChild(dmAllBtnEl as Node)
    dmLegendGroupEl.appendChild(dmCancelBtnEl as Node)
    dmLegendGroupEl.style.display = ''
  } else {
    dmTitleEl.textContent = 'Data manager'
    dmGroupTopEl?.style.removeProperty('display')
    dmGroupBottomEl?.style.removeProperty('display')
    if (dmLegendGroupEl) dmLegendGroupEl.style.display = 'none'
    restoreDefaultButtonLayout()
  }
}

function renderViewSwitchList(): void {
  if (!dmListBoxEl || !viewSwitchState) return
  const state = viewSwitchState
  dmListBoxEl.innerHTML = ''
  if (state.datasets.length === 0) {
    const emptyMsg = document.createElement('div')
    emptyMsg.style.padding = '12px 8px'
    emptyMsg.style.color = '#94a3b8'
    emptyMsg.style.fontSize = '12px'
    emptyMsg.style.textAlign = 'center'
    emptyMsg.textContent = 'No datasets loaded'
    dmListBoxEl.appendChild(emptyMsg)
    return
  }

  state.datasets.forEach((ds) => {
    const item = document.createElement('label')
    item.className = 'dm-list-item dm-view-item'

    const cb = document.createElement('input')
    cb.type = 'checkbox'
    cb.className = 'dm-view-check'
    cb.checked = ds.options?.show !== false
    cb.addEventListener('change', () => {
      ds.options = { ...(ds.options || {}), show: cb.checked }
      state.onUpdate()
    })

    const indicator = createSeriesIcon(ds)
    const text = document.createElement('span')
    text.className = 'dm-item-text'
    const dataLabel = ds.smpDataName || `${ds.name}.txt`
    const seriesLabel = ds.seriesIndex !== undefined ? ` [${ds.seriesIndex + 1}]` : ''
    text.textContent = `${dataLabel}${seriesLabel}`

    item.appendChild(cb)
    item.appendChild(indicator)
    item.appendChild(text)
    dmListBoxEl!.appendChild(item)
  })
}

function refreshDataManagerList(): void {
  if (!dmListBoxEl) return
  if (viewSwitchState) {
    renderViewSwitchList()
    return
  }
  renderDataManagerListBox(dmListBoxEl, dmDatasetsProvider(), (fn) => {
    const cb = activeSelectCallback
    activeSelectCallback = null
    hideDataManagerDialog(document.querySelector('#dataManagerOverlay') as HTMLElement)
    if (cb) {
      cb(fn)
    } else if (dmOnOpenProperty) {
      dmOnOpenProperty(fn)
    }
  })
}

export function renderDataManagerListBox(
  listBoxEl: HTMLElement,
  datasets: Dataset[],
  onOpenProperty?: (fileName: string) => void
): void {
  listBoxEl.innerHTML = ''
  if (datasets.length === 0) {
    const emptyMsg = document.createElement('div')
    emptyMsg.style.padding = '12px 8px'
    emptyMsg.style.color = '#94a3b8'
    emptyMsg.style.fontSize = '12px'
    emptyMsg.style.textAlign = 'center'
    emptyMsg.textContent = 'No datasets loaded'
    listBoxEl.appendChild(emptyMsg)
    return
  }

  datasets.forEach((ds, idx) => {
    const item = document.createElement('div')
    item.className = `dm-list-item${idx === 0 ? ' selected' : ''}`
    const identifier = datasetIdentifier(ds)
    item.setAttribute('data-filename', identifier)

    const indicator = createSeriesIcon(ds)

    const text = document.createElement('span')
    text.className = 'dm-item-text'
    const dataLabel = ds.smpDataName || `${ds.name}.txt`
    const seriesLabel = ds.seriesIndex !== undefined ? ` [${ds.seriesIndex + 1}]` : ''
    text.textContent = `${dataLabel}${seriesLabel}`

    item.appendChild(indicator)
    item.appendChild(text)

    item.addEventListener('click', () => {
      if (multiSelectMode) {
        item.classList.toggle('selected')
      } else {
        listBoxEl.querySelectorAll('.dm-list-item').forEach((i) => i.classList.remove('selected'))
        item.classList.add('selected')
      }
    })

    item.addEventListener('dblclick', () => {
      if (multiSelectMode) return
      listBoxEl.querySelectorAll('.dm-list-item').forEach((i) => i.classList.remove('selected'))
      item.classList.add('selected')
      const cb = activeSelectCallback
      activeSelectCallback = null
      hideDataManagerDialog(document.querySelector('#dataManagerOverlay') as HTMLElement)
      if (cb) {
        cb(identifier)
      } else if (onOpenProperty) {
        onOpenProperty(identifier)
      }
    })

    listBoxEl.appendChild(item)
  })
}

export function initDataManagerDialog(
  overlayEl: HTMLElement,
  getDatasets?: () => Dataset[],
  onOpenProperty?: (selectedFileName?: string) => void,
  onDeleteDataset?: (identifier: string) => void
): void {
  dmOverlayEl = overlayEl
  if (getDatasets) dmDatasetsProvider = getDatasets
  dmOnOpenProperty = onOpenProperty
  dmOnDeleteDataset = onDeleteDataset

  const dialogEl = overlayEl.querySelector<HTMLElement>('#dataManagerDialog')
  const headerEl = overlayEl.querySelector<HTMLElement>('.dialog-header')

  if (dialogEl && headerEl) {
    makeDraggable(dialogEl, headerEl)
  }

  dmTitleEl = overlayEl.querySelector<HTMLElement>('.dialog-title')

  const closeHeaderBtn = overlayEl.querySelector('#closeDataManagerBtn')
  const deleteBtn = overlayEl.querySelector('#closeDMBtn')
  const okBtn = overlayEl.querySelector('#dmOkBtn')
  const cancelBtn = overlayEl.querySelector('#dmCancelBtn')

  const upBtn = overlayEl.querySelector('#dmUpBtn')
  const downBtn = overlayEl.querySelector('#dmDownBtn')
  const allBtn = overlayEl.querySelector('#dmAllBtn')

  const listBox = overlayEl.querySelector<HTMLElement>('#dmListBox')

  dmSidebarEl = overlayEl.querySelector<HTMLElement>('.dm-action-sidebar')
  dmGroupTopEl = upBtn?.closest<HTMLElement>('.dm-btn-group') || null
  dmGroupBottomEl = okBtn?.closest<HTMLElement>('.dm-btn-group-bottom') || null
  dmUpBtnEl = upBtn as HTMLElement | null
  dmDownBtnEl = downBtn as HTMLElement | null
  dmAllBtnEl = allBtn as HTMLElement | null
  dmOkBtnEl = okBtn as HTMLElement | null
  dmCancelBtnEl = cancelBtn as HTMLElement | null
  dmDeleteBtnEl = deleteBtn as HTMLElement | null

  const hide = () => hideDataManagerDialog(overlayEl)

  closeHeaderBtn?.addEventListener('click', hide)
  cancelBtn?.addEventListener('click', hide)

  deleteBtn?.addEventListener('click', () => {
    if (multiSelectMode) return
    if (!listBox || !dmOnDeleteDataset) return
    const onDelete = dmOnDeleteDataset
    const selectedItems = listBox.querySelectorAll<HTMLElement>('.dm-list-item.selected')
    selectedItems.forEach((item) => {
      const identifier = item.getAttribute('data-filename')
      if (identifier) onDelete(identifier)
    })
    refreshDataManagerList()
  })

  const triggerPropertyModal = () => {
    const cb = activeSelectCallback
    activeSelectCallback = null
    hide()
    const selected = listBox?.querySelector<HTMLElement>('.dm-list-item.selected')
    const fileName = selected?.getAttribute('data-filename') || 'Dataset.txt'
    if (cb) {
      cb(fileName)
    } else if (dmOnOpenProperty) {
      dmOnOpenProperty(fileName)
    }
  }

  okBtn?.addEventListener('click', () => {
    if (viewSwitchState) {
      const st = viewSwitchState
      viewSwitchState = null
      hideDataManagerDialog(overlayEl)
      st.onCommit()
      return
    }
    if (legendSelectCallback) {
      const selectedItems = listBox?.querySelectorAll<HTMLElement>('.dm-list-item.selected') || []
      const identifiers = Array.from(selectedItems)
        .map((i) => i.getAttribute('data-filename'))
        .filter((v): v is string => Boolean(v))
      const cb = legendSelectCallback
      legendSelectCallback = null
      multiSelectMode = false
      hide()
      if (identifiers.length > 0) cb(identifiers)
      return
    }
    triggerPropertyModal()
  })

  if (listBox) {
    dmListBoxEl = listBox
    refreshDataManagerList()

    globalDataManager.subscribe(() => {
      refreshDataManagerList()
    })

    upBtn?.addEventListener('click', () => {
      const selected = listBox.querySelector<HTMLElement>('.dm-list-item.selected')
      if (selected && selected.previousElementSibling) {
        listBox.insertBefore(selected, selected.previousElementSibling)
      }
    })

    downBtn?.addEventListener('click', () => {
      const selected = listBox.querySelector<HTMLElement>('.dm-list-item.selected')
      if (selected && selected.nextElementSibling) {
        listBox.insertBefore(selected.nextElementSibling, selected)
      }
    })

    allBtn?.addEventListener('click', () => {
      if (viewSwitchState) {
        const allChecked = viewSwitchState.datasets.every((ds) => ds.options?.show !== false)
        const next = !allChecked
        viewSwitchState.datasets.forEach((ds) => {
          ds.options = { ...(ds.options || {}), show: next }
        })
        renderViewSwitchList()
        viewSwitchState.onUpdate()
        return
      }
      listBox.querySelectorAll('.dm-list-item').forEach((item) => item.classList.add('selected'))
    })
  }
}

export function showDataManagerDialog(
  overlayEl: HTMLElement,
  onSelectDatasetCallback?: (selectedFileName: string) => void
): void {
  activeSelectCallback = onSelectDatasetCallback || null
  legendSelectCallback = null
  multiSelectMode = false
  setLegendMode(false)
  refreshDataManagerList()
  const okBtn = overlayEl.querySelector<HTMLElement>('#dmOkBtn')
  if (okBtn) okBtn.textContent = 'Open'
  const delBtn = overlayEl.querySelector<HTMLElement>('#closeDMBtn')
  if (delBtn) delBtn.style.display = ''
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
}

export function showDataManagerForLegend(
  overlayEl: HTMLElement,
  onChoose: (identifiers: string[]) => void
): void {
  legendSelectCallback = onChoose
  multiSelectMode = true
  setLegendMode(true)
  refreshDataManagerList()
  const okBtn = overlayEl.querySelector<HTMLElement>('#dmOkBtn')
  if (okBtn) okBtn.textContent = 'Insert'
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
}

export function showDataManagerForViewSwitch(
  overlayEl: HTMLElement,
  datasets: Dataset[],
  onUpdate: () => void,
  onCommit: () => void
): void {
  activeSelectCallback = null
  legendSelectCallback = null
  multiSelectMode = false
  viewSwitchState = {
    datasets,
    originalShow: datasets.map((ds) => ds.options?.show !== false),
    onUpdate,
    onCommit,
  }
  setLegendMode(true)
  if (dmTitleEl) dmTitleEl.textContent = 'View Switch'
  renderViewSwitchList()
  const okBtn = overlayEl.querySelector<HTMLElement>('#dmOkBtn')
  if (okBtn) okBtn.textContent = 'OK'
  overlayEl.style.display = 'flex'
  bringDialogToFront(overlayEl)
}

export function hideDataManagerDialog(overlayEl: HTMLElement): void {
  if (viewSwitchState) {
    const st = viewSwitchState
    viewSwitchState = null
    st.datasets.forEach((ds, i) => {
      ds.options = { ...(ds.options || {}), show: st.originalShow[i] }
    })
    st.onUpdate()
  }
  legendSelectCallback = null
  multiSelectMode = false
  if (overlayEl === dmOverlayEl) dmOverlayEl = null
  setLegendMode(false)
  const okBtn = overlayEl.querySelector<HTMLElement>('#dmOkBtn')
  if (okBtn) okBtn.textContent = 'Open'
  const delBtn = overlayEl.querySelector<HTMLElement>('#closeDMBtn')
  if (delBtn) delBtn.style.display = ''
  overlayEl.style.display = 'none'
}
