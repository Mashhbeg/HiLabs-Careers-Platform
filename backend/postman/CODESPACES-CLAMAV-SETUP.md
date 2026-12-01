# GitHub Codespaces demo with ClamAV

This setup runs the backend and the PRD-required ClamAV scanner together in a GitHub Codespace. It is for an on-demand trainer/demo run, not an always-on production deployment.

## Create the Codespace

1. Push this configuration to the existing `Mashhbeg/HiLabs-Careers-Platform` repository.
2. On GitHub, open the repository, select **Code → Codespaces → Create codespace on the branch containing this setup**.
3. Choose the **2-core** machine. GitHub lists this machine with 8 GB RAM, enough for the backend and ClamAV together.
4. Wait for container setup and the first ClamAV signature load to finish. The official ClamAV image supplies a health check; the workspace waits for it before becoming ready. The workspace and scanner are on a private Compose network; do not forward port 3310.

## Configure the backend

In the Codespace, create `backend/.env` from `backend/.env.example`, then set your existing project credentials there. Do not commit or paste secrets into chat.

Set these demo values:

```dotenv
NODE_ENV=production
PORT=3000
FILE_SCAN_PROVIDER=clamav
CLAMAV_HOST=clamav
CLAMAV_PORT=3310
DEV_MAILBOX=true
POSTMAN_MAILBOX_ENABLED=true
POSTMAN_MAILBOX_API_KEY=<same private value as Postman postmanMailboxKey>
POSTMAN_EMAIL_TEST_MODE=true
RESEND_TEST_RECIPIENT=<your Gmail>
PUBLIC_API_BASE_URL=https://<codespace-name>-3000.app.github.dev/api/v1
```

Keep the existing `DATABASE_URL`, `JWT_SECRET`, `R2_*`, `RESEND_API_KEY`, and `RESEND_FROM_EMAIL` values. The mailbox key must be at least 32 characters. Only synthetic `example.test` messages are routed to the Gmail sink; keep `RESEND_TEST_RECIPIENT` set to an inbox authorized by your Resend account.

## Start and run

1. After the Codespace finishes creating, start the API in its terminal:

   ```bash
   cd backend
   npm run build
   npm run start:prod
   ```

2. In the **Ports** panel, set port `3000` visibility to **Public** so Postman can reach it. Keep port `3310` unforwarded. Public port access means anyone with its URL can reach the API; use demo credentials/data and stop the Codespace after the presentation.
3. Set Postman's `baseUrl` to `https://<codespace-name>-3000.app.github.dev` (without `/api/v1`) and import the updated environment containing `postmanMailboxKey`.
4. Update `PUBLIC_API_BASE_URL` in `backend/.env` to the same host plus `/api/v1`, then restart the API so email links point to the Codespace URL.
5. Run the collection manually in Postman.

## Free-use limits

GitHub Free personal accounts currently include 120 Codespaces core-hours per month. A 2-core Codespace uses two core-hours per active hour, so that is up to 60 active hours if storage and other account limits permit. Without a payment method, GitHub blocks use after the included quota is consumed rather than billing overage. Codespaces stop after inactivity and have a 12-hour maximum lifetime; restart and republish the public port if needed.
