import PageHeading from '../shared/PageHeading.jsx'
import HiLabsHrCompanies from '../hilabs-hr/HiLabsHrCompanies.jsx'
import MasterAdminStaff from './MasterAdminStaff.jsx'
import MasterAdminStudents from './MasterAdminStudents.jsx'
import MasterAdminSettings from './MasterAdminSettings.jsx'
import MasterAdminOverride from './MasterAdminOverride.jsx'
import HiLabsHrProgrammes from '../hilabs-hr/HiLabsHrProgrammes.jsx'
import HiLabsHrAudit from '../hilabs-hr/HiLabsHrAudit.jsx'
import governanceBackground from '../assets/governance-background.png'

const pages = {
  overview: ['Overview', 'Platform overview', 'Manage partner access, staff, and platform policy.'],
  companies: ['Company approvals', 'Company approvals', 'Review company information and registration decisions.'],
  programmes: ['Programmes & cohorts', 'Programmes & cohorts', 'Manage the shared programme catalogue.'],
  audit: ['Audit trail', 'Audit trail', 'Review recorded platform activity.'],
  staff: ['HiLabs HR administration', 'HiLabs HR administration', 'Manage staff records and company assignments.'],
  students: ['Student oversight', 'Student oversight', 'Review learner records, enrolment details, and account status.'],
  settings: ['Platform settings', 'Platform settings', 'Review platform rules, invitation expiry, and access limits.'],
  override: ['Audited override', 'Audited override', 'Review exceptional changes and record the reason for each request.'],
}

export default function MasterAdminOverview({ page, showSample }) {
  const selected = pages[page] ? page : 'overview'
  const [, title, description] = pages[selected]
  const sampleParam = showSample ? '&sample=1' : ''
  const href = (destination) => `?preview=admin&page=${destination}${sampleParam}`
  return <div className="company-jobs student-workspace student-workspace-dark master-admin-workspace">
    <header className="topbar">
      <a className="student-brand" href={href('overview')}>
        <span className="student-brand-mark" aria-hidden="true">H</span><span>HiLabs Careers</span>
      </a>
      <a className="company-exit" href={window.location.pathname}>Exit preview</a>
    </header>
    <div className="company-layout">
      <aside className="sidebar">
        <nav className="side-nav" aria-label="Master Admin">
          <a className={selected === 'overview' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'overview' ? 'page' : undefined} href={href('overview')}>Overview</a>
          <a className={selected === 'companies' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'companies' ? 'page' : undefined} href={href('companies')}>Company approvals</a>
          <a className={selected === 'staff' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'staff' ? 'page' : undefined} href={href('staff')}>HiLabs HR administration</a>
          <a className={selected === 'students' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'students' ? 'page' : undefined} href={href('students')}>Student oversight</a>
          <a className={selected === 'programmes' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'programmes' ? 'page' : undefined} href={href('programmes')}>Programmes &amp; cohorts</a>
          <a className={selected === 'settings' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'settings' ? 'page' : undefined} href={href('settings')}>Platform settings</a>
          <a className={selected === 'audit' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'audit' ? 'page' : undefined} href={href('audit')}>Audit trail</a>
          <a className={selected === 'override' ? 'nav-link active' : 'nav-link'} aria-current={selected === 'override' ? 'page' : undefined} href={href('override')}>Audited override</a>
        </nav>
      </aside>
      <main className="main-content discover-jobs">
        <header className="jobs-heading" style={{ background: `linear-gradient(90deg, #121725 10%, #121725df 38%, #12172514 80%), url("${governanceBackground}") right center / cover no-repeat` }}>
          <span className="company-context">Master Admin</span>
          <PageHeading>{title}</PageHeading>
          <p>{description}</p>
        </header>
        {selected === 'overview' && <>
          <div className="company-overview-grid">
            <section className="jobs-panel">
              <h2>Partner review</h2>
              <p>Review registration details and approve partner companies.</p>
              <div className="job-actions"><a className="button job-action" href={href('companies')}>Review companies</a></div>
            </section>
            <section className="jobs-panel">
              <h2>Programme catalogue</h2>
              <p>Keep programme details and cohort labels current.</p>
              <div className="job-actions"><a className="button job-save" href={href('programmes')}>Manage programmes</a></div>
            </section>
            <section className="jobs-panel">
              <h2>Platform activity</h2>
              <p>Inspect recorded company decisions and operational changes.</p>
              <div className="job-actions"><a className="button job-save" href={href('audit')}>Open audit trail</a></div>
            </section>
          </div>
        </>}
        {selected === 'companies' && <HiLabsHrCompanies showSample={showSample} />}
        {selected === 'staff' && <MasterAdminStaff />}
        {selected === 'students' && <MasterAdminStudents />}
        {selected === 'settings' && <MasterAdminSettings />}
        {selected === 'override' && <MasterAdminOverride />}
        {selected === 'programmes' && <HiLabsHrProgrammes />}
        {selected === 'audit' && <HiLabsHrAudit />}
      </main>
    </div>
  </div>
}
