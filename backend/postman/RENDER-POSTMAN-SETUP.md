# Render Postman full-flow setup

The full Postman run uses the same API routes as the application. Its token mailbox is an opt-in, key-protected test mode; keep `NODE_ENV=production`.

## 1. Configure a no-cost hosted scanner

The existing ClamAV daemon cannot run on Render's free 512 MB instance; its signature database needs substantially more memory. For the free Render deployment, this backend now supports Cloudmersive's hosted virus-scan API as an explicit alternative. Its free account currently includes 600 scan calls/month, requires no credit card, and has lower availability than a paid plan.

Create a Cloudmersive account and copy its Virus Scan API key. In Render's existing backend service, set `FILE_SCAN_PROVIDER=cloudmersive` and `CLOUDMERSIVE_API_KEY` to that key. The backend submits uploaded file bytes to Cloudmersive's HTTPS virus-scan endpoint and marks the file `READY/CLEAN` only when the scanner returns a clean verdict. Scanner errors remain fail-closed as `ERROR`; the Postman flow will not import or attach files unless the scan is clean. Cloudmersive says its stateless APIs do not retain payload data after the transaction, but the bytes do leave Render and are sent to Cloudmersive for scanning. Use only the generated Postman test CSV and sample resume for this hosted test unless you have separately decided to send other files to that provider.

For local ClamAV, leave `FILE_SCAN_PROVIDER=clamav` and use `CLAMAV_HOST`/`CLAMAV_PORT` as before. Do not set the Cloudmersive key in a committed file.

## 2. Enable the protected Postman test mode

In the existing backend service's Render **Environment** settings, keep `NODE_ENV=production` and set:

| Key | Value |
| --- | --- |
| `DEV_MAILBOX` | `true` |
| `POSTMAN_MAILBOX_ENABLED` | `true` |
| `POSTMAN_MAILBOX_API_KEY` | A newly generated random secret with at least 32 characters |
| `POSTMAN_EMAIL_TEST_MODE` | `true` |
| `RESEND_TEST_RECIPIENT` | The Gmail inbox to receive synthetic `example.test` flow emails |
| `PUBLIC_API_BASE_URL` | `https://hilabs-careers-platform.onrender.com/api/v1` |
| `FILE_SCAN_PROVIDER` | `cloudmersive` |
| `CLOUDMERSIVE_API_KEY` | Your Cloudmersive Virus Scan API key |

Keep the existing `DATABASE_URL`, `JWT_SECRET`, `R2_*`, `RESEND_API_KEY`, and `RESEND_FROM_EMAIL` values. Do not put the mailbox key in a committed file. The key protects the existing `/dev/mailbox` test endpoint; normal users cannot read its token contents without the key. Synthetic test addresses are routed to `RESEND_TEST_RECIPIENT`; real Gmail addresses continue to receive their own messages.

After the code changes are reviewed and deployed, save the Render environment changes and redeploy the backend.

## 3. Import and run the collection

Import the updated collection and environment JSON files from this folder. In the selected Postman environment, set `postmanMailboxKey` to the same secret as `POSTMAN_MAILBOX_API_KEY`, then run **HiLabs Careers - Full Flow Ready with Applications**. Keep Postman's cookie handling enabled. The scan steps wait for the selected scanner to report `READY` and `CLEAN` before the flow continues.

When the demo run is finished, turn off `POSTMAN_MAILBOX_ENABLED`, `DEV_MAILBOX`, and `POSTMAN_EMAIL_TEST_MODE` in Render and redeploy. This closes the test mailbox and stops synthetic email forwarding.
