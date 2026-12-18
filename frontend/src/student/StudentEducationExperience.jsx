import { useCallback, useEffect, useState } from 'react'
import {
  createStudentEducation,
  createStudentExperience,
  deleteStudentEducation,
  deleteStudentExperience,
  getStudentEducations,
  getStudentExperiences,
  updateStudentEducation,
  updateStudentExperience,
} from '../services/studentProfile.js'

const emptyEducation = {
  institution: '',
  degree: '',
  fieldOfStudy: '',
  startDate: '',
  endDate: '',
  grade: '',
}

const emptyExperience = {
  companyName: '',
  jobTitle: '',
  employmentType: 'INTERNSHIP',
  location: '',
  startDate: '',
  endDate: '',
  isCurrent: false,
  description: '',
}

function dateLabel(value) {
  if (!value) return ''
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' }).format(date)
}

function RecordField({ id, label, value, onChange, required = false, type = 'text', placeholder }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{label}{required && <b aria-hidden="true"> *</b>}</span>
      <input id={id} name={id} type={type} value={value} onChange={onChange} required={required} placeholder={placeholder} />
    </label>
  )
}

function formatEmploymentType(value) {
  return (value || '').toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export default function StudentEducationExperience({ accessToken, onRecordsChanged }) {
  const [educations, setEducations] = useState([])
  const [experiences, setExperiences] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [educationForm, setEducationForm] = useState(emptyEducation)
  const [experienceForm, setExperienceForm] = useState(emptyExperience)
  const [editingEducationId, setEditingEducationId] = useState(null)
  const [editingExperienceId, setEditingExperienceId] = useState(null)
  const [showEducationForm, setShowEducationForm] = useState(false)
  const [showExperienceForm, setShowExperienceForm] = useState(false)
  const [deletingId, setDeletingId] = useState(null)

  const fetchRecords = useCallback((signal) => {
    return Promise.all([
      getStudentEducations(accessToken),
      getStudentExperiences(accessToken),
    ]).then(([educationRows, experienceRows]) => {
      if (signal?.aborted) return
      setEducations(educationRows)
      setExperiences(experienceRows)
    }).catch((requestError) => {
      if (!signal?.aborted) setError(requestError.message || 'Could not load education and experience.')
    }).finally(() => {
      if (!signal?.aborted) setLoading(false)
    })
  }, [accessToken])

  useEffect(() => {
    const controller = new AbortController()
    fetchRecords(controller.signal)
    return () => controller.abort()
  }, [fetchRecords])

  function loadRecords() {
    setLoading(true)
    setError('')
    return fetchRecords()
  }

  const updateEducationField = (event) => {
    setEducationForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const updateExperienceField = (event) => {
    const { name, value, checked, type } = event.target
    setExperienceForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  const saveEducation = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const changes = {
      institution: educationForm.institution.trim(),
      degree: educationForm.degree.trim() || null,
      fieldOfStudy: educationForm.fieldOfStudy.trim() || null,
      startDate: educationForm.startDate,
      endDate: educationForm.endDate || null,
      grade: educationForm.grade.trim() || null,
    }
    try {
      if (editingEducationId) {
        await updateStudentEducation(accessToken, editingEducationId, changes)
      } else {
        await createStudentEducation(accessToken, changes)
      }
      await loadRecords()
      await onRecordsChanged?.()
      setEducationForm(emptyEducation)
      setEditingEducationId(null)
      setShowEducationForm(false)
      setNotice(editingEducationId ? 'Education updated.' : 'Education added.')
    } catch (requestError) {
      setError(requestError.message || 'Could not save this education record.')
    } finally {
      setSaving(false)
    }
  }

  const saveExperience = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const changes = {
      companyName: experienceForm.companyName.trim(),
      jobTitle: experienceForm.jobTitle.trim(),
      employmentType: experienceForm.employmentType,
      location: experienceForm.location.trim() || null,
      startDate: experienceForm.startDate,
      endDate: experienceForm.isCurrent ? null : experienceForm.endDate || null,
      isCurrent: experienceForm.isCurrent,
      description: experienceForm.description.trim() || null,
    }
    try {
      if (editingExperienceId) {
        await updateStudentExperience(accessToken, editingExperienceId, changes)
      } else {
        await createStudentExperience(accessToken, changes)
      }
      await loadRecords()
      await onRecordsChanged?.()
      setExperienceForm(emptyExperience)
      setEditingExperienceId(null)
      setShowExperienceForm(false)
      setNotice(editingExperienceId ? 'Experience updated.' : 'Experience added.')
    } catch (requestError) {
      setError(requestError.message || 'Could not save this experience record.')
    } finally {
      setSaving(false)
    }
  }

  const removeEducation = async (record) => {
    if (!window.confirm(`Delete the education record for ${record.institution}? This cannot be undone.`)) return
    setDeletingId(`education:${record.id}`)
    setError('')
    setNotice('')
    try {
      await deleteStudentEducation(accessToken, record.id)
      await loadRecords()
      await onRecordsChanged?.()
      setNotice('Education deleted.')
    } catch (requestError) {
      setError(requestError.message || 'Could not delete this education record.')
    } finally {
      setDeletingId(null)
    }
  }

  const removeExperience = async (record) => {
    if (!window.confirm(`Delete the experience record for ${record.jobTitle} at ${record.companyName}? This cannot be undone.`)) return
    setDeletingId(`experience:${record.id}`)
    setError('')
    setNotice('')
    try {
      await deleteStudentExperience(accessToken, record.id)
      await loadRecords()
      await onRecordsChanged?.()
      setNotice('Experience deleted.')
    } catch (requestError) {
      setError(requestError.message || 'Could not delete this experience record.')
    } finally {
      setDeletingId(null)
    }
  }

  const editEducation = (record) => {
    setEducationForm({
      institution: record.institution || '',
      degree: record.degree || '',
      fieldOfStudy: record.fieldOfStudy || '',
      startDate: record.startDate?.slice(0, 10) || '',
      endDate: record.endDate?.slice(0, 10) || '',
      grade: record.grade || '',
    })
    setEditingEducationId(record.id)
    setShowEducationForm(true)
    setNotice('')
  }

  const editExperience = (record) => {
    setExperienceForm({
      companyName: record.companyName || '',
      jobTitle: record.jobTitle || '',
      employmentType: record.employmentType || 'INTERNSHIP',
      location: record.location || '',
      startDate: record.startDate?.slice(0, 10) || '',
      endDate: record.endDate?.slice(0, 10) || '',
      isCurrent: Boolean(record.isCurrent),
      description: record.description || '',
    })
    setEditingExperienceId(record.id)
    setShowExperienceForm(true)
    setNotice('')
  }

  const cancelEducation = () => {
    setShowEducationForm(false)
    setEditingEducationId(null)
    setEducationForm(emptyEducation)
  }

  const cancelExperience = () => {
    setShowExperienceForm(false)
    setEditingExperienceId(null)
    setExperienceForm(emptyExperience)
  }

  return (
    <div className="records-page">
      {loading && <div className="inline-state" role="status">Loading your records…</div>}
      {error && <div className="inline-state state-error" role="alert">{error}</div>}
      {notice && <div className="inline-state state-success" role="status">{notice}</div>}

      <section className="profile-card record-section" aria-labelledby="education-title">
        <div className="card-heading">
          <div>
            <h2 id="education-title">Education</h2>
            <p>Your learning history helps employers understand your background.</p>
          </div>
          {!showEducationForm && <button className="button button-outline" type="button" onClick={() => { setShowEducationForm(true); setNotice('') }}>Add education</button>}
        </div>

        {!loading && educations.length === 0 && !showEducationForm && (
          <div className="records-empty"><strong>No education added yet</strong><span>Add your school, college, degree, or course when you’re ready.</span></div>
        )}

        {educations.length > 0 && <div className="record-list">
          {educations.map((record) => (
            <article className="record-item" key={record.id}>
              <div className="record-item-copy">
                <h3>{record.degree || record.fieldOfStudy || 'Education'}</h3>
                <p>{record.institution}{record.fieldOfStudy && record.degree ? ` · ${record.fieldOfStudy}` : ''}</p>
                <span>{dateLabel(record.startDate)}{record.endDate ? ` – ${dateLabel(record.endDate)}` : record.startDate ? ' – Present' : ''}{record.grade ? ` · ${record.grade}` : ''}</span>
              </div>
              <div className="record-item-actions">
                <button className="button button-outline" type="button" onClick={() => editEducation(record)}>Edit</button>
                <button className="button button-danger-outline" type="button" onClick={() => removeEducation(record)} disabled={deletingId === `education:${record.id}`} aria-label={`Delete education at ${record.institution}`}>
                  {deletingId === `education:${record.id}` ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </article>
          ))}
        </div>}

        {showEducationForm && <form className="record-form" onSubmit={saveEducation}>
          <div className="field-grid">
            <RecordField id="institution" label="Institution" value={educationForm.institution} onChange={updateEducationField} required />
            <RecordField id="degree" label="Degree · optional" value={educationForm.degree} onChange={updateEducationField} />
            <RecordField id="fieldOfStudy" label="Field of study · optional" value={educationForm.fieldOfStudy} onChange={updateEducationField} />
            <RecordField id="grade" label="Grade · optional" value={educationForm.grade} onChange={updateEducationField} />
            <RecordField id="startDate" label="Start date" value={educationForm.startDate} onChange={updateEducationField} type="date" required />
            <RecordField id="endDate" label="End date · optional" value={educationForm.endDate} onChange={updateEducationField} type="date" />
          </div>
          <div className="record-form-actions">
            <button className="button button-primary" type="submit" disabled={saving || loading}>{saving ? 'Saving…' : editingEducationId ? 'Save education' : 'Add education'}</button>
            <button className="button button-outline" type="button" onClick={cancelEducation} disabled={saving}>Cancel</button>
          </div>
        </form>}
      </section>

      <section className="profile-card record-section" aria-labelledby="experience-title">
        <div className="card-heading">
          <div>
            <h2 id="experience-title">Experience</h2>
            <p>Include internships, placements, freelance work, or other relevant experience.</p>
          </div>
          {!showExperienceForm && <button className="button button-outline" type="button" onClick={() => { setShowExperienceForm(true); setNotice('') }}>Add experience</button>}
        </div>

        {!loading && experiences.length === 0 && !showExperienceForm && (
          <div className="records-empty"><strong>No experience added yet</strong><span>You can add internships, part-time work, or other experience when you have it.</span></div>
        )}

        {experiences.length > 0 && <div className="record-list">
          {experiences.map((record) => (
            <article className="record-item" key={record.id}>
              <div className="record-item-copy">
                <h3>{record.jobTitle}</h3>
                <p>{record.companyName}{record.location ? ` · ${record.location}` : ''}</p>
                <span>{formatEmploymentType(record.employmentType)} · {dateLabel(record.startDate)}{record.isCurrent ? ' – Present' : record.endDate ? ` – ${dateLabel(record.endDate)}` : ''}</span>
                {record.description && <p className="record-description">{record.description}</p>}
              </div>
              <div className="record-item-actions">
                <button className="button button-outline" type="button" onClick={() => editExperience(record)}>Edit</button>
                <button className="button button-danger-outline" type="button" onClick={() => removeExperience(record)} disabled={deletingId === `experience:${record.id}`} aria-label={`Delete experience at ${record.companyName}`}>
                  {deletingId === `experience:${record.id}` ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </article>
          ))}
        </div>}

        {showExperienceForm && <form className="record-form" onSubmit={saveExperience}>
          <div className="field-grid">
            <RecordField id="jobTitle" label="Role" value={experienceForm.jobTitle} onChange={updateExperienceField} required />
            <RecordField id="companyName" label="Organization" value={experienceForm.companyName} onChange={updateExperienceField} required />
            <label className="field" htmlFor="employmentType">
              <span className="field-label">Employment type <b aria-hidden="true">*</b></span>
              <select id="employmentType" name="employmentType" value={experienceForm.employmentType} onChange={updateExperienceField} required>
                <option value="FULL_TIME">Full-time</option>
                <option value="PART_TIME">Part-time</option>
                <option value="CONTRACT">Contract</option>
                <option value="INTERNSHIP">Internship</option>
                <option value="APPRENTICESHIP">Apprenticeship</option>
                <option value="FREELANCE">Freelance</option>
                <option value="SELF_EMPLOYED">Self-employed</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <RecordField id="location" label="Location · optional" value={experienceForm.location} onChange={updateExperienceField} />
            <RecordField id="experienceStartDate" label="Start date" value={experienceForm.startDate} onChange={(event) => setExperienceForm((current) => ({ ...current, startDate: event.target.value }))} type="date" required />
            {!experienceForm.isCurrent && <RecordField id="experienceEndDate" label="End date · optional" value={experienceForm.endDate} onChange={(event) => setExperienceForm((current) => ({ ...current, endDate: event.target.value }))} type="date" />}
          </div>
          <label className="current-role-check"><input type="checkbox" name="isCurrent" checked={experienceForm.isCurrent} onChange={updateExperienceField} /> I currently work here</label>
          <label className="field record-description-field" htmlFor="experienceDescription">
            <span className="field-label">Description · optional</span>
            <textarea id="experienceDescription" name="description" rows="3" maxLength="5000" value={experienceForm.description} onChange={updateExperienceField} />
          </label>
          <div className="record-form-actions">
            <button className="button button-primary" type="submit" disabled={saving || loading}>{saving ? 'Saving…' : editingExperienceId ? 'Save experience' : 'Add experience'}</button>
            <button className="button button-outline" type="button" onClick={cancelExperience} disabled={saving}>Cancel</button>
          </div>
        </form>}
      </section>
    </div>
  )
}
