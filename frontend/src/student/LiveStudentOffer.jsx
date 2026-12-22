import { useEffect, useRef, useState } from 'react'
import OfferDetails from '../shared/OfferDetails.jsx'
import { getApplicationOffer, respondToApplicationOffer } from '../services/applications.js'

export default function LiveStudentOffer({ accessToken, applicationId }) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    let active = true
    getApplicationOffer(accessToken, applicationId).then(data => {
      if (active) setResult({ ...data, attempt })
    }).catch(problem => {
      if (active) setResult({ error: problem.message, attempt })
    })
    return () => { active = false }
  }, [accessToken, applicationId, attempt])

  async function respond(decision) {
    if (inFlight.current || !window.confirm(decision === 'ACCEPTED' ? 'Accept this offer?' : 'Decline this offer?')) return
    inFlight.current = true
    setSaving(true)
    setError('')
    try {
      const updated = await respondToApplicationOffer(accessToken, applicationId, result.revision, decision)
      setResult({ ...updated, attempt })
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 412 || problem.status === 409) setAttempt(value => value + 1)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const current = result?.attempt === attempt ? result : null
  if (current && !current.offer && !current.error) return null
  return <section className="jobs-panel">
    <h2>Job offer</h2>
    {error && <p className="inline-state state-error" role="alert">{error}</p>}
    {!current ? <p role="status">Loading offer…</p> : current.error ? <>
      <p role="alert">{current.error}</p>
      <button className="button job-save" type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button>
    </> : <>
      <OfferDetails offer={current.offer} />
      {current.stage === 'OFFERED' && current.offer.status === 'PENDING' && <div className="job-actions">
        <button className="button job-action" type="button" disabled={saving} onClick={() => void respond('ACCEPTED')}>Accept offer</button>
        <button className="button job-save" type="button" disabled={saving} onClick={() => void respond('DECLINED')}>Decline offer</button>
      </div>}
    </>}
  </section>
}
