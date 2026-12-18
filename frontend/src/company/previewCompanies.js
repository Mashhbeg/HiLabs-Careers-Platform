export const previewCompanies = [
  { id: 'primary', name: 'Example Analytics', location: 'Lucknow', domain: 'analytics.example', role: 'Company Admin', destination: 'company', status: 'Active' },
  { id: 'secondary', name: 'Orbit Labs', location: 'Bengaluru', domain: 'orbit.example', role: 'Company HR', destination: 'recruiter', status: 'Active' },
]

export function previewProfile(id, saved) {
  const company = previewCompanies.find(item => item.id === id)
  if (!company) return saved
  const { name, location, domain } = company
  const defaults = { name, location, website: 'https://' + domain }
  const legacy = id === 'secondary'
    ? { name: 'Meridian Data', website: 'https://meridian.example', location: 'Bengaluru' }
    : { name: 'Northstar Analytics', website: 'https://northstar.example', location: 'Pune' }
  const profile = { ...defaults, ...saved }
  // Replace the old sample identity without overwriting custom company details.
  if (saved?.name === legacy.name && saved.website === legacy.website) {
    Object.assign(profile, defaults, { location: saved.location === legacy.location ? location : profile.location })
  }
  return profile
}
