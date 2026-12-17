import { useState } from 'react'

const emptyProfile = { name: '', website: '', location: '', linkedin: '', gstin: '', restrictInvitations: false }
const activeProfile = { ...emptyProfile, name: 'Northstar Analytics', website: 'https://northstar.example', location: 'Pune' }
const reviewProfile = { ...emptyProfile, name: 'Meridian Data', website: 'https://meridian.example', location: 'Bengaluru' }

function getInitialProfile(storageKey, preview, previewCompany, registration) {
  const defaults = registration ? { ...emptyProfile, name: registration.name, location: registration.location, website: registration.website, gstin: registration.gstin, linkedin: registration.linkedin } : preview ? (previewCompany === 'secondary' ? reviewProfile : activeProfile) : emptyProfile
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    return { ...defaults, ...saved }
  } catch {
    return { ...defaults }
  }
}

export default function CompanyVerification({ storageKey, preview, previewCompany, registration }) {
  const key = `${storageKey}:profile`
  const initialStatus = previewCompany === 'secondary' ? 'In review' : 'Active'
  const [profile, setProfile] = useState(() => getInitialProfile(key, preview, previewCompany, registration))
  const [status, setStatus] = useState(preview ? initialStatus : 'Unavailable')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const verifiedDomain = !registration && preview && status === 'Active'
    ? (previewCompany === 'secondary' ? 'meridian.example' : 'northstar.example')
    : ''

  function update(event) {
    const { name, value, checked, type } = event.target
    setProfile((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
    setNotice('')
    setError('')
  }

  function save(event) {
    event.preventDefault()
    const next = {
      ...profile,
      name: profile.name.trim(),
      website: profile.website.trim(),
      location: profile.location.trim(),
      linkedin: profile.linkedin.trim(),
      gstin: profile.gstin.trim().toUpperCase(),
    }
    if (!next.name || !next.location || !next.website) {
      setError('Enter the company name, website, and location.')
      return
    }
    if ([next.website, next.linkedin].some((value) => value && !/^https?:\/\//i.test(value))) {
      setError('Website and LinkedIn links must start with https:// or http://.')
      return
    }
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setProfile(next)
      setError('')
      setNotice('Company settings saved in this browser.')
    } catch {
      setError('This browser couldn’t save the company settings.')
    }
  }

  return <>
    <section className="jobs-panel company-verification-status" aria-labelledby="verification-status-title">
      <div className="company-jobs-actions">
        <div><h2 id="verification-status-title">Verification status</h2>
          <p>{status === 'Active' ? 'Company review is complete.' : status === 'In review' ? 'The placement team is reviewing this company.' : 'Verification details will be available after the backend is connected.'}</p>
        </div>
        <span className={`application-status company-verification-badge${status === 'Active' ? ' is-active' : status === 'In review' ? ' is-review' : ''}`}>{status}</span>
      </div>
      {preview && <label className="company-switch">Preview status
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option>Active</option>
          <option>In review</option>
        </select>
      </label>}
    </section>
    {error && <p className="inline-state state-error" role="alert">{error}</p>}
    {notice && <p className="inline-state state-success" role="status">{notice}</p>}
    <form className="company-editor" onSubmit={save}>
      <section className="jobs-panel">
        <h2>Company profile</h2>
        <div className="company-fields">
          <label>Company name<input name="name" value={profile.name} onChange={update} required maxLength={180} /></label>
          <label>Website<input name="website" type="url" value={profile.website} onChange={update} placeholder="https://company.example" required /></label>
          <label>Location<input name="location" value={profile.location} onChange={update} required maxLength={120} /></label>
          <label>LinkedIn (optional)<input name="linkedin" type="url" value={profile.linkedin} onChange={update} placeholder="https://www.linkedin.com/company/" /></label>
          <label>GSTIN (optional)<input name="gstin" value={profile.gstin} onChange={update} maxLength={15} /></label>
        </div>
      </section>
      <section className="jobs-panel">
        <h2>Email domains &amp; recruiter invitations</h2>
        {verifiedDomain ? <div className="company-domain-row"><strong>{verifiedDomain}</strong><span className="application-status company-verification-badge is-active">Verified</span></div>
          : <p>No verified domain to show.</p>}
        <label className="company-check">
          <input type="checkbox" name="restrictInvitations" checked={profile.restrictInvitations} onChange={update} />
          Restrict recruiter invitations to verified company domains
        </label>
      </section>
      <div className="job-actions"><button className="button job-action" type="submit">Save company settings</button></div>
    </form>
    <section className="jobs-panel">
      <h2>Verification history</h2>
      {preview ? <ol className="application-timeline">
        <li className="is-complete"><strong>Company details submitted</strong><span>Complete</span></li>
        <li className={status === 'Active' ? 'is-complete' : ''}><strong>Background review</strong><span>{status === 'Active' ? 'Complete' : 'In progress'}</span></li>
        {status === 'Active' && <li className="is-complete"><strong>Company approved</strong><span>Active</span></li>}
      </ol> : <p>No verification history is available yet.</p>}
    </section>
  </>
}
