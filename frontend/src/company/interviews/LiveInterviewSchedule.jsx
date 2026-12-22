import { useEffect, useRef, useState } from 'react'
import { getCompanyInterview, saveCompanyInterview } from '../../services/applications.js'

export default function LiveInterviewSchedule({ accessToken, companyId, applicant, onSaved, onClose }) {
  const [result, setResult] = useState(null)
  const [loadingAttempt, setLoadingAttempt] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const applicationId = applicant.id

  useEffect(() => {
    let active = true
    getCompanyInterview(accessToken, companyId, applicationId).then(data => {
      if (active) setResult({ ...data, loadingAttempt })
    }).catch(problem => {
      if (active) setResult({ error: problem.message, loadingAttempt })
    })
    return () => { active = false }
  }, [accessToken, companyId, applicationId, loadingAttempt])

  async function save(event) {
    event.preventDefault()
    if (inFlight.current) return
    const values = Object.fromEntries(new FormData(event.currentTarget))
    inFlight.current = true
    setSaving(true)
    setError('')
    try {
      const updated = await saveCompanyInterview(accessToken, companyId, applicationId, result.revision, values)
      onSaved(applicationId, updated)
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 412) setLoadingAttempt(attempt => attempt + 1)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const current = result?.loadingAttempt === loadingAttempt ? result : null
  const interview = current?.interview
  const canEdit = current && ['SHORTLISTED', 'INTERVIEW'].includes(current.stage)
  return <section className="jobs-panel">
    <h3>{interview ? 'Edit interview' : 'Schedule interview'} for {applicant.student?.name || 'student applicant'}</h3>
    {error && <p className="inline-state state-error" role="alert">{error}</p>}
    {!current ? <p role="status">Loading interview details…</p> : current.error ? <p role="alert">{current.error}</p> : canEdit ? (
      <form className="company-editor" key={`${result.revision}:${loadingAttempt}`} onSubmit={save}>
        <div className="company-fields">
          <label>Interview date<input name="date" type="date" required defaultValue={interview?.date} /></label>
          <label>Interview time<input name="time" type="time" required defaultValue={interview?.time} /></label>
          <label>Time zone<input name="timeZone" required maxLength={120} defaultValue={interview?.timeZone ?? 'Asia/Kolkata'} /></label>
          <label>Meeting link or location<input name="location" required maxLength={500} defaultValue={interview?.location} /></label>
        </div>
        <button type="submit" className="button job-action" disabled={saving}>{saving ? 'Saving…' : 'Save interview'}</button>
      </form>
    ) : <p>This application is no longer at a stage where an interview can be scheduled.</p>}
    <button className="button job-save" type="button" onClick={onClose} disabled={saving}>Close</button>
  </section>
}
