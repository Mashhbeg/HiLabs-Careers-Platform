import PageHeading from '../shared/PageHeading.jsx'
import { useEffect, useRef, useState } from 'react'

import { sampleJobs } from './sampleJobs.js'
import { getDiscoverJob, getDiscoverJobs } from '../services/jobs.js'

function readSavedJobs(storageKey) {
  if (!storageKey) return []
  try {
    const ids = JSON.parse(localStorage.getItem(storageKey))
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}

function JobIdentity({ job }) {
  return <div className="job-identity">
    <span className="job-mark" aria-hidden="true">{job.initials}</span>
    <div><strong>{job.company}</strong><small>{job.location}</small></div>
  </div>
}

function JobTags({ values }) {
  return <ul className="job-tags">{values.map((value) => <li key={value}>{value}</li>)}</ul>
}

export default function StudentDiscoverJobs({ savedOnly, studentId, jobId, accessToken }) {
  const [query, setQuery] = useState('')
  const [location, setLocation] = useState('')
  const [mode, setMode] = useState('')
  const [type, setType] = useState('')
  const storageKey = studentId ? `hilabsPreviewSavedJobs:${studentId}` : null
  const [savedIds, setSavedIds] = useState(() => readSavedJobs(storageKey))
  const [storageError, setStorageError] = useState(false)
  const [loaded, setLoaded] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const currentLoad = loaded?.accessToken === accessToken && loaded?.jobId === jobId && loaded?.attempt === loadAttempt ? loaded : null
  const jobs = accessToken ? currentLoad?.jobs ?? [] : sampleJobs
  const activeJob = jobs.find((job) => job.id === jobId)
  const detailTitle = useRef(null)
  const pageHash = savedOnly ? '#saved-jobs' : '#jobs'

  useEffect(() => {
    if (!accessToken) return
    let active = true
    const result = jobId ? getDiscoverJob(accessToken, jobId).then(job => [job]) : getDiscoverJobs(accessToken)
    result.then(jobs => {
      if (!active) return
      setLoaded({ accessToken, jobId, attempt: loadAttempt, jobs })
    }).catch(error => {
      if (!active) return
      setLoaded({ accessToken, jobId, attempt: loadAttempt, error: jobId && error.status === 404 ? null : error.message })
    })
    return () => { active = false }
  }, [accessToken, jobId, loadAttempt])

  useEffect(() => {
    if (jobId) detailTitle.current?.focus()
  }, [jobId, activeJob])

  const clearFilters = () => {
    setQuery('')
    setLocation('')
    setMode('')
    setType('')
  }

  function toggleSaved(jobId) {
    const next = savedIds.includes(jobId) ? savedIds.filter((id) => id !== jobId) : [...savedIds, jobId]
    setSavedIds(next)
    if (!storageKey) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }

  function saveButton(job) {
    const saved = savedIds.includes(job.id)
    return <button
      type="button"
      className="button job-save"
      aria-pressed={saved}
      aria-label={`${saved ? 'Remove saved job' : 'Save job'}: ${job.title}`}
      disabled={!storageKey}
      onClick={() => toggleSaved(job.id)}
    >{saved ? 'Remove saved job' : 'Save job'}</button>
  }

  const storageNotice = storageError && <p className="inline-state state-error" role="alert">Saved jobs could not be stored on this device.</p>

  if (accessToken && (!currentLoad || currentLoad.error)) return <div className="discover-jobs">
    {jobId && <a className="jobs-back" href={pageHash}>← Back to jobs</a>}
    <section className="jobs-panel">
      <PageHeading>{savedOnly ? 'Saved jobs' : 'Discover jobs'}</PageHeading>
      {currentLoad?.error ? <>
        <p role="alert">{currentLoad.error}</p>
        <button type="button" className="button job-save" onClick={() => setLoadAttempt(attempt => attempt + 1)}>Retry loading jobs</button>
      </> : <p role="status">Loading {jobId ? 'listing' : 'jobs'}…</p>}
    </section>
  </div>

  if (jobId) {
    return <div className="discover-jobs">
      <a className="jobs-back" href={pageHash}>← Back to {savedOnly ? 'Saved jobs' : 'Discover jobs'}</a>
      {storageNotice}
      {activeJob ? <>
        <section className="jobs-panel job-detail">
          <JobIdentity job={activeJob} />
          <PageHeading ref={detailTitle} tabIndex={-1}>{activeJob.title}</PageHeading>
          <JobTags values={[activeJob.type, activeJob.mode]} />
          {activeJob.salary && <strong>{activeJob.salary}</strong>}
          {activeJob.deadline && <p>Apply by {activeJob.deadline}</p>}
          <div className="job-actions">
            <a className="button job-action" href={`#apply/${activeJob.id}`}>Review application</a>
            {saveButton(activeJob)}
          </div>
        </section>
        <div className="job-detail-grid">
          <section className="jobs-panel">
            <h2>About the role</h2>
            <p>{activeJob.description}</p>
            {activeJob.responsibilities?.length > 0 && <>
              <h2>What you’ll do</h2>
              <ul className="job-responsibilities">{activeJob.responsibilities.map((item) => <li key={item}>{item}</li>)}</ul>
            </>}
          </section>
          <section className="jobs-panel">
            <h2>Skills</h2>
            <JobTags values={activeJob.skills} />
          </section>
        </div>
      </> : <section className="jobs-panel"><PageHeading ref={detailTitle} tabIndex={-1}>Job not found</PageHeading><p>Choose a listing from Discover jobs.</p></section>}
    </div>
  }

  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const locations = [...new Set(jobs.flatMap(job => job.locations ?? [job.location]))].sort()
  const types = [...new Set(jobs.map(job => job.type))].sort()
  const results = jobs.filter((job) => {
    if (savedOnly) return savedIds.includes(job.id)
    const searchable = [job.title, job.company, ...job.skills].join(' ').toLowerCase()
    return terms.every((term) => searchable.includes(term))
      && (!location || (job.locations ?? [job.location]).includes(location))
      && (!mode || job.mode === mode)
      && (!type || job.type === type)
  })
  const hasFilters = Boolean(query || location || mode || type)

  return <div className="discover-jobs">
    <header className="jobs-heading">
      <PageHeading>{savedOnly ? 'Saved jobs' : 'Discover jobs'}</PageHeading>
      <p>{savedOnly ? 'Revisit roles you’ve saved for later.' : 'Find roles by job title, company, or skill.'}</p>
    </header>
    {storageNotice}
    {!savedOnly && <section className="jobs-panel jobs-filters" aria-label="Filter jobs">
      <label className="jobs-search">Search roles<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Job title, company, or skill" /></label>
      <label>Location<select value={location} onChange={(event) => setLocation(event.target.value)}>
        <option value="">Any location</option>{locations.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>Work mode<select value={mode} onChange={(event) => setMode(event.target.value)}>
        <option value="">Any mode</option><option>Hybrid</option><option>On-site</option><option>Remote</option>
      </select></label>
      <label>Job type<select value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">Any type</option>{types.map(name => <option key={name}>{name}</option>)}
      </select></label>
    </section>}
    <div className="jobs-results">
      <p role="status">{results.length} {savedOnly ? 'saved' : ''} {results.length === 1 ? 'opportunity' : 'opportunities'}</p>
      {!savedOnly && hasFilters && <button type="button" className="jobs-clear" onClick={clearFilters}>Clear filters</button>}
    </div>
    {results.length ? <div className="jobs-grid">
      {results.map((job) => <article className="jobs-panel job-card" key={job.id}>
        <JobIdentity job={job} />
        <h2>{job.title}</h2>
        <JobTags values={[job.type, job.mode]} />
        {job.salary && <strong>{job.salary}</strong>}
        {job.deadline && <p>Apply by {job.deadline}</p>}
        <div className="job-actions">
          <a className="button job-action" href={`${pageHash}/${job.id}`} aria-label={`View role: ${job.title}`}>View role <span aria-hidden="true">→</span></a>
          {saveButton(job)}
        </div>
      </article>)}
    </div> : <section className="jobs-panel">
      <h2>{savedOnly ? 'No saved jobs yet' : hasFilters ? 'No matching jobs' : 'No jobs available'}</h2>
      <p>{savedOnly ? 'Save a role to return to it later.' : hasFilters ? 'Try another keyword or clear your filters.' : 'New roles will appear here when they’re available to you.'}</p>
      {savedOnly && <a className="button job-action" href="#jobs">Discover jobs <span aria-hidden="true">→</span></a>}
    </section>}
  </div>
}
