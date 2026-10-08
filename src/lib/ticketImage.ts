import QRCode from 'qrcode'
import { formatLongDate, formatPaise, formatTime } from './format'
import type { MyTicket } from './tickets'

const INK = '#111111'
const CREAM = '#fff6e0'
const PAPER = '#fffdf6'
const TIER_HEX: Record<string, string> = {
  lemon: '#ffe14d',
  lilac: '#c8b5ff',
  mint: '#a9f0c8',
  pink: '#ff8fc7',
  tangerine: '#ff7a3d',
  paper: PAPER,
}

/** A QR data URL drawn in the browser from the ticket code (fallback when no stored image). */
export function qrDataUrl(code: string, size = 512) {
  return QRCode.toDataURL(code, { width: size, margin: 2, errorCorrectionLevel: 'M', color: { dark: INK, light: '#ffffff' } })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = w
    } else line = test
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s+\S*$/, '')}…`
    return kept
  }
  return lines
}

/** Draws a 1080 x 1350 ticket (the app's style) and downloads it as a PNG. */
export async function downloadTicketImage(ticket: MyTicket) {
  const ev = ticket.events!
  const seat = ticket.seats!
  const tier = seat.price_tiers
  await Promise.all([
    document.fonts.load('800 80px "Bricolage Grotesque Variable"'),
    document.fonts.load('700 40px "Plus Jakarta Sans Variable"'),
    document.fonts.load('700 30px "Space Mono"'),
  ])

  const W = 1080
  const H = 1350
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  // Paper with the dot grid.
  ctx.fillStyle = CREAM
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(17,17,17,0.13)'
  for (let x = 12; x < W; x += 30) for (let y = 12; y < H; y += 30) ctx.fillRect(x, y, 3, 3)

  // The ticket: hard shadow, then the slab. Everything below is laid out top-down from measured
  // positions, so a two-line title can never run into the seat line.
  const X = 70
  const Y = 80
  const TW = W - 140
  const TH = H - 160
  const bottom = Y + TH
  const left = X + 60

  ctx.font = '800 68px "Bricolage Grotesque Variable", sans-serif'
  const titleLines = wrap(ctx, ev.title, TW - 120, 2)
  const titleTop = Y + 150
  const infoTop = titleTop + (titleLines.length - 1) * 76 + 66
  const seatBase = infoTop + 46 + 108
  const bandBottom = seatBase + 52

  ctx.fillStyle = INK
  roundRect(ctx, X + 14, Y + 14, TW, TH, 40)
  ctx.fill()
  ctx.fillStyle = PAPER
  roundRect(ctx, X, Y, TW, TH, 40)
  ctx.fill()
  ctx.save()
  roundRect(ctx, X, Y, TW, TH, 40)
  ctx.clip()
  ctx.fillStyle = TIER_HEX[tier?.color ?? 'lemon'] ?? TIER_HEX.lemon
  ctx.fillRect(X, Y, TW, bandBottom - Y)
  ctx.restore()
  ctx.lineWidth = 6
  ctx.strokeStyle = INK
  roundRect(ctx, X, Y, TW, TH, 40)
  ctx.stroke()

  ctx.fillStyle = INK
  ctx.font = '700 28px "Space Mono", monospace'
  ctx.fillText('SEATSYNC · ADMIT ONE', left, Y + 80)
  ctx.font = '800 68px "Bricolage Grotesque Variable", sans-serif'
  titleLines.forEach((l, i) => ctx.fillText(l, left, titleTop + i * 76))
  ctx.font = '700 32px "Plus Jakarta Sans Variable", sans-serif'
  ctx.fillText(`${formatLongDate(ev.starts_at)} · ${formatTime(ev.starts_at)}`, left, infoTop)
  ctx.fillText(wrap(ctx, `${ev.venue}, ${ev.city}`, TW - 120, 1)[0], left, infoTop + 46)
  ctx.font = '800 88px "Bricolage Grotesque Variable", sans-serif'
  ctx.fillText(`ROW ${seat.row_label} · SEAT ${seat.seat_number}`, left, seatBase)

  // Perforation with punched notches.
  ctx.lineWidth = 6
  ctx.setLineDash([18, 16])
  ctx.beginPath()
  ctx.moveTo(X + 40, bandBottom)
  ctx.lineTo(X + TW - 40, bandBottom)
  ctx.stroke()
  ctx.setLineDash([])
  for (const nx of [X, X + TW]) {
    ctx.fillStyle = CREAM
    ctx.beginPath()
    ctx.arc(nx, bandBottom, 34, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  // QR + caption, centred in the space left under the perforation.
  const footer = 30 + 50
  const room = bottom - bandBottom - 60 - footer
  const size = Math.min(500, room - 32)
  const qy = bandBottom + 50 + Math.max(0, (room - 32 - size) / 2) + 16
  const qx = X + (TW - size) / 2
  const qr = new Image()
  qr.src = await qrDataUrl(ticket.code, 900)
  await qr.decode()
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, qx - 16, qy - 16, size + 32, size + 32, 28)
  ctx.fill()
  ctx.stroke()
  ctx.drawImage(qr, qx, qy, size, size)

  ctx.fillStyle = INK
  ctx.font = '700 28px "Space Mono", monospace'
  ctx.textAlign = 'center'
  const price = tier ? (tier.price_paise === 0 ? 'Free' : formatPaise(tier.price_paise)) : ''
  ctx.fillText(`${tier?.name ?? ''} ${price}  ·  #${ticket.code.slice(0, 8).toUpperCase()}`, W / 2, bottom - 50)

  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
  if (!blob) throw new Error('Could not draw the ticket')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `seatsync-${ev.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-row-${seat.row_label}-seat-${seat.seat_number}.png`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
