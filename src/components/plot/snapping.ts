import { getAppSettings, getGridCellPx } from '../../utils/appSettings.ts'
import { getCanvasZoom } from '../../utils/canvasZoom.ts'
import { activeSvgs } from './state.ts'
import { PLOT_MARGIN } from './svg.ts'

interface SnapBox {
  l: number
  t: number
  r: number
  b: number
}

type SnapKind = 'edge' | 'center'

interface SnapLine {
  pos: number
  kind: SnapKind
  tol: number
  from: number
  to: number
}

export interface SnapTargets {
  x: SnapLine[]
  y: SnapLine[]
}

export interface SnapContext {
  moving: SnapBox
  targets: SnapTargets
}

interface SnapResult {
  dx: number
  dy: number
  lockX: boolean
  lockY: boolean
}

interface SnapHit {
  offset: number
  line: SnapLine
}

const FRAME_CENTER_TOL = 2
const GRID_SNAP_TOL = 6
const PAGE_SIZE = 600
const GUIDE_COLOR = '#ff00ff'
const SVG_NS = 'http://www.w3.org/2000/svg'

// geometry
function getGraphArea(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.graph-area')
}

function unionBox(boxes: Array<SnapBox | null>): SnapBox | null {
  let out: SnapBox | null = null
  for (const b of boxes) {
    if (!b) continue
    out = out ? { l: Math.min(out.l, b.l), t: Math.min(out.t, b.t), r: Math.max(out.r, b.r), b: Math.max(out.b, b.b) } : { ...b }
  }
  return out
}

function elementCanvasBox(el: Element, gaRect: DOMRect, zoom: number): SnapBox | null {
  const r = el.getBoundingClientRect()
  if (r.width <= 0 && r.height <= 0) return null
  return {
    l: (r.left - gaRect.left) / zoom,
    t: (r.top - gaRect.top) / zoom,
    r: (r.right - gaRect.left) / zoom,
    b: (r.bottom - gaRect.top) / zoom,
  }
}

function plotFrameBox(svg: SVGSVGElement): SnapBox {
  const left = parseFloat(svg.style.left) || 0
  const top = parseFloat(svg.style.top) || 0
  const w = parseFloat(svg.style.width) || 500
  const h = parseFloat(svg.style.height) || 350
  const l = left + PLOT_MARGIN.l
  const t = top + PLOT_MARGIN.t
  return { l, t, r: l + Math.max(10, w - PLOT_MARGIN.l - PLOT_MARGIN.r), b: t + Math.max(10, h - PLOT_MARGIN.t - PLOT_MARGIN.b) }
}

function pushBoxLines(out: SnapTargets, box: SnapBox, tol: number, edges: boolean, centers: boolean): void {
  if (edges) {
    out.x.push({ pos: box.l, kind: 'edge', tol, from: box.t, to: box.b }, { pos: box.r, kind: 'edge', tol, from: box.t, to: box.b })
    out.y.push({ pos: box.t, kind: 'edge', tol, from: box.l, to: box.r }, { pos: box.b, kind: 'edge', tol, from: box.l, to: box.r })
  }
  if (centers) {
    out.x.push({ pos: (box.l + box.r) / 2, kind: 'center', tol, from: box.t, to: box.b })
    out.y.push({ pos: (box.t + box.b) / 2, kind: 'center', tol, from: box.l, to: box.r })
  }
}

function snapPointFlags(): { edges: boolean; centers: boolean } {
  const p = getAppSettings().snapPoints
  return { edges: p !== 'centers', centers: p !== 'edges' }
}

function objectTolerance(): number {
  return getAppSettings().snapDistance / (getCanvasZoom() || 1)
}

// in-plot objects
const annotationBoxes = new WeakMap<SVGSVGElement, Map<number, SnapBox>>()

export function resetAnnotationBoxes(svg: SVGSVGElement): void {
  annotationBoxes.set(svg, new Map())
}

export function registerAnnotationBox(svg: SVGSVGElement, idx: number, x1: number, y1: number, x2: number, y2: number): void {
  let map = annotationBoxes.get(svg)
  if (!map) {
    map = new Map()
    annotationBoxes.set(svg, map)
  }
  map.set(idx, { l: Math.min(x1, x2), t: Math.min(y1, y2), r: Math.max(x1, x2), b: Math.max(y1, y2) })
}

function collectInPlotBoxes(svg: SVGSVGElement): Map<string, SnapBox> {
  const out = new Map<string, SnapBox>()
  const ga = getGraphArea()
  if (!ga) return out
  const gaRect = ga.getBoundingClientRect()
  const zoom = getCanvasZoom() || 1
  svg.querySelectorAll('g[data-legend-item]').forEach((el) => {
    const box = elementCanvasBox(el, gaRect, zoom)
    if (box) out.set(`legend:${el.getAttribute('data-legend-item')}`, box)
  })
  svg.querySelectorAll('[data-obj-tag]').forEach((el) => {
    const [kind, dotIdx, figIdx] = (el.getAttribute('data-obj-tag') || '').split(':')
    const key = kind === 'dot' ? `dot:${dotIdx}` : kind === 'figure' ? `figure:${figIdx}` : ''
    const box = key ? elementCanvasBox(el, gaRect, zoom) : null
    if (box) out.set(key, box)
  })
  const left = parseFloat(svg.style.left) || 0
  const top = parseFloat(svg.style.top) || 0
  annotationBoxes.get(svg)?.forEach((b, idx) => {
    out.set(`annotation:${idx}`, { l: b.l + left, t: b.t + top, r: b.r + left, b: b.b + top })
  })
  return out
}

export function createInPlotSnap(svg: SVGSVGElement, movingKeys: string[]): SnapContext | null {
  const s = getAppSettings()
  if (!s.snapObjects && !s.snapFrameCenter) return null
  const boxes = collectInPlotBoxes(svg)
  const moving = unionBox(movingKeys.map((k) => boxes.get(k) ?? null))
  if (!moving) return null
  const targets: SnapTargets = { x: [], y: [] }
  const frame = plotFrameBox(svg)
  if (s.snapFrameCenter) pushBoxLines(targets, frame, FRAME_CENTER_TOL, false, true)
  if (s.snapObjects) {
    const tol = objectTolerance()
    const { edges, centers } = snapPointFlags()
    pushBoxLines(targets, frame, tol, edges, centers)
    const skip = new Set(movingKeys)
    boxes.forEach((box, key) => {
      if (!skip.has(key)) pushBoxLines(targets, box, tol, edges, centers)
    })
  }
  return targets.x.length || targets.y.length ? { moving, targets } : null
}

// plots
export function createPlotTargets(exclude: Set<SVGSVGElement>): SnapTargets {
  const s = getAppSettings()
  const targets: SnapTargets = { x: [], y: [] }
  if (!s.snapObjects && !s.snapPage) return targets
  const tol = objectTolerance()
  const { edges, centers } = snapPointFlags()
  if (s.snapObjects) {
    for (const svg of activeSvgs) {
      if (!exclude.has(svg) && svg.isConnected) pushBoxLines(targets, plotFrameBox(svg), tol, edges, centers)
    }
  }
  if (s.snapPage) pushBoxLines(targets, { l: 0, t: 0, r: PAGE_SIZE, b: PAGE_SIZE }, tol, edges, centers)
  return targets
}

export function createPlotMoveSnap(svgs: SVGSVGElement[]): SnapContext | null {
  const moving = unionBox(svgs.map((svg) => plotFrameBox(svg)))
  if (!moving) return null
  const targets = createPlotTargets(new Set(svgs))
  return targets.x.length || targets.y.length ? { moving, targets } : null
}

export function snapToCanvasGrid(val: number): number {
  if (!getAppSettings().snapGrid) return val
  const cell = getGridCellPx()
  const nearest = Math.round(val / cell) * cell
  return Math.abs(val - nearest) <= GRID_SNAP_TOL ? nearest : val
}

// solve
function bestHit(anchors: Array<[number, SnapKind]>, lines: SnapLine[]): SnapHit | null {
  let best: SnapHit | null = null
  for (const [pos, kind] of anchors) {
    for (const line of lines) {
      if (line.kind !== kind) continue
      const offset = line.pos - pos
      if (Math.abs(offset) > line.tol) continue
      if (!best || Math.abs(offset) < Math.abs(best.offset)) best = { offset, line }
    }
  }
  return best
}

export function applySnap(ctx: SnapContext, dx: number, dy: number): SnapResult {
  const m = ctx.moving
  const l = m.l + dx
  const r = m.r + dx
  const t = m.t + dy
  const b = m.b + dy
  const hitX = bestHit([[l, 'edge'], [(l + r) / 2, 'center'], [r, 'edge']], ctx.targets.x)
  const hitY = bestHit([[t, 'edge'], [(t + b) / 2, 'center'], [b, 'edge']], ctx.targets.y)
  const ox = hitX?.offset ?? 0
  const oy = hitY?.offset ?? 0
  showGuides({ l: l + ox, t: t + oy, r: r + ox, b: b + oy }, hitX?.line ?? null, hitY?.line ?? null)
  return { dx: dx + ox, dy: dy + oy, lockX: !!hitX, lockY: !!hitY }
}

export function snapResizeEdges(
  targets: SnapTargets,
  frame: SnapBox,
  edgeX: 'l' | 'r' | null,
  edgeY: 't' | 'b' | null
): { x: number | null; y: number | null } {
  const hitX = edgeX ? bestHit([[frame[edgeX], 'edge']], targets.x) : null
  const hitY = edgeY ? bestHit([[frame[edgeY], 'edge']], targets.y) : null
  const snapped = { ...frame }
  if (edgeX && hitX) snapped[edgeX] += hitX.offset
  if (edgeY && hitY) snapped[edgeY] += hitY.offset
  showGuides(snapped, hitX?.line ?? null, hitY?.line ?? null)
  return { x: edgeX && hitX ? snapped[edgeX] : null, y: edgeY && hitY ? snapped[edgeY] : null }
}

// guides
let guideLayer: SVGSVGElement | null = null

function getGuideLayer(): SVGSVGElement | null {
  const ga = getGraphArea()
  if (!ga) return null
  if (!guideLayer || guideLayer.parentElement !== ga) {
    guideLayer = document.createElementNS(SVG_NS, 'svg')
    guideLayer.setAttribute('class', 'snap-guide-layer')
    guideLayer.setAttribute('aria-hidden', 'true')
    ga.appendChild(guideLayer)
  }
  return guideLayer
}

function showGuides(box: SnapBox, lineX: SnapLine | null, lineY: SnapLine | null): void {
  if (!getAppSettings().showSnapGuides || (!lineX && !lineY)) {
    clearSnapGuides()
    return
  }
  const layer = getGuideLayer()
  if (!layer) return
  const specs: Array<[number, number, number, number]> = []
  if (lineX) specs.push([lineX.pos, Math.min(lineX.from, box.t), lineX.pos, Math.max(lineX.to, box.b)])
  if (lineY) specs.push([Math.min(lineY.from, box.l), lineY.pos, Math.max(lineY.to, box.r), lineY.pos])
  while (layer.childElementCount > specs.length) layer.lastElementChild?.remove()
  specs.forEach(([x1, y1, x2, y2], i) => {
    let line = layer.children[i] as SVGLineElement | undefined
    if (!line) {
      line = document.createElementNS(SVG_NS, 'line')
      line.setAttribute('stroke', GUIDE_COLOR)
      line.setAttribute('stroke-width', '0.75')
      line.setAttribute('stroke-dasharray', '4 3')
      line.setAttribute('vector-effect', 'non-scaling-stroke')
      layer.appendChild(line)
    }
    line.setAttribute('x1', String(x1))
    line.setAttribute('y1', String(y1))
    line.setAttribute('x2', String(x2))
    line.setAttribute('y2', String(y2))
  })
}

export function clearSnapGuides(): void {
  if (guideLayer) guideLayer.replaceChildren()
}
