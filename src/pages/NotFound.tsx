import { Link } from 'react-router'
import { Roll } from '../components/Roll'
import { TicketStub } from '../components/TicketStub'

export function NotFound() {
  return (
    <div className="mx-auto grid max-w-md place-items-center gap-8 py-10 text-center">
      <TicketStub face className="w-full max-w-[300px] -rotate-6" fill="var(--lilac)" row="4" seat="404" />
      <h1 className="text-[3.25rem]">Wrong row</h1>
      <Link to="/" className="btn btn-primary">
        <Roll>Back to events</Roll>
      </Link>
    </div>
  )
}
