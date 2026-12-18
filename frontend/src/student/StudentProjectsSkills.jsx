import { useEffect, useMemo, useState } from 'react'
import {
  createStudentCertification,
  createStudentProject,
  deleteStudentCertification,
  deleteStudentProject,
  getSkillsCatalog,
  getStudentCertifications,
  getStudentProjects,
  getStudentSkills,
  replaceStudentSkills,
  updateStudentCertification,
  updateStudentProject,
} from '../services/studentProfile.js'

const emptyProject = { title: '', projectUrl: '', description: '' }
const emptyCertification = {
  name: '', issuingOrganization: '', issueDate: '', expirationDate: '', credentialId: '', credentialUrl: '',
}

function RecordField({ id, name = id, label, value, onChange, required = false, type = 'text', placeholder }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{label}{required && <b aria-hidden="true"> *</b>}</span>
      <input id={id} name={name} type={type} value={value} onChange={onChange} required={required} placeholder={placeholder} />
    </label>
  )
}

function dateLabel(value) {
  if (!value) return ''
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' }).format(date)
}

function recordList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

export default function StudentProjectsSkills({ accessToken, onRecordsChanged }) {
  const [projects, setProjects] = useState([])
  const [catalog, setCatalog] = useState([])
  const [selectedSkills, setSelectedSkills] = useState([])
  const [skillsEtag, setSkillsEtag] = useState(null)
  const [certifications, setCertifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [projectForm, setProjectForm] = useState(emptyProject)
  const [editingProjectId, setEditingProjectId] = useState(null)
  const [showProjectForm, setShowProjectForm] = useState(true)
  const [certificationForm, setCertificationForm] = useState(emptyCertification)
  const [editingCertificationId, setEditingCertificationId] = useState(null)
  const [showCertificationForm, setShowCertificationForm] = useState(false)
  const [skillQuery, setSkillQuery] = useState('')
  const [skillsDirty, setSkillsDirty] = useState(false)

  const loadRecords = async ({ preserveSkills = false } = {}) => {
    setLoading(true)
    setError('')
    try {
      const [projectRows, skillRows, catalogRows, certificationRows] = await Promise.all([
        getStudentProjects(accessToken),
        getStudentSkills(accessToken),
        getSkillsCatalog(accessToken),
        getStudentCertifications(accessToken),
      ])
      setProjects(recordList(projectRows))
      if (!preserveSkills) {
        setSelectedSkills(recordList(skillRows.skills))
        setSkillsEtag(skillRows.etag)
        setSkillsDirty(false)
      }
      setCatalog(recordList(catalogRows))
      setCertifications(recordList(certificationRows))
      setShowProjectForm(recordList(projectRows).length === 0)
    } catch (requestError) {
      setError(requestError.message || 'Could not load projects, skills, and certifications.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // The loader synchronizes this view with authenticated API records.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadRecords()
    // Load once for this authenticated student session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken])

  const availableSkills = useMemo(() => {
    const query = skillQuery.trim().toLowerCase()
    if (!query) return []
    return catalog.filter((skill) => (
      !/^Postman Test Skill\b/i.test(skill.name)
      && skill.name.toLowerCase().includes(query)
    ))
  }, [catalog, skillQuery])

  const refreshCompletion = async () => {
    await onRecordsChanged?.()
  }

  const updateProjectField = (event) => {
    setProjectForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const cancelProject = () => {
    setProjectForm(emptyProject)
    setEditingProjectId(null)
    setShowProjectForm(false)
  }

  const saveProject = async (event) => {
    event.preventDefault()
    setBusy('project')
    setError('')
    setNotice('')
    const changes = {
      title: projectForm.title.trim(),
      description: projectForm.description.trim(),
      projectUrl: projectForm.projectUrl.trim() || null,
    }
    try {
      if (editingProjectId) await updateStudentProject(accessToken, editingProjectId, changes)
      else await createStudentProject(accessToken, changes)
      await loadRecords({ preserveSkills: true })
      await refreshCompletion()
      setProjectForm(emptyProject)
      setEditingProjectId(null)
      setShowProjectForm(false)
      setNotice(editingProjectId ? 'Project updated.' : 'Project added.')
    } catch (requestError) {
      setError(requestError.message || 'Could not save this project.')
    } finally {
      setBusy('')
    }
  }

  const editProject = (record) => {
    setProjectForm({
      title: record.title || '',
      projectUrl: record.projectUrl || '',
      description: record.description || '',
    })
    setEditingProjectId(record.id)
    setShowProjectForm(true)
  }

  const removeProject = async (record) => {
    if (!window.confirm(`Delete “${record.title}”? This cannot be undone.`)) return
    setBusy(`project:${record.id}`)
    setError('')
    setNotice('')
    try {
      await deleteStudentProject(accessToken, record.id)
      await loadRecords({ preserveSkills: true })
      await refreshCompletion()
      setNotice('Project deleted.')
    } catch (requestError) {
      setError(requestError.message || 'Could not delete this project.')
    } finally {
      setBusy('')
    }
  }

  const toggleSkill = (skill) => {
    const id = skill.skillId || skill.id
    setSelectedSkills((current) => current.some((item) => (item.skillId || item.id) === id)
      ? current.filter((item) => (item.skillId || item.id) !== id)
      : [...current, { skillId: id, name: skill.name }])
    setSkillsDirty(true)
    setNotice('')
  }

  const saveSkills = async (skills) => {
    if (loading || busy || !skillsEtag) return
    setBusy('skills')
    setError('')
    setNotice('')
    try {
      const result = await replaceStudentSkills(
        accessToken,
        skillsEtag,
        skills.map((skill) => skill.skillId || skill.id),
      )
      setSelectedSkills(recordList(result.skills))
      setSkillsEtag(result.etag || skillsEtag)
      setSkillsDirty(false)
      setSkillQuery('')
      await refreshCompletion()
      setNotice('Skills saved.')
    } catch (requestError) {
      setError(requestError.status === 412
        ? 'Your skills changed elsewhere. Reload this page and try again.'
        : requestError.message || 'Could not save your skills.')
    } finally {
      setBusy('')
    }
  }

  const saveFirstSuggestion = (event) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (event.repeat || loading || busy || !skillsEtag) return
    const firstSuggestion = availableSkills.find((skill) => {
      const id = skill.skillId || skill.id
      return !selectedSkills.some((item) => (item.skillId || item.id) === id)
    })
    if (firstSuggestion) void saveSkills([...selectedSkills, firstSuggestion])
  }

  const updateCertificationField = (event) => {
    setCertificationForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const cancelCertification = () => {
    setCertificationForm(emptyCertification)
    setEditingCertificationId(null)
    setShowCertificationForm(false)
  }

  const saveCertification = async (event) => {
    event.preventDefault()
    setBusy('certification')
    setError('')
    setNotice('')
    const changes = {
      name: certificationForm.name.trim(),
      issuingOrganization: certificationForm.issuingOrganization.trim(),
      issueDate: certificationForm.issueDate,
      expirationDate: certificationForm.expirationDate || null,
      credentialId: certificationForm.credentialId.trim() || null,
      credentialUrl: certificationForm.credentialUrl.trim() || null,
    }
    try {
      if (editingCertificationId) await updateStudentCertification(accessToken, editingCertificationId, changes)
      else await createStudentCertification(accessToken, changes)
      await loadRecords({ preserveSkills: true })
      setCertificationForm(emptyCertification)
      setEditingCertificationId(null)
      setShowCertificationForm(false)
      setNotice(editingCertificationId ? 'Certification updated.' : 'Certification added.')
    } catch (requestError) {
      setError(requestError.message || 'Could not save this certification.')
    } finally {
      setBusy('')
    }
  }

  const editCertification = (record) => {
    setCertificationForm({
      name: record.name || '',
      issuingOrganization: record.issuingOrganization || '',
      issueDate: record.issueDate?.slice(0, 10) || '',
      expirationDate: record.expirationDate?.slice(0, 10) || '',
      credentialId: record.credentialId || '',
      credentialUrl: record.credentialUrl || '',
    })
    setEditingCertificationId(record.id)
    setShowCertificationForm(true)
  }

  const removeCertification = async (record) => {
    if (!window.confirm(`Delete “${record.name}”? This cannot be undone.`)) return
    setBusy(`certification:${record.id}`)
    setError('')
    setNotice('')
    try {
      await deleteStudentCertification(accessToken, record.id)
      await loadRecords({ preserveSkills: true })
      setNotice('Certification deleted.')
    } catch (requestError) {
      setError(requestError.message || 'Could not delete this certification.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="record-workspace">
      {loading && <div className="inline-state" role="status">Loading projects and skills…</div>}
      {error && <div className="inline-state state-error" role="alert">{error}</div>}
      {notice && <div className="inline-state state-success" role="status">{notice}</div>}

      <section className="profile-card record-section">
        <div className="card-heading">
          <div><h2>Projects</h2><p>Show the work you’ve built and what you contributed.</p></div>
          {projects.length > 0 && !showProjectForm && <button className="button button-outline" type="button" onClick={() => { setProjectForm(emptyProject); setEditingProjectId(null); setShowProjectForm(true) }}>Add project</button>}
        </div>
        {projects.map((record) => (
          <article className="record-item" key={record.id}>
            <div className="record-item-copy">
              <h3>{record.title}</h3>
              {record.projectUrl && <p><a href={record.projectUrl} target="_blank" rel="noreferrer">View project</a></p>}
              <p className="record-description">{record.description}</p>
              {(record.startDate || record.endDate) && <span>{dateLabel(record.startDate)}{record.endDate ? ` – ${dateLabel(record.endDate)}` : record.startDate ? ' – Present' : ''}</span>}
            </div>
            <div className="record-item-actions">
              <button className="button button-outline" type="button" onClick={() => editProject(record)}>Edit</button>
              <button className="button button-danger-outline" type="button" onClick={() => removeProject(record)} disabled={busy === `project:${record.id}`} aria-label={`Delete project ${record.title}`}>{busy === `project:${record.id}` ? 'Deleting…' : 'Delete'}</button>
            </div>
          </article>
        ))}
        {projects.length === 0 && !loading && <div className="records-empty"><strong>No projects added yet</strong><span>Add a project when you’re ready.</span></div>}
        {showProjectForm && <form className="record-form" onSubmit={saveProject}>
          <h3>{editingProjectId ? 'Edit project' : projects.length === 0 ? 'Add your first project' : 'Add a project'}</h3>
          <div className="field-grid">
            <RecordField id="project-title" name="title" label="Project title" value={projectForm.title} onChange={updateProjectField} required placeholder="e.g. Inventory API" />
            <RecordField id="project-url" name="projectUrl" label="Project link · optional" value={projectForm.projectUrl} onChange={updateProjectField} placeholder="https://github.com/you/project" />
          </div>
          <label className="field" htmlFor="project-description">
            <span className="field-label">Description</span>
            <textarea id="project-description" name="description" value={projectForm.description} onChange={updateProjectField} rows="3" maxLength="5000" required placeholder="What you built and the tools or skills you used." />
          </label>
          <div className="record-form-actions">
            <button className="button button-primary" type="submit" disabled={busy === 'project'}>{busy === 'project' ? 'Saving…' : 'Save project'}</button>
            {(projects.length > 0 || editingProjectId) && <button className="button button-outline" type="button" onClick={cancelProject} disabled={busy === 'project'}>Cancel</button>}
          </div>
        </form>}
      </section>

      <section className="profile-card record-section">
        <div className="card-heading"><div><h2>Skills</h2><p>{selectedSkills.length} skill{selectedSkills.length === 1 ? '' : 's'} added · Add skills that describe your strengths.</p></div></div>
        <div className="selected-skill-list" aria-label="Selected skills">
          {selectedSkills.map((skill) => {
            const id = skill.skillId || skill.id
            return <button className="skill-chip selected" key={id} type="button" disabled={busy === 'skills'} onClick={() => toggleSkill(skill)} aria-label={`Remove ${skill.name}`} title={`Remove ${skill.name}`}>{skill.name}<span aria-hidden="true"> ×</span></button>
          })}
          {selectedSkills.length === 0 && <div className="records-empty"><strong>No skills added yet</strong><span>Choose skills from the catalog below.</span></div>}
        </div>
        <label className="field skill-search" htmlFor="skill-search">
          <span className="field-label">Find a skill</span>
          <input id="skill-search" type="search" value={skillQuery} readOnly={busy === 'skills'} onChange={(event) => setSkillQuery(event.target.value)} onKeyDown={saveFirstSuggestion} placeholder="Search the skills catalog" />
        </label>
        <div className="skill-catalog" aria-label="Available skills">
          {availableSkills.map((skill) => {
            const id = skill.skillId || skill.id
            const selected = selectedSkills.some((item) => (item.skillId || item.id) === id)
            return <button className={`skill-chip ${selected ? 'selected' : ''}`} key={id} type="button" aria-pressed={selected} disabled={busy === 'skills'} onClick={() => toggleSkill(skill)}>{selected ? '✓ ' : '+ '}{skill.name}</button>
          })}
          {!skillQuery.trim() && <span className="field-help">Search the catalog to add a skill.</span>}
          {skillQuery.trim() && availableSkills.length === 0 && <span className="field-help">No matching skills found.</span>}
        </div>
        <div className="record-form-actions skill-save-actions">
          <button className="button button-primary" type="button" onClick={() => void saveSkills(selectedSkills)} disabled={!skillsDirty || loading || Boolean(busy) || !skillsEtag}>{busy === 'skills' ? 'Saving…' : 'Save skills'}</button>
          {skillsDirty && <span className="field-help">Save your changes to update profile completion.</span>}
        </div>
      </section>

      <section className="profile-card record-section">
        <div className="card-heading">
          <div><h2>Certifications <span className="optional-label">· optional</span></h2><p>Add certifications to your profile.</p></div>
          {!showCertificationForm && <button className="button button-outline" type="button" onClick={() => { setCertificationForm(emptyCertification); setEditingCertificationId(null); setShowCertificationForm(true) }}>Add certification</button>}
        </div>
        {certifications.map((record) => (
          <article className="record-item" key={record.id}>
            <div className="record-item-copy">
              <h3>{record.name}</h3>
              <p>{record.issuingOrganization}</p>
              <span>{dateLabel(record.issueDate)}{record.expirationDate ? ` – ${dateLabel(record.expirationDate)}` : ''}</span>
              {record.credentialUrl && <p><a href={record.credentialUrl} target="_blank" rel="noreferrer">View credential</a></p>}
            </div>
            <div className="record-item-actions">
              <button className="button button-outline" type="button" onClick={() => editCertification(record)}>Edit</button>
              <button className="button button-danger-outline" type="button" onClick={() => removeCertification(record)} disabled={busy === `certification:${record.id}`} aria-label={`Delete certification ${record.name}`}>{busy === `certification:${record.id}` ? 'Deleting…' : 'Delete'}</button>
            </div>
          </article>
        ))}
        {certifications.length === 0 && !showCertificationForm && !loading && <div className="records-empty"><strong>No certifications added yet</strong><span>Add a certification when you have one.</span></div>}
        {showCertificationForm && <form className="record-form" onSubmit={saveCertification}>
          <h3>{editingCertificationId ? 'Edit certification' : 'Add certification'}</h3>
          <div className="field-grid">
            <RecordField id="certification-name" name="name" label="Certification name" value={certificationForm.name} onChange={updateCertificationField} required />
            <RecordField id="certification-issuer" name="issuingOrganization" label="Issuing organization" value={certificationForm.issuingOrganization} onChange={updateCertificationField} required />
            <RecordField id="certification-issue-date" name="issueDate" label="Issue date" value={certificationForm.issueDate} onChange={updateCertificationField} required type="date" />
            <RecordField id="certification-expiration-date" name="expirationDate" label="Expiration date · optional" value={certificationForm.expirationDate} onChange={updateCertificationField} type="date" />
            <RecordField id="certification-credential-id" name="credentialId" label="Credential ID · optional" value={certificationForm.credentialId} onChange={updateCertificationField} />
            <RecordField id="certification-credential-url" name="credentialUrl" label="Credential URL · optional" value={certificationForm.credentialUrl} onChange={updateCertificationField} type="url" />
          </div>
          <div className="record-form-actions">
            <button className="button button-primary" type="submit" disabled={busy === 'certification'}>{busy === 'certification' ? 'Saving…' : 'Save certification'}</button>
            <button className="button button-outline" type="button" onClick={cancelCertification} disabled={busy === 'certification'}>Cancel</button>
          </div>
        </form>}
      </section>
    </div>
  )
}
