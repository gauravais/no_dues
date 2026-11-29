# Deployment Guide: Render & Neon (No-Dues Clearance System)

This guide details how to deploy the **No-Dues Clearance System** on **Render** (backend Docker web service + frontend static site) with a **Neon Serverless PostgreSQL** database.

---

## 1. Architecture Overview

- **Backend**: Render Free Docker Web Service (Singapore / Oregon / Frankfurt region). Spins down after 15 minutes of inactivity.
- **Frontend**: Render Static Site with global CDN, custom rewrite rules, and security headers (CSP, HSTS, X-Frame-Options).
- **Database**: Neon Serverless PostgreSQL with SSL (`sslmode=require`), connection retry with backoff for compute wake-up, and conservative pool limits (`pool_size=3`, `max_overflow=2`).
- **Transactional Email**: Brevo (Sendinblue) HTTPS API (bypasses outbound SMTP port blocks on Render).
- **Background Cron / Outbox Delivery**: GitHub Actions scheduled workflow (`.github/workflows/jobs.yml`) triggering authenticated internal endpoints (`/internal/jobs/send-emails` and `/internal/jobs/send-reminders`).

---

## 2. Secrets Generation

Generate high-entropy secrets on your local machine using Python:

```bash
# JWT Secret (minimum 32 characters)
python -c "import secrets; print(secrets.token_urlsafe(32))"

# Bank Encryption Key (minimum 32 characters)
python -c "import secrets; print(secrets.token_urlsafe(32))"

# Internal Job Secret (for GitHub Actions cron triggers)
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

> [!CAUTION]
> Never commit secrets or write production credentials into repository `.env` files. Provide them strictly through Render Dashboard Environment Variables or temporary session environment variables.

---

## 3. Database Setup (Neon PostgreSQL)

1. Sign up or log in at [Neon Console](https://console.neon.tech/).
2. Create a new project:
   - **Project Name**: `nodues-pilot`
   - **Postgres Version**: 16 (or 15+)
   - **Region**: Choose a region close to your Render deployment (e.g., `ap-southeast-1` Singapore or `us-east-2` Ohio).
3. In the Neon Dashboard, copy the connection string.
   - Choose **Pooled connection** or **Direct connection**. Neon provides a pooled URL (`-pooler` suffix in host) and a direct URL. Both work; the backend normalizes `postgres://` to `postgresql+psycopg://` and enforces `sslmode=require`.
   - Example connection string:
     ```text
     postgresql://nodues_user:secret_password@ep-cold-star-123456.ap-southeast-1.aws.neon.tech/nodues_db?sslmode=require
     ```

---

## 4. Deploying via Render Blueprint

1. Push your repository to GitHub or GitLab.
2. In the [Render Dashboard](https://dashboard.render.com/):
   - Click **New +** -> **Blueprint**.
   - Select your repository.
   - Render will detect `render.yaml` at the root and create two services:
     - `nodues-backend` (Docker Web Service)
     - `nodues-frontend` (Static Site)
3. Fill in the required secret environment variables for `nodues-backend` in the Render UI:
   - `DATABASE_URL`: Your Neon PostgreSQL connection string.
   - `JWT_SECRET`: The generated JWT secret.
   - `BANK_DATA_KEY`: The generated bank encryption key.
   - `JOB_SECRET`: The generated internal job secret.
   - `EMAIL_BACKEND`: Set to `brevo` (or `disabled` during initial staging).
   - `BREVO_API_KEY`: Your Brevo API key (starts with `xkeysib-...`).
   - `EMAIL_FROM`: Verified sender address in Brevo (e.g., `nodues@svsu.ac.in` or `notifications@yourdomain.com`).
   - `GOOGLE_CLIENT_ID`: Your Google OAuth 2.0 Web Client ID.
   - `CORS_ORIGINS`: Temporary URL or future frontend URL (e.g., `https://nodues-frontend.onrender.com`).
   - `FRONTEND_BASE_URL`: `https://nodues-frontend.onrender.com`.
4. Apply Blueprint and wait for the backend to build and start.

---

## 5. Google OAuth 2.0 Configuration

In the [Google Cloud Console](https://console.cloud.google.com/apis/credentials):
1. Open your OAuth 2.0 Client ID (Web Application type).
2. **Authorized JavaScript origins**:
   - `https://nodues-frontend.onrender.com`
   - (Optional custom domain if mapped)
3. **Authorized redirect URIs**:
   - `https://nodues-frontend.onrender.com`
4. Save changes. Note: Google origin updates can take 5–10 minutes to propagate globally.

---

## 6. Frontend Build-Time Configuration

Render Static Sites bake environment variables into JavaScript assets during `npm run build`:
1. In Render Dashboard -> `nodues-frontend` -> **Environment**:
   - Set `VITE_API_BASE_URL` to `https://nodues-backend.onrender.com`.
2. Update the Content-Security-Policy header in `render.yaml` if using a custom domain:
   - Replace `REPLACE_WITH_BACKEND_ORIGIN` with `https://nodues-backend.onrender.com`.
3. Trigger a manual deploy of `nodues-frontend` to compile with the backend URL.

---

## 7. University Structure Seed (Production Safe)

Database tables are created automatically on container launch via `alembic upgrade head` in `docker-entrypoint.sh`.

To seed university faculties, departments, programmes, labs, and workshops into Neon without creating demo users:
Run the seed script from your laptop using a session-scoped environment variable:

```bash
# Windows PowerShell
$env:DATABASE_URL="postgresql://nodues_user:secret_password@ep-cold-star-123456.ap-southeast-1.aws.neon.tech/nodues_db?sslmode=require"
$env:APP_ENV="production"
uv run --project backend python -m scripts.seed_structure --yes
$env:DATABASE_URL=""
$env:APP_ENV=""

# Linux / macOS
DATABASE_URL="postgresql://nodues_user:secret_password@ep-cold-star-123456.ap-southeast-1.aws.neon.tech/nodues_db?sslmode=require" \
APP_ENV=production \
uv run --project backend python -m scripts.seed_structure --yes
```

> [!NOTE]
> `seed_structure.py` creates **zero users, zero students, and zero passwords**. It only inserts university departments, faculties, and programmes.

---

## 8. Creating the Initial System Administrator

To create your initial real administrator account:
1. Ensure the admin's email has the `@svsu.ac.in` domain.
2. Sign in via Google OAuth on the frontend. The system will create the initial account, or an admin can insert the first staff record with `role = 'admin'`.

---

## 9. Scheduled Background Jobs Setup (GitHub Actions)

Because Render free tier sleeps and has no persistent background daemon, automated outbox email delivery and overdue clearance reminders are dispatched via GitHub Actions:

1. In your GitHub repository: Go to **Settings** -> **Secrets and variables** -> **Actions**.
2. Add the following repository secrets:
   - `RENDER_BACKEND_URL`: `https://nodues-backend.onrender.com`
   - `JOB_SECRET`: The exact string configured in Render for `JOB_SECRET`.
3. In `.github/workflows/jobs.yml`, uncomment the cron schedules when ready:
   ```yaml
   schedule:
     - cron: "*/15 * * * *"  # Outbox email dispatch every 15 minutes
   ```
4. Test manually under GitHub Actions -> **Run workflow**.

---

## 10. Operational Considerations & Cold Starts

### Sleep & Suspension Behavior
- **Render Web Service**: Sleeps after 15 minutes of HTTP inactivity. The next incoming request takes 20–40 seconds to spin up the container.
- **Neon Serverless Postgres**: Compute suspends after 5 minutes of idle time. The application's `do_connect` hook includes retry logic with exponential backoff (retrying up to 3 times) to smoothly handle the 1–3 second Neon wake-up period.
- **Health Checks**: Render uses `GET /health/live` to check container liveliness. This endpoint returns `{"status":"ok"}` **without** querying the database, allowing Neon compute to sleep when no actual traffic is flowing. Do not point external uptime monitors at `GET /health` (which queries DB), as that would prevent Neon from ever suspending.

### Rate Limiting, Real IPs & Spoof Defense

#### 1. Choosing `TRUSTED_CLIENT_IP_HEADER`
- **Default (empty `""`)**: The application uses only the direct TCP socket connection address (`request.client.host`). All HTTP proxy headers (`X-Forwarded-For`, etc.) are ignored. This is the safest default for local development and direct container deployments.
- **On Render Production (`True-Client-IP`)**: Render web services run behind Cloudflare and Render ingress proxies. Cloudflare attaches `True-Client-IP` (and `CF-Connecting-IP`) representing the true external client IP. Downstream clients cannot spoof `True-Client-IP` because Cloudflare overwrites it at the edge. Therefore, in `render.yaml` and Render Dashboard, configure:
  ```env
  TRUSTED_CLIENT_IP_HEADER=True-Client-IP
  ```
- **AWS / Other Reverse Proxies**: If deployed behind an AWS ALB or Nginx proxy configured to strip incoming headers and append only verified IPs to `X-Forwarded-For`, configure `TRUSTED_CLIENT_IP_HEADER=X-Forwarded-For`.

#### 2. Live Spoof Test
To verify that attackers cannot bypass IP rate limits or spoof IPs by injecting arbitrary forwarded headers:

1. **Header Spoof Verification**:
   Send a request with a fake `X-Forwarded-For` header to the backend:
   ```bash
   curl -i -H "X-Forwarded-For: 198.51.100.99" https://nodues-backend.onrender.com/health/live
   ```
   Because `TRUSTED_CLIENT_IP_HEADER=True-Client-IP`, the backend reads strictly from `True-Client-IP` set by the edge proxy, completely disregarding `198.51.100.99`.

2. **Per-Identifier Lockout Independence Verification**:
   Even if an attacker uses botnets or proxy pools with diverse IP addresses, rate limiting operates on distinct keys:
   - `login_fail:email:{email}` (5 attempts per 15 min)
   - `otp_req:reg:{registration_number}` (3 attempts per hour)
   - `otp_req:email:{email}` (3 attempts per hour)
   - `otp_req:ip:{client_ip}` (5 attempts per hour)

   Attempts to brute-force a specific account or registration number are locked out independently of whether the IP rotates.

---

## 11. Backup & Disaster Recovery

### Before Deploying Migration 0012 to Neon, Take a pg_dump Backup

Before applying migration `0012_department_categories` (or any schema migration) on your live Neon PostgreSQL database, take a full binary backup from your local machine.

#### 1. Take Pre-Migration Backup (`pg_dump`)

```bash
# Set your Neon connection string in a temporary variable (never commit)
export NEON_DATABASE_URL="postgresql://nodues_user:secret_password@ep-cold-star-123456.ap-southeast-1.aws.neon.tech/nodues_db?sslmode=require"

# Export compressed binary custom-format dump
pg_dump "$NEON_DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --verbose \
  --file="neon_pre_0012_backup_$(date +%Y%m%d_%H%M%S).dump"

# Verify the backup file was created and is non-empty
ls -lh neon_pre_0012_backup_*.dump
```

#### 2. Restore Instructions (in case of disaster or recovery)

If migration failure occurs or data needs to be restored to the pre-migration state:

```bash
# Restore directly into Neon database using pg_restore
pg_restore \
  --dbname="$NEON_DATABASE_URL" \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --verbose \
  "neon_pre_0012_backup_YYYYMMDD_HHMMSS.dump"
```

#### 3. Neon Point-in-Time Restore (PITR) Alternative
Neon maintains continuous write-ahead logs (WAL). In the [Neon Console](https://console.neon.tech/):
1. Navigate to your project -> **Branches**.
2. Click **New Branch**.
3. Select **Point in Time** and pick the timestamp immediately prior to deployment (within the last 7 days).
4. Point the Render `DATABASE_URL` environment variable to the new branch if instant rollback without `pg_restore` is preferred.

#### 4. Post-Deploy Checklist for Migration 0012
After deploying the Docker container with migration 0012 to Render:
- [ ] Check deployment logs to confirm `0012_department_categories` ran successfully: `alembic current` should report `0012_department_categories (head)`.
- [ ] Verify application health: `curl -s https://nodues-backend.onrender.com/health/live` returns `{"status":"ok"}`.
- [ ] Verify office categories via `GET /admin/departments`:
  - Categories are cleanly divided into `ACADEMIC`, `UNIVERSITY_OFFICE`, `HOSTEL`, `LAB_WORKSHOP`, and `ADDITIONAL_FACILITY`.
  - User-facing labels show human-readable titles (e.g., "Academic department", "University office", "Hostel", "Lab / Workshop", "Additional facility").
  - No occurrences of raw "service" or "assigned-only" labels.
- [ ] Verify student lab catalog (`GET /student/lab-catalog`):
  - Returns `direct_offices` containing active `LAB_WORKSHOP` offices.
  - Returns `assigned_only_departments` containing active `ADDITIONAL_FACILITY` offices.
- [ ] Verify existing lab courses still resolve to their respective lab/workshop departments.

---

## 12. Migration 0013: Complete Refund Loop Deployment & Verification

> [!IMPORTANT]
> **Take a pg_dump backup before deploying this migration**:
> ```bash
> pg_dump "postgresql://user:password@neon-host/dbname?sslmode=require" -F c -b -v -f nodues_backup_before_0013.dump
> ```
> Migration `0013_complete_refund_loop` enforces that each student may only have one non-cancelled clearance request, adds `PAYMENT_FAILED` to the `refund_status` enum, and adds full refund audit and timeline columns. If any students currently have duplicate non-cancelled requests in the database, the migration will abort and output their roster IDs.

### Post-Deploy Verification:
- [ ] Verify migration head: `DATABASE_URL="..." uv run --project backend alembic current` reports `0013_complete_refund_loop (head)`.
- [ ] Verify registrar refund queue (`GET /registrar/queue`):
  - Returns tabs `TO_VERIFY`, `TO_PAY`, `PAID`, `FAILED`, `ALL` with tab counts.
  - Returns aggregate `total_to_pay_amount` and `total_paid_amount`.
  - Queue items indicate `student_issue_open: bool`.
- [ ] Verify student current request view (`GET /student/requests/current`):
  - Financial fields (`deposit_amount`, `deductions`, `final_amount`, `refund_status`) are `null` prior to verification.
  - After verification, amounts and `accounts_note` appear.
  - After disbursement (`PROCESSED`), `payment_reference`, `paid_on`, and `payment_mode` are visible.
- [ ] Verify CSV export (`GET /registrar/refunds/export.csv?tab=ALL`):
  - Returns valid CSV file restricted to `registrar_accounts` role (returns 403 for other roles).
  - All account numbers are masked (e.g. `********1234`), never revealing full plain account numbers.
  - Logs `EXPORT_REFUNDS_CSV` audit trail entry.
- [ ] Verify duplicate request prevention:
  - Applying for clearance when an active or cleared request exists returns `409 Conflict` ("Only one non-cancelled clearance request is permitted per student.").
  - Applying after cancellation is permitted.

---

## 13. Migration 0014: SLA Clock, HoD Queries, Monitor, Timeline & Bulk Approval

> [!IMPORTANT]
> **Take a pg_dump backup before deploying this migration**:
> ```bash
> pg_dump "postgresql://user:password@neon-host/dbname?sslmode=require" -F c -b -v -f nodues_backup_before_0014.dump
> ```
> Migration `0014_sla_queries_monitor_bulk` adds and backfills `department_approvals.pending_since` (`NOT NULL`), creates index `ix_department_approvals_pending_since`, and creates the `hod_queries` table (`hod_query_status` enum + partial unique index `uq_hod_queries_open_approval`). Ensure `OFFICE_RESPONSE_SLA_HOURS=24` (or desired SLA hours) is configured if overriding the default.

### Post-Deploy Verification:
- [ ] Verify migration head: `DATABASE_URL="..." uv run --project backend alembic current` reports `0014_sla_queries_monitor_bulk (head)`.
- [ ] Verify `pending_since` backfill: confirm zero `NULL` values exist in `department_approvals.pending_since`.
- [ ] Verify HoD Monitor (`GET /hod/monitor`): returns `summary`, `office_stats`, `programme_options`, and active request items scoped to the HoD's academic department.
- [ ] Verify HoD & Officer Queue updates (`GET /hod/queue` & `GET /department/queue`): accept `?programme_id=` and `?page_size=200` and return `programme_options`.
- [ ] Verify HoD Queries & Timeline (`POST /hod/approvals/{id}/queries`, `GET /hod/queries`, `GET /department/queries`, `GET /hod/requests/{id}/timeline`): check status codes, outbox queuing, and zero bank details exposure.
- [ ] Verify Bulk Approvals (`POST /hod/requests/bulk-decision`, `POST /department/approvals/bulk-decision`): verify per-item transaction outcomes and audit entries.

---

## 14. Rollback Procedure

If a deployed version causes errors:
1. In Render Dashboard -> `nodues-backend` -> **Deploys**.
2. Find the previous successful deployment and click **Rollback**.
3. If database schema was changed, run Alembic downgrade from your terminal targeting the database:
   ```bash
   DATABASE_URL="..." uv run --project backend alembic downgrade -1
   ```

---

## 13. Paid Upgrade Path

When moving from pilot to university-wide production:
1. **Render**: Upgrade `nodues-backend` from Free to **Starter** ($7/mo) or **Standard** ($25/mo). This prevents compute sleeping and eliminates cold-start latency.
2. **Neon**: Upgrade to Neon **Launch** ($19/mo) for higher compute allowances, 300 compute-hours, and 30-day point-in-time recovery.
3. **Brevo**: Upgrade if email volume exceeds 300 free emails/day.

---

## 14. Alternative AWS Migration Checklist

For on-premise or institutional AWS infrastructure:
- [ ] **Compute**: AWS ECS Fargate running the same Docker container (`backend/Dockerfile`).
- [ ] **Database**: Amazon Aurora Serverless v2 PostgreSQL or standard RDS PostgreSQL with Multi-AZ.
- [ ] **Static Assets**: Amazon CloudFront CDN + S3 bucket for the React frontend.
- [ ] **Secrets**: AWS Secrets Manager or Parameter Store (KMS encrypted).
- [ ] **Cron Jobs**: AWS EventBridge Scheduler invoking ECS tasks or API endpoints with signature.
- [ ] **Outbound Email**: Amazon SES with verified `@svsu.ac.in` domain identity.

---

## 15. Go-Live Checklist

- [ ] `APP_ENV=production` configured on backend.
- [ ] `ENABLE_DOCS=false` confirmed (OpenAPI docs disabled in production).
- [ ] `MAIL_CONSOLE_ONLY=false` confirmed.
- [ ] `DATABASE_URL` contains `sslmode=require`.
- [ ] `JWT_SECRET`, `BANK_DATA_KEY`, and `JOB_SECRET` are all unique and $\ge 32$ random characters.
- [ ] `CORS_ORIGINS` points strictly to the production frontend domain (no `localhost`).
- [ ] Google OAuth authorized JavaScript origins match the production URL.
- [ ] `seed_structure` executed once to populate departments and programmes.
- [ ] GitHub Actions job scheduled with verified secrets.
- [ ] End-to-end Google sign-in tested on frontend with an authorized `@svsu.ac.in` account.
