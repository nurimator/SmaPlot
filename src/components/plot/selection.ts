import type { SmpFigureItem, SmpLegendItem, SmpLegendRawObject, SmpLineAnnotation, SmpPlotDoc } from '../../types.ts'
import { PLOT_MARGIN } from './svg.ts'
import { isTransformModeFor } from './transform.ts'
import {
  activeSvgs,
  svgDataMap,
  svgOverlayMap,
  svgSmpDocMap,
  svgSmpMetaMap,
  syncPlotOverlay,
} from './state.ts'
import { updatePlotVisual } from './drawPlot.ts'
import { getSelectableObjects } from './hitTest.ts'
import { getPlotValueScales, syncDocGeometry } from './smpDoc.ts'

export interface SelectableObject {
  kind: 'plot' | 'legend' | 'annotation' | 'dot' | 'figure'
  svg: SVGSVGElement
  itemIdx?: number
  annotationIdx?: number
  dotIdx?: number
  figureIdx?: number
}

function isSameSelectable(a: SelectableObject, b: SelectableObject): boolean {
  return (
    a.kind === b.kind &&
    a.svg === b.svg &&
    a.itemIdx === b.itemIdx &&
    a.annotationIdx === b.annotationIdx &&
    a.dotIdx === b.dotIdx &&
    a.figureIdx === b.figureIdx
  )
}

const selectedObjects: SelectableObject[] = []
const selectionListeners: Array<() => void> = []

export function subscribeSelectionState(cb: () => void): () => void {
  selectionListeners.push(cb)
  return () => {
    const idx = selectionListeners.indexOf(cb)
    if (idx >= 0) selectionListeners.splice(idx, 1)
  }
}

function notifySelectionState(): void {
  selectionListeners.forEach((cb) => cb())
}

let selectedPlotSvg: SVGSVGElement | null = null
let lastSelectedPlotSvg: SVGSVGElement | null = null

let selectedLegendIndex: number = -1
let selectedAnnotationIndex: number = -1

export function setSelectedPlotSvg(svg: SVGSVGElement | null): void {
  if (svg) {
    lastSelectedPlotSvg = svg
  }
  if (svg === selectedPlotSvg) return
  const prev = selectedPlotSvg
  selectedPlotSvg = svg
  if (prev) {
    updatePlotVisual(prev)
    updateSelectionBorder(prev)
  }
  if (svg) {
    updatePlotVisual(svg)
    updateSelectionBorder(svg)
  }
  if (plotDisplayMode === 'one') syncPlotDisplayMode()
}

export function getExplicitSelectedPlotSvg(): SVGSVGElement | null {
  return selectedPlotSvg
}

export function setLastSelectedPlotSvg(svg: SVGSVGElement | null): void {
  lastSelectedPlotSvg = svg
}

export function getSelectedPlotSvg(): SVGSVGElement | null {
  if (selectedPlotSvg && document.body.contains(selectedPlotSvg)) {
    return selectedPlotSvg
  }
  if (lastSelectedPlotSvg && document.body.contains(lastSelectedPlotSvg)) {
    return lastSelectedPlotSvg
  }
  return activeSvgs[activeSvgs.length - 1] || activeSvgs[0] || null
}

export function getPlotSvgFromElement(el: Element | null): SVGSVGElement | null {
  if (!el) return null
  const plotSvg = el.closest('.plot-svg') as SVGSVGElement | null
  if (plotSvg) return plotSvg
  const overlay = el.closest('.plot-overlay') as HTMLDivElement | null
  if (overlay) {
    for (const svg of activeSvgs) {
      if (svgOverlayMap.get(svg) === overlay) return svg
    }
    if (overlay.previousElementSibling?.classList.contains('plot-svg')) {
      return overlay.previousElementSibling as SVGSVGElement
    }
  }
  return null
}

export function getMultiSelectedSvgs(): SVGSVGElement[] {
  const seen = new Set<SVGSVGElement>()
  selectedObjects.forEach((o) => {
    if (o.kind === 'plot') seen.add(o.svg)
  })
  return [...seen]
}

export function isMultiSelected(svg: SVGSVGElement): boolean {
  return selectedObjects.some((o) => o.kind === 'plot' && o.svg === svg)
}

export function getSelectedObjects(): SelectableObject[] {
  return [...selectedObjects]
}

export function updateSelectionBorder(svg: SVGSVGElement): void {
  const ov = svgOverlayMap.get(svg)
  if (!ov) return
  const isSel = isMultiSelected(svg) && !isTransformModeFor(svg)

  const existing = ov.querySelector('.ov-frame-border')
  if (existing) existing.remove()

  if (isSel) {
    const border = document.createElement('div')
    border.className = 'ov-frame-border'
    border.style.position = 'absolute'
    border.style.left = `${PLOT_MARGIN.l}px`
    border.style.top = `${PLOT_MARGIN.t}px`
    const w = parseFloat(svg.style.width) || 400
    const h = parseFloat(svg.style.height) || 300
    border.style.width = `${Math.max(10, w - PLOT_MARGIN.l - PLOT_MARGIN.r)}px`
    border.style.height = `${Math.max(10, h - PLOT_MARGIN.t - PLOT_MARGIN.b)}px`
    border.style.pointerEvents = 'none'
    ov.appendChild(border)
  }
}

export function setObjectSelection(objs: SelectableObject[]): void {
  const objKey = (o: SelectableObject): string =>
    o.kind === 'plot' ? '' : `${o.kind}:${o.itemIdx ?? ''}:${o.annotationIdx ?? ''}:${o.dotIdx ?? ''}:${o.figureIdx ?? ''}`
  const collectInner = (map: Map<SVGSVGElement, Set<string>>, o: SelectableObject): void => {
    if (o.kind === 'plot') return
    if (!map.has(o.svg)) map.set(o.svg, new Set())
    map.get(o.svg)!.add(objKey(o))
  }
  const prevInner = new Map<SVGSVGElement, Set<string>>()
  selectedObjects.forEach((o) => collectInner(prevInner, o))
  const nextInner = new Map<SVGSVGElement, Set<string>>()
  objs.forEach((o) => collectInner(nextInner, o))

  const changed = new Set<SVGSVGElement>()
  new Set([...prevInner.keys(), ...nextInner.keys()]).forEach((s) => {
    const a = prevInner.get(s) ?? new Set<string>()
    const b = nextInner.get(s) ?? new Set<string>()
    if (a.size !== b.size || [...a].some((k) => !b.has(k))) changed.add(s)
  })

  const affectedBorderSvgs = new Set<SVGSVGElement>()
  selectedObjects.forEach((o) => affectedBorderSvgs.add(o.svg))

  selectedObjects.length = 0
  objs.forEach((o) => {
    selectedObjects.push(o)
    affectedBorderSvgs.add(o.svg)
  })

  const last = objs[objs.length - 1]
  if (last) {
    setSelectedPlotSvg(last.svg)
  } else {
    setSelectedPlotSvg(null)
  }

  affectedBorderSvgs.forEach((svg) => updateSelectionBorder(svg))
  changed.forEach((s) => updatePlotVisual(s))
  notifySelectionState()
}

export function clearObjectSelection(): void {
  setObjectSelection([])
}

export function toggleObjectSelection(obj: SelectableObject): void {
  const exists = selectedObjects.some((o) => isSameSelectable(o, obj))
  const next = exists ? selectedObjects.filter((o) => !isSameSelectable(o, obj)) : [...selectedObjects, obj]
  setObjectSelection(next)
}

export function deleteSelectedObjects(): boolean {
  const selected = getSelectedObjects()
  let deletedAny = false

  if (selected.length > 0) {
    const plotSvgsToDelete = new Set<SVGSVGElement>()
    const legendDeletions = new Map<SVGSVGElement, number[]>()
    const annotationDeletions = new Map<SVGSVGElement, number[]>()
    const dotDeletions = new Map<SVGSVGElement, number[]>()
    const figureDeletions = new Map<SVGSVGElement, number[]>()

    selected.forEach((o) => {
      if (o.kind === 'plot') {
        plotSvgsToDelete.add(o.svg)
      } else if (o.kind === 'legend' && o.itemIdx !== undefined) {
        if (!legendDeletions.has(o.svg)) legendDeletions.set(o.svg, [])
        legendDeletions.get(o.svg)!.push(o.itemIdx)
      } else if (o.kind === 'annotation' && o.annotationIdx !== undefined) {
        if (!annotationDeletions.has(o.svg)) annotationDeletions.set(o.svg, [])
        annotationDeletions.get(o.svg)!.push(o.annotationIdx)
      } else if (o.kind === 'dot' && o.dotIdx !== undefined) {
        if (!dotDeletions.has(o.svg)) dotDeletions.set(o.svg, [])
        dotDeletions.get(o.svg)!.push(o.dotIdx)
      } else if (o.kind === 'figure' && o.figureIdx !== undefined) {
        if (!figureDeletions.has(o.svg)) figureDeletions.set(o.svg, [])
        figureDeletions.get(o.svg)!.push(o.figureIdx)
      }
    })

    plotSvgsToDelete.forEach((svg) => {
      const idx = activeSvgs.indexOf(svg)
      if (idx !== -1) {
        activeSvgs.splice(idx, 1)
        svg.remove()
        const ov = svgOverlayMap.get(svg)
        if (ov) ov.remove()
        svgSmpDocMap.delete(svg)
        svgSmpMetaMap.delete(svg)
        svgDataMap.delete(svg)
        deletedAny = true
      }
    })

    legendDeletions.forEach((indices, svg) => {
      const smpDoc = svgSmpDocMap.get(svg)
      if (smpDoc && smpDoc.legendItems) {
        indices.sort((a, b) => b - a).forEach((i) => {
          if (i >= 0 && i < smpDoc.legendItems.length) {
            smpDoc.legendItems.splice(i, 1)
            deletedAny = true
          }
        })
        updatePlotVisual(svg)
      }
    })

    annotationDeletions.forEach((indices, svg) => {
      const smpDoc = svgSmpDocMap.get(svg)
      if (smpDoc && smpDoc.annotationLines) {
        const lines = smpDoc.annotationLines
        indices.sort((a, b) => b - a).forEach((i) => {
          if (i >= 0 && i < lines.length) {
            lines.splice(i, 1)
            deletedAny = true
          }
        })
        updatePlotVisual(svg)
      }
    })

    dotDeletions.forEach((indices, svg) => {
      const smpDoc = svgSmpDocMap.get(svg)
      if (smpDoc && smpDoc.legendRawObjects) {
        const raw = smpDoc.legendRawObjects
        indices.sort((a, b) => b - a).forEach((i) => {
          if (i >= 0 && i < raw.length) {
            raw.splice(i, 1)
            deletedAny = true
          }
        })
        updatePlotVisual(svg)
      }
    })

    figureDeletions.forEach((indices, svg) => {
      const smpDoc = svgSmpDocMap.get(svg)
      if (smpDoc && smpDoc.figures) {
        const figs = smpDoc.figures
        indices.sort((a, b) => b - a).forEach((i) => {
          if (i >= 0 && i < figs.length) {
            figs.splice(i, 1)
            deletedAny = true
          }
        })
        updatePlotVisual(svg)
      }
    })

    clearObjectSelection()
  } else {
    const selPlot = getSelectedPlotSvg()
    if (selPlot) {
      const idx = activeSvgs.indexOf(selPlot)
      if (idx !== -1) {
        activeSvgs.splice(idx, 1)
        selPlot.remove()
        const ov = svgOverlayMap.get(selPlot)
        if (ov) ov.remove()
        svgSmpDocMap.delete(selPlot)
        svgSmpMetaMap.delete(selPlot)
        svgDataMap.delete(selPlot)
        setSelectedPlotSvg(null)
        clearObjectSelection()
        deletedAny = true
      }
    }
  }

  if (lastSelectedPlotSvg && !document.body.contains(lastSelectedPlotSvg)) {
    lastSelectedPlotSvg = activeSvgs[activeSvgs.length - 1] || null
  }
  if (deletedAny && plotDisplayMode === 'one') {
    syncPlotDisplayMode()
  }

  return deletedAny
}

export function setMarqueeSelection(svgs: SVGSVGElement[]): void {
  setObjectSelection(svgs.map((svg) => ({ kind: 'plot' as const, svg })))
}

export function clearMarqueeSelection(): void {
  setObjectSelection([])
}

export function isObjectSelected(obj: SelectableObject): boolean {
  return selectedObjects.some((o) => isSameSelectable(o, obj))
}

export function getSelectedLegendIndex(): number {
  return selectedLegendIndex
}

export function getSelectedAnnotationIndex(): number {
  return selectedAnnotationIndex
}

export function setSelectedLegendIndex(idx: number): void {
  selectedLegendIndex = idx
}

export function setSelectedAnnotationIndex(idx: number): void {
  selectedAnnotationIndex = idx
}

// object clipboard, justification, z-order, display mode
interface ClipboardPayload {
  legends: SmpLegendItem[]
  annotations: SmpLineAnnotation[]
  dots: SmpLegendRawObject[]
  figures: SmpFigureItem[]
}

let objectClipboard: ClipboardPayload | null = null
let plotDisplayMode: 'all' | 'one' = 'all'

function nextLegendOrder(doc: SmpPlotDoc): number {
  let maxOrder = 0
  for (const it of doc.legendItems || []) maxOrder = Math.max(maxOrder, it.legendOrder || 0)
  for (const a of doc.annotationLines || []) maxOrder = Math.max(maxOrder, a.legendOrder || 0)
  for (const r of doc.legendRawObjects || []) maxOrder = Math.max(maxOrder, r.legendOrder || 0)
  return maxOrder + 1
}

function offsetDotRawObject(raw: SmpLegendRawObject, dxMm = 3, dyMm = 3): SmpLegendRawObject {
  const cloned = JSON.parse(JSON.stringify(raw)) as SmpLegendRawObject
  if (cloned.lines.length > 0) {
    const parts = cloned.lines[0].trim().split(/\s+/)
    const x = parseFloat(parts[0])
    const y = parseFloat(parts[1])
    if (Number.isFinite(x)) parts[0] = String(Math.round(x + dxMm * 100))
    if (Number.isFinite(y)) parts[1] = String(Math.round(y + dyMm * 100))
    cloned.lines[0] = parts.join(' ')
  }
  return cloned
}

function shiftAnnotationByPx(svg: SVGSVGElement, ann: SmpLineAnnotation, dxPx: number, dyPx: number): void {
  const doc = svgSmpDocMap.get(svg)
  if (!doc) return
  const svgW = parseFloat(svg.style.width) || 400
  const svgH = parseFloat(svg.style.height) || 300
  const plotW = Math.max(10, svgW - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const plotH = Math.max(10, svgH - PLOT_MARGIN.t - PLOT_MARGIN.b)
  const scaleX = plotW / ((doc.width || 10000) / 100)
  const scaleY = plotH / ((doc.height || 10000) / 100)
  const valueScales = getPlotValueScales(svg, plotW, plotH)

  if (ann.unitX === 'xa' || ann.unitX === 'ua') {
    const vs = ann.unitX === 'ua' ? valueScales.u : valueScales.x
    const nx1 = vs.pixelToValue(vs.valueToPixel(ann.x1Norm) + dxPx)
    const nx2 = vs.pixelToValue(vs.valueToPixel(ann.x2Norm) + dxPx)
    if (Number.isFinite(nx1) && Number.isFinite(nx2)) {
      ann.x1Norm = nx1
      ann.x2Norm = nx2
    }
  } else {
    const dxMm = dxPx / scaleX
    ann.x1Norm += dxMm
    ann.x2Norm += dxMm
  }

  if (ann.unitY === 'ya' || ann.unitY === 'ra') {
    const vs = ann.unitY === 'ra' ? valueScales.r : valueScales.y
    const ny1 = vs.pixelToValue(vs.valueToPixel(ann.y1Norm) + dyPx)
    const ny2 = vs.pixelToValue(vs.valueToPixel(ann.y2Norm) + dyPx)
    if (Number.isFinite(ny1) && Number.isFinite(ny2)) {
      ann.y1Norm = ny1
      ann.y2Norm = ny2
    }
  } else {
    const dyMm = dyPx / scaleY
    ann.y1Norm += dyMm
    ann.y2Norm += dyMm
  }
}

function offsetAnnotationByMm(svg: SVGSVGElement, ann: SmpLineAnnotation, dxMm = 3, dyMm = 3): void {
  const doc = svgSmpDocMap.get(svg)
  if (!doc) return
  const svgW = parseFloat(svg.style.width) || 400
  const svgH = parseFloat(svg.style.height) || 300
  const plotW = Math.max(10, svgW - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const plotH = Math.max(10, svgH - PLOT_MARGIN.t - PLOT_MARGIN.b)
  const scaleX = plotW / ((doc.width || 10000) / 100)
  const scaleY = plotH / ((doc.height || 10000) / 100)
  shiftAnnotationByPx(svg, ann, dxMm * scaleX, dyMm * scaleY)
}

export function hasObjectClipboard(): boolean {
  return (
    !!objectClipboard &&
    (objectClipboard.legends.length > 0 ||
      objectClipboard.annotations.length > 0 ||
      objectClipboard.dots.length > 0 ||
      objectClipboard.figures.length > 0)
  )
}

export function duplicateSelectedObjects(): boolean {
  const byPlotLegends = new Map<SVGSVGElement, SmpLegendItem[]>()
  const byPlotAnnotations = new Map<SVGSVGElement, SmpLineAnnotation[]>()
  const byPlotDots = new Map<SVGSVGElement, SmpLegendRawObject[]>()
  const byPlotFigures = new Map<SVGSVGElement, SmpFigureItem[]>()

  for (const obj of selectedObjects) {
    const doc = svgSmpDocMap.get(obj.svg)
    if (!doc) continue
    if (obj.kind === 'legend' && obj.itemIdx !== undefined && doc.legendItems?.[obj.itemIdx]) {
      const list = byPlotLegends.get(obj.svg) || []
      list.push(JSON.parse(JSON.stringify(doc.legendItems[obj.itemIdx])))
      byPlotLegends.set(obj.svg, list)
    } else if (obj.kind === 'annotation' && obj.annotationIdx !== undefined && doc.annotationLines?.[obj.annotationIdx]) {
      const list = byPlotAnnotations.get(obj.svg) || []
      list.push(JSON.parse(JSON.stringify(doc.annotationLines[obj.annotationIdx])))
      byPlotAnnotations.set(obj.svg, list)
    } else if (obj.kind === 'dot' && obj.dotIdx !== undefined && doc.legendRawObjects?.[obj.dotIdx]) {
      const list = byPlotDots.get(obj.svg) || []
      list.push(offsetDotRawObject(doc.legendRawObjects[obj.dotIdx]))
      byPlotDots.set(obj.svg, list)
    } else if (obj.kind === 'figure' && obj.figureIdx !== undefined && doc.figures?.[obj.figureIdx]) {
      const list = byPlotFigures.get(obj.svg) || []
      const cloned = JSON.parse(JSON.stringify(doc.figures[obj.figureIdx])) as SmpFigureItem
      cloned.xMm += 3
      cloned.yMm += 3
      list.push(cloned)
      byPlotFigures.set(obj.svg, list)
    }
  }

  const newSel: SelectableObject[] = []
  const touched = new Set<SVGSVGElement>()

  byPlotLegends.forEach((items, svg) => {
    const doc = svgSmpDocMap.get(svg)
    if (!doc) return
    if (!doc.legendItems) doc.legendItems = []
    for (const item of items) {
      item.xNorm = Math.round((item.xNorm ?? 0) + 300)
      item.yNorm = Math.round((item.yNorm ?? 0) + 300)
      item.legendOrder = nextLegendOrder(doc)
      doc.legendItems.push(item)
      newSel.push({ kind: 'legend', svg, itemIdx: doc.legendItems.length - 1 })
      touched.add(svg)
    }
  })

  byPlotAnnotations.forEach((items, svg) => {
    const doc = svgSmpDocMap.get(svg)
    if (!doc) return
    if (!doc.annotationLines) doc.annotationLines = []
    for (const ann of items) {
      offsetAnnotationByMm(svg, ann, 3, 3)
      ann.legendOrder = nextLegendOrder(doc)
      doc.annotationLines.push(ann)
      newSel.push({ kind: 'annotation', svg, annotationIdx: doc.annotationLines.length - 1 })
      touched.add(svg)
    }
  })

  byPlotDots.forEach((items, svg) => {
    const doc = svgSmpDocMap.get(svg)
    if (!doc) return
    if (!doc.legendRawObjects) doc.legendRawObjects = []
    for (const dot of items) {
      dot.legendOrder = nextLegendOrder(doc)
      doc.legendRawObjects.push(dot)
      newSel.push({ kind: 'dot', svg, dotIdx: doc.legendRawObjects.length - 1 })
      touched.add(svg)
    }
  })

  byPlotFigures.forEach((items, svg) => {
    const doc = svgSmpDocMap.get(svg)
    if (!doc) return
    if (!doc.figures) doc.figures = []
    for (const fig of items) {
      doc.figures.push(fig)
      newSel.push({ kind: 'figure', svg, figureIdx: doc.figures.length - 1 })
      touched.add(svg)
    }
  })

  if (newSel.length === 0) return false
  setObjectSelection(newSel)
  touched.forEach((svg) => updatePlotVisual(svg))
  return true
}

export function copySelectedObjects(): boolean {
  const legends: SmpLegendItem[] = []
  const annotations: SmpLineAnnotation[] = []
  const dots: SmpLegendRawObject[] = []
  const figures: SmpFigureItem[] = []
  for (const obj of selectedObjects) {
    const doc = svgSmpDocMap.get(obj.svg)
    if (!doc) continue
    if (obj.kind === 'legend' && obj.itemIdx !== undefined && doc.legendItems?.[obj.itemIdx]) {
      legends.push(JSON.parse(JSON.stringify(doc.legendItems[obj.itemIdx])))
    } else if (obj.kind === 'annotation' && obj.annotationIdx !== undefined && doc.annotationLines?.[obj.annotationIdx]) {
      annotations.push(JSON.parse(JSON.stringify(doc.annotationLines[obj.annotationIdx])))
    } else if (obj.kind === 'dot' && obj.dotIdx !== undefined && doc.legendRawObjects?.[obj.dotIdx]) {
      dots.push(JSON.parse(JSON.stringify(doc.legendRawObjects[obj.dotIdx])))
    } else if (obj.kind === 'figure' && obj.figureIdx !== undefined && doc.figures?.[obj.figureIdx]) {
      figures.push(JSON.parse(JSON.stringify(doc.figures[obj.figureIdx])))
    }
  }
  if (legends.length === 0 && annotations.length === 0 && dots.length === 0 && figures.length === 0) return false
  objectClipboard = { legends, annotations, dots, figures }
  notifySelectionState()
  return true
}

export function cutSelectedObjects(): boolean {
  if (!copySelectedObjects()) return false
  return deleteSelectedObjects()
}

export function pasteClipboardObjects(targetSvg: SVGSVGElement | null): boolean {
  if (!objectClipboard || !targetSvg) return false
  const doc = svgSmpDocMap.get(targetSvg)
  if (!doc) return false
  const newSel: SelectableObject[] = []
  if (objectClipboard.legends.length > 0) {
    if (!doc.legendItems) doc.legendItems = []
    for (const item of objectClipboard.legends) {
      const cloned = JSON.parse(JSON.stringify(item)) as SmpLegendItem
      cloned.xNorm = Math.round((cloned.xNorm ?? 0) + 300)
      cloned.yNorm = Math.round((cloned.yNorm ?? 0) + 300)
      cloned.legendOrder = nextLegendOrder(doc)
      doc.legendItems.push(cloned)
      newSel.push({ kind: 'legend', svg: targetSvg, itemIdx: doc.legendItems.length - 1 })
    }
  }
  if (objectClipboard.annotations.length > 0) {
    if (!doc.annotationLines) doc.annotationLines = []
    for (const ann of objectClipboard.annotations) {
      const cloned = JSON.parse(JSON.stringify(ann)) as SmpLineAnnotation
      offsetAnnotationByMm(targetSvg, cloned, 3, 3)
      cloned.legendOrder = nextLegendOrder(doc)
      doc.annotationLines.push(cloned)
      newSel.push({ kind: 'annotation', svg: targetSvg, annotationIdx: doc.annotationLines.length - 1 })
    }
  }
  if (objectClipboard.dots.length > 0) {
    if (!doc.legendRawObjects) doc.legendRawObjects = []
    for (const dot of objectClipboard.dots) {
      const cloned = offsetDotRawObject(dot)
      cloned.legendOrder = nextLegendOrder(doc)
      doc.legendRawObjects.push(cloned)
      newSel.push({ kind: 'dot', svg: targetSvg, dotIdx: doc.legendRawObjects.length - 1 })
    }
  }
  if (objectClipboard.figures.length > 0) {
    if (!doc.figures) doc.figures = []
    for (const fig of objectClipboard.figures) {
      const cloned = JSON.parse(JSON.stringify(fig)) as SmpFigureItem
      cloned.xMm += 3
      cloned.yMm += 3
      doc.figures.push(cloned)
      newSel.push({ kind: 'figure', svg: targetSvg, figureIdx: doc.figures.length - 1 })
    }
  }
  if (newSel.length === 0) return false
  setSelectedPlotSvg(targetSvg)
  setObjectSelection(newSel)
  updatePlotVisual(targetSvg)
  return true
}

export type AlignMode =
  | 'align_left'
  | 'align_center_h'
  | 'align_right'
  | 'align_top'
  | 'align_middle_v'
  | 'align_bottom'
  | 'distribute_h'
  | 'distribute_v'

function moveSelectableByPx(obj: SelectableObject, dxPx: number, dyPx: number, touchedPlots: Set<SVGSVGElement>): void {
  if (Math.abs(dxPx) < 1e-4 && Math.abs(dyPx) < 1e-4) return
  const svg = obj.svg
  if (obj.kind === 'plot') {
    const curL = parseFloat(svg.style.left) || 0
    const curT = parseFloat(svg.style.top) || 0
    svg.style.left = `${curL + dxPx}px`
    svg.style.top = `${curT + dyPx}px`
    syncDocGeometry(svg)
    syncPlotOverlay(svg)
    updateSelectionBorder(svg)
    return
  }
  const doc = svgSmpDocMap.get(svg)
  if (!doc) return
  const svgW = parseFloat(svg.style.width) || 400
  const svgH = parseFloat(svg.style.height) || 300
  const plotW = Math.max(10, svgW - PLOT_MARGIN.l - PLOT_MARGIN.r)
  const plotH = Math.max(10, svgH - PLOT_MARGIN.t - PLOT_MARGIN.b)

  if (obj.kind === 'legend' && obj.itemIdx !== undefined && doc.legendItems?.[obj.itemIdx]) {
    const item = doc.legendItems[obj.itemIdx]
    item.xNorm = Math.round(item.xNorm + (dxPx / plotW) * 10000)
    item.yNorm = Math.round(item.yNorm + (dyPx / plotH) * 10000)
    touchedPlots.add(svg)
  } else if (obj.kind === 'annotation' && obj.annotationIdx !== undefined && doc.annotationLines?.[obj.annotationIdx]) {
    const ann = doc.annotationLines[obj.annotationIdx]
    shiftAnnotationByPx(svg, ann, dxPx, dyPx)
    touchedPlots.add(svg)
  } else if (obj.kind === 'dot' && obj.dotIdx !== undefined && doc.legendRawObjects?.[obj.dotIdx]) {
    const raw = doc.legendRawObjects[obj.dotIdx]
    if (raw.lines.length > 0) {
      const scaleX = plotW / ((doc.width || 10000) / 100)
      const scaleY = plotH / ((doc.height || 10000) / 100)
      const parts = raw.lines[0].trim().split(/\s+/)
      const x = parseFloat(parts[0])
      const y = parseFloat(parts[1])
      if (Number.isFinite(x)) parts[0] = String(Math.round(x + (dxPx / scaleX) * 100))
      if (Number.isFinite(y)) parts[1] = String(Math.round(y + (dyPx / scaleY) * 100))
      raw.lines[0] = parts.join(' ')
      touchedPlots.add(svg)
    }
  } else if (obj.kind === 'figure' && obj.figureIdx !== undefined && doc.figures?.[obj.figureIdx]) {
    const fig = doc.figures[obj.figureIdx]
    const scaleX = plotW / ((doc.width || 10000) / 100)
    const scaleY = plotH / ((doc.height || 10000) / 100)
    fig.xMm = Number((fig.xMm + dxPx / scaleX).toFixed(2))
    fig.yMm = Number((fig.yMm + dyPx / scaleY).toFixed(2))
    touchedPlots.add(svg)
  }
}

export function alignSelectedObjects(mode: AlignMode): boolean {
  if (selectedObjects.length < 2) return false
  if ((mode === 'distribute_h' || mode === 'distribute_v') && selectedObjects.length < 3) return false

  const allEntries = getSelectableObjects()
  const matchEntry = (o: SelectableObject) => allEntries.find((e) => isSameSelectable(e.obj, o))

  const rawItems = selectedObjects
    .map((o) => matchEntry(o))
    .filter((e): e is NonNullable<typeof e> => !!e)
  const selectedPlots = new Set(rawItems.filter((it) => it.obj.kind === 'plot').map((it) => it.obj.svg))
  const items = rawItems.filter((it) => it.obj.kind === 'plot' || !selectedPlots.has(it.obj.svg))
  if (items.length < 2) return false
  if ((mode === 'distribute_h' || mode === 'distribute_v') && items.length < 3) return false

  const touched = new Set<SVGSVGElement>()

  if (mode === 'align_left') {
    const target = Math.min(...items.map((it) => it.l))
    for (const it of items) moveSelectableByPx(it.obj, target - it.l, 0, touched)
  } else if (mode === 'align_right') {
    const target = Math.max(...items.map((it) => it.l + it.w))
    for (const it of items) moveSelectableByPx(it.obj, target - (it.l + it.w), 0, touched)
  } else if (mode === 'align_center_h') {
    const minL = Math.min(...items.map((it) => it.l))
    const maxR = Math.max(...items.map((it) => it.l + it.w))
    const target = (minL + maxR) / 2
    for (const it of items) moveSelectableByPx(it.obj, target - (it.l + it.w / 2), 0, touched)
  } else if (mode === 'align_top') {
    const target = Math.min(...items.map((it) => it.t))
    for (const it of items) moveSelectableByPx(it.obj, 0, target - it.t, touched)
  } else if (mode === 'align_bottom') {
    const target = Math.max(...items.map((it) => it.t + it.h))
    for (const it of items) moveSelectableByPx(it.obj, 0, target - (it.t + it.h), touched)
  } else if (mode === 'align_middle_v') {
    const minT = Math.min(...items.map((it) => it.t))
    const maxB = Math.max(...items.map((it) => it.t + it.h))
    const target = (minT + maxB) / 2
    for (const it of items) moveSelectableByPx(it.obj, 0, target - (it.t + it.h / 2), touched)
  } else if (mode === 'distribute_h') {
    if (items.length < 3) return false
    const sorted = [...items].sort((a, b) => a.l + a.w / 2 - (b.l + b.w / 2))
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    const totalSpan = last.l + last.w - first.l
    const sumW = sorted.reduce((acc, it) => acc + it.w, 0)
    const gap = (totalSpan - sumW) / (sorted.length - 1)
    let cursor = first.l + first.w + gap
    for (let i = 1; i < sorted.length - 1; i++) {
      moveSelectableByPx(sorted[i].obj, cursor - sorted[i].l, 0, touched)
      cursor += sorted[i].w + gap
    }
  } else if (mode === 'distribute_v') {
    if (items.length < 3) return false
    const sorted = [...items].sort((a, b) => a.t + a.h / 2 - (b.t + b.h / 2))
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    const totalSpan = last.t + last.h - first.t
    const sumH = sorted.reduce((acc, it) => acc + it.h, 0)
    const gap = (totalSpan - sumH) / (sorted.length - 1)
    let cursor = first.t + first.h + gap
    for (let i = 1; i < sorted.length - 1; i++) {
      moveSelectableByPx(sorted[i].obj, 0, cursor - sorted[i].t, touched)
      cursor += sorted[i].h + gap
    }
  }

  touched.forEach((svg) => updatePlotVisual(svg))
  return true
}

export function nudgeSelectedObjects(dxPx: number, dyPx: number): boolean {
  if (selectedObjects.length === 0 || (dxPx === 0 && dyPx === 0)) return false
  const selectedPlots = new Set(selectedObjects.filter((o) => o.kind === 'plot').map((o) => o.svg))
  const targets = selectedObjects.filter((o) => o.kind === 'plot' || !selectedPlots.has(o.svg))
  if (targets.length === 0) return false
  const touched = new Set<SVGSVGElement>()
  for (const obj of targets) {
    moveSelectableByPx(obj, dxPx, dyPx, touched)
  }
  touched.forEach((svg) => updatePlotVisual(svg))
  return true
}

function reorderArrayIndices<T>(
  arr: T[],
  indices: number[],
  dir: 'up' | 'down'
): { changed: boolean; indexMap: Map<number, number> } {
  const unique = [...new Set(indices.filter((i) => i >= 0 && i < arr.length))]
  const indexMap = new Map<number, number>()
  let changed = false

  const swapWithOrder = (i: number, j: number) => {
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
    const ai = arr[i] as { legendOrder?: number }
    const aj = arr[j] as { legendOrder?: number }
    if (ai.legendOrder !== undefined || aj.legendOrder !== undefined) {
      const tmpOrder = ai.legendOrder
      ai.legendOrder = aj.legendOrder
      aj.legendOrder = tmpOrder
    }
  }

  if (dir === 'up') {
    unique.sort((a, b) => b - a)
    let upperLimit = arr.length
    for (const i of unique) {
      const j = i + 1
      if (j < upperLimit) {
        swapWithOrder(i, j)
        indexMap.set(i, j)
        upperLimit = j
        changed = true
      } else {
        indexMap.set(i, i)
        upperLimit = i
      }
    }
  } else {
    unique.sort((a, b) => a - b)
    let lowerLimit = -1
    for (const i of unique) {
      const j = i - 1
      if (j > lowerLimit) {
        swapWithOrder(i, j)
        indexMap.set(i, j)
        lowerLimit = j
        changed = true
      } else {
        indexMap.set(i, i)
        lowerLimit = i
      }
    }
  }

  return { changed, indexMap }
}

export function reorderSelectedObjects(dir: 'up' | 'down'): boolean {
  const legendBySvg = new Map<SVGSVGElement, number[]>()
  const annBySvg = new Map<SVGSVGElement, number[]>()
  const dotBySvg = new Map<SVGSVGElement, number[]>()
  const figBySvg = new Map<SVGSVGElement, number[]>()

  for (const obj of selectedObjects) {
    if (obj.kind === 'legend' && obj.itemIdx !== undefined) {
      const list = legendBySvg.get(obj.svg) || []
      list.push(obj.itemIdx)
      legendBySvg.set(obj.svg, list)
    } else if (obj.kind === 'annotation' && obj.annotationIdx !== undefined) {
      const list = annBySvg.get(obj.svg) || []
      list.push(obj.annotationIdx)
      annBySvg.set(obj.svg, list)
    } else if (obj.kind === 'dot' && obj.dotIdx !== undefined) {
      const list = dotBySvg.get(obj.svg) || []
      list.push(obj.dotIdx)
      dotBySvg.set(obj.svg, list)
    } else if (obj.kind === 'figure' && obj.figureIdx !== undefined) {
      const list = figBySvg.get(obj.svg) || []
      list.push(obj.figureIdx)
      figBySvg.set(obj.svg, list)
    }
  }

  let changed = false
  const touched = new Set<SVGSVGElement>()
  const legendMaps = new Map<SVGSVGElement, Map<number, number>>()
  const annMaps = new Map<SVGSVGElement, Map<number, number>>()
  const dotMaps = new Map<SVGSVGElement, Map<number, number>>()
  const figMaps = new Map<SVGSVGElement, Map<number, number>>()

  legendBySvg.forEach((indices, svg) => {
    const arr = svgSmpDocMap.get(svg)?.legendItems
    if (!arr) return
    const res = reorderArrayIndices(arr, indices, dir)
    legendMaps.set(svg, res.indexMap)
    if (res.changed) {
      changed = true
      touched.add(svg)
    }
  })

  annBySvg.forEach((indices, svg) => {
    const arr = svgSmpDocMap.get(svg)?.annotationLines
    if (!arr) return
    const res = reorderArrayIndices(arr, indices, dir)
    annMaps.set(svg, res.indexMap)
    if (res.changed) {
      changed = true
      touched.add(svg)
    }
  })

  dotBySvg.forEach((indices, svg) => {
    const arr = svgSmpDocMap.get(svg)?.legendRawObjects
    if (!arr) return
    const res = reorderArrayIndices(arr, indices, dir)
    dotMaps.set(svg, res.indexMap)
    if (res.changed) {
      changed = true
      touched.add(svg)
    }
  })

  figBySvg.forEach((indices, svg) => {
    const arr = svgSmpDocMap.get(svg)?.figures
    if (!arr) return
    const res = reorderArrayIndices(arr, indices, dir)
    figMaps.set(svg, res.indexMap)
    if (res.changed) {
      changed = true
      touched.add(svg)
    }
  })

  if (!changed) return false

  const newSel: SelectableObject[] = selectedObjects.map((obj) => {
    if (obj.kind === 'legend' && obj.itemIdx !== undefined) {
      return { kind: 'legend', svg: obj.svg, itemIdx: legendMaps.get(obj.svg)?.get(obj.itemIdx) ?? obj.itemIdx }
    }
    if (obj.kind === 'annotation' && obj.annotationIdx !== undefined) {
      return { kind: 'annotation', svg: obj.svg, annotationIdx: annMaps.get(obj.svg)?.get(obj.annotationIdx) ?? obj.annotationIdx }
    }
    if (obj.kind === 'dot' && obj.dotIdx !== undefined) {
      return { kind: 'dot', svg: obj.svg, dotIdx: dotMaps.get(obj.svg)?.get(obj.dotIdx) ?? obj.dotIdx }
    }
    if (obj.kind === 'figure' && obj.figureIdx !== undefined) {
      return { kind: 'figure', svg: obj.svg, figureIdx: figMaps.get(obj.svg)?.get(obj.figureIdx) ?? obj.figureIdx }
    }
    return obj
  })

  touched.forEach((svg) => updatePlotVisual(svg))
  setObjectSelection(newSel)
  return true
}

export function getPlotDisplayMode(): 'all' | 'one' {
  return plotDisplayMode
}

export function syncPlotDisplayMode(): void {
  const active = getSelectedPlotSvg() || activeSvgs[0] || null
  for (const svg of activeSvgs) {
    const visible = plotDisplayMode === 'all' || svg === active
    svg.style.display = visible ? '' : 'none'
    const ov = svgOverlayMap.get(svg)
    if (ov) ov.style.display = visible ? '' : 'none'
  }
}

export function setPlotDisplayMode(mode: 'all' | 'one'): void {
  plotDisplayMode = mode
  syncPlotDisplayMode()
}