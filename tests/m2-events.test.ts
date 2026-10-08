// M2 "done when": an attendee gets an RLS error trying to create an event; an approved organizer
// can; nobody sees draft events except their owner.
import { describe, expect, it } from 'vitest'
import { browserClient, inDays, makeAdmin, makeOrganizer, publishWithSeats, sampleEvent, serviceClient, signUp } from './helpers.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

describe('M2: organizer requests', () => {
  it('an attendee can request access once; an admin approves and the role changes', async () => {
    const admin = await makeAdmin()
    const user = await signUp({ full_name: 'Priya' })

    const { data: req, error } = await user.client.rpc('request_organizer', { p_org_name: 'Robotics Club', p_note: 'We run Botwars' })
    expect(error).toBeNull()
    expect(req).toMatchObject({ status: 'pending', org_name: 'Robotics Club' })

    const again = await user.client.rpc('request_organizer', { p_org_name: 'Robotics Club' })
    expect(again.error?.message).toMatch(/already have a request/)

    const list = await admin.client.rpc('admin_organizer_requests', { p_status: 'pending' })
    expect(list.data?.find((r) => r.id === req!.id)).toMatchObject({ email: user.email, full_name: 'Priya' })

    const reviewed = await admin.client.rpc('review_organizer_request', { p_request_id: req!.id, p_approve: true })
    expect(reviewed.data?.status).toBe('approved')

    const { data: profile } = await user.client.from('profiles').select('role, org_name').eq('id', user.id).single()
    expect(profile).toEqual({ role: 'organizer', org_name: 'Robotics Club' })

    const twice = await admin.client.rpc('review_organizer_request', { p_request_id: req!.id, p_approve: true })
    expect(twice.error?.message).toMatch(/already reviewed/)

    const audit = await admin.client.from('audit_log').select('action').eq('entity_id', req!.id)
    expect(audit.data?.map((a) => a.action).sort()).toEqual(['organizer_request.approved', 'organizer_request.created'])
  })

  it('only admins can review or list requests', async () => {
    const user = await signUp()
    const other = await signUp()
    const { data: req } = await user.client.rpc('request_organizer', { p_org_name: 'Chess Club' })

    const review = await other.client.rpc('review_organizer_request', { p_request_id: req!.id, p_approve: true })
    expect(review.error?.code).toBe('42501')
    const selfReview = await user.client.rpc('review_organizer_request', { p_request_id: req!.id, p_approve: true })
    expect(selfReview.error?.code).toBe('42501')
    const list = await other.client.rpc('admin_organizer_requests', {})
    expect(list.error?.code).toBe('42501')

    const { data } = await user.client.from('profiles').select('role').eq('id', user.id).single()
    expect(data?.role).toBe('attendee')
  })

  it('a rejected user can ask again; requests are private to their owner', async () => {
    const admin = await makeAdmin()
    const user = await signUp()
    const stranger = await signUp()
    const { data: req } = await user.client.rpc('request_organizer', { p_org_name: 'Drama Club' })

    const peek = await stranger.client.from('organizer_requests').select('id').eq('id', req!.id)
    expect(peek.data).toEqual([])

    await admin.client.rpc('review_organizer_request', { p_request_id: req!.id, p_approve: false })
    const { data: profile } = await user.client.from('profiles').select('role').eq('id', user.id).single()
    expect(profile?.role).toBe('attendee')

    const retry = await user.client.rpc('request_organizer', { p_org_name: 'Drama Club' })
    expect(retry.error).toBeNull()
  })

  it('requests cannot be written directly, and organizers cannot request again', async () => {
    const organizer = await makeOrganizer()
    const insert = await organizer.client.from('organizer_requests').insert({ user_id: organizer.id, org_name: 'x' } as never)
    expect(insert.error?.code).toBe('42501')
    const again = await organizer.client.rpc('request_organizer', { p_org_name: 'Second Club' })
    expect(again.error?.message).toMatch(/already host/)
  })
})

describe('M2: creating events', () => {
  it('an attendee gets an RLS error trying to create an event', async () => {
    const attendee = await signUp()
    const { error } = await attendee.client.from('events').insert(sampleEvent())
    expect(error?.code).toBe('42501')
    expect(error?.message).toMatch(/row-level security/)
  })

  it('an approved organizer can, and the event is theirs', async () => {
    const organizer = await makeOrganizer()
    const { data, error } = await organizer.client.from('events').insert(sampleEvent()).select().single()
    expect(error).toBeNull()
    expect(data).toMatchObject({ organizer_id: organizer.id, status: 'draft', title: 'Spring Fest 2027' })
  })

  it("nobody can create an event in someone else's name", async () => {
    const organizer = await makeOrganizer()
    const victim = await makeOrganizer()
    const { error } = await organizer.client.from('events').insert({ ...sampleEvent(), organizer_id: victim.id } as never)
    expect(error?.code).toBe('42501') // organizer_id has no insert grant
  })

  it('new events start as drafts in the future', async () => {
    const organizer = await makeOrganizer()
    const published = await organizer.client.from('events').insert({ ...sampleEvent(), status: 'published' } as never)
    expect(published.error?.code).toBe('42501') // status is not insertable
    const past = await organizer.client.from('events').insert(sampleEvent({ starts_at: inDays(-1) }))
    expect(past.error?.message).toMatch(/future/)
    const badCategory = await organizer.client.from('events').insert(sampleEvent({ category: 'rave' }))
    expect(badCategory.error?.code).toBe('23514')
  })
})

describe('M2: who sees what', () => {
  it('nobody sees draft events except their owner (and admins)', async () => {
    const admin = await makeAdmin()
    const organizer = await makeOrganizer(admin)
    const otherOrganizer = await makeOrganizer(admin)
    const attendee = await signUp()
    const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()

    for (const client of [attendee.client, otherOrganizer.client, browserClient()]) {
      const { data } = await client.from('events').select('id').eq('id', ev!.id)
      expect(data).toEqual([])
    }
    const own = await organizer.client.from('events').select('id').eq('id', ev!.id)
    expect(own.data).toHaveLength(1)
    const asAdmin = await admin.client.from('events').select('id').eq('id', ev!.id)
    expect(asAdmin.data).toHaveLength(1)

    await publishWithSeats(organizer.client, ev!.id)
    const publicView = await browserClient().from('events').select('id, published_at').eq('id', ev!.id).single()
    expect(publicView.data?.published_at).not.toBeNull()
  })

  it("organizers cannot edit or delete someone else's event", async () => {
    const owner = await makeOrganizer()
    const other = await makeOrganizer()
    const { data: ev } = await owner.client.from('events').insert(sampleEvent()).select().single()
    await publishWithSeats(owner.client, ev!.id)

    const edit = await other.client.from('events').update({ title: 'Hijacked' }).eq('id', ev!.id).select()
    expect(edit.data).toEqual([])
    const del = await other.client.from('events').delete().eq('id', ev!.id).select()
    expect(del.data).toEqual([])
    const { data } = await serviceClient().from('events').select('title').eq('id', ev!.id).single()
    expect(data?.title).toBe('Spring Fest 2027')
  })

  it('full-text search finds published events by title, venue and description', async () => {
    const organizer = await makeOrganizer()
    const unique = `Zyxquark${Date.now()}`
    const { data: ev } = await organizer.client
      .from('events')
      .insert(sampleEvent({ title: `${unique} Robotics Workshop`, category: 'workshop' }))
      .select()
      .single()
    await publishWithSeats(organizer.client, ev!.id)

    const byTitle = await browserClient().from('events').select('id').textSearch('fts', `${unique.toLowerCase()}:*`)
    expect(byTitle.data?.map((e) => e.id)).toEqual([ev!.id])
    const byWord = await browserClient().from('events').select('id').textSearch('fts', 'robotic:* & auditorium:*').eq('id', ev!.id)
    expect(byWord.data).toHaveLength(1)
  })
})

describe('M2: status rules', () => {
  it('publishing, unpublishing and the cancel guard', async () => {
    const organizer = await makeOrganizer()
    const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()

    const noSeats = await organizer.client.from('events').update({ status: 'published' }).eq('id', ev!.id)
    expect(noSeats.error?.message).toMatch(/seat map/)
    await publishWithSeats(organizer.client, ev!.id)
    const pub = await organizer.client.from('events').select('status').eq('id', ev!.id).single()
    expect(pub.data?.status).toBe('published')
    const unpub = await organizer.client.from('events').update({ status: 'draft' }).eq('id', ev!.id).select().single()
    expect(unpub.data).toMatchObject({ status: 'draft', published_at: null })

    const cancel = await organizer.client.from('events').update({ status: 'cancelled' }).eq('id', ev!.id)
    expect(cancel.error?.message).toMatch(/cancel_event/)
  })

  it('details are locked after the first sale', async () => {
    const organizer = await makeOrganizer()
    const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
    await organizer.client.rpc('save_seat_map', { p_event_id: ev!.id, p_tiers: [{ name: 'GA', price_paise: 0 }], p_rows: [{ label: 'A', seats: 2, tier: 'GA' }] })
    await serviceClient().from('events').update({ first_sale_at: new Date().toISOString() }).eq('id', ev!.id).throwOnError()

    const edit = await organizer.client.from('events').update({ title: 'Renamed' }).eq('id', ev!.id)
    expect(edit.error?.message).toMatch(/locked/)
    const del = await organizer.client.from('events').delete().eq('id', ev!.id).select()
    expect(del.data).toEqual([])
    // Status changes are still allowed (take it off sale).
    const pub = await organizer.client.from('events').update({ status: 'published' }).eq('id', ev!.id)
    expect(pub.error).toBeNull()
  })

  it('admins can unpublish any event; others cannot', async () => {
    const admin = await makeAdmin()
    const organizer = await makeOrganizer(admin)
    const attendee = await signUp()
    const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
    await publishWithSeats(organizer.client, ev!.id)

    const denied = await attendee.client.rpc('admin_unpublish_event', { p_event_id: ev!.id })
    expect(denied.error?.code).toBe('42501')
    const ok = await admin.client.rpc('admin_unpublish_event', { p_event_id: ev!.id })
    expect(ok.data?.status).toBe('draft')
    const hidden = await browserClient().from('events').select('id').eq('id', ev!.id)
    expect(hidden.data).toEqual([])
  })
})

describe('M2: banners bucket', () => {
  it('organizers upload into their own folder; attendees and strangers cannot', async () => {
    const organizer = await makeOrganizer()
    const other = await makeOrganizer()
    const attendee = await signUp()
    const opts = { contentType: 'image/png', upsert: true }

    const own = await organizer.client.storage.from('banners').upload(`${organizer.id}/e1/banner.png`, PNG, opts)
    expect(own.error).toBeNull()
    const foreign = await other.client.storage.from('banners').upload(`${organizer.id}/e1/banner.png`, PNG, opts)
    expect(foreign.error).not.toBeNull()
    const asAttendee = await attendee.client.storage.from('banners').upload(`${attendee.id}/e1/banner.png`, PNG, opts)
    expect(asAttendee.error).not.toBeNull()

    const { data: ev, error } = await organizer.client
      .from('events')
      .insert(sampleEvent({ banner_path: `${other.id}/e1/banner.png` }))
      .select()
      .single()
    expect(ev).toBeNull()
    expect(error?.code).toBe('23514') // banner_path must sit in the organizer's own folder
  })
})

describe('M2: trusted writers', () => {
  it('the service role (Edge Functions, scripts) can write events on any connection', async () => {
    const organizer = await makeOrganizer()
    const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
    // Several parallel writes land on different pooled connections, including fresh ones.
    const writes = await Promise.all(
      Array.from({ length: 6 }, () => serviceClient().from('events').update({ first_sale_at: null }).eq('id', ev!.id)),
    )
    expect(writes.map((w) => w.error)).toEqual(Array(6).fill(null))
    const insert = await serviceClient()
      .from('events')
      .insert({ ...sampleEvent(), organizer_id: organizer.id, status: 'published' })
      .select('status')
      .single()
    expect(insert.error).toBeNull()
  })
})
