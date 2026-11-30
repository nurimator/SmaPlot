export type FigureSaveFormat = 'bmp' | 'original'
export type GridLineStyle = 'dashed' | 'dotted' | 'solid'
export type ExportFormat = 'svg' | 'png' | 'jpg' | 'clipboard'
export type ExportScope = 'selected' | 'all'
export type SnapPoints = 'both' | 'edges' | 'centers'
export type CalcAngleMode = 'rad' | 'deg'

export interface AppSettings {
  showToolbar: boolean
  showStatusbar: boolean
  autoUpdate: boolean
  showGrid: boolean
  canvasBgColor: string
  gridMajorCells: number
  gridMinorDivs: number
  gridMajorColor: string
  gridMinorColor: string
  gridStyle: GridLineStyle
  autoRenewColors: boolean
  snapMm: number
  snapGrid: boolean
  snapFrameCenter: boolean
  snapObjects: boolean
  snapPage: boolean
  snapPoints: SnapPoints
  snapDistance: number
  showSnapGuides: boolean
  nudgePx: number
  recentFilesLimit: number
  calcAngleMode: CalcAngleMode
  figureSaveFormat: FigureSaveFormat
  exportFormat: ExportFormat
  exportScope: ExportScope
  exportMargin: number
  exportScale: number
}

export const GRID_MAJOR_CELL_OPTIONS = [3, 4, 5, 6, 8, 10, 12]
export const GRID_MINOR_DIV_OPTIONS = [0, 2, 4, 5, 10]
export const SNAP_DISTANCE_OPTIONS = [4, 6, 8, 12]
export const NUDGE_PX_OPTIONS = [1, 2, 5]
export const RECENT_FILES_OPTIONS = [5, 10, 15]

const GRID_SPAN = 600
const SETTINGS_KEY = 'smaplot:settings'
const LEGACY_AUTO_UPDATE_KEY = 'smaplot:auto-update'

export const DEFAULT_APP_SETTINGS: Readonly<AppSettings> = {
  showToolbar: true,
  showStatusbar: true,
  autoUpdate: true,
  showGrid: true,
  canvasBgColor: '#ffffff',
  gridMajorCells: 6,
  gridMinorDivs: 10,
  gridMajorColor: '#afbccb',
  gridMinorColor: '#e2e8f0',
  gridStyle: 'dashed',
  autoRenewColors: false,
  snapMm: 0,
  snapGrid: true,
  snapFrameCenter: true,
  snapObjects: false,
  snapPage: false,
  snapPoints: 'both',
  snapDistance: 6,
  showSnapGuides: true,
  nudgePx: 1,
  recentFilesLimit: 5,
  calcAngleMode: 'rad',
  figureSaveFormat: 'bmp',
  exportFormat: 'svg',
  exportScope: 'selected',
  exportMargin: 12,
  exportScale: 4,
}

let currentSettings: AppSettings = loadAppSettings()

// normalize
const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

const pickNumber = (v: unknown, allowed: number[], fallback: number): number =>
  typeof v === 'number' && allowed.includes(v) ? v : fallback

const clampNumber = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback

const pickString = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback

export function normalizeAppSettings(parsed: Partial<AppSettings>): AppSettings {
  const d = DEFAULT_APP_SETTINGS
  return {
    showToolbar: parsed.showToolbar !== false,
    showStatusbar: parsed.showStatusbar !== false,
    autoUpdate: parsed.autoUpdate !== false,
    showGrid: parsed.showGrid !== false,
    canvasBgColor: isHexColor(parsed.canvasBgColor) ? parsed.canvasBgColor : d.canvasBgColor,
    gridMajorCells: pickNumber(parsed.gridMajorCells, GRID_MAJOR_CELL_OPTIONS, d.gridMajorCells),
    gridMinorDivs: pickNumber(parsed.gridMinorDivs, GRID_MINOR_DIV_OPTIONS, d.gridMinorDivs),
    gridMajorColor: isHexColor(parsed.gridMajorColor) ? parsed.gridMajorColor : d.gridMajorColor,
    gridMinorColor: isHexColor(parsed.gridMinorColor) ? parsed.gridMinorColor : d.gridMinorColor,
    gridStyle: pickString(parsed.gridStyle, ['dashed', 'dotted', 'solid'] as const, d.gridStyle),
    autoRenewColors: !!parsed.autoRenewColors,
    snapMm: clampNumber(parsed.snapMm, 0, 50, d.snapMm),
    snapGrid: parsed.snapGrid !== false,
    snapFrameCenter: parsed.snapFrameCenter !== false,
    snapObjects: !!parsed.snapObjects,
    snapPage: !!parsed.snapPage,
    snapPoints: pickString(parsed.snapPoints, ['both', 'edges', 'centers'] as const, d.snapPoints),
    snapDistance: pickNumber(parsed.snapDistance, SNAP_DISTANCE_OPTIONS, d.snapDistance),
    showSnapGuides: parsed.showSnapGuides !== false,
    nudgePx: pickNumber(parsed.nudgePx, NUDGE_PX_OPTIONS, d.nudgePx),
    recentFilesLimit: pickNumber(parsed.recentFilesLimit, RECENT_FILES_OPTIONS, d.recentFilesLimit),
    calcAngleMode: parsed.calcAngleMode === 'deg' ? 'deg' : 'rad',
    figureSaveFormat: parsed.figureSaveFormat === 'original' ? 'original' : 'bmp',
    exportFormat: pickString(parsed.exportFormat, ['svg', 'png', 'jpg', 'clipboard'] as const, d.exportFormat),
    exportScope: pickString(parsed.exportScope, ['selected', 'all'] as const, d.exportScope),
    exportMargin: clampNumber(parsed.exportMargin, 0, 100, d.exportMargin),
    exportScale: clampNumber(parsed.exportScale, 1, 12, d.exportScale),
  }
}

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const parsed = (raw ? JSON.parse(raw) : {}) as Partial<AppSettings>
    if (typeof parsed.autoUpdate !== 'boolean') parsed.autoUpdate = localStorage.getItem(LEGACY_AUTO_UPDATE_KEY) !== 'false'
    return normalizeAppSettings(parsed)
  } catch {
    return { ...DEFAULT_APP_SETTINGS }
  }
}

export function getAppSettings(): AppSettings {
  return { ...currentSettings }
}

const settingsListeners = new Set<(next: AppSettings, prev: AppSettings) => void>()

export function subscribeAppSettings(cb: (next: AppSettings, prev: AppSettings) => void): () => void {
  settingsListeners.add(cb)
  return () => {
    settingsListeners.delete(cb)
  }
}

export function saveAppSettings(next: Partial<AppSettings>): AppSettings {
  const prev = currentSettings
  currentSettings = normalizeAppSettings({ ...currentSettings, ...next })
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentSettings))
    localStorage.removeItem(LEGACY_AUTO_UPDATE_KEY)
  } catch {}
  applyAppSettings(currentSettings)
  settingsListeners.forEach((cb) => cb({ ...currentSettings }, { ...prev }))
  return { ...currentSettings }
}

export function getGridCellPx(): number {
  return GRID_SPAN / currentSettings.gridMajorCells
}

// grid
const fmt = (v: number): string => String(+v.toFixed(4))
const isWhole = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-6

function pickDashPeriod(span: number, target: number, align = 0): number {
  let best = span
  let bestScore = Infinity
  for (let k = 1; span / k >= 2; k++) {
    const p = span / k
    const aligned = !align || isWhole(align / p) || isWhole(p / align)
    const score = Math.abs(p - target) + (isWhole(p) ? 0 : 2) + (aligned ? 0 : 1)
    if (score < bestScore) {
      best = p
      bestScore = score
    }
  }
  return best
}

function gridPath(positions: number[], start: number, end: number, color: string, dash?: { len: number; period: number }): string {
  if (!positions.length) return ''
  const d = positions
    .map((p) => {
      const c = fmt(p + 0.5)
      return `M${fmt(start)} ${c}H${fmt(end)}M${c} ${fmt(start)}V${fmt(end)}`
    })
    .join('')
  let dashAttr = ''
  if (dash) {
    const offset = (((start + dash.len / 2 - 0.5) % dash.period) + dash.period) % dash.period
    dashAttr = ` stroke-dasharray="${fmt(dash.len)} ${fmt(dash.period - dash.len)}" stroke-dashoffset="${fmt(offset)}"`
  }
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1"${dashAttr}/>`
}

export function buildGridBackground(s: AppSettings): { image: string; size: string } {
  const cell = GRID_SPAN / s.gridMajorCells
  const minorOn = s.gridMinorDivs > 1
  const m = minorOn ? cell / s.gridMinorDivs : cell
  const minorPositions = minorOn ? Array.from({ length: s.gridMinorDivs - 1 }, (_, i) => (i + 1) * m) : []
  const minorDash = s.gridStyle === 'solid' ? undefined : { len: 1, period: pickDashPeriod(m, 4) }
  let majorDash: { len: number; period: number } | undefined
  if (s.gridStyle === 'dashed') {
    const period = pickDashPeriod(cell, 8, minorOn ? m : 0)
    majorDash = { len: period / 2, period }
  } else if (s.gridStyle === 'dotted') {
    majorDash = { len: 1, period: pickDashPeriod(cell, 4, minorOn ? m : 0) }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(cell)}" height="${fmt(cell)}">` +
    gridPath(minorPositions, 1, cell, s.gridMinorColor, minorDash) +
    gridPath([0], 0, cell, s.gridMajorColor, majorDash) +
    `</svg>`
  return { image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, size: `${fmt(cell)}px ${fmt(cell)}px` }
}

export function applyAppSettings(s: AppSettings = currentSettings): void {
  const toolbar = document.querySelector<HTMLElement>('.toolbar')
  const statusbar = document.querySelector<HTMLElement>('.statusbar')
  const graphArea = document.querySelector<HTMLElement>('.graph-area')
  if (toolbar) toolbar.style.display = s.showToolbar ? '' : 'none'
  if (statusbar) statusbar.style.display = s.showStatusbar ? '' : 'none'
  if (graphArea) {
    graphArea.style.backgroundColor = s.canvasBgColor || DEFAULT_APP_SETTINGS.canvasBgColor
    graphArea.classList.toggle('hide-grid', !s.showGrid)
    if (s.showGrid) {
      const bg = buildGridBackground(s)
      graphArea.style.backgroundImage = bg.image
      graphArea.style.backgroundSize = bg.size
    }
  }
}
