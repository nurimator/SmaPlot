import type { SmpFigureItem, SmpPlotDoc } from '../types.ts'
import { encodeWindows1252, isLegacyDoc } from './smpExporter.ts'

export interface BmpInfo {
  width: number
  height: number
  sma4winReadable: boolean
}

// bytes <-> document text
export function bytesToBinaryText(bytes: Uint8Array): string {
  return new TextDecoder('windows-1252').decode(bytes)
}

export function binaryTextToBytes(text: string): Uint8Array {
  return new Uint8Array(encodeWindows1252(text))
}

// mime / data url
export function imageMimeType(bytes: Uint8Array): string {
  const b = bytes
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp'
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif'
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  const head = String.fromCharCode(...b.subarray(0, 256)).trimStart()
  if (head.startsWith('<?xml') || head.startsWith('<svg')) return 'image/svg+xml'
  return 'application/octet-stream'
}

export function bytesToDataUrl(bytes: Uint8Array, mime = imageMimeType(bytes)): string {
  let latin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    latin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return `data:${mime};base64,${btoa(latin)}`
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || comma < 0) return new Uint8Array(0)
  const meta = dataUrl.slice(5, comma)
  const payload = dataUrl.slice(comma + 1)
  if (/;base64$/i.test(meta)) {
    const latin = atob(payload)
    const out = new Uint8Array(latin.length)
    for (let i = 0; i < latin.length; i++) out[i] = latin.charCodeAt(i)
    return out
  }
  return new TextEncoder().encode(decodeURIComponent(payload))
}

// bmp
export function readBmpInfo(bytes: Uint8Array): BmpInfo | null {
  if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const headerSize = view.getUint32(14, true)
  if (headerSize < 40) return null
  const width = view.getInt32(18, true)
  const height = view.getInt32(22, true)
  const bpp = view.getUint16(28, true)
  const compression = view.getUint32(30, true)
  const sma4winReadable = headerSize === 40 && compression === 0 && width > 0 && height > 0 && [1, 4, 8, 24].includes(bpp)
  return { width: Math.abs(width), height: Math.abs(height), sma4winReadable }
}

export function encodeBmp24(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const imageSize = rowSize * height
  const out = new Uint8Array(54 + imageSize)
  const view = new DataView(out.buffer)
  out[0] = 0x42
  out[1] = 0x4d
  view.setUint32(2, out.length, true)
  view.setUint32(10, 54, true)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true)
  view.setUint16(26, 1, true)
  view.setUint16(28, 24, true)
  view.setUint32(34, imageSize, true)
  view.setInt32(38, 3780, true)
  view.setInt32(42, 3780, true)
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4
    let dst = 54 + y * rowSize
    for (let x = 0; x < width; x++) {
      const p = src + x * 4
      out[dst++] = rgba[p + 2]
      out[dst++] = rgba[p + 1]
      out[dst++] = rgba[p]
    }
  }
  return out
}

const MAX_RASTER_SIDE = 4096
const SVG_RASTER_DPI = 300

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image decode failed'))
    img.src = src
  })
}

async function rasterizeToBmp(dataUrl: string, widthMm: number, heightMm: number): Promise<Uint8Array | null> {
  try {
    const img = await loadImage(dataUrl)
    let w = img.naturalWidth || Math.round((widthMm / 25.4) * SVG_RASTER_DPI)
    let h = img.naturalHeight || Math.round((heightMm / 25.4) * SVG_RASTER_DPI)
    const scale = Math.min(1, MAX_RASTER_SIDE / Math.max(w, h))
    w = Math.max(1, Math.round(w * scale))
    h = Math.max(1, Math.round(h * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    return encodeBmp24(w, h, ctx.getImageData(0, 0, w, h).data)
  } catch {
    return null
  }
}

async function imagePixelSize(dataUrl: string): Promise<[number, number]> {
  try {
    const img = await loadImage(dataUrl)
    return [img.naturalWidth, img.naturalHeight]
  } catch {
    return [0, 0]
  }
}

function withExtension(name: string, ext: string): string {
  const base = name.replace(/\.[^./\\]*$/, '') || 'figure'
  return `${base}${ext}`
}

function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  let n = 2
  while (taken.has(`${base}_${n}${ext}`.toLowerCase())) n++
  return `${base}_${n}${ext}`
}

// save
async function resolveFigureBinary(fig: SmpFigureItem, convertToBmp: boolean): Promise<void> {
  if (fig.smpBinary !== undefined) {
    const mime = imageMimeType(binaryTextToBytes(fig.smpBinary))
    if (!convertToBmp || mime === 'image/bmp' || mime === 'application/octet-stream') return
    fig.smpBinary = undefined
  }
  const bytes = dataUrlToBytes(fig.dataUrl)
  if (bytes.length === 0) return
  const bmp = readBmpInfo(bytes)
  if (bmp && (bmp.sma4winReadable || !convertToBmp)) {
    fig.smpBinary = bytesToBinaryText(bytes)
    fig.smpBinaryName = withExtension(fig.smpBinaryName || fig.fileName, '.bmp')
    fig.smpPixelWidth = bmp.width
    fig.smpPixelHeight = bmp.height
    return
  }
  if (convertToBmp) {
    const converted = await rasterizeToBmp(fig.dataUrl, fig.widthMm, fig.heightMm)
    const info = converted ? readBmpInfo(converted) : null
    if (converted && info) {
      fig.smpBinary = bytesToBinaryText(converted)
      fig.smpBinaryName = withExtension(fig.smpBinaryName || fig.fileName, '.bmp')
      fig.smpPixelWidth = info.width
      fig.smpPixelHeight = info.height
      return
    }
  }
  const [w, h] = await imagePixelSize(fig.dataUrl)
  fig.smpBinary = bytesToBinaryText(bytes)
  fig.smpPixelWidth = w
  fig.smpPixelHeight = h
}

export async function prepareFiguresForSave(docs: SmpPlotDoc[], convertToBmp: boolean): Promise<void> {
  const tableNames = new Set<string>()
  for (const doc of docs) {
    for (const ds of doc.datasets || []) {
      const name = ds.smpDataName || ds.smpSeriesName
      if (name) tableNames.add(name.toLowerCase())
    }
  }
  const written = new Map<string, string>()
  for (const doc of docs) {
    if (!doc.figures) continue
    doc.figures = doc.figures.map((f) => ({ ...f }))
    for (const fig of doc.figures) {
      await resolveFigureBinary(fig, convertToBmp)
      if (fig.smpBinary === undefined) continue
      let name = (fig.smpBinaryName || fig.fileName || 'figure.bmp').replace(/[[\]\r\n]/g, '_')
      const key = name.toLowerCase()
      if (written.has(key) ? written.get(key) !== fig.smpBinary : tableNames.has(key)) {
        name = uniqueName(name, new Set([...written.keys(), ...tableNames]))
      }
      written.set(name.toLowerCase(), fig.smpBinary)
      fig.smpBinaryName = name
    }
  }
}

export function countUnsavedFigures(docs: SmpPlotDoc[]): number {
  return docs.reduce((n, doc) => n + (doc.figures || []).filter((fig) => isLegacyDoc(doc) || fig.smpBinary === undefined).length, 0)
}
