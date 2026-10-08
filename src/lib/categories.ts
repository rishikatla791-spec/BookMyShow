/** Event categories. M2's events.category check constraint uses the same ids. */
export const CATEGORIES = [
  { id: 'fest', label: 'Fests', tint: 'bg-pink', tilt: -7 },
  { id: 'workshop', label: 'Workshops', tint: 'bg-mint', tilt: 5 },
  { id: 'meetup', label: 'Meetups', tint: 'bg-lilac', tilt: -4 },
  { id: 'hackathon', label: 'Hackathons', tint: 'bg-lemon', tilt: 6 },
  { id: 'concert', label: 'Concerts', tint: 'bg-tangerine', tilt: -5 },
  { id: 'talk', label: 'Talks', tint: 'bg-paper', tilt: 4 },
] as const

export type CategoryId = (typeof CATEGORIES)[number]['id']

export function findCategory(id: string | null) {
  return CATEGORIES.find((c) => c.id === id) ?? null
}
