import HiLabsHrStudents from './HiLabsHrStudents.jsx'
import placementBackground from './assets/placement-background.png'

const sampleLearners = [{ id: 'preview-learner', name: 'Ananya Verma', programme: 'Data Analytics & Gen-AI', cohort: 'Batch 2028' }]

const sections = ['Placements', 'Companies', 'Programmes', 'Learner imports', 'Company invitations', 'Audit trail']

const metrics = [
  ['Learners', 'No learner records to show.'],
  ['Active placements', 'No placement activity to show.'],
  ['Partner companies', 'No partner companies to show.'],
]

export default function HiLabsHrOverview({ page, showSample }) {
  const showStudents = page === 'students'
  return <div className="company-jobs student-workspace student-workspace-dark hilabs-hr-workspace">
    <header className="topbar">
      <a className="student-brand" href="?preview=hr">
        <span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span>
      </a>
      <a className="company-exit" href={window.location.pathname}>Exit preview</a>
    </header>
    <div className="company-layout">
      <aside className="sidebar">
        <nav className="side-nav" aria-label="HiLabs HR">
          <a href="?preview=hr" className={showStudents ? 'nav-link' : 'nav-link active'} aria-current={showStudents ? undefined : 'page'}>Overview</a>
          <a href="?preview=hr&page=students" className={showStudents ? 'nav-link active' : 'nav-link'} aria-current={showStudents ? 'page' : undefined}>Students</a>
          {sections.map((section) => <span className="nav-link hr-nav-pending" key={section} aria-disabled="true">{section}</span>)}
        </nav>
      </aside>
      <main id="hr-overview" className="main-content discover-jobs">
        <header
          className="jobs-heading company-heading"
          style={{ background: `linear-gradient(90deg, #131629 10%, #131629e6 36%, #13162914 80%), url("${placementBackground}") right 65% / cover no-repeat` }}
        >
          <span className="company-context">HiLabs HR</span>
          <h1>{showStudents ? 'Student directory' : 'Placement overview'}</h1>
          <p>{showStudents ? 'Find learners by name, programme, or cohort.' : 'Oversee learners, hiring progress, and partner companies.'}</p>
        </header>
        {showStudents ? <HiLabsHrStudents learners={showSample ? sampleLearners : undefined} /> : <>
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
