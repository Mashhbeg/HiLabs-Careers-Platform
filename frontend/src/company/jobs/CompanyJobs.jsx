import PageHeading from '../../shared/PageHeading.jsx'
import { previewCompanies } from '../previewCompanies.js'
import { useEffect, useRef, useState } from 'react'
import { getSkillsCatalog } from '../../services/studentProfile.js'
import CompanyTalentSearch from '../talent/CompanyTalentSearch.jsx'
import CompanyInterviews from '../interviews/CompanyInterviews.jsx'
import CompanyApplicants from '../applicants/CompanyApplicants.jsx'
import { addSampleApplicant, loadSamplePipeline } from '../applicants/companyApplicantPreview.js'
import CompanyVerification from '../verification/CompanyVerification.jsx'
import { workspaceKey } from '../../company-onboarding/onboarding.js'
import RecruiterProfile from '../recruiters/RecruiterProfile.jsx'
import CompanyRecruiters from '../recruiters/CompanyRecruiters.jsx'
import './CompanyJobs.css'

const employmentTypes = ['Internship', 'Apprenticeship', 'Full-time', 'Part-time', 'Contract']
const workModes = ['On-site', 'Hybrid', 'Remote']
const previewSkills = [
  'Algorithms', 'AWS', 'Azure', 'C', 'C++', 'C#', 'CSS', 'Data Analysis', 'Data Structures', 'Docker',
  'Excel', 'Express.js', 'Figma', 'Firebase', 'Git', 'GitHub', 'HTML', 'Java', 'Java Spring Boot',
  'JavaScript', 'Kubernetes', 'Linux', 'MongoDB', 'MySQL', 'NestJS', 'Next.js', 'Node.js',
  'PostgreSQL', 'Power BI', 'Python', 'React', 'REST APIs', 'SQL', 'TypeScript', 'Vue.js',
]
const blankJob = {
  title: '', employmentType: '', mode: '', location: '', openings: '1', deadline: '', description: '',
  minSalary: '', maxSalary: '', currency: 'INR', period: 'Month', visibleSalary: true,
  skills: '', preferredSkills: '', experience: '0', countInternships: false,
  programmes: '', learnerType: '', batchYears: '',
}

function loadJobs(key) {
  try {
    const jobs = JSON.parse(localStorage.getItem(key))
    return Array.isArray(jobs) ? jobs : []
  } catch {
    return []
  }
}

function loadApplicantJobId(storageKey) {
  try {
    return localStorage.getItem(`${storageKey}:selected-opening`) || ''
  } catch {
    return ''
  }
}

function JobField({ label, name, form, onChange, options, type = 'text', ...attributes }) {
  return <label>
    {label}
    {options ? <select name={name} value={form[name]} onChange={onChange} {...attributes}>
      <option value="">Select an option</option>
      {options.map((option) => <option key={option}>{option}</option>)}
    </select> : <input name={name} type={type} value={form[name]} onChange={onChange} {...attributes} />}
  </label>
}

function splitSkills(value) {
  return value.split(',').map((skill) => skill.trim()).filter(Boolean)
}

function JobSkillField({ label, name, value, otherSkills, catalog, onChange }) {
  const [focused, setFocused] = useState(false)
  const input = useRef(null)
  const parts = value.split(',')
  const query = parts.pop().trim().toLowerCase()
  const selected = new Set([...parts, ...splitSkills(otherSkills)].map((skill) => skill.trim().toLowerCase()))
  const suggestions = query ? catalog.filter((skill) => {
    const lower = skill.toLowerCase()
    return lower.includes(query) && !selected.has(lower)
  }).sort((first, second) => {
    const rank = (skill) => {
      const lower = skill.toLowerCase()
      return lower === query ? 0 : lower.startsWith(query) ? 1 : 2
    }
    return rank(first) - rank(second) || first.localeCompare(second)
  }).slice(0, 6) : []

  function select(skill) {
    onChange(name, [...parts.map((part) => part.trim()).filter(Boolean), skill, ''].join(', '))
  }

  return <div className="company-skill-field" onFocus={() => setFocused(true)} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
  }}>
    <label>
      {label}
      <input ref={input} name={name} autoComplete="off" value={value} placeholder="Type to find a skill" onChange={(event) => onChange(name, event.target.value)} onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          if (!event.repeat && suggestions[0]) select(suggestions[0])
        }
      }} />
    </label>
    {focused && suggestions.length > 0 && <div className="skill-catalog" role="group" aria-label={`${label} suggestions`}>
      {suggestions.map((skill) => <button className="button job-save" type="button" key={skill} onMouseDown={(event) => event.preventDefault()} onClick={() => {
        select(skill)
        input.current?.focus()
      }}>{skill}</button>)}
    </div>}
  </div>
}

function RecruiterOverview({ pipeline, onReview, onPost }) {
  const metrics = [
    ['To review', pipeline.filter(({ review }) => ['Applied', 'Under review'].includes(review.stage)).length],
    ...['Shortlisted', 'Interview', 'Offered'].map((stage) => [stage, pipeline.filter(({ review }) => review.stage === stage).length]),
  ]
  const active = pipeline.filter(({ review }) => review.stage !== 'Hired')

  return <>
    <div className="company-overview-grid recruiter-overview-grid">
      {metrics.map(([label, count]) => <section className="jobs-panel company-overview-metric" key={label}>
        <h2>{label}</h2><strong>{count}</strong>
      </section>)}
    </div>
    <section className="jobs-panel">
      <div className="company-jobs-actions">
        <h2>Candidates needing a next step</h2>
        <button type="button" className="button job-action" onClick={() => onReview()}>Open applicant pipeline</button>
      </div>
      {active.length ? <ul className="application-list">{active.map(({ job, candidate, review, slot }) => (
        <li key={`${job.id}:${slot}`}>
          <div><strong>{candidate.name}</strong><p>{job.title}</p></div>
          <div className="job-actions"><span className="application-status">{review.stage}</span>
            <button type="button" className="button job-save" onClick={() => onReview(job)}>View applicants</button>
          </div>
        </li>
      ))}</ul> : <p>No candidates are waiting for a stage update.</p>}
    </section>
    <div className="job-actions"><button type="button" className="button job-save" onClick={onPost}>Post a job</button></div>
  </>
}

export default function CompanyJobs({ companyId, email, role, preview, previewCompany = 'primary', registration, memberId, accessToken, onSignOut }) {
  const storageKey = preview ? workspaceKey(previewCompany) : `hilabsCompanyJobs:${companyId}`
  const [jobs, setJobs] = useState(() => loadJobs(storageKey))
  const showProfile = preview && role === 'Company HR'
  const [page, setPage] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get('page')
    if (showProfile && requested === 'profile') return 'profile'
    if (preview && role === 'Company Admin' && requested === 'recruiters') return 'recruiters'
    if (preview && role === 'Company Admin' && registration?.activatedAt && requested === 'welcome') return 'welcome'
    if (preview && requested === 'applicants') return 'applicants'
    return 'overview'
  })
  const [startInvitation, setStartInvitation] = useState(false)
  const [filter, setFilter] = useState('All')
  const [draft, setDraft] = useState(blankJob)
  const [applicantJobId, setApplicantJobId] = useState(() => loadApplicantJobId(storageKey))
  const [applicantSlot, setApplicantSlot] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [catalog, setCatalog] = useState(preview ? previewSkills : [])
  const editor = useRef(null)

  useEffect(() => {
    if (preview || !accessToken || page !== 'editor') return
    let active = true
    getSkillsCatalog(accessToken).then((skills) => {
      if (active) setCatalog([...new Set(skills.map((skill) => skill.name).filter((name) => name && !/^Postman Test Skill\b/i.test(name)))])
    }).catch(() => {
      if (active) setCatalog([])
    })
    return () => { active = false }
  }, [accessToken, page, preview])

  function navigate(nextPage, openInvitation = false) {
    if (page === 'welcome') {
      const url = new URL(window.location.href)
      url.searchParams.delete('page')
      window.history.replaceState(window.history.state, '', url)
      window.scrollTo(0, 0)
    }
    setStartInvitation(openInvitation)
    setError('')
    setNotice('')
    setPage(nextPage)
  }

  function openDraft(job = blankJob) {
    setDraft(job)
    navigate('editor')
  }

  const publishedJobs = jobs.filter((job) => job.status === 'Published')
  const draftCount = jobs.filter((job) => job.status === 'Draft').length
  const applicantJob = publishedJobs.find((job) => job.id === applicantJobId) || publishedJobs[0]
  const sampleStorageKey = `${storageKey}:sample-pipeline`
  const pipeline = preview ? loadSamplePipeline(sampleStorageKey, publishedJobs) : []
  const selectedApplicants = pipeline.filter(({ job }) => job.id === applicantJob?.id)

  function addApplicantForPreview() {
    setError('')
    setNotice('')
    try {
      addSampleApplicant(sampleStorageKey, applicantJob)
      setNotice('Sample applicant added.')
    } catch {
      setError('This browser couldn’t save the sample applicant.')
    }
  }

  function selectApplicantJob(job) {
    setApplicantJobId(job.id)
    try {
      localStorage.setItem(`${storageKey}:selected-opening`, job.id)
    } catch {
      // The selected opening still works for the current session.
    }
  }

  function openApplicants(job = applicantJob, slot = null) {
    setApplicantSlot(slot)
    if (job) selectApplicantJob(job)
    navigate('applicants')
  }

  function updateField(event) {
    const { name, value, type, checked } = event.target
    updateDraftField(name, type === 'checkbox' ? checked : value)
  }

  function updateDraftField(name, value) {
    setDraft((current) => ({ ...current, [name]: value }))
  }
  function saveJob(status) {
    const job = {
      ...draft, title: draft.title.trim(), skills: splitSkills(draft.skills).join(', '),
      preferredSkills: splitSkills(draft.preferredSkills).join(', '), id: draft.id || crypto.randomUUID(), status,
    }
    const stored = loadJobs(storageKey)
    const next = [job, ...stored.filter((item) => item.id !== job.id)]
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      setError('This browser couldn’t save the job.')
      return
    }
    setJobs(next)
    setDraft(job)
    setFilter(status)
    navigate('list')
    setNotice(status === 'Draft' ? 'Draft saved.' : 'Job published in this preview.')
  }

  function validatePublication() {
    if (!draft.title.trim() || !draft.location.trim() || !draft.description.trim()) return 'Enter a title, location, and description.'
    if (!draft.skills.split(',').some((skill) => skill.trim())) return 'Add at least one required skill.'
    if (!draft.deadline || new Date(draft.deadline).getTime() <= Date.now()) return 'Choose an application deadline in the future.'
    if (draft.minSalary && draft.maxSalary && Number(draft.minSalary) > Number(draft.maxSalary)) return 'Minimum salary must be lower than or equal to maximum salary.'
    return ''
  }

  function previewListing(event) {
    event.preventDefault()
    if (!editor.current.reportValidity()) return
    const problem = validatePublication()
    if (problem) setError(problem)
    else navigate('preview')
  }

  function publish() {
    const problem = validatePublication()
    if (problem) setError(problem)
    else saveJob('Published')
  }

  const field = (label, name, attributes = {}) => <JobField label={label} name={name} form={draft} onChange={updateField} {...attributes} />
  const visibleJobs = jobs.filter((job) => filter === 'All' || job.status === filter)
  const jobsActive = ['list', 'editor', 'preview', 'published'].includes(page)
  const canManageCompany = role === 'Company Admin'
  const previewRole = canManageCompany ? 'company' : 'recruiter'

  function openJob(job) {
    if (job.status === 'Draft') openDraft(job)
    else {
      setDraft(job)
      navigate('published')
    }
  }

  return <div className="company-jobs student-workspace student-workspace-dark">
    <header className="topbar">
      <a className="student-brand" href={preview ? window.location.search : '#overview'} aria-label="HiLabs Careers">
        <span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span>
      </a>
      {preview ? <div className="topbar-actions">
        {registration ? <strong>{registration.name}</strong> : <label className="company-switch">Company
          <select value={previewCompany} onChange={(event) => {
            window.location.search = `?preview=${previewRole}${event.target.value === 'secondary' ? '&company=secondary' : ''}`
          }}>
            {previewCompanies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <a className="company-exit" href="?preview=access&sample=1">Company access</a>
        <a className="company-exit" href={window.location.pathname}>Exit preview</a>
      </div>
        : <div className="topbar-actions"><span className="top-name">{email}</span><button className="button company-secondary" type="button" onClick={onSignOut}>Sign out</button></div>}
    </header>
    <div className="company-layout">
      <aside className="sidebar" aria-label="Company navigation">
        <nav className="side-nav">
          <button className={`nav-link ${page === 'overview' ? 'active' : ''}`} type="button" onClick={() => navigate('overview')} aria-current={page === 'overview' ? 'page' : undefined}>Overview</button>
          {canManageCompany && <button className={`nav-link ${page === 'verification' ? 'active' : ''}`} type="button" onClick={() => navigate('verification')} aria-current={page === 'verification' ? 'page' : undefined}>Company &amp; verification</button>}
          {canManageCompany && <button className={`nav-link ${page === 'recruiters' ? 'active' : ''}`} type="button" onClick={() => navigate('recruiters')} aria-current={page === 'recruiters' ? 'page' : undefined}>Recruiters &amp; invitations</button>}
          <button className={`nav-link ${jobsActive ? 'active' : ''}`} type="button" onClick={() => navigate('list')} aria-current={jobsActive ? 'page' : undefined}>Company jobs</button>
          {preview && <button className={`nav-link ${page === 'talent' ? 'active' : ''}`} type="button" onClick={() => navigate('talent')} aria-current={page === 'talent' ? 'page' : undefined}>Talent search</button>}
          <button className={`nav-link ${page === 'applicants' ? 'active' : ''}`} type="button" onClick={() => openApplicants()} aria-current={page === 'applicants' ? 'page' : undefined}>Applicants</button>
          {preview && <button className={`nav-link ${page === 'interviews' ? 'active' : ''}`} type="button" onClick={() => navigate('interviews')} aria-current={page === 'interviews' ? 'page' : undefined}>Interviews</button>}
          {showProfile && <button className={page === 'profile' ? 'nav-link active' : 'nav-link'} type="button" onClick={() => navigate('profile')} aria-current={page === 'profile' ? 'page' : undefined}>Recruiter profile</button>}
        </nav>
      </aside>
      <main className="main-content discover-jobs">
        <header className={`jobs-heading company-heading${canManageCompany ? '' : ' recruiter-heading'}`}>
          <span className="company-context">{role}</span>
          <PageHeading>{page === 'welcome' ? `Welcome to ${registration.name}` : page === 'profile' ? 'Recruiter profile' : page === 'overview' ? (canManageCompany ? 'Hiring overview' : 'Recruiter overview') : page === 'verification' ? 'Company & verification' : page === 'recruiters' ? 'Recruiters & invitations' : page === 'editor' ? (draft.id ? 'Edit job' : 'Post a job') : page === 'preview' ? 'Preview listing' : page === 'published' ? 'Job details' : page === 'interviews' ? 'Interviews' : page === 'talent' ? 'Talent search' : page === 'applicants' ? 'Applicants' : 'Company jobs'}</PageHeading>
          <p>{page === 'welcome' ? 'Your administrator account is active.' : page === 'profile' ? 'Update your contact details and review your company membership.' : page === 'overview' ? 'See what’s open and pick up where you left off.' : page === 'verification' ? 'Manage your company profile and review verification details.' : page === 'recruiters' ? 'Manage recruiter access for your company.' : page === 'list' ? 'Manage job drafts and published openings.' : page === 'interviews' ? 'Manage scheduling details for candidates at the interview stage.' : page === 'talent' ? 'Find learners by skill or programme.' : page === 'applicants' ? 'Review applications and manage hiring stages.' : 'Review the details students will see.'}</p>
        </header>
        {page !== 'talent' && page !== 'interviews' && page !== 'welcome' && <p className="company-preview-note">{page === 'applicants'
          ? 'Preview mode. Candidate updates and notes are saved in this browser.'
          : page === 'profile' ? 'Profile changes are saved in this browser only.'
          : page === 'verification' ? 'Company settings are saved in this browser.'
          : page === 'recruiters' ? 'Invitation and approval changes are saved in this browser.'
          : 'Preview mode. Jobs are stored in this browser and aren’t listed for students yet.'}</p>}
        {error && <div className="inline-state state-error" role="alert">{error}</div>}
        {notice && <div className="inline-state state-success" role="status">{notice}</div>}
        {page === 'profile' && showProfile && <RecruiterProfile
          storageKey={storageKey}
          memberId={memberId}
          company={registration || previewCompanies.find(item => item.id === previewCompany)}
        />}
        {page === 'talent' && preview && <CompanyTalentSearch />}
        {page === 'interviews' && preview && <CompanyInterviews key={sampleStorageKey} pipeline={pipeline} storageKey={sampleStorageKey} onReview={openApplicants} />}
        {page === 'verification' && canManageCompany && <CompanyVerification storageKey={storageKey} preview={preview} previewCompany={previewCompany} registration={registration} />}
        {page === 'recruiters' && canManageCompany && <CompanyRecruiters storageKey={storageKey} company={preview ? previewCompany : null} startInvitation={startInvitation} />}
        {page === 'welcome' && <section className="jobs-panel">
          <h2>Set up your hiring workspace</h2>
          <div className="job-actions">
            <button type="button" className="button job-action" onClick={() => navigate('verification')}>Review company details</button>
            <button type="button" className="button job-save" onClick={() => navigate('recruiters', true)}>Invite a recruiter</button>
            <button type="button" className="button job-save" onClick={() => openDraft()}>Create a job draft</button>
            <button type="button" className="button job-save" onClick={() => navigate('overview')}>Go to Hiring overview</button>
          </div>
        </section>}
        {page === 'overview' && !canManageCompany && <RecruiterOverview pipeline={pipeline} onReview={openApplicants} onPost={() => openDraft()} />}
        {page === 'overview' && canManageCompany && <>
          <div className="company-overview-grid">
            <section className="jobs-panel company-overview-metric">
              <h2>Published jobs</h2>
              <strong>{publishedJobs.length}</strong>
              <button type="button" className="button job-save" onClick={() => { setFilter('Published'); navigate('list') }}>View published jobs</button>
            </section>
            <section className="jobs-panel company-overview-metric">
              <h2>Drafts</h2>
              <strong>{draftCount}</strong>
              <button type="button" className="button job-save" onClick={() => { setFilter('Draft'); navigate('list') }}>View drafts</button>
            </section>
            <section className="jobs-panel company-overview-metric">
              <h2>Open positions</h2>
              <strong>{publishedJobs.reduce((total, job) => total + (Number(job.openings) || 0), 0)}</strong>
              <button type="button" className="button job-save" onClick={() => openApplicants()}>Review applicants</button>
            </section>
          </div>
          <section className="jobs-panel">
            <div className="company-jobs-actions"><h2>Recent job postings</h2><button type="button" className="button job-action" onClick={() => openDraft()}>Post a job</button></div>
            {jobs.length ? <ul className="application-list">{jobs.slice(0, 5).map((job) => <li key={job.id}>
              <div><strong>{job.title}</strong><p>{[job.location, job.mode, job.employmentType].filter(Boolean).join(' · ')}</p></div>
              <div className="job-actions"><span className="application-status">{job.status}</span>
                <button type="button" className="button job-save" onClick={() => openJob(job)}>{job.status === 'Draft' ? 'Edit draft' : 'View listing'}</button>
              </div>
            </li>)}</ul> : <p>No job postings yet. Create a draft to get started.</p>}
          </section>
        </>}
        {page === 'list' && <>
          <div className="company-jobs-actions">
            <div className="job-actions" aria-label="Filter by job status">{['All', 'Draft', 'Published'].map((status) => (
              <button type="button" className="button job-save" key={status} aria-pressed={filter === status} onClick={() => setFilter(status)}>{status}</button>
            ))}</div>
            <button type="button" className="button job-action" onClick={() => openDraft()}>Post a job</button>
          </div>
          <section className="jobs-panel">
            <h2>Job postings</h2>
            {visibleJobs.length ? <ul className="application-list">{visibleJobs.map((job) => <li key={job.id}>
              <div><strong>{job.title}</strong><p>{[job.location, job.mode, job.employmentType].filter(Boolean).join(' · ')}</p></div>
              <div className="job-actions"><span className="application-status">{job.status}</span>
                <button type="button" className="button job-save" onClick={() => openJob(job)}>{job.status === 'Draft' ? 'Edit draft' : 'View listing'}</button>
                {job.status === 'Published' && <button type="button" className="button job-save" onClick={() => openApplicants(job)}>View applicants</button>}
              </div>
            </li>)}</ul> : <p>{jobs.length ? 'No jobs match this filter.' : 'No job postings yet. Create a draft to get started.'}</p>}
          </section>
        </>}
        {page === 'editor' && <form ref={editor} className="company-editor" onSubmit={previewListing}>
          <section className="jobs-panel">
            <h2>Role essentials</h2>
            <div className="company-fields">
              {field('Job title', 'title', { required: true, maxLength: 180 })}
              {field('Employment type', 'employmentType', { required: true, options: employmentTypes })}
              {field('Work mode', 'mode', { required: true, options: workModes })}
              {field('Location', 'location', { required: true })}
              {field('Openings', 'openings', { required: true, type: 'number', min: 1 })}
              {field('Application deadline', 'deadline', { required: true, type: 'datetime-local' })}
            </div>
            <label>Job description<textarea name="description" value={draft.description} onChange={updateField} rows={4} required /></label>
          </section>
          <section className="jobs-panel">
            <h2>Compensation</h2>
            <div className="company-fields">
              {field('Minimum salary', 'minSalary', { type: 'number', min: 0 })}
              {field('Maximum salary', 'maxSalary', { type: 'number', min: 0 })}
              {field('Currency', 'currency')}
              {field('Salary period', 'period', { options: ['Hour', 'Day', 'Week', 'Month', 'Year'] })}
            </div>
            <label className="company-check"><input name="visibleSalary" type="checkbox" checked={draft.visibleSalary} onChange={updateField} />Show salary to students</label>
          </section>
          <section className="jobs-panel">
            <h2>Skills &amp; experience</h2>
            <div className="company-fields">
              <JobSkillField label="Required skills" name="skills" value={draft.skills} otherSkills={draft.preferredSkills} catalog={catalog} onChange={updateDraftField} />
              <JobSkillField label="Preferred skills" name="preferredSkills" value={draft.preferredSkills} otherSkills={draft.skills} catalog={catalog} onChange={updateDraftField} />
              {field('Minimum experience in months', 'experience', { type: 'number', min: 0 })}
            </div>
            <label className="company-check"><input name="countInternships" type="checkbox" checked={draft.countInternships} onChange={updateField} />Count internships toward experience</label>
          </section>
          <section className="jobs-panel">
            <h2>Eligibility</h2>
            <p>Leave these fields blank to open the role to all students.</p>
            <div className="company-fields">
              {field('Programmes', 'programmes', { placeholder: 'All programmes' })}
              <label>Learner type<select name="learnerType" value={draft.learnerType} onChange={updateField}>
                <option value="">All learner types</option><option>Enrolled</option><option>Placement support</option>
              </select></label>
              {field('Batch years', 'batchYears', { placeholder: 'For example, 2027, 2028' })}
            </div>
          </section>
          <div className="job-actions">
            <button type="submit" className="button job-action">Preview listing</button>
            <button type="button" className="button job-save" onClick={() => {
              if (draft.title.trim()) saveJob('Draft')
              else setError('Enter a job title before saving a draft.')
            }}>Save draft</button>
            <button type="button" className="button job-save" onClick={() => navigate('list')}>Cancel</button>
          </div>
        </form>}
        {(page === 'preview' || page === 'published') && <section className="jobs-panel">
          <h2>{draft.title}</h2>
          <p>{draft.location} · {draft.mode} · {draft.employmentType} · {draft.openings} {Number(draft.openings) === 1 ? 'opening' : 'openings'}</p>
          {draft.visibleSalary && (draft.minSalary || draft.maxSalary) && <strong>{draft.currency} {[draft.minSalary, draft.maxSalary].filter(Boolean).join('–')} / {draft.period.toLowerCase()}</strong>}
          <p className="application-letter">{draft.description}</p>
          <p><strong>Required skills</strong> · {splitSkills(draft.skills).join(', ')}</p>
          {splitSkills(draft.preferredSkills).length > 0 && <p><strong>Preferred skills</strong> · {splitSkills(draft.preferredSkills).join(', ')}</p>}
          <p><strong>Apply by</strong> · {new Date(draft.deadline).toLocaleString('en-IN')}</p>
          <div className="job-actions">
            {page === 'preview' && <><button className="button job-action" type="button" onClick={publish}>Publish job</button>
              <button className="button job-save" type="button" onClick={() => navigate('editor')}>Back to edit</button></>}
            {page === 'published' && <button className="button job-action" type="button" onClick={() => openApplicants(draft)}>View applicants</button>}
            <button className="button job-save" type="button" onClick={() => navigate('list')}>Company jobs</button>
          </div>
        </section>}
        {page === 'applicants' && <>
          {publishedJobs.length > 0 && <label className="company-switch">
            Job opening
            <select value={applicantJob.id} onChange={(event) => selectApplicantJob(publishedJobs.find((job) => job.id === event.target.value))}>
              {publishedJobs.map((job) => <option value={job.id} key={job.id}>{job.title}</option>)}
            </select>
          </label>}
          <CompanyApplicants
            key={`${applicantJob?.id ?? 'no-job'}:${applicantSlot}:${selectedApplicants.length}`}
            initialSlot={applicantSlot}
            applicants={selectedApplicants}
            job={applicantJob}
            storageKey={preview ? sampleStorageKey : storageKey}
            onBack={() => navigate('list')}
            onAddSample={preview ? addApplicantForPreview : undefined}
          />
        </>}
      </main>
    </div>
  </div>
}
