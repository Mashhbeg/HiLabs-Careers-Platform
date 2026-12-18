import { useState } from 'react'
import { readRecruiter, saveRecruiter } from './recruiterProfile.js'

export default function RecruiterProfile({ storageKey, memberId, company }) {
  const [saved, setSaved] = useState(() => {
    try { return readRecruiter(storageKey, memberId) } catch { return null }
  })
  const [draft, setDraft] = useState(saved)
  const [feedback, setFeedback] = useState(null)
  if (!saved) return <p role="alert">Unable to load your profile. Reopen the workspace to check your membership.</p>

  const changed = ['name', 'designation', 'phone'].some(field => draft[field] !== saved[field])
  function update(event) {
    setDraft({ ...draft, [event.target.name]: event.target.value })
    setFeedback(null)
  }

  function submit(event) {
    event.preventDefault()
    try {
      const result = saveRecruiter(storageKey, memberId, draft)
      if (result.error) return setFeedback(result)
      setSaved(result.profile)
      setDraft(result.profile)
      setFeedback({ message: 'Recruiter profile saved in this browser.' })
    } catch {
      setFeedback({ error: 'Unable to save. Check your membership and browser storage.' })
    }
  }

  return <>
    <form className="jobs-panel company-editor" onSubmit={submit}>
      <h2>Recruiter details</h2>
      <div className="company-fields">
        <label>Name<input required name="name" autoComplete="name" maxLength={120} value={draft.name ?? ''} onChange={update} /></label>
        <label>Account email *<input type="email" value={saved.email ?? ''} readOnly aria-required="true" /></label>
        <label>Designation (optional)<input name="designation" autoComplete="organization-title" maxLength={100} value={draft.designation ?? ''} onChange={update} /></label>
        <label>Phone *<input name="phone" type="tel" required autoComplete="tel" maxLength={25} value={draft.phone ?? ''} onChange={update} /></label>
      </div>
      {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.error || feedback.message}</p>}
      <div className="job-actions">
        <button className="button job-action" disabled={!changed}>Save profile</button>
        <button className="button job-save" type="button" disabled={!changed} onClick={() => { setDraft(saved); setFeedback(null) }}>Discard changes</button>
      </div>
    </form>
    <section className="jobs-panel">
      <h2>Company membership</h2>
      <div className="company-jobs-actions">
        <div><strong>{company.name}</strong><p>Company HR · {company.location}</p></div>
        <span className="application-status">Active</span>
      </div>
    </section>
  </>
}
