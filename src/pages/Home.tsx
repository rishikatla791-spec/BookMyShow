export function Home() {
  return (
    <section>
      <h1 className="text-3xl sm:text-4xl">Events</h1>
      <div className="card mt-8 grid min-h-64 place-items-center p-10 text-center">
        <div>
          <svg viewBox="0 0 48 48" className="mx-auto mb-4 h-12 w-12 text-action" aria-hidden="true">
            <path
              fill="currentColor"
              opacity="0.2"
              d="M6 14a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v5a5 5 0 0 0 0 10v5a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4v-5a5 5 0 0 0 0-10z"
            />
            <path stroke="currentColor" strokeWidth="2" strokeDasharray="2.5 3" d="M31 13v22" />
          </svg>
          <p className="font-bold">No events yet</p>
        </div>
      </div>
    </section>
  )
}
