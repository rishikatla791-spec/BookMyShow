import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../auth/context'
import { FormError } from '../components/AuthCard'
import { Avatar } from '../components/Avatar'
import { squareThumbnail } from '../lib/image'
import { supabase } from '../lib/supabase'

const ROLE_LABEL = { attendee: 'Attendee', organizer: 'Organizer', admin: 'Admin' } as const

export function Profile() {
  const { session, profile, profileLoading, refreshProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const fileInput = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (profileLoading || !session) {
    return (
      <div className="mx-auto grid max-w-xl gap-4" aria-busy="true">
        <div className="skeleton h-9 w-36" />
        <div className="skeleton h-80" />
      </div>
    )
  }

  const userId = session.user.id

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fullName = String(new FormData(e.currentTarget).get('full_name')).trim()
    setSaving(true)
    setSaved(false)
    setError(null)
    // Only full_name and avatar_url are writable by the user (column-level grant).
    const { error } = await supabase.from('profiles').update({ full_name: fullName || null }).eq('id', userId)
    setSaving(false)
    if (error) return setError(error.message)
    setSaved(true)
    await refreshProfile()
  }

  async function onPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    setError(null)
    try {
      const blob = await squareThumbnail(file)
      const ext = blob.type === 'image/webp' ? 'webp' : 'png'
      const path = `${userId}/avatar.${ext}` // the storage policy only allows our own folder
      const upload = await supabase.storage
        .from('avatars')
        .upload(path, blob, { upsert: true, contentType: blob.type, cacheControl: '3600' })
      if (upload.error) throw upload.error
      const { publicUrl } = supabase.storage.from('avatars').getPublicUrl(path).data
      const { error } = await supabase
        .from('profiles')
        .update({ avatar_url: `${publicUrl}?v=${Date.now()}` }) // bust the CDN cache on replace
        .eq('id', userId)
      if (error) throw error
      await refreshProfile()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  async function onSignOut() {
    await signOut()
    navigate('/', { replace: true })
  }

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-6 text-3xl">Profile</h1>
      <div className="card p-6 sm:p-8">
        <div className="mb-8 flex items-center gap-5">
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={uploading}
            className="group relative rounded-full"
            aria-label="Change photo"
          >
            <Avatar url={profile?.avatar_url} name={profile?.full_name} size={88} />
            <span
              className={`absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white transition-opacity ${
                uploading ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
              }`}
            >
              {uploading ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M4 8h3l2-3h6l2 3h3v11H4z" strokeLinejoin="round" />
                  <circle cx="12" cy="13" r="3.5" />
                </svg>
              )}
            </span>
          </button>
          <div className="min-w-0">
            <p className="truncate text-lg font-extrabold">{profile?.full_name ?? 'No name yet'}</p>
            <span className="mt-1 inline-block rounded-full bg-action-soft px-2.5 py-0.5 text-xs font-bold text-action">
              {profile ? ROLE_LABEL[profile.role] : 'Attendee'}
            </span>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={onPhoto}
          />
        </div>

        <form onSubmit={onSave} className="grid gap-4">
          <label className="field">
            <span>Name</span>
            <input
              className="input"
              name="full_name"
              defaultValue={profile?.full_name ?? ''}
              key={profile?.updated_at}
              autoComplete="name"
              maxLength={80}
            />
          </label>
          <label className="field">
            <span>Email</span>
            <input className="input" value={session.user.email ?? ''} readOnly />
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button className="btn btn-primary" disabled={saving}>
              {saving && <span className="spinner" aria-hidden="true" />}
              Save
            </button>
            {saved && (
              <span role="status" className="text-sm font-semibold text-success">
                Saved
              </span>
            )}
            <button type="button" className="btn btn-quiet ml-auto" onClick={onSignOut}>
              Sign out
            </button>
          </div>
          {error && <FormError message={error} />}
        </form>
      </div>
    </div>
  )
}
