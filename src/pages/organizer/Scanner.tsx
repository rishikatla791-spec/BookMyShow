import jsQR from 'jsqr'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../auth/context'
import { useEvent } from '../../lib/eventHooks'
import { formatTime } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { NotYours } from './EventEditor'

type Result = {
  status: 'admitted' | 'already_used' | 'wrong_event' | 'not_found' | 'forbidden' | 'event_cancelled' | 'error'
  holder?: string
  row?: string
  seat?: number
  tier?: string
  checked_in_at?: string
  message?: string
}

const LOOK: Record<Result['status'], { bg: string; title: string }> = {
  admitted: { bg: 'bg-mint', title: 'Admitted' },
  already_used: { bg: 'bg-lemon', title: 'Already used' },
  wrong_event: { bg: 'bg-pink', title: 'Ticket for another event' },
  not_found: { bg: 'bg-pink', title: 'Not a SeatSync ticket' },
  forbidden: { bg: 'bg-danger-soft text-danger', title: 'Not your event' },
  event_cancelled: { bg: 'bg-danger-soft text-danger', title: 'Event cancelled' },
  error: { bg: 'bg-danger-soft text-danger', title: 'Could not check' },
}

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> }
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => Detector
  }
}

/** Point the phone at a ticket QR; check_in() admits each ticket exactly once. */
export function Scanner() {
  const { id } = useParams()
  const { session } = useAuth()
  const event = useEvent(id)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const busy = useRef(false)
  const last = useRef<{ code: string; at: number } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [camera, setCamera] = useState<'starting' | 'on' | 'denied' | 'unavailable'>(() => (navigator.mediaDevices ? 'starting' : 'unavailable'))
  const [admitted, setAdmitted] = useState(0)

  const check = useCallback(
    async (code: string) => {
      if (busy.current || !id) return
      const now = Date.now()
      if (last.current && last.current.code === code && now - last.current.at < 4000) return // same QR still in view
      last.current = { code, at: now }
      busy.current = true
      const { data, error } = await supabase.rpc('check_in', { p_code: code, p_event_id: id })
      const res: Result = error ? { status: 'error', message: error.message } : (data as unknown as Result)
      setResult(res)
      if (res.status === 'admitted') setAdmitted((n) => n + 1)
      navigator.vibrate?.(res.status === 'admitted' ? 80 : [60, 60, 60])
      setTimeout(() => {
        busy.current = false
        setResult(null)
      }, 2400)
    },
    [id],
  )

  useEffect(() => {
    if (!event.data || event.data.organizer_id !== session?.user.id || event.data.status === 'cancelled') return
    let stream: MediaStream | null = null
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null

    async function scanFrame() {
      const v = video.current
      if (stopped || !v) return
      if (!busy.current && v.readyState >= 2) {
        try {
          let code: string | undefined
          if (detector) {
            code = (await detector.detect(v))[0]?.rawValue
          } else {
            const c = (canvas.current ??= document.createElement('canvas'))
            const w = 480
            const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360
            c.width = w
            c.height = h
            const ctx = c.getContext('2d', { willReadFrequently: true })!
            ctx.drawImage(v, 0, 0, w, h)
            code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data
          }
          if (code) void check(code)
        } catch {
          // a frame that fails to decode is just skipped
        }
      }
      timer = setTimeout(scanFrame, 180)
    }

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop())
        stream = s
        if (video.current) {
          video.current.srcObject = s
          await video.current.play().catch(() => {})
        }
        setCamera('on')
        scanFrame()
      })
      .catch((e: DOMException) => setCamera(e?.name === 'NotAllowedError' ? 'denied' : 'unavailable'))

    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [event.data, session?.user.id, check])

  if (event.loading && !event.data) return <div className="skeleton h-[600px]" aria-busy="true" />
  if (!event.data || event.data.organizer_id !== session?.user.id) return <NotYours />

  function onManual(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const input = e.currentTarget.elements.namedItem('code') as HTMLInputElement
    last.current = null
    void check(input.value.trim())
    input.value = ''
  }

  const look = result ? LOOK[result.status] : null

  return (
    <section className="mx-auto grid max-w-xl gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to={`/organizer/events/${id}/sales`} className="tag bg-paper hover:bg-lemon">
          ← Sales
        </Link>
        <span className="tag bg-mint">{admitted} admitted</span>
      </div>
      <h1 className="text-[2.5rem] leading-none break-words sm:text-[3.25rem]">{event.data.title}</h1>

      {event.data.status === 'cancelled' ? (
        <p className="rounded-xl border-2 border-ink bg-danger-soft px-4 py-3 font-bold text-danger">This event was cancelled; tickets cannot be checked in.</p>
      ) : (
        <div className="slab relative aspect-square overflow-hidden bg-ink">
          <video ref={video} muted playsInline className="h-full w-full object-cover" aria-label="Camera" />
          {/* Viewfinder */}
          <span className="pointer-events-none absolute inset-[18%] rounded-3xl border-4 border-dashed border-lemon" aria-hidden="true" />
          {camera !== 'on' && (
            <p className="absolute inset-0 grid place-items-center p-6 text-center font-bold text-cream">
              {camera === 'starting' ? 'Starting camera…' : camera === 'denied' ? 'Camera access was blocked. Allow it in the browser, or type the code below.' : 'No camera here. Type the code below.'}
            </p>
          )}
          {result && look && (
            <div role="status" className={`enter absolute inset-3 grid place-content-center gap-2 rounded-2xl border-2 border-ink p-6 text-center shadow-hard ${look.bg}`}>
              <p className="font-display text-4xl font-extrabold tracking-tight">{look.title}</p>
              {result.row && (
                <p className="text-xl font-extrabold">
                  Row {result.row} · Seat {result.seat} · {result.tier}
                </p>
              )}
              {result.holder && <p className="text-lg font-bold">{result.holder}</p>}
              {result.status === 'already_used' && result.checked_in_at && <p className="font-bold">Scanned at {formatTime(result.checked_in_at)}</p>}
              {result.message && <p className="font-bold">{result.message}</p>}
            </div>
          )}
        </div>
      )}

      <form onSubmit={onManual} className="flex gap-2">
        <input className="input" name="code" placeholder="Or type the ticket code" aria-label="Ticket code" autoComplete="off" />
        <button className="btn btn-quiet">Check</button>
      </form>
    </section>
  )
}
