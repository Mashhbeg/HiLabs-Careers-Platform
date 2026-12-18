import { useState } from 'react'
import { readInvitations } from '../company-onboarding/onboarding.js'
import { checkPartner, createPartner } from './partner.js'

const fields = [
  ['company', 'Company name', 'text', 150],
  ['website', 'Website', 'url', 250],
  ['location', 'Location', 'text', 120],
  ['admin', 'Administrator name', 'text', 120],
  ['email', 'Administrator email', 'email', 254],
  ['phone', 'Phone', 'tel', 25],
]

export default function HiLabsHrCreatePartner({ samples, backHref }) {
  const [draft, setDraft] = useState({})
  const [reviewing, setReviewing] = useState(false)
  const [created, setCreated] = useState(null)
  const [error, setError] = useState('')

  function submit(event) {
    event.preventDefault()
    setError('')
    try {
      if (reviewing) {
        const result = createPartner(draft, samples)
        if (result.error) return setError(result.error)
        setCreated(result.partner)
      } else {
        const data = new FormData(event.currentTarget)
        const values = Object.fromEntries([...data].map(([key, value]) => [key, value.trim()]))
        const issue = checkPartner(values, readInvitations(), samples)
        if (issue) return setError(issue)
        setDraft(values)
        setReviewing(true)
      }
      window.scrollTo(0, 0)
    } catch {
      setError('Unable to access partner records. Check browser storage and try again.')
    }
  }

  if (created) return <section className="jobs-panel company-editor">
    <h2 role="status">{created.company} created</h2>
    <p>The company is pre-approved. {created.registration.admin} still needs to activate the administrator account.</p>
    <p>Saved in this browser. No email was sent to {created.email}.</p>
    <div className="job-actions">
      <a className="button job-action" href={'?preview=onboarding&invite=' + created.id}>Preview activation</a>
      <a className="button job-save" href={backHref}>Back to companies</a>
    </div>
  </section>

  return <form className="company-editor" onSubmit={submit}>
    <section className="jobs-panel company-editor">
      <h2>{reviewing ? 'Review partner details' : 'Company details'}</h2>
      <div className="company-fields">
        {fields.map(([name, label, type, maxLength]) => reviewing
          ? <div key={name} style={{ overflowWrap: 'anywhere' }}><h3>{label}</h3><p>{draft[name]}</p></div>
          : <label key={name}>{label} *
            <input name={name} type={type} required maxLength={maxLength} defaultValue={draft[name]}
              placeholder={name === 'website' ? 'https://company.example' : undefined} />
          </label>)}
      </div>
    </section>
    <section className="jobs-panel company-editor">
      <h2>Background review</h2>
      {reviewing ? <>
        <div><h3>Verification notes</h3><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{draft.notes}</p></div>
        <p>Confirming pre-approves this company and records your notes in the audit trail. The administrator must activate the account before opening the workspace.</p>
        <p>This preview saves changes in this browser only. No email will be sent.</p>
      </> : <label>Verification notes *
        <textarea name="notes" required rows={3} maxLength={1000} defaultValue={draft.notes}
          placeholder="Describe how you checked the company website and administrator contact." />
      </label>}
      {error && <p className="inline-state state-error" role="alert">{error}</p>}
      <div className="job-actions">
        <button key={String(reviewing)} className="button job-action" type="submit">{reviewing ? 'Create partner' : 'Review partner'}</button>
        {reviewing && <button type="button" className="button job-save" onClick={() => { setReviewing(false); setError('') }}>Edit details</button>}
        <a className="button job-save" href={backHref}>Cancel</a>
      </div>
    </section>
  </form>
}
