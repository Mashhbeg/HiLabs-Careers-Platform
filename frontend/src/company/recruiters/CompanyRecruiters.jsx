import { useState } from 'react'
import { validEmail } from '../../shared/contact.js'

const filters = ['Members', 'Requests', 'Invitations']

function readEntries(key) {
  try {
    const entries = JSON.parse(localStorage.getItem(key))
    return Array.isArray(entries) ? entries : []
  } catch {
    return []
  }
}

function statusOf(entry) {
  return entry.status === 'Pending' && entry.expiresAt <= Date.now() ? 'Expired' : entry.status
}

export default function CompanyRecruiters({ storageKey, company, startInvitation = false }) {
  const key = `${storageKey}:recruiters`
  const [entries, setEntries] = useState(() => readEntries(key))
  const [filter, setFilter] = useState('Members')
  const [editing, setEditing] = useState(startInvitation)
  const [email, setEmail] = useState('')
  const [preApproved, setPreApproved] = useState(false)
  const [feedback, setFeedback] = useState(null)

  function persist(next, text) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setEntries(next)
      setFeedback({ text })
      return true
    } catch {
      setFeedback({ error: true, text: 'This browser couldn’t save the change.' })
      return false
    }
  }

  function createInvitation(event) {
    event.preventDefault()
    const address = email.trim().toLowerCase()
    if (!validEmail(address)) return setFeedback({ error: true, text: 'Enter a valid recruiter email address.' })
    const current = readEntries(key)
    if (current.some((entry) => entry.email === address && ['Pending', 'Awaiting approval', 'Active'].includes(statusOf(entry)))) {
      setFeedback({ error: true, text: 'This email already has access or an open invitation.' })
      return
    }
    const invitation = {
      id: crypto.randomUUID(),
      email: address,
      preApproved,
      status: 'Pending',
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    }
    if (!persist([invitation, ...current], 'Invitation saved. No email was sent.')) return
    setEditing(false)
    setEmail('')
    setPreApproved(false)
    setFilter('Invitations')
  }

  function changeStatus(entry, nextStatus, message, destination) {
    const current = readEntries(key)
    const latest = current.find((item) => item.id === entry.id)
    if (!latest || statusOf(latest) !== statusOf(entry) || !['Pending', 'Awaiting approval'].includes(statusOf(latest))) {
      setEntries(current)
      setFeedback({ error: true, text: 'This invitation has changed or expired.' })
      return
    }
    if (persist(current.map((item) => item.id === entry.id ? { ...item, status: nextStatus } : item), message)) setFilter(destination)
  }

  const members = entries.filter((entry) => entry.status === 'Active')
  const requests = entries.filter((entry) => entry.status === 'Awaiting approval')
  const visible = filter === 'Members' ? members : filter === 'Requests' ? requests : entries
  const feedbackMessage = feedback && <p className={`inline-state ${feedback.error ? 'state-error' : 'state-success'}`} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>

  if (editing) return <form className="company-editor" onSubmit={createInvitation}>
    {feedbackMessage}
    <section className="jobs-panel">
      <h2>Invite a recruiter</h2>
      <div className="company-fields">
        <label>Recruiter email *<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
        <div><strong>Role</strong><p>Company HR</p></div>
      </div>
      <fieldset className="recruiter-approval">
        <legend>Access after acceptance</legend>
        <label className="company-check"><input type="radio" name="approval" checked={!preApproved} onChange={() => setPreApproved(false)} />Needs approval</label>
        <label className="company-check"><input type="radio" name="approval" checked={preApproved} onChange={() => setPreApproved(true)} />Pre-approved</label>
      </fieldset>
      <p>Invitations expire after 7 days.</p>
      <div className="job-actions">
        <button type="submit" className="button job-action">Create invitation</button>
        <button type="button" className="button job-save" onClick={() => { setEditing(false); setFeedback(null) }}>Cancel</button>
      </div>
    </section>
  </form>

  return <>
    {feedbackMessage}
    <div className="company-jobs-actions">
      <div className="job-actions" aria-label="Recruiter records">
        {filters.map((name) => <button type="button" className="button job-save" key={name} aria-pressed={filter === name} onClick={() => { setFilter(name); setFeedback(null) }}>{name}</button>)}
      </div>
      <button type="button" className="button job-action" onClick={() => { setEditing(true); setFeedback(null) }}>Invite recruiter</button>
    </div>
    <section className="jobs-panel">
      <h2>{filter === 'Members' ? 'Company members' : filter === 'Requests' ? 'Awaiting approval' : 'Recruiter invitations'}</h2>
      {visible.length ? <ul className="application-list">{visible.map((entry) => {
        const status = statusOf(entry)
        return <li key={entry.id}>
          <div><strong>{entry.name || entry.email}</strong>{entry.name && <p>{entry.email}</p>}<p>Company HR{filter === 'Invitations' ? ` · ${entry.preApproved ? 'Pre-approved' : 'Needs approval'}` : ''}</p></div>
          <div className="job-actions">
            <span className="application-status">{status}</span>
            {company && ['Pending', 'Active', 'Awaiting approval', 'Rejected'].includes(status) && <a className="button job-save" href={`?preview=onboarding&company=${company}&invite=${entry.id}`}>{status === 'Pending' ? 'Open invitation' : 'View status'}</a>}
            {filter === 'Invitations' && status === 'Pending' && <>
              {!company && <button type="button" className="button job-save" onClick={() => changeStatus(entry, entry.preApproved ? 'Active' : 'Awaiting approval', 'Invitation acceptance recorded.', entry.preApproved ? 'Members' : 'Requests')}>Test acceptance</button>}
              <button type="button" className="button job-save" onClick={() => changeStatus(entry, 'Revoked', 'Invitation revoked.', 'Invitations')}>Revoke</button>
            </>}
            {filter === 'Requests' && <>
              <button type="button" className="button job-action" onClick={() => changeStatus(entry, 'Active', 'Recruiter access approved.', 'Members')}>Approve access</button>
              <button type="button" className="button job-save" onClick={() => changeStatus(entry, 'Rejected', 'Request rejected.', 'Requests')}>Reject request</button>
            </>}
          </div>
        </li>
      })}</ul> : <p>{filter === 'Members' ? 'No recruiter members yet.' : filter === 'Requests' ? 'No requests are waiting for approval.' : 'No invitations yet.'}</p>}
    </section>
  </>
}
