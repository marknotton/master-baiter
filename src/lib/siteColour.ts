import { isDesktop } from "./platform"

// ── A card's stripe colour from its site's favicon ────
// Samples the icon on a tiny canvas, takes the strongest colourful (non-grey) shade, and nudges it so it
// stays visible on both light and dark backgrounds. Remembered per site; null means "use the brand teal".
const KEY = "master-baiter:colours"

const read = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}")
  } catch {
    return {}
  }
}
const write = (host: string, colour: string) => {
  try {
    const all = read()
    const keys = Object.keys(all)
    if (keys.length > 300) delete all[keys[0]]
    all[host] = colour
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Storage blocked: the colour is just worked out again next time
  }
}

/** Icon bytes as a same-origin blob, so the canvas isn't tainted by other sites' CORS rules */
async function blobOf(url: string): Promise<Blob> {
  const res = isDesktop ? await (await import("@tauri-apps/plugin-http")).fetch(url, { connectTimeout: 6000 }) : await fetch(url)
  if (!res.ok) throw new Error("icon")
  return res.blob()
}

function load(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("icon"))
    }
    img.src = url
  })
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

/** Strongest colourful hue in the pixels, or null for greyscale icons */
export function dominantColour(data: Uint8ClampedArray): string | null {
  // Hues wrap around, so each 30-degree bucket keeps the sum of its angles' x and y
  const buckets = new Map<number, { w: number; x: number; y: number; s: number }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2])
    // Skip greys, near-black and near-white: they make a stripe that disappears
    if (s < 0.3 || l < 0.12 || l > 0.92) continue
    const key = Math.floor(h / 30)
    const b = buckets.get(key) ?? { w: 0, x: 0, y: 0, s: 0 }
    const w = s * (1 - Math.abs(l - 0.5))
    b.w += w
    b.x += w * Math.cos((h * Math.PI) / 180)
    b.y += w * Math.sin((h * Math.PI) / 180)
    b.s += w * s
    buckets.set(key, b)
  }
  let best: { w: number; x: number; y: number; s: number } | null = null
  for (const b of buckets.values()) if (!best || b.w > best.w) best = b
  if (!best || best.w < 0.4) return null
  const hue = ((Math.atan2(best.y, best.x) * 180) / Math.PI + 360) % 360
  const sat = Math.min(0.85, Math.max(0.45, best.s / best.w))
  // Mid lightness reads on white and on near-black
  return `hsl(${Math.round(hue)} ${Math.round(sat * 100)}% 46%)`
}

async function sample(src: string): Promise<string | null> {
  const img = await load(await blobOf(src))
  const size = 24
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, size, size)
  return dominantColour(ctx.getImageData(0, 0, size, size).data)
}

const pending = new Map<string, Promise<string | null>>()

/** Cached colour for a host (null = brand teal). Tries each icon source in turn. */
export function siteColour(host: string, sources: (string | undefined)[]): Promise<string | null> {
  const cached = read()[host]
  if (cached) return Promise.resolve(cached === "-" ? null : cached)
  let p = pending.get(host)
  if (!p) {
    p = (async () => {
      for (const src of sources) {
        if (!src) continue
        try {
          const colour = await sample(src)
          write(host, colour ?? "-")
          return colour
        } catch {
          // Next source
        }
      }
      return null
    })().finally(() => pending.delete(host))
    pending.set(host, p)
  }
  return p
}
