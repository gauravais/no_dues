# Student No Dues

A student-built digital no-dues clearance and security deposit refund system for students of **Shri Vishwakarma Skill University** (not an official university system). It replaces paper-based multi-office clearance forms with parallel departmental workflows, cryptographic PDF clearance certificates, SLA monitoring, and auditable Accounts refund reconciliation.

---

## Key Features

- **Parallel Departmental Clearances**: Clearance applications dispatch simultaneously to applicable service offices (Library, Sports, Hostel, Labs/Workshops, General Branch, Dean Student Welfare, Account Section) and the student's academic department, with targeted resubmission only to rejecting offices.
- **HoD SLA Monitor & Escalation Queries**: Heads of Department track 24-hour calendar SLAs across every pending office (`pending_hours`, overdue indicators, per-office response stats), ask overdue offices follow-up questions with inline officer replies, and inspect chronological audit timelines.
- **Bulk Approval (HoD & Department Officers)**: Both department officers and Heads of Department can filter pending items by course and bulk-approve reviewed requests (up to 200 requests per batch) with clear per-item skipped reasons.
- **Cryptographic PDF Certificates & Public Verification**: Final HoD approval issues a ReportLab PDF clearance certificate embedded with an unguessable UUID verification code and QR code, verifiable publicly at `/verify` without login.
- **Registrar / Accounts Deposit Ledger & Refund Reconciliation**: Accounts maintains `student_roster` security deposit amounts via CSV template/dry-run upload and per-student edits, audits deductions against deposits, reveals encrypted student bank details via rate-limited audited access, records UTR/NEFT disbursement references, and handles payment failures and student-reported issues.
- **Administration & Staffing Health**: Admins manage faculties, academic departments, programmes, office categories, multi-office staff memberships, password resets, student rosters, and the global lab catalog with missing-officer and missing-HoD health checks.

---

## Tech Stack & Project Structure

| Directory | Stack | Responsibility |
| :--- | :--- | :--- |
| `backend/` | FastAPI, PostgreSQL, SQLAlchemy, Alembic, ReportLab, Pytest, `uv` | REST API, RBAC, workflow state machine, encrypted bank storage, PDF/QR generation, email outbox, and Alembic migrations |
| `frontend/` | React, Vite, TanStack Query, TanStack Table, React Hook Form, Tailwind CSS, Radix UI | Multi-role web portal (`student`, `dept_officer`, `hod`, `registrar_accounts`, `admin`, and public certificate verification) |

### Documentation

- Backend overview: [backend/README.md](backend/README.md)
- API & endpoint guide: [backend/API_GUIDE.md](backend/API_GUIDE.md)
- Cloud deployment guide: [backend/DEPLOYMENT_RENDER.md](backend/DEPLOYMENT_RENDER.md)
- Frontend overview & scripts: [frontend/README.md](frontend/README.md)
- Frontend architecture & workflow guide: [frontend/FRONTEND_GUIDE.md](frontend/FRONTEND_GUIDE.md)

---

## Quick Start (Local)

### 1. Backend

Ensure PostgreSQL is running locally and configured in `backend/.env` (see [backend/README.md](backend/README.md) and [backend/API_GUIDE.md](backend/API_GUIDE.md)):

```bash
cd backend
uv run alembic upgrade head
uv run uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
```

Run the backend test suite strictly against the local test database:

```bash
cd backend
uv run pytest -q
```

### 2. Frontend

Start the local backend first (`http://localhost:8000`), then run the frontend:

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** in your browser (`http://127.0.0.1:5173` is blocked by default local CORS configuration).

Quality and contract verification commands:

```bash
cd frontend
npm run lint
npm run build
npm run check:contract
```

(`npm run build` automatically runs `vite build`, `npm run check:leaks`, and `npm run check:wording`; `npm run check:contract` requires the backend running at `http://localhost:8000`.)

---

## Project Conventions

- **Branding**: The application brand is **Student No Dues**. `"SVSU"` is never used as the product brand, logo, copyright owner, or certificate issuer (`@svsu.ac.in` is retained only for allowed institutional email domains).
- **Security & Data Hygiene**: Never commit real student data, bank details, API keys, or secrets; run all automated tests against a local database only.
