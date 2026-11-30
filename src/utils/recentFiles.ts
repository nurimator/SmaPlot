import { getAppSettings } from './appSettings.ts'

export interface RecentFile {
  name: string
  content: string
  openedAt: number
}

const STORAGE_KEY = 'smaplot:recent-files'

export function getRecentFiles(): RecentFile[] {
  const maxRecent = getAppSettings().recentFilesLimit
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (r): r is RecentFile =>
          !!r &&
          typeof (r as RecentFile).name === 'string' &&
          typeof (r as RecentFile).content === 'string'
      )
      .slice(0, maxRecent)
  } catch {
    return []
  }
}

export function addRecentFile(name: string, content: string): void {
  const maxRecent = getAppSettings().recentFilesLimit
  const existing = getRecentFiles().filter((r) => r.name !== name)
  const entry: RecentFile = { name, content, openedAt: Date.now() }
  const trimmed = [entry, ...existing].slice(0, maxRecent)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed))
  } catch {
    try {
      const nameOnly = [
        entry,
        ...existing.slice(0, maxRecent - 1).map((r) => ({ ...r, content: '' })),
      ]
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nameOnly))
    } catch {
    }
  }
}
