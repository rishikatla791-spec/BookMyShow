import type { FolderTab } from '../components/Folder'
import { supabase } from './supabase'
import { useAsync } from './useAsync'

/** One event by id, as the current viewer is allowed to see it (RLS decides). */
export function useEvent(id: string | undefined) {
  return useAsync(async () => {
    if (!id) return null
    const { data, error } = await supabase.from('events').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    return data
  }, [id])
}

export type EditorTab = 'details' | 'seats' | 'sales'

export function editorTabs(id: string | undefined, active: EditorTab): FolderTab[] {
  if (!id) return [{ label: 'Details', to: '/organizer/events/new', active: true }]
  return [
    { label: 'Details', to: `/organizer/events/${id}`, active: active === 'details', tint: 'bg-lemon' },
    { label: 'Seat map', to: `/organizer/events/${id}/seats`, active: active === 'seats', tint: 'bg-mint' },
    { label: 'Sales', to: `/organizer/events/${id}/sales`, active: active === 'sales', tint: 'bg-pink' },
  ]
}
