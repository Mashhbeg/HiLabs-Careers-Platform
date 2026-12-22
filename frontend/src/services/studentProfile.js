const API_BASE_URL = (
  import.meta.env?.VITE_API_BASE_URL || 'http://localhost:3000/api/v1'
).replace(/\/$/, '');
let accessTokenRefreshPromise = null;

function readAccessIdentity(token) {
  if (!token) return null;
  try {
    const segment = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { sub, role } = JSON.parse(atob(segment));
    return typeof sub === 'string' && typeof role === 'string' ? { sub, role } : null;
  } catch {
    return null;
  }
}

function matchesAccessIdentity(expected, actual) {
  return Boolean(expected && actual && expected.sub === actual.sub && expected.role === actual.role);
}

function expiredSession() {
  return Object.assign(new Error('Your session expired. Sign in again in this browser profile.'), { status: 401 });
}

export async function loginAccount(email, password) {
  const { payload } = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const result = payload?.data ?? payload;
  const accessToken = result?.accessToken ?? result?.token;
  const role = typeof result?.user?.role === 'string' ? result.user.role.trim().toUpperCase() : '';
  if (!accessToken) {
    throw new Error('The API login response did not include an access token.');
  }
  if (!['STUDENT', 'PORTAL_HR', 'MASTER_ADMIN', 'COMPANY_USER'].includes(role)) {
    throw new Error(role
      ? `This account has the ${role} role, which cannot access this workspace.`
      : 'The API login response did not include a recognized account role.');
  }

  return { accessToken, user: { ...result.user, role } };
}

export async function getCurrentUser(accessToken) {
  const { payload } = await request('/auth/me', { accessToken });
  return payload?.data;
}

export async function getPrograms() {
  const { payload } = await request('/programs');
  return payload?.data || [];
}

export async function addStudentAllowlistEntry(accessToken, details) {
  const { payload } = await request('/admin/student-allowlist', {
    accessToken,
    method: 'POST',
    body: JSON.stringify(details),
  });
  return payload?.data;
}

export async function requestStudentRegistration(email) {
  const { payload } = await request('/student-registrations', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim() }),
  });
  return payload;
}

export async function requestPasswordReset(email) {
  const { payload } = await request('/auth/password-reset/request', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim() }),
  });
  return payload;
}

export async function confirmPasswordReset(token, newPassword) {
  const { payload } = await request('/auth/password-reset/confirm', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });
  return payload;
}

export async function resendEmailVerification(email) {
  const { payload } = await request('/auth/email-verification/resend', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim() }),
  });
  return payload;
}

export async function getStudentRegistration(token) {
  const { payload } = await request(`/student-registrations/${encodeURIComponent(token)}`);
  return payload?.data;
}

export async function completeStudentRegistration({ token, email, firstName, lastName, password }) {
  const { payload } = await request('/student-registrations/complete', {
    method: 'POST',
    body: JSON.stringify({ token, firstName: firstName.trim(), lastName: lastName.trim(), password }),
  });

  const result = payload?.data;
  if (!result?.accessToken || result?.user?.role !== 'STUDENT') {
    throw new Error('Registration completed, but the student session could not be started. Sign in with your new account.');
  }
  return { accessToken: result.accessToken, user: result.user || { email, role: 'STUDENT' } };
}

export async function logoutStudent(accessToken) {
  await request('/auth/logout', { accessToken, method: 'POST' });
}

export async function request(path, { accessToken, _retried = false, ...options } = {}) {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');

  const expected = readAccessIdentity(accessToken);
  const storedAccessToken = accessToken ? sessionStorage.getItem('studentAccessToken') : null;
  const storedRole = accessToken ? sessionStorage.getItem('studentSessionRole') : null;
  if (expected && storedRole && expected.role !== storedRole) throw expiredSession();
  const requestAccessToken = matchesAccessIdentity(expected, readAccessIdentity(storedAccessToken))
    ? storedAccessToken : accessToken;

  if (requestAccessToken) {
    headers.set('Authorization', `Bearer ${requestAccessToken}`);
  }

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && expected && path !== '/auth/refresh' && !_retried) {
    try {
      if (!accessTokenRefreshPromise) {
        accessTokenRefreshPromise = request('/auth/refresh', {
          method: 'POST', body: JSON.stringify({ expectedUserId: expected.sub }),
        })
          .then(({ payload }) => payload?.data?.accessToken || payload?.accessToken || null)
          .finally(() => {
            accessTokenRefreshPromise = null;
          });
      }
      const refreshedAccessToken = await accessTokenRefreshPromise;
      const currentToken = sessionStorage.getItem('studentAccessToken');
      if (matchesAccessIdentity(expected, readAccessIdentity(refreshedAccessToken))
        && matchesAccessIdentity(expected, readAccessIdentity(currentToken))) {
        sessionStorage.setItem('studentAccessToken', refreshedAccessToken);
        return request(path, { ...options, accessToken: refreshedAccessToken, _retried: true });
      }
    } catch {
      // Require a fresh sign-in when the refresh cookie belongs to another account.
    }
    throw expiredSession();
  }

  const responseText = await response.text();
  let payload;

  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error('The API returned a response that is not valid JSON.');
    }
  }

  if (!response.ok) {
    const message = Array.isArray(payload?.message)
      ? payload.message.join(', ')
      : payload?.message || `Request failed (${response.status}).`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return { payload, response };
}

function readProfileEtag(payload, response) {
  const headerValue = response.headers.get('ETag');
  if (headerValue) return headerValue;

  const bodyValue = payload?.data?.profile_etag;
  return bodyValue ? `"${bodyValue}"` : null;
}

export async function getStudentProfile(accessToken) {
  const { payload, response } = await request('/students/me/profile', {
    accessToken,
  });

  return {
    profile: payload?.data,
    etag: readProfileEtag(payload, response),
  };
}

export async function getStudentProfileCompletion(accessToken) {
  const { payload } = await request('/students/me/profile/completion', {
    accessToken,
  });

  return payload?.data;
}

export async function getStudentEducations(accessToken) {
  const { payload } = await request('/students/me/educations', { accessToken });
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
}

export async function createStudentEducation(accessToken, education) {
  const { payload } = await request('/students/me/educations', {
    accessToken,
    method: 'POST',
    body: JSON.stringify(education),
  });
  return payload?.data?.data || payload?.data;
}

export async function updateStudentEducation(accessToken, educationId, education) {
  const { payload } = await request(`/students/me/educations/${encodeURIComponent(educationId)}`, {
    accessToken,
    method: 'PATCH',
    body: JSON.stringify(education),
  });
  return payload?.data?.data || payload?.data;
}

export async function deleteStudentEducation(accessToken, educationId) {
  await request(`/students/me/educations/${encodeURIComponent(educationId)}`, {
    accessToken,
    method: 'DELETE',
  });
}

export async function getStudentExperiences(accessToken) {
  const { payload } = await request('/students/me/experiences', { accessToken });
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
}

export async function createStudentExperience(accessToken, experience) {
  const { payload } = await request('/students/me/experiences', {
    accessToken,
    method: 'POST',
    body: JSON.stringify(experience),
  });
  return payload?.data?.data || payload?.data;
}

export async function updateStudentExperience(accessToken, experienceId, experience) {
  const { payload } = await request(`/students/me/experiences/${encodeURIComponent(experienceId)}`, {
    accessToken,
    method: 'PATCH',
    body: JSON.stringify(experience),
  });
  return payload?.data?.data || payload?.data;
}

export async function deleteStudentExperience(accessToken, experienceId) {
  await request(`/students/me/experiences/${encodeURIComponent(experienceId)}`, {
    accessToken,
    method: 'DELETE',
  });
}

function getList(payload) {
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
}

export async function getStudentProjects(accessToken) {
  const { payload } = await request('/students/me/projects', { accessToken });
  return getList(payload);
}

export async function createStudentProject(accessToken, project) {
  const { payload } = await request('/students/me/projects', {
    accessToken,
    method: 'POST',
    body: JSON.stringify(project),
  });
  return payload?.data?.data || payload?.data;
}

export async function updateStudentProject(accessToken, projectId, project) {
  const { payload } = await request(`/students/me/projects/${encodeURIComponent(projectId)}`, {
    accessToken,
    method: 'PATCH',
    body: JSON.stringify(project),
  });
  return payload?.data?.data || payload?.data;
}

export async function deleteStudentProject(accessToken, projectId) {
  await request(`/students/me/projects/${encodeURIComponent(projectId)}`, {
    accessToken,
    method: 'DELETE',
  });
}

export async function getSkillsCatalog(accessToken) {
  const { payload } = await request('/skills', { accessToken });
  return getList(payload);
}

export async function getStudentSkills(accessToken) {
  const { payload, response } = await request('/students/me/skills', { accessToken });
  return {
    skills: getList(payload),
    etag: response.headers.get('ETag'),
  };
}

export async function replaceStudentSkills(accessToken, etag, skillIds) {
  if (!etag) throw new Error('Reload your skills before saving changes.');
  const { payload, response } = await request('/students/me/skills', {
    accessToken,
    method: 'PUT',
    headers: { 'If-Match': etag },
    body: JSON.stringify({ skillIds }),
  });
  return {
    skills: getList(payload),
    etag: response.headers.get('ETag'),
  };
}

export async function getStudentCertifications(accessToken) {
  const { payload } = await request('/students/me/certifications', { accessToken });
  return getList(payload);
}

export async function createStudentCertification(accessToken, certification) {
  const { payload } = await request('/students/me/certifications', {
    accessToken,
    method: 'POST',
    body: JSON.stringify(certification),
  });
  return payload?.data?.data || payload?.data;
}

export async function updateStudentCertification(accessToken, certificationId, certification) {
  const { payload } = await request(`/students/me/certifications/${encodeURIComponent(certificationId)}`, {
    accessToken,
    method: 'PATCH',
    body: JSON.stringify(certification),
  });
  return payload?.data?.data || payload?.data;
}

export async function deleteStudentCertification(accessToken, certificationId) {
  await request(`/students/me/certifications/${encodeURIComponent(certificationId)}`, {
    accessToken,
    method: 'DELETE',
  });
}

export async function updateStudentProfile(accessToken, etag, changes) {
  if (!etag) {
    throw new Error('Read the latest profile before saving changes.');
  }

  const { payload, response } = await request('/students/me/profile', {
    accessToken,
    method: 'PATCH',
    headers: { 'If-Match': etag },
    body: JSON.stringify(changes),
  });

  return {
    profile: payload?.data,
    etag: readProfileEtag(payload, response),
  };
}

export async function getStudentFileStatus(accessToken, fileId) {
  const { payload } = await request(`/files/${encodeURIComponent(fileId)}`, {
    accessToken,
  });
  return payload?.data;
}

export async function getStudentFileDownloadUrl(accessToken, fileId) {
  const { payload } = await request(
    `/files/${encodeURIComponent(fileId)}/download`,
    { accessToken },
  );
  return payload?.data;
}

export async function uploadStudentProfilePhoto(accessToken, file, onScanStatus) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const extensionByType = {
    'image/jpeg': ['jpg', 'jpeg'],
    'image/png': ['png'],
    'image/webp': ['webp'],
  };

  if (!extensionByType[file.type]?.includes(extension)) {
    throw new Error('Choose a JPG, PNG, or WEBP image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Profile photos must be 5 MB or smaller.');
  }

  const fileId = await uploadStudentFile(accessToken, file, {
    purpose: 'PROFILE_PHOTO',
    filename: file.name.replace(/\.jpeg$/i, '.jpg'),
  });

  return waitForStudentFileScan(accessToken, fileId, onScanStatus, 'photo');
}

async function uploadStudentFile(accessToken, file, { purpose, filename, contentType = file.type }) {
  const { payload: uploadPayload } = await request('/files/uploads', {
    accessToken,
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      purpose,
      filename,
      contentType,
      sizeBytes: file.size,
    }),
  });

  const upload = uploadPayload?.data;
  const putResponse = await fetch(upload.uploadUrl, {
    method: upload.method || 'PUT',
    headers: upload.headers,
    body: file,
  }).catch((cause) => {
    throw new Error('The browser could not upload the file to storage. Check the connection and the storage bucket’s CORS policy.', { cause });
  });
  if (!putResponse.ok) {
    throw new Error(`File upload failed (${putResponse.status}).`);
  }

  await request(`/files/${encodeURIComponent(upload.fileId)}/complete`, {
    accessToken,
    method: 'POST',
  });
  return upload.fileId;
}

async function waitForStudentFileScan(accessToken, fileId, onScanStatus, label) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const status = await getStudentFileStatus(accessToken, fileId);
    onScanStatus?.(status);
    if (status.status === 'READY' && status.virusScanStatus === 'CLEAN') {
      return { fileId, status };
    }
    if (status.status === 'REJECTED' || status.virusScanStatus === 'ERROR') {
      const error = new Error(`The ${label} did not pass the security scan. Choose another ${label === 'photo' ? 'image' : 'file'}.`);
      error.scanFailed = true;
      throw error;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 1000));
  }

  throw new Error('The security scan is taking longer than expected. Check again shortly.');
}

export async function getStudentResumes(accessToken, cursor) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const { payload } = await request(`/students/me/resumes${query}`, { accessToken });
  return { records: payload.data, nextCursor: payload.meta?.nextCursor };
}

export async function uploadStudentResumeFile(accessToken, file) {
  if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')) {
    throw new Error('Choose a PDF resume.');
  }
  if (file.size === 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a nonempty PDF no larger than 10 MB.');
  }
  return uploadStudentFile(accessToken, file, {
    purpose: 'RESUME',
    filename: file.name,
    contentType: 'application/pdf',
  });
}

export async function addStudentResume(accessToken, fileId, idempotencyKey) {
  await waitForStudentFileScan(accessToken, fileId, undefined, 'resume');
  const { payload } = await request('/students/me/resumes', {
    accessToken,
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ fileId }),
  });
  return payload.data;
}

export async function setCurrentStudentResume(accessToken, resumeId) {
  await request(`/students/me/resumes/${encodeURIComponent(resumeId)}/current`, {
    accessToken,
    method: 'PUT',
  });
}

export async function deleteStudentResume(accessToken, resumeId) {
  await request(`/students/me/resumes/${encodeURIComponent(resumeId)}`, {
    accessToken,
    method: 'DELETE',
  });
}
