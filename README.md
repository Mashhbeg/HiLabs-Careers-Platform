# HiLabs Careers Platform

A portfolio project for a careers platform that supports student profiles, company onboarding, job listings, and job applications. The repository includes a NestJS API, PostgreSQL/Supabase schema migrations, and a Postman collection for exercising the API workflows.

## Features

- Student registration, email verification, authentication, password reset, and session management
- Student profile, education, experience, projects, skills, certifications, and resume management
- Company registration, account activation, team invitations, and membership approval
- Job creation and lifecycle management, job search, and student applications
- Email delivery through Resend, with a development mailbox option
- File storage integration with Cloudflare R2 and resume scanning support
- Health endpoints for API liveness and database readiness
- Postman requests for successful paths and expected error cases

## Technology

- **Backend:** NestJS, TypeScript, PostgreSQL, JWT
- **Database:** Supabase-hosted PostgreSQL (or another PostgreSQL instance)
- **Email:** Resend
- **File storage:** Cloudflare R2, using the S3-compatible API
- **File scanning:** ClamAV locally; optional Cloudmersive Virus Scan API for Render's free tier
- **API workflow:** Postman
- **Frontend:** React and Vite starter scaffold

## Repository layout

```text
backend/      NestJS API, SQL migrations, and exported Postman collection
frontend/     React/Vite frontend scaffold
postman/      Postman collection source and shared workspace resources
```

The main exported collection is `backend/postman/HiLabs Careers - Full Flow Ready with Applications.postman_collection.json`. Postman environment files are intentionally kept local because they can contain tokens or other private values.

## Run the backend locally

### Prerequisites

- Node.js and npm
- PostgreSQL database (Supabase is supported)
- Resend API key and an allowed sender address for real email delivery
- Cloudflare R2 credentials and bucket for file upload workflows
- Docker, if you want to run the included ClamAV service

### Setup

1. Create a local backend environment file from the example:

   ```powershell
   Copy-Item backend/.env.example backend/.env
   ```

2. Fill in `backend/.env` with your own database, JWT, Resend, and R2 values. Keep this file private; it is excluded from Git.

3. Apply the SQL migrations in `backend/sql/` to your database in numeric order, from `001_student_educations.sql` through `020_expand_student_skills.sql`.

4. Install dependencies and start the API:

   ```powershell
   cd backend
   npm install
   npm run start:dev
   ```

   The API listens on `http://localhost:3000` by default.

5. Check that the API and database are available:

   - `http://localhost:3000/health/live`
   - `http://localhost:3000/health/ready`

### File scanning service

For local development, start the ClamAV service defined by the backend compose file from the repository root:

```powershell
docker compose -f backend/docker-compose.files.yml up -d
```

Render's free web service has 512 MB RAM, which is not enough for ClamAV's signature database. For a no-cost Render test deployment, the backend also supports Cloudmersive by setting `FILE_SCAN_PROVIDER=cloudmersive` and `CLOUDMERSIVE_API_KEY` in the Render environment. The free account provides a limited monthly quota; each uploaded file is sent to Cloudmersive for scanning. Keep this provider opt-in and use test files unless you have decided to send other files to the service. Setup details are in `backend/postman/RENDER-POSTMAN-SETUP.md`.

## Run the Postman workflow

1. Import the exported collection JSON from `backend/postman/` into Postman.
2. Select or create a local environment and set `baseUrl` to `http://localhost:3000`.
3. Set any other variables required by the collection for your local database and storage setup.
4. Start the backend, then run the collection in its saved request order.

The collection includes requests that deliberately expect error responses (for example, invalid input and unauthorized access). Those expected responses can still pass their Postman assertions. Use a fresh run when requests create single-use links or records.

## Development notes

- `backend/.env.example` documents configuration names without containing live credentials.
- Do not commit `.env` files, access tokens, refresh cookies, API keys, or personal Postman environments.
- The frontend directory is currently the React/Vite starter scaffold; the primary implemented workflows are in the backend API and Postman collection.

## License

No open-source license has been added. All rights are reserved unless a license is added to this repository.
