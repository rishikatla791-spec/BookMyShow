const dateTime = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})
const longDate = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' })
const month = new Intl.DateTimeFormat('en-IN', { month: 'short' })

/** "Sat, 12 Oct, 6:30 pm" in the viewer's time zone. */
export function formatDateTime(iso: string) {
  return dateTime.format(new Date(iso))
}

export function formatLongDate(iso: string) {
  return longDate.format(new Date(iso))
}

export function formatTime(iso: string) {
  return time.format(new Date(iso))
}

/** Parts for the date stamp on event cards: { mon: 'OCT', day: '12' }. */
export function dateStamp(iso: string) {
  const d = new Date(iso)
  return { mon: month.format(d).toUpperCase(), day: String(d.getDate()).padStart(2, '0') }
}

/** Money is stored as integer paise; ₹500 = 50000. */
export function formatPaise(paise: number) {
  const rupees = paise / 100
  return `₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: rupees % 1 === 0 ? 0 : 2 })}`
}

/** ISO string → value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** <input type="datetime-local"> value (local time) → ISO string. */
export function fromLocalInput(value: string) {
  return new Date(value).toISOString()
}
