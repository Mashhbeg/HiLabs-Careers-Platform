export const overrideStorageKey = 'hilabs:admin:override-requests'

export function readOverrideRequests() {
  const saved = JSON.parse(localStorage.getItem(overrideStorageKey) || '[]')
  if (!Array.isArray(saved)) throw new Error('Saved override requests could not be read.')
  return saved
}
