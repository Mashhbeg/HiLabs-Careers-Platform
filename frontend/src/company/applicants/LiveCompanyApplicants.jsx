import { useEffect, useRef, useState } from 'react'
import { applicationStageLabel, listJobApplicants, moveApplicantStage } from '../../services/applications.js'
import LiveInterviewSchedule from '../interviews/LiveInterviewSchedule.jsx'
import LiveCompanyOffer from './LiveCompanyOffer.jsx'

const reviewStages = { APPLIED: 'UNDER_REVIEW', UNDER_REVIEW: 'SHORTLISTED' }

export default function LiveCompanyApplicants({ accessToken, companyId, job }) {
  const [attempt, setAttempt] = useState(0)
  const [load, setLoad] = useState(null)
  const [saving, setSaving] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [interviewApplicant, setInterviewApplicant] = useState(null)
  const [offerApplicant, setOfferApplicant] = useState(null)
  const updating = useRef(false)
  const jobId = job?.id

  useEffect(() => {
    if (!jobId) return
    let active = true
    listJobApplicants(accessToken, companyId, jobId).then(records => {
      if (active) setLoad({ records, attempt })
    }).catch(error => {
      if (active) setLoad({ error: error.message, attempt })
    })
    return () => { active = false }
  }, [accessToken, companyId, jobId, attempt])

  async function advance(application) {
    const next = reviewStages[application.stage]
    if (!next || updating.current) return
    updating.current = true
    setSaving(application.id)
    setFeedback(null)
    try {
      const updated = await moveApplicantStage(accessToken, companyId, application, next)
      setLoad(current => ({
        ...current,
        records: current.records.map(record => record.id === updated.id
          ? { ...record, stage: updated.stage, revision: updated.revision }
          : record),
      }))
      setFeedback({ message: `Candidate moved to ${applicationStageLabel(updated.stage)}.` })
    } catch (error) {
      setFeedback({ error: true, message: error.message })
      if (error.status === 412) setAttempt(value => value + 1)
    } finally {
      updating.current = false
      setSaving('')
    }
  }

  if (!job) return <section className="jobs-panel">
    <h2>No published jobs yet</h2>
    <p>Publish a job before reviewing applicants.</p>
  </section>

  const result = load?.attempt === attempt ? load : null
  if (offerApplicant) return <LiveCompanyOffer
    key={offerApplicant.id}
    accessToken={accessToken}
    companyId={companyId}
    applicant={offerApplicant}
    onClose={() => setOfferApplicant(null)}
    onUpdated={(applicationId, updated, message) => {
      setLoad(current => ({
        ...current,
        records: current.records.map(record => record.id === applicationId
          ? { ...record, stage: updated.stage, revision: updated.revision }
          : record),
      }))
      setOfferApplicant(null)
      setFeedback({ message })
    }}
  />
  if (interviewApplicant) return <LiveInterviewSchedule
    key={interviewApplicant.id}
    accessToken={accessToken}
    companyId={companyId}
    applicant={interviewApplicant}
    onClose={() => setInterviewApplicant(null)}
    onSaved={(applicationId, updated) => {
      setLoad(current => ({
        ...current,
        records: current.records.map(record => record.id === applicationId
          ? { ...record, stage: updated.stage, revision: updated.revision }
          : record),
      }))
      setInterviewApplicant(null)
      setFeedback({ message: `Interview saved for ${updated.interview.date} at ${updated.interview.time} (${updated.interview.timeZone}).` })
    }}
  />
  return <section className="jobs-panel">
    <div className="company-jobs-actions">
      <h2>{job.title}</h2>
      <button className="button job-save" type="button" disabled={Boolean(saving)} onClick={() => {
        setFeedback(null)
        setAttempt(value => value + 1)
      }}>Refresh applicants</button>
    </div>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {!result ? <p role="status">Loading applicants…</p> : result.error ? <p role="alert">{result.error}</p> : result.records.length ? (
      <ul className="application-list">{result.records.map(application => <li key={application.id}>
        <div>
          <strong>{application.student?.name || 'Student applicant'}</strong>
          <p>{[application.student?.headline, application.student?.program].filter(Boolean).join(' · ')}</p>
          <p>Applied {new Date(application.appliedAt).toLocaleDateString('en-IN')}</p>
        </div>
        <div className="job-actions">
          <span className="application-status">{applicationStageLabel(application.stage)}</span>
          {reviewStages[application.stage] && <button className="button job-action" type="button" disabled={Boolean(saving)} onClick={() => advance(application)}>
            {saving === application.id ? 'Saving…' : `Move to ${applicationStageLabel(reviewStages[application.stage])}`}
          </button>}
          {['SHORTLISTED', 'INTERVIEW'].includes(application.stage) && <button className="button job-action" type="button" disabled={Boolean(saving)} onClick={() => {
            setFeedback(null)
            setInterviewApplicant(application)
          }}>{application.stage === 'INTERVIEW' ? 'Manage interview' : 'Schedule interview'}</button>}
          {['INTERVIEW', 'OFFERED', 'HIRED'].includes(application.stage) && <button className="button job-save" type="button" disabled={Boolean(saving)} onClick={() => {
            setFeedback(null)
            setOfferApplicant(application)
          }}>{application.stage === 'INTERVIEW' ? 'Create offer' : 'View offer'}</button>}
        </div>
      </li>)}</ul>
    ) : <p>No applications for this opening yet.</p>}
  </section>
}
