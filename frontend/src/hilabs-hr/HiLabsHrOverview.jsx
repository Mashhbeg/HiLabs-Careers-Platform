import PageHeading from '../shared/PageHeading.jsx'
import HiLabsHrAudit from './HiLabsHrAudit.jsx'
import HiLabsHrInvitations from './HiLabsHrInvitations.jsx'
import HiLabsHrImports from './HiLabsHrImports.jsx'
import { loadImportedLearners } from './hrLearnerImport.js'
import HiLabsHrProgrammes from './HiLabsHrProgrammes.jsx'
import HiLabsHrStudents from './HiLabsHrStudents.jsx'
import HiLabsHrCompanies from './HiLabsHrCompanies.jsx'
import placementBackground from '../assets/placement-background.png'

const sampleLearners = [{
  id: 'preview-learner',
  name: 'Ananya Verma',
  programme: 'Data Analytics & Gen-AI',
  cohort: 'Batch 2028',
  readiness: 85,
  placements: [{ id: 'preview-placement', role: 'Data Analyst Intern', company: 'Example Analytics', stage: 'Interview' }],
}]



const metrics = [
  ['Learners', 'No learner records to show.'],
  ['Active placements', 'No placement activity to show.'],
  ['Partner companies', 'No partner companies to show.'],
]

function PlacementActivity({ learners, recordHref }) {
  const activity = learners.flatMap((learner) => learner.placements.map((placement) => ({ learner, placement })))
  return <section className="jobs-panel">
    <h2>Placement activity</h2>
    {activity.length === 0 ? <p>No placement activity yet.</p> : <ul className="application-list">
      {activity.map(({ learner, placement }) => <li key={placement.id}>
        <div className="hr-placement-copy">
          {recordHref && <a className="jobs-back" href={recordHref(learner.id)}>{learner.name}</a>}
          <strong>{placement.role}</strong>
          <p>{placement.company}</p>
        </div>
        <span className="application-status">{placement.stage}</span>
      </li>)}
    </ul>}
  </section>
}

export default function HiLabsHrOverview({ page, learnerId, showSample }) {
  let imported = []
  try { imported = loadImportedLearners() } catch { /* The import screen reports storage errors. */ }
  const learners = [...(showSample ? sampleLearners : []), ...imported]
  const showRecord = page === 'student-record'
  const showStudents = page === 'students' || showRecord
  const showPlacements = page === 'placements'
  const showInvitations = page === 'invitations'
  const showAudit = page === 'audit'
  const showImports = page === 'imports'
  const showProgrammes = page === 'programmes'
  const creating = page === 'create-partner'
  const showCompanies = page === 'companies' || creating
  const learner = showRecord ? learners.find(({ id }) => id === learnerId) : undefined
  const sampleParam = showSample ? '&sample=1' : ''
  const overviewHref = `?preview=hr${sampleParam}`
  const studentsHref = `?preview=hr&page=students${sampleParam}`
  const placementsHref = `?preview=hr&page=placements${sampleParam}`
  const recordHref = (id) => `?preview=hr&page=student-record&learner=${encodeURIComponent(id)}${sampleParam}`
  const title = creating ? 'Create partner' : showAudit ? 'Audit trail' : showInvitations ? 'Company invitations' : showImports ? 'Learner imports' : showProgrammes ? 'Programmes & cohorts' : showCompanies ? 'Partner companies' : showRecord ? learner?.name ?? 'Student record' :
    showStudents ? 'Student directory' : showPlacements ? 'Placement tracking' : 'Placement overview'
  const description = creating ? 'Register a partner company and record your verification checks.' : showAudit ? 'Review recorded changes to learners, programmes, and companies.' : showInvitations ? 'Invite partner companies and manage their registration access.' : showImports ? 'Upload learner records and review them before importing.' : showProgrammes ? 'Manage programme details and learner cohort labels.' : showCompanies ? 'Find partners and review their company information and verification status.' : showRecord ? 'Enrolment, profile readiness, and placement activity.' :
    showStudents ? 'Find learners by name, programme, or cohort.' :
      showPlacements ? 'Follow learner applications through the hiring process.' : 'Oversee learners, hiring progress, and partner companies.'
  return <div className="company-jobs student-workspace student-workspace-dark hilabs-hr-workspace">
    <header className="topbar">
      <a className="student-brand" href={overviewHref}>
        <span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span>
      </a>
      <a className="company-exit" href={window.location.pathname}>Exit preview</a>
    </header>
    <div className="company-layout">
      <aside className="sidebar">
        <nav className="side-nav" aria-label="HiLabs HR">
          <a href={overviewHref} className={showStudents || showPlacements || showCompanies || showProgrammes || showImports || showInvitations || showAudit ? 'nav-link' : 'nav-link active'} aria-current={showStudents || showPlacements || showCompanies || showProgrammes || showImports || showInvitations || showAudit ? undefined : 'page'}>Overview</a>
          <a href={studentsHref} className={showStudents ? 'nav-link active' : 'nav-link'} aria-current={showStudents ? 'page' : undefined}>Students</a>
          <a href={placementsHref} className={showPlacements ? 'nav-link active' : 'nav-link'} aria-current={showPlacements ? 'page' : undefined}>Placements</a>
          <a href={`?preview=hr&page=companies${sampleParam}`} className={showCompanies ? 'nav-link active' : 'nav-link'} aria-current={showCompanies ? 'page' : undefined}>Companies</a>
          <a href={`?preview=hr&page=programmes${sampleParam}`} className={showProgrammes ? 'nav-link active' : 'nav-link'} aria-current={showProgrammes ? 'page' : undefined}>Programmes</a>
          <a href={`?preview=hr&page=imports${sampleParam}`} className={showImports ? 'nav-link active' : 'nav-link'} aria-current={showImports ? 'page' : undefined}>Learner imports</a>
          <a href={`?preview=hr&page=invitations${sampleParam}`} className={showInvitations ? 'nav-link active' : 'nav-link'} aria-current={showInvitations ? 'page' : undefined}>Company invitations</a>
          <a href={`?preview=hr&page=audit${sampleParam}`} className={showAudit ? 'nav-link active' : 'nav-link'} aria-current={showAudit ? 'page' : undefined}>Audit trail</a>
        </nav>
      </aside>
      <main id="hr-overview" className="main-content discover-jobs">
        <header
          className="jobs-heading company-heading"
          style={{ background: `linear-gradient(90deg, #131629 10%, #131629e6 36%, #13162914 80%), url("${placementBackground}") right 65% / cover no-repeat` }}
        >
          <span className="company-context">HiLabs HR</span>
          <PageHeading pageTitle={showRecord ? 'Student record' : title}>{title}</PageHeading>
          <p>{description}</p>
        </header>
        {showAudit ? <HiLabsHrAudit /> : showInvitations ? <HiLabsHrInvitations /> : showImports ? <HiLabsHrImports /> : showProgrammes ? <HiLabsHrProgrammes /> : showCompanies ? <HiLabsHrCompanies showSample={showSample} creating={creating} createHref={`?preview=hr&page=create-partner${sampleParam}`} /> : showRecord ? <>
          <a className="jobs-back" href={studentsHref}>Back to Student directory</a>
          {learner ? <>
            <div className="company-fields">
              <section className="jobs-panel">
                <h2>Enrolment</h2>
                <p>{learner.programme} · {learner.cohort}</p>
              </section>
              <section className="jobs-panel">
                <h2>Profile readiness</h2>
                <p>{learner.readiness}% complete</p>
                <progress aria-label="Profile readiness" max={100} value={learner.readiness} />
              </section>
            </div>
            <PlacementActivity learners={[learner]} />
          </> : <section className="jobs-panel"><p>This learner record is unavailable.</p></section>}
        </> : showStudents ? <HiLabsHrStudents learners={learners} recordHref={recordHref} /> :
          showPlacements ? <PlacementActivity learners={learners} recordHref={recordHref} /> : <>
        <div className="company-overview-grid">
          {metrics.map(([name, empty]) => <section className="jobs-panel company-overview-metric" key={name}>
            <h2>{name}</h2>
            <p>{empty}</p>
          </section>)}
        </div>
        <section className="jobs-panel">
          <h2>Recent placement activity</h2>
          <p>Stage changes and hiring updates will appear here.</p>
        </section>
        </>}
      </main>
    </div>
  </div>
}
