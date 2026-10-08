import { useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { useAuth } from '../../auth/context'
import { FormError } from '../../components/AuthCard'
import { Folder } from '../../components/Folder'
import { Roll } from '../../components/Roll'
import { SeatLegend, SeatMap } from '../../components/SeatMap'
import { editorTabs, useEvent } from '../../lib/eventHooks'
import { formatPaise } from '../../lib/format'
import { groupRows, loadSeatMap, rowLabel, TIER_COLORS, type Seat, type Tier, type TierColor } from '../../lib/seats'
import { supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/useAsync'
import { useNow } from '../../lib/useNow'
import { EditorHeader, NotYours } from './EventEditor'

type DraftTier = { key: string; name: string; rupees: string; color: TierColor }
type DraftRow = { label: string; seats: number; tierKey: string }

let keySeq = 0
const newKey = () => `t${++keySeq}`

function defaults(): { tiers: DraftTier[]; rows: DraftRow[] } {
  const gold = { key: newKey(), name: 'Gold', rupees: '500', color: 'lemon' as const }
  const silver = { key: newKey(), name: 'Silver', rupees: '300', color: 'lilac' as const }
  return {
    tiers: [gold, silver],
    rows: Array.from({ length: 10 }, (_, i) => ({ label: rowLabel(i), seats: 20, tierKey: i < 3 ? gold.key : silver.key })),
  }
}

function fromSaved(tiers: Tier[], seats: Seat[]) {
  if (!tiers.length || !seats.length) return defaults()
  const draftTiers = tiers.map((t) => ({ key: newKey(), name: t.name, rupees: String(t.price_paise / 100), color: t.color }))
  const keyById = new Map(tiers.map((t, i) => [t.id, draftTiers[i].key]))
  const rows = groupRows(seats).map((r) => ({ label: r.label, seats: r.seats.length, tierKey: keyById.get(r.seats[0].tier_id)! }))
  return { tiers: draftTiers, rows }
}

export function SeatMapEditor() {
  const { id } = useParams()
  const { session } = useAuth()
  const event = useEvent(id)
  const map = useAsync(() => loadSeatMap(id!), [id])

  if ((event.loading && !event.data) || (map.loading && !map.data)) {
    return <div className="skeleton h-[600px]" aria-busy="true" />
  }
  if (!event.data || event.data.organizer_id !== session?.user.id) return <NotYours />

  return (
    <section className="mx-auto max-w-5xl">
      <EditorHeader event={event.data} onChange={event.reload} refreshKey={map.data?.seats.length} />
      <Folder tabs={editorTabs(id, 'seats')}>
        <Builder
          key={id} // fresh draft per event; a save keeps the draft (it now matches the server)
          eventId={id!}
          locked={Boolean(event.data.first_sale_at) || event.data.status === 'cancelled'}
          initial={fromSaved(map.data?.tiers ?? [], map.data?.seats ?? [])}
          onSaved={map.reload}
        />
      </Folder>
    </section>
  )
}

function Builder({ eventId, locked, initial, onSaved }: { eventId: string; locked: boolean; initial: ReturnType<typeof defaults>; onSaved: () => void }) {
  const [tiers, setTiers] = useState(initial.tiers)
  const [rows, setRows] = useState(initial.rows)
  const [layout, setLayout] = useState({ rows: initial.rows.length, seats: initial.rows[0]?.seats ?? 20 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const now = useNow()

  const totalSeats = rows.reduce((n, r) => n + r.seats, 0)
  const potential = rows.reduce((sum, r) => {
    const t = tiers.find((x) => x.key === r.tierKey)
    return sum + r.seats * Math.round(Number(t?.rupees || 0) * 100)
  }, 0)

  // Preview uses the same SeatMap component as the public page.
  const preview = useMemo(() => {
    const pTiers = tiers.map((t, i) => ({ id: t.key, event_id: eventId, name: t.name || '?', price_paise: Math.round(Number(t.rupees || 0) * 100), color: t.color, sort: i }))
    const pSeats: Seat[] = rows.flatMap((r) =>
      Array.from({ length: Math.max(0, Math.min(60, r.seats)) }, (_, n) => ({
        id: `${r.label}-${n + 1}`,
        tier_id: r.tierKey,
        row_label: r.label,
        seat_number: n + 1,
        status: 'available' as const,
        held_until: null,
      })),
    )
    return { tiers: pTiers, seats: pSeats }
  }, [tiers, rows, eventId])

  function applyLayout() {
    const count = Math.max(1, Math.min(40, layout.rows))
    const per = Math.max(1, Math.min(60, layout.seats))
    setRows(Array.from({ length: count }, (_, i) => ({ label: rowLabel(i), seats: per, tierKey: rows[i]?.tierKey ?? tiers[tiers.length - 1].key })))
    setSaved(null)
  }

  function updateTier(key: string, patch: Partial<DraftTier>) {
    setTiers((list) => list.map((t) => (t.key === key ? { ...t, ...patch } : t)))
    setSaved(null)
  }

  function removeTier(key: string) {
    const fallback = tiers.find((t) => t.key !== key)!.key
    setTiers((list) => list.filter((t) => t.key !== key))
    setRows((list) => list.map((r) => (r.tierKey === key ? { ...r, tierKey: fallback } : r)))
    setSaved(null)
  }

  async function save() {
    setError(null)
    setSaved(null)
    const unused = tiers.find((t) => !rows.some((r) => r.tierKey === t.key))
    if (unused) return setError(`"${unused.name || 'Unnamed tier'}" has no rows. Pick it for a row below, or remove it.`)
    const badPrice = tiers.find((t) => !/^\d+(\.\d{1,2})?$/.test(t.rupees.trim()))
    if (badPrice) return setError(`Enter a price in rupees for ${badPrice.name || 'every tier'} (0 for free)`)
    setBusy(true)
    const { data, error } = await supabase.rpc('save_seat_map', {
      p_event_id: eventId,
      p_tiers: tiers.map((t) => ({ name: t.name.trim(), price_paise: Math.round(Number(t.rupees) * 100), color: t.color })),
      p_rows: rows.map((r) => ({ label: r.label, seats: r.seats, tier: tiers.find((t) => t.key === r.tierKey)!.name.trim() })),
    })
    setBusy(false)
    if (error) return setError(error.message)
    const res = data as { seats: number; rows: number }
    setSaved(`${res.seats} seats in ${res.rows} rows saved`)
    onSaved()
  }

  return (
    <div className="grid gap-8 p-6 sm:p-9">
      {locked && (
        <p className="rounded-xl border-2 border-ink bg-lemon px-4 py-3 font-bold">Tickets have been sold, so the seat map is locked.</p>
      )}

      <fieldset disabled={locked || busy} className="grid gap-8">
        {/* Tiers */}
        <div className="grid gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-2xl">Price tiers</h2>
            {tiers.length < 8 && (
              <button
                type="button"
                className="btn btn-quiet min-h-9 px-3 text-sm"
                onClick={() => setTiers((l) => [...l, { key: newKey(), name: `Tier ${l.length + 1}`, rupees: '200', color: TIER_COLORS[l.length % TIER_COLORS.length].id }])}
              >
                + Add tier
              </button>
            )}
          </div>
          {tiers.map((t) => (
            <div key={t.key} className="grid gap-3 rounded-2xl border-2 border-ink bg-cream p-3 sm:grid-cols-[1fr_9rem_auto_auto] sm:items-center">
              <div className="flex items-center gap-2">
                <input className="input" aria-label="Tier name" value={t.name} maxLength={40} onChange={(e) => updateTier(t.key, { name: e.target.value })} />
                {!rows.some((r) => r.tierKey === t.key) && <span className="tag shrink-0 bg-lemon">no rows yet</span>}
              </div>
              <label className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-extrabold">₹</span>
                <input className="input pl-8" aria-label="Price in rupees" inputMode="decimal" value={t.rupees} onChange={(e) => updateTier(t.key, { rupees: e.target.value })} />
              </label>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Tier colour">
                {TIER_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={t.color === c.id}
                    aria-label={c.label}
                    onClick={() => updateTier(t.key, { color: c.id })}
                    className={`h-8 w-8 rounded-lg border-2 border-ink ${c.bg} ${t.color === c.id ? 'shadow-hard-sm ring-2 ring-ink ring-offset-2 ring-offset-cream' : ''}`}
                  />
                ))}
              </div>
              {tiers.length > 1 ? (
                <button type="button" className="btn btn-quiet min-h-9 px-3 text-sm" onClick={() => removeTier(t.key)} aria-label={`Remove ${t.name}`}>
                  Remove
                </button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>

        {/* Layout */}
        <div className="grid gap-3">
          <h2 className="text-2xl">Rows</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="field w-28">
              <span>Rows</span>
              <input className="input" type="number" min={1} max={40} value={layout.rows} onChange={(e) => setLayout((l) => ({ ...l, rows: Number(e.target.value) }))} />
            </label>
            <label className="field w-32">
              <span>Seats per row</span>
              <input className="input" type="number" min={1} max={60} value={layout.seats} onChange={(e) => setLayout((l) => ({ ...l, seats: Number(e.target.value) }))} />
            </label>
            <button type="button" className="btn btn-lemon" onClick={applyLayout}>
              <Roll>Apply layout</Roll>
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((r, i) => (
              <div key={r.label} className="flex items-center gap-2 rounded-xl border-2 border-ink bg-paper p-2">
                <span className="w-8 text-center font-mono font-bold">{r.label}</span>
                <input
                  className="input min-h-10 w-20 px-2"
                  type="number"
                  min={1}
                  max={60}
                  aria-label={`Seats in row ${r.label}`}
                  value={r.seats}
                  onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { ...x, seats: Math.max(1, Math.min(60, Number(e.target.value) || 1)) } : x)))}
                />
                <select
                  className="input min-h-10 min-w-0 flex-1 cursor-pointer px-2"
                  aria-label={`Tier for row ${r.label}`}
                  value={r.tierKey}
                  onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { ...x, tierKey: e.target.value } : x)))}
                >
                  {tiers.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.name || 'Unnamed'}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      </fieldset>

      {/* Preview */}
      <div className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-2xl">Preview</h2>
          <p className="font-bold">
            {totalSeats} seats · up to {formatPaise(potential)}
          </p>
        </div>
        <SeatLegend tiers={preview.tiers} seats={preview.seats} now={now} />
        <div className="rounded-2xl border-2 border-ink bg-cream p-4">
          <SeatMap tiers={preview.tiers} seats={preview.seats} now={now} compact />
        </div>
      </div>

      {!locked && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || totalSeats > 2000}>
            {busy && <span className="spinner" aria-hidden="true" />}
            <Roll>Save seat map</Roll>
          </button>
          {totalSeats > 2000 && <span className="font-bold text-danger">At most 2000 seats</span>}
          {saved && (
            <span role="status" className="tag bg-mint">
              {saved}
            </span>
          )}
        </div>
      )}
      {error && <FormError message={error} />}
    </div>
  )
}
