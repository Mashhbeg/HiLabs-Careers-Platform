import { useEffect, useState } from 'react'
import PageHeading from '../shared/PageHeading.jsx'
import { listStudentInterviews } from '../services/applications.js'

function meetingLink(location) {
  try {
    const url = new URL(location)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

export default function LiveStudentInterviews({ accessToken }) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    listStudentInterviews(accessToken).then(interviews => {
      if (active) setResult({ interviews, attempt })
    }).catch(error => {
      if (active) setResult({ error: error.message, attempt })
    })
    return () => { active = false }
  }, [accessToken, attempt])
  const current = result?.attempt === attempt ? result : null

  return <div className="discover-jobs">
    <header className="jobs-heading"><PageHeading>Interviews</PageHeading></header>
    {!current ? <p role="status">Loading interviews…</p> : current.error ? <section className="jobs-panel">
      <p role="alert">{current.error}</p>
      <button className="button job-save" type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button>
    </section> : current.interviews.length ? current.interviews.map(interview => {
      const link = meetingLink(interview.location)
      return <article className="jobs-panel" key={interview.applicationId}>
        <h2>{interview.jobTitle}</h2>
        <p>{interview.companyName}</p>
        <p><time dateTime={interview.scheduledAt}>{interview.date} · {interview.time} · {interview.timeZone}</time></p>
        {link ? <p><a href={link} target="_blank" rel="noreferrer">Open meeting link</a></p> : <p>{interview.location}</p>}
        <a className="button job-save" href={`#applications/${interview.applicationId}`}>View application</a>
      </article>
    }) : <section className="jobs-panel">
      <h2>No interviews scheduled</h2>
      <a className="button job-save" href="#applications">My applications</a>
    </section>}
  </div>
}
