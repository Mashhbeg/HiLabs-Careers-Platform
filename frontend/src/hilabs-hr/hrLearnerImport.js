export const learnerStorageKey = 'hilabs:hr:imported-learners'

export function loadImportedLearners() {
  const saved = JSON.parse(localStorage.getItem(learnerStorageKey) || '[]')
  if (!Array.isArray(saved)) throw new Error('Saved learner data could not be read.')
  return saved.map((learner) => ({
    ...learner,
    email: typeof learner.email === 'string' ? learner.email.replace(/^mailto:/i, '').trim().toLowerCase() : '',
  }))
}

export function reviewCsv(text, existing) {
  const rows = []
  let row = [], value = '', quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { value += '"'; index++ }
      else quoted = !quoted
    } else if (!quoted && (char === ',' || char === '\n')) {
      row.push(value.trim())
      value = ''
      if (char === '\n') { rows.push(row); row = [] }
    } else value += char
  }
  if (quoted) throw new Error('The CSV contains an unclosed quotation mark.')
  row.push(value.trim())
  if (row.some(Boolean)) rows.push(row)
  const headers = rows.shift()?.map((header) => header.replace(/^\uFEFF/, ''))
  const required = ['email', 'name', 'programme', 'cohort']
  if (!headers || required.some((header) => !headers.includes(header)) || new Set(headers).size !== headers.length) {
    throw new Error('Use the template columns email, name, programme, cohort.')
  }
  const seen = new Set(existing.map((learner) => learner.email?.toLowerCase()).filter(Boolean))
  return rows.filter((values) => values.some(Boolean)).map((values, index) => {
    const learner = Object.fromEntries(headers.map((header, column) => [header, values[column] || '']))
    learner.email = learner.email.replace(/^mailto:/i, '').trim().toLowerCase()
    let issue = ''
    if (values.length !== headers.length) issue = 'Column count does not match the header'
    else if (required.some((field) => !learner[field])) issue = 'Required value missing'
    else if (!/^[^\s@:,;<>]+@[^\s@:,;<>]+\.[^\s@:,;<>]+$/.test(learner.email)) issue = 'Invalid email'
    else if (seen.has(learner.email)) issue = 'Duplicate email'
    if (!issue) seen.add(learner.email)
    return { learner, row: index + 2, issue }
  })
}
