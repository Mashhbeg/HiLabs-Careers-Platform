import { useEffect, useRef, useState } from 'react'
import OfferDetails from '../../shared/OfferDetails.jsx'
import { getApplicationOffer, moveApplicantStage, sendApplicationOffer } from '../../services/applications.js'

export default function LiveCompanyOffer({ accessToken, companyId, applicant, onUpdated, onClose }) {
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const applicationId = applicant.id

  useEffect(() => {
    let active = true
    getApplicationOffer(accessToken, applicationId, companyId).then(data => {
      if (active) setResult({ ...data, attempt })
    }).catch(problem => {
      if (active) setResult({ error: problem.message, attempt })
    })
    return () => { active = false }
  }, [accessToken, applicationId, companyId, attempt])

  async function update(operation, message) {
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setError('')
    try {
      const updated = await operation()
      onUpdated(applicationId, updated, message)
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 412 || problem.status === 409) setAttempt(value => value + 1)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  function send(event) {
    event.preventDefault()
    const details = Object.fromEntries(new FormData(event.currentTarget))
    void update(() => sendApplicationOffer(accessToken, companyId, applicationId, result.revision, details), 'Offer sent. The student can respond in My applications.')
  }

  const current = result?.attempt === attempt ? result : null
  return <section className="jobs-panel">
    <h3>Offer for {applicant.student?.name || 'student applicant'}</h3>
    {error && <p className="inline-state state-error" role="alert">{error}</p>}
    {!current ? <p role="status">Loading offer…</p> : current.error ? <p role="alert">{current.error}</p> : current.offer ? <>
      <OfferDetails offer={current.offer} />
      {current.stage === 'OFFERED' && current.offer.status === 'ACCEPTED' && <button className="button job-action" type="button" disabled={saving} onClick={() => {
        if (window.confirm('Mark this applicant as hired?')) {
          void update(() => moveApplicantStage(accessToken, companyId, { id: applicationId, revision: result.revision }, 'HIRED'), 'Applicant marked as hired.')
        }
      }}>Mark as hired</button>}
    </> : current.stage === 'INTERVIEW' ? <form className="company-editor" onSubmit={send}>
      <label>Proposed start date<input type="date" name="startDate" required /></label>
      <label>Offer details<textarea name="details" required rows={5} maxLength={4000} /></label>
      <button className="button job-action" type="submit" disabled={saving}>{saving ? 'Sending…' : 'Send offer'}</button>
    </form> : <p>No offer details were saved for this application.</p>}
    <div className="job-actions">
      <button className="button job-save" type="button" onClick={() => setAttempt(value => value + 1)} disabled={saving}>Refresh offer</button>
      <button className="button job-save" type="button" onClick={onClose} disabled={saving}>Close</button>
    </div>
  </section>
}
