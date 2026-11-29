export type FigureSaveFormat = 'bmp' | 'original'

export interface AppSettings {
  showToolbar: boolean
  showStatusbar: boolean
  showGrid: boolean
  canvasBgColor: string
  autoRenewColors: boolean
  snapMm: number
  figureSaveFormat: FigureSaveFormat
}

const SETTINGS_KEY = 'smaplot:settings'

const DEFAULT_SETTINGS: AppSettings = {
  showToolbar: true,
  showStatusbar: true,
  showGrid: true,
  canvasBgColor: '#ffffff',
  autoRenewColors: false,
  snapMm: 0,
  figureSaveFormat: 'bmp',
}

let currentSettings: AppSettings = loadAppSettings()

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return {
      showToolbar: parsed.showToolbar !== false,
      showStatusbar: parsed.showStatusbar !== false,
      showGrid: parsed.showGrid !== false,
      canvasBgColor: typeof parsed.canvasBgColor === 'string' && parsed.canvasBgColor ? parsed.canvasBgColor : '#ffffff',
      autoRenewColors: !!parsed.autoRenewColors,
      snapMm: typeof parsed.snapMm === 'number' && Number.isFinite(parsed.snapMm) ? parsed.snapMm : 0,
      figureSaveFormat: parsed.figureSaveFormat === 'original' ? 'original' : 'bmp',
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function getAppSettings(): AppSettings {
  return { ...currentSettings }
}

export function saveAppSettings(next: Partial<AppSettings>): AppSettings {
  currentSettings = { ...currentSettings, ...next }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentSettings))
  } catch {}
  applyAppSettings(currentSettings)
  return { ...currentSettings }
}

export function applyAppSettings(s: AppSettings = currentSettings): void {
  const toolbar = document.querySelector<HTMLElement>('.toolbar')
  const statusbar = document.querySelector<HTMLElement>('.statusbar')
  const graphArea = document.querySelector<HTMLElement>('.graph-area')
  if (toolbar) toolbar.style.display = s.showToolbar ? '' : 'none'
  if (statusbar) statusbar.style.display = s.showStatusbar ? '' : 'none'
  if (graphArea) {
    graphArea.style.backgroundColor = s.canvasBgColor || '#ffffff'
    graphArea.classList.toggle('hide-grid', !s.showGrid)
  }
}
