import { useState } from 'react'
import { validEmail } from '../shared/contact.js'

import { invitationKey as key, readInvitations, statusOf } from '../company-onboarding/onboarding.js'

export default function HiLabsHrInvitations() {
  const [entries, setEntries] = useState(() => {
    try { return readInvitations() } catch { return [] }
  })
  const [editing, setEditing] = useState(false)
  const [filter, setFilter] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [revoking, setRevoking] = useState(null)

  function persist(next, message) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setEntries(next)
      setFeedback({ message })
      return true
    } catch {
      setFeedback({ error: true, message: 'Could not save the change. Please try again.' })
      return false
    }
  }

  function create(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const company = data.get('company').trim()
    const email = data.get('email').trim().toLowerCase()
    if (!company || !validEmail(email)) {
      setFeedback({ error: true, message: 'Enter a company name and valid contact email.' })
      return
    }
    try {
      const latest = readInvitations()
      if (latest.some(entry => entry.source === 'hr' && (entry.email === email || entry.company.toLowerCase() === company.toLowerCase()))) {
        setFeedback({ error: true, message: 'This partner already exists. Open Companies to view the registration.' })
        return
      }
      if (latest.some((entry) => entry.email === email && statusOf(entry) === 'Pending')) {
        setFeedback({ error: true, message: 'A pending invitation already exists for this email.' })
        return
      }
      const createdAt = Date.now()
      const invitation = { id: crypto.randomUUID(), company, email, preApproved: data.get('approval') === 'pre-approved', createdAt, expiresAt: createdAt + 14 * 86400000, status: 'Pending' }
      if (persist([invitation, ...latest], 'Invitation saved for review. Email delivery will be available after backend integration.')) {
        setEditing(false)
        setFilter('')
      }
    } catch {
      setFeedback({ error: true, message: 'Saved invitations could not be read. Please try again.' })
    }
  }

  function revoke(id) {
    try {
      const latest = readInvitations()
      if (!latest.some(item => item.id === id && statusOf(item) === 'Pending')) {
        setEntries(latest)
        setRevoking(null)
        return setFeedback({ error: true, message: 'This invitation is no longer pending.' })
      }
      if (persist(latest.map((entry) => entry.id === id ? { ...entry, status: 'Revoked', revokedAt: Date.now() } : entry), 'Invitation revoked.')) setRevoking(null)
    } catch {
      setFeedback({ error: true, message: 'Could not read the invitation. Please try again.' })
    }
  }

  const invitations = entries.filter(entry => entry.source !== 'hr')
  const visible = invitations.filter((entry) => !filter || statusOf(entry) === filter)
  return <>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {editing ? <form className="jobs-panel company-editor" onSubmit={create}>
      <h2>Invite a company</h2>
      <div className="company-fields">
        <label>Company name<input name="company" required maxLength={150} autoComplete="organization" /></label>
        <label>Contact email *<input type="email" name="email" required maxLength={254} autoComplete="email" /></label>
        <label>Registration approval<select name="approval" defaultValue="review">
          <option value="review">Review after registration</option>
          <option value="pre-approved">Pre-approved</option>
        </select></label>
      </div>
      <p>Invitations expire after 14 days. Pre-approved companies can proceed after completing registration.</p>
      <div className="job-actions">
        <button className="button job-action" type="submit">Create invitation</button>
        <button className="button job-save" type="button" onClick={() => { setEditing(false); setFeedback(null) }}>Cancel</button>
      </div>
    </form> : <>
      <div className="job-actions"><button className="button job-action" type="button" onClick={() => { setEditing(true); setFeedback(null) }}>Invite a company</button></div>
      <section className="jobs-panel talent-filters">
        <label>Status<select value={filter} onChange={(event) => { setFilter(event.target.value); setRevoking(null) }}>
          <option value="">All invitations</option>
          {['Pending', 'Registered', 'Expired', 'Revoked'].map((status) => <option key={status}>{status}</option>)}
        </select></label>
      </section>
      <section className="jobs-panel">
        <h2>Company invitations</h2>
        {!visible.length && <p>{invitations.length ? 'No invitations match this status.' : 'No company invitations yet.'}</p>}
        <ul className="application-list">{visible.map((entry) => <li key={entry.id}>
          <div className="hr-placement-copy">
            <strong>{entry.company}</strong>
            <p>{entry.email}</p>
            <p>{entry.preApproved ? 'Pre-approved' : 'Review after registration'}</p>
            <p>Created {new Date(entry.createdAt).toLocaleDateString('en-IN')} · Expires {new Date(entry.expiresAt).toLocaleDateString('en-IN')}</p>
            {revoking === entry.id && <div className="job-actions">
              <span>Revoke this invitation?</span>
              <button className="button job-save" type="button" onClick={() => revoke(entry.id)}>Confirm revoke</button>
              <button className="button job-save" type="button" onClick={() => setRevoking(null)}>Cancel</button>
            </div>}
          </div>
          <div className="job-actions">
            <span className="application-status">{statusOf(entry)}</span>
            {['Pending', 'Registered'].includes(statusOf(entry)) && <a className="button job-action" href={`?preview=onboarding&invite=${entry.id}`}>{entry.registration ? 'View registration' : 'Open registration'}</a>}
            {statusOf(entry) === 'Pending' && revoking !== entry.id && <button className="button job-save" type="button" onClick={() => setRevoking(entry.id)}>Revoke</button>}
          </div>
        </li>)}</ul>
      </section>
    </>}
  </>
}
