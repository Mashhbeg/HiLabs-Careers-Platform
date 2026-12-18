import HiLabsHrCreatePartner from './HiLabsHrCreatePartner.jsx'
import { useState } from 'react'

import { registeredCompanies, reviewCompany } from '../company-onboarding/onboarding.js'

const sampleCompanies = [
  { id: 'example-analytics', name: 'Example Analytics', location: 'Lucknow', status: 'Active', contact: 'careers@analytics.example', website: 'https://analytics.example', summary: 'Data analytics and reporting services.', verification: 'Approved', jobs: 2 },
  { id: 'example-systems', name: 'Example Systems', location: 'Bengaluru', status: 'In review', contact: 'careers@systems.example', website: 'https://systems.example', summary: 'Software development and infrastructure services.', verification: 'Pending review', jobs: 0 },
]

const reviewKey = 'hilabs:hr:sample-company-reviews'

function readReviews() {
  try {
    const saved = JSON.parse(localStorage.getItem(reviewKey))
    return Object.fromEntries(sampleCompanies.flatMap(({ id }) => {
      const review = saved?.[id]
      return review && ['Active', 'Rejected'].includes(review.status) && typeof review.reason === 'string'
        ? [[id, review]] : []
    }))
  } catch {
    return {}
  }
}

export default function HiLabsHrCompanies({ showSample, creating, createHref }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [reviews, setReviews] = useState(readReviews)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [registered, setRegistered] = useState(() => {
    try { return registeredCompanies() } catch { return null }
  })
  const samples = showSample ? sampleCompanies.map((company) => {
    const review = reviews[company.id]
    return review ? { ...company, status: review.status, verification: review.status === 'Active' ? 'Approved' : 'Rejected' } : company
  }) : []
  const companies = [...(registered || []), ...samples]
  const selected = companies.find((company) => company.id === selectedId)
  const matches = companies.filter((company) => (
    (!status || company.status === status)
    && `${company.name} ${company.location}`.toLowerCase().includes(search.trim().toLowerCase())
  ))

  function saveReview(event) {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    const reason = form.get('reason').trim()
    if (reason.length < 10) return setError('Enter a reason of at least 10 characters.')
    const decision = form.get('decision')
    const checks = ['website', 'contact'].filter((name) => form.has(name))
    if (decision === 'Active' && checks.length < 2) return setError('Complete both verification checks before approval.')
    const latest = readReviews()
    if (latest[selected.id]) return setError('A decision is already saved for this company. Reopen the page to see it.')
    const next = { ...latest, [selected.id]: { status: decision, reason, checks, date: new Date().toISOString() } }
    try {
      if (selected.admin) {
        reviewCompany(selected.id, next[selected.id])
        setRegistered(registeredCompanies())
      } else {
        localStorage.setItem(reviewKey, JSON.stringify(next))
        setReviews(next)
      }
      setNotice(`${selected.name} ${decision === 'Active' ? 'approved' : 'rejected'}.`)
      setStatus('')
      setSelectedId(null)
    } catch {
      setError('The decision could not be saved. Please try again.')
    }
  }

  if (creating) return <HiLabsHrCreatePartner samples={samples} backHref={showSample ? '?preview=hr&page=companies&sample=1' : '?preview=hr&page=companies'} />

  if (selected) return <>
    <button type="button" className="button job-save" onClick={() => setSelectedId(null)}>Back to companies</button>
    <section className="jobs-panel">
      <div className="company-jobs-actions"><h2>{selected.name}</h2><span className="application-status">{selected.status}</span></div>
      <p>{selected.summary}</p>
      <div className="company-fields">
        <div><h3>Location</h3><p>{selected.location}</p></div>
        <div><h3>Company contact</h3><p>{selected.contact}</p></div>
        <div><h3>Website</h3><p>{selected.website}</p></div>
        {selected.phone && <div><h3>Administrator phone</h3><p>{selected.phone}</p></div>}
        <div><h3>Verification</h3><p>{selected.verification}</p></div>
      </div>
    </section>
    {selected.notes && <section className="jobs-panel"><h2>Verification notes</h2><p>{selected.notes}</p></section>}
    <section className="jobs-panel"><h2>Hiring activity</h2><p>{selected.admin ? 'New registration' : `${selected.jobs} open job${selected.jobs === 1 ? '' : 's'}`}</p></section>
    {selected.status === 'In review' && <form className="jobs-panel company-editor" onSubmit={saveReview}>
      <h2>Company review</h2>
      <label className="company-check"><input type="checkbox" name="website" />Company website checked</label>
      <label className="company-check"><input type="checkbox" name="contact" />Company contact verified</label>
      <label>Decision<select name="decision" required defaultValue="">
        <option value="" disabled>Select a decision</option>
        <option value="Active">Approve company</option>
        <option value="Rejected">Reject company</option>
      </select></label>
      <label>Decision reason<textarea name="reason" required minLength={10} maxLength={1000} rows={3} /></label>
      {error && <p role="alert">{error}</p>}
      <div className="job-actions">
        <button className="button job-action" type="submit">Save decision</button>
        <button className="button job-save" type="button" onClick={() => setSelectedId(null)}>Cancel</button>
      </div>
    </form>}
    {selected.admin && <div className="job-actions"><a className="button job-action" href={`?preview=onboarding&invite=${selected.id}`}>View registration</a></div>}
    {selected.review && <section className="jobs-panel"><h2>Saved decision</h2><p>{selected.review.reason}</p><p>{new Date(selected.review.date).toLocaleString()}</p></section>}
    {reviews[selected.id] && <section className="jobs-panel">
      <h2>Saved decision</h2>
      <p>{selected.verification}</p>
      <p>{reviews[selected.id].reason}</p>
      <p>{new Date(reviews[selected.id].date).toLocaleString()}</p>
    </section>}
  </>

  return <>
    {createHref && <div className="job-actions"><a className="button job-action" href={createHref}>Create partner</a></div>}
    {!registered && <p role="alert">Could not read company registrations.</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="jobs-panel company-fields talent-filters" aria-label="Filter partner companies">
      <label>Search companies<input type="search" placeholder="Company name or location" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="">All statuses</option>
        {['Active', 'In review', 'Suspended', 'Rejected'].map((value) => <option key={value}>{value}</option>)}
      </select></label>
    </section>
    <section className="jobs-panel">
      <h2>Partner companies</h2>
      {registered?.length > 0 && <a href="?preview=onboarding">View registration statuses</a>}
      <p role="status">{companies.length === 0 ? 'No partner companies yet.' : `${matches.length} ${matches.length === 1 ? 'company' : 'companies'} found`}</p>
      <ul className="application-list">{matches.map((company) => <li key={company.id}>
        <div><strong>{company.name}</strong><p>{company.location}</p></div>
        <div className="job-actions">
          <span className="application-status">{company.status}</span>
          <button className="button job-action" type="button" onClick={() => setSelectedId(company.id)} aria-label={`View ${company.name}`}>View company</button>
        </div>
      </li>)}</ul>
      {(search || status) && <button className="button job-save" type="button" onClick={() => { setSearch(''); setStatus('') }}>Clear filters</button>}
    </section>
  </>
}
