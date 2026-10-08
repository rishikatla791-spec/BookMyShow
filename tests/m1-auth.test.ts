// M1 "done when": signing up creates a profiles row with role attendee,
// and you cannot change your own role from the browser console.
import { describe, expect, it } from 'vitest'
import { API_URL, browserClient, serviceClient, signUp } from './helpers.ts'

// 1x1 transparent PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

describe('M1: sign-up creates a profile', () => {
  it('creates an attendee profile carrying the name given at sign-up', async () => {
    const user = await signUp({ full_name: 'Asha Rao' })
    const { data, error } = await user.client.from('profiles').select('*').eq('id', user.id).single()
    expect(error).toBeNull()
    expect(data).toMatchObject({ id: user.id, full_name: 'Asha Rao', role: 'attendee', avatar_url: null })
  })

  it('ignores a role smuggled into sign-up metadata', async () => {
    const user = await signUp({ full_name: 'Sneaky', role: 'admin' })
    const { data } = await user.client.from('profiles').select('role').eq('id', user.id).single()
    expect(data?.role).toBe('attendee')
  })

  it('drops an avatar_url from metadata that is not an http(s) URL', async () => {
    const user = await signUp({ avatar_url: 'javascript:alert(1)' })
    const { data } = await user.client.from('profiles').select('avatar_url').eq('id', user.id).single()
    expect(data?.avatar_url).toBeNull()
  })
})

describe('M1: a user cannot change their own role', () => {
  it('rejects update profiles set role = admin with a permission error', async () => {
    const user = await signUp()
    const { error } = await user.client.from('profiles').update({ role: 'admin' }).eq('id', user.id)
    expect(error?.code).toBe('42501') // insufficient_privilege: column-level grant, not RLS
    const { data } = await user.client.from('profiles').select('role').eq('id', user.id).single()
    expect(data?.role).toBe('attendee')
  })

  it('rejects the same change when it is bundled with an allowed column', async () => {
    const user = await signUp()
    const { error } = await user.client
      .from('profiles')
      .update({ full_name: 'Still me', role: 'organizer' })
      .eq('id', user.id)
    expect(error?.code).toBe('42501')
  })

  it('rejects an upsert that tries to write the role', async () => {
    const user = await signUp()
    const { error } = await user.client.from('profiles').upsert({ id: user.id, role: 'admin' })
    expect(error).not.toBeNull()
  })

  it('does not expose the role helpers as RPCs', async () => {
    const user = await signUp()
    const { error } = await user.client.rpc('is_admin' as never)
    expect(error).not.toBeNull()
  })

  it('lets a user change their own name', async () => {
    const user = await signUp({ full_name: 'Old Name' })
    const { data, error } = await user.client
      .from('profiles')
      .update({ full_name: 'New Name' })
      .eq('id', user.id)
      .select('full_name')
      .single()
    expect(error).toBeNull()
    expect(data?.full_name).toBe('New Name')
  })
})

describe('M1: profile RLS', () => {
  it("cannot read or edit someone else's profile", async () => {
    const a = await signUp({ full_name: 'A' })
    const b = await signUp({ full_name: 'B' })

    const read = await a.client.from('profiles').select('id').eq('id', b.id)
    expect(read.data).toEqual([])

    const write = await a.client.from('profiles').update({ full_name: 'hacked' }).eq('id', b.id).select()
    expect(write.data).toEqual([]) // RLS filters the row out: zero rows updated

    const { data } = await serviceClient().from('profiles').select('full_name').eq('id', b.id).single()
    expect(data?.full_name).toBe('B')
  })

  it('cannot insert or delete profile rows', async () => {
    const user = await signUp()
    const insert = await user.client.from('profiles').insert({ id: crypto.randomUUID() })
    expect(insert.error?.code).toBe('42501')
    const del = await user.client.from('profiles').delete().eq('id', user.id)
    expect(del.error?.code).toBe('42501')
  })

  it('signed-out visitors cannot read profiles', async () => {
    await signUp()
    const { data, error } = await browserClient().from('profiles').select('id')
    expect(error?.code).toBe('42501') // anon has no grant on profiles at all
    expect(data).toBeNull()
  })

  it('an admin reads every profile but still cannot write roles directly', async () => {
    const admin = await signUp()
    const other = await signUp({ full_name: 'Visible to admin' })
    await serviceClient().from('profiles').update({ role: 'admin' }).eq('id', admin.id).throwOnError()

    const { data } = await admin.client.from('profiles').select('full_name').eq('id', other.id).single()
    expect(data?.full_name).toBe('Visible to admin')

    const { error } = await admin.client.from('profiles').update({ role: 'organizer' }).eq('id', other.id)
    expect(error?.code).toBe('42501')
  })

  it('records role changes in the audit log, readable only by admins', async () => {
    const admin = await signUp()
    const user = await signUp()
    const service = serviceClient()
    await service.from('profiles').update({ role: 'admin' }).eq('id', admin.id).throwOnError()
    await service.from('profiles').update({ role: 'organizer' }).eq('id', user.id).throwOnError()

    const asAdmin = await admin.client.from('audit_log').select('action, details').eq('entity_id', user.id)
    expect(asAdmin.data).toEqual([{ action: 'profile.role_changed', details: { from: 'attendee', to: 'organizer' } }])

    const asUser = await user.client.from('audit_log').select('id')
    expect(asUser.data).toEqual([])
  })
})

describe('M1: avatars bucket', () => {
  it('lets a user upload to their own folder and serves it publicly', async () => {
    const user = await signUp()
    const path = `${user.id}/avatar.png`
    const { error } = await user.client.storage.from('avatars').upload(path, PNG, { contentType: 'image/png', upsert: true })
    expect(error).toBeNull()
    // upsert again (replace) must also work
    const again = await user.client.storage.from('avatars').upload(path, PNG, { contentType: 'image/png', upsert: true })
    expect(again.error).toBeNull()

    const res = await fetch(`${API_URL}/storage/v1/object/public/avatars/${path}`)
    expect(res.status).toBe(200)
  })

  it("rejects uploads into another user's folder", async () => {
    const a = await signUp()
    const b = await signUp()
    const { error } = await a.client.storage.from('avatars').upload(`${b.id}/avatar.png`, PNG, { contentType: 'image/png' })
    expect(error).not.toBeNull()
  })
})
