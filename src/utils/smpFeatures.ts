import type { SmpPlotDoc } from '../types.ts'

export interface SmpFeatureReport {
  preserved: string[]
  unreadable: string[]
}

const UNREAD_VERSIONS = new Set(['1.0', '1.1', '1.2', '1.5', '1.6'])

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

function tokens(line: string | undefined): string[] {
  return (line || '').trim().split(/\s+/).filter(Boolean)
}

export function describeSmpFeatures(docs: SmpPlotDoc[]): SmpFeatureReport {
  let figures = 0
  let blankFigures = 0
  let extendedSeries = 0
  let convertedSeries = 0
  const versions = new Set<string>()

  for (const doc of docs) {
    figures += (doc.legendRawObjects || []).filter((obj) => obj.legendType === 10).length
    blankFigures += (doc.figures || []).filter((fig) => fig.widthMm <= 0 || fig.heightMm <= 0).length
    for (const ds of doc.datasets || []) {
      const kind = parseInt(tokens(ds.smpSeriesCountLine)[0] || '0', 10)
      if (kind === 8 || kind === 9) extendedSeries++
      const converter = parseInt(tokens(ds.smpExprFlag)[2] || '0', 10)
      if (converter > 0) convertedSeries++
    }
    const version = doc.sourceVersion
    if (version && UNREAD_VERSIONS.has(version)) versions.add(version)
  }

  const preserved: string[] = []
  if (figures > 0) preserved.push(plural(figures, 'embedded figure object without image data', 'embedded figure objects without image data'))
  if (blankFigures > 0) preserved.push(plural(blankFigures, 'figure Sma4Win cannot draw (unsupported bitmap header)', 'figures Sma4Win cannot draw (unsupported bitmap header)'))

  const unreadable: string[] = []
  if (extendedSeries > 0) unreadable.push(plural(extendedSeries, 'extension-DLL series', 'extension-DLL series'))
  if (convertedSeries > 0) unreadable.push(plural(convertedSeries, 'series read through a file converter', 'series read through a file converter'))
  for (const version of versions) unreadable.push(`version ${version} file layout`)

  return { preserved, unreadable }
}
