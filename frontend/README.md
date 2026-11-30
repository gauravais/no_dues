# Student No Dues — Frontend

A digital no-dues clearance and security deposit refund system built for students of **Shri Vishwakarma Skill University**. This web application replaces multi-office paper clearance sheets with parallel departmental reviews, cryptographically verifiable UUID clearance certificates, automated Registrar/Accounts security deposit reconciliation and refund tracking, and SLA monitoring with escalation queries for Heads of Department (HoDs).

---

## 1. Quick Start & Execution

### Prerequisites
- **Node.js** v18+ (v20+ recommended)
- **npm** v9+
- **Student No Dues Backend** running at `http://localhost:8000`

### Execution Order: Start Backend First
1. Start PostgreSQL and the backend API server on `http://localhost:8000` (see `backend/README.md`).
2. Install dependencies and start or verify the frontend:

```bash
cd frontend
npm install
```

### Available npm Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite HMR development server (default `http://localhost:5173`) |
| `npm run build` | Run production build (`vite build`), leak scan (`check:leaks`), and wording scan (`check:wording`) |
| `npm run lint` | Run ESLint across the codebase |
| `npm run preview` | Preview the built `dist/` bundle locally |
| `npm run check:contract` | Validate all frontend API calls in `src/api/*.js` against live `http://localhost:8000/openapi.json` |
| `npm run check:leaks` | Scan `dist/` artifacts for forbidden placeholder/development strings (`example.edu`, `DEMO2026`, `dev_otp`) |
| `npm run check:wording` | Scan `src/` and `index.html` for forbidden stack/branding strings (`demo`, `FastAPI`, `Tailwind`, `shadcn`, `React 19`, `synthetic`, `SVSU`, `SVSU No-Dues`) |

---

## 2. Environment Configuration

Create `frontend/.env` or `frontend/.env.local` to override the API target or support link:

| Variable | Description | Default |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | Base URL of the backend HTTP API | `http://localhost:8000` |
| `VITE_SUPPORT_EMAIL` | Optional technical support email displayed on `/help` | Unset (hidden when omitted) |

If `VITE_API_BASE_URL` is unset, Axios in `src/lib/axios.js` defaults to `http://localhost:8000`.

---

## 3. Staff Accounts (Role-Based Testing)

Seeded local staff accounts correspond to the primary administrative roles. Default development passwords are read from the backend's `SEED_DEFAULT_PASSWORD` environment setting and are never committed in documentation.

| Role | Institutional Email | Assigned Scope |
| :--- | :--- | :--- |
| **System Administrator** | `admin@svsu.ac.in` | Full administrative & staffing configuration |
| **Registrar / Accounts** | `registrar.accounts@svsu.ac.in` | Security deposit ledger, verification & disbursements |
| **Chairperson (HoD) CS/IT** | `hod.csit@svsu.ac.in` | Chairperson, Skill Department of CS/IT |
| **Academic Officer (CS/IT)** | `officer.csit@svsu.ac.in` | Skill Department of CS/IT (academic officer) |
| **Department Officer (Library)** | `library.officer@svsu.ac.in` | Central Library |
| **Department Officer (Hostel)** | `hostel.officer@svsu.ac.in` | Hostel Office (Boys/Girls) |
| **Department Officer (Sports)** | `sports.officer@svsu.ac.in` | Sports & Gymnasium Section |
| **Department Officer (Accounts)** | `accounts.officer@svsu.ac.in` | University Accounts Section |

> **Development Quick-Fill Chips**: When `import.meta.env.DEV` is true, `/login` shows collapsible quick-fill chips for staff roles. Clicking a chip fills only the email address (never a password) and opens the password form. Quick-fill chips are stripped from production builds.

---

## 4. Roles & Responsibility Matrix

| Actor | Primary Duties | Scope of Authority | Data Visibility & Privacy Limits |
| :--- | :--- | :--- | :--- |
| **Administrator** (`admin`) | 1. Monitors department staffing health (`missing_officer`, `missing_hod`).<br/>2. Manages faculties, academic departments, programmes, offices, and categories.<br/>3. Provisions staff accounts, department memberships, and password resets.<br/>4. Manages global roster and lab fallbacks. | University-wide administration (`/admin/offices`, `/admin/structure`, `/admin/users`, `/admin/roster`, `/admin/lab-courses`). | Never views unmasked student bank details. Temporary passwords appear once in transient dialogs. Cannot change student security deposits (Accounts only). |
| **Academic Department Officer** (`dept_officer` academic) | 1. Reviews academic department clearance approvals and timeline.<br/>2. Maintains programme-scoped student roster for own department.<br/>3. Maintains own lab subject catalog and workshops.<br/>4. Adds dealing offices mid-clearance with justification or cancels active requests when required. | Strictly programmes, students, and requests belonging to their assigned academic department(s). | Never views student bank account details or deposit ledgers. Cannot change `security_deposit_amount`. |
| **Service Office Officer** (`dept_officer` service) | 1. Reviews dues for assigned branches/labs (Library, Sports, Hostel, Labs, etc.).<br/>2. Approves (single or bulk) or rejects with mandatory remarks.<br/>3. Responds to open HoD pending queries. | Restricted strictly to approvals belonging to their assigned service office(s). | No access to student roster management, lab catalog setup, request timelines, or student bank details. |
| **Student** (`student`) | 1. Registers/updates encrypted refund bank details.<br/>2. Submits hostel, lab subject, and special facility declarations.<br/>3. Tracks per-office status and waiting times; resubmits rejected offices.<br/>4. Downloads QR-verifiable PDF certificate and confirms refund receipt. | Own profile, bank details, and active clearance/refund workflow (`/student`, `/student/apply`). | Bank account numbers display masked (`********1234`). Never sees staff audit logs or roster provenance. |
| **Chairperson (HoD)** (`hod`) | 1. Monitors pending office durations and SLA overdue counts across offices.<br/>2. Sends follow-up queries to pending offices.<br/>3. Reviews cleared dossiers individually or bulk-approves reviewed requests.<br/>4. Issues final certificate or rejects dossier with remarks; adds offices if needed. | Restricted strictly to students in programmes under their chaired academic department(s). | No access to student bank account details or financial disbursements. |
| **Registrar / Accounts** (`registrar_accounts`) | 1. Maintains the security deposit ledger (CSV upload with dry run or single-student edit).<br/>2. Inspects roster provenance (`roster_source`, creator).<br/>3. Verifies deposit and deductions, records payment references, handles failures, and resolves student-reported issues.<br/>4. Uses audited 30-second bank reveal before disbursement. | University-wide post-clearance refund verification and disbursement (`/registrar`, `/registrar/requests/:id`). | Full roster provenance and ledger access. Bank account reveals are audited and rate-limited. |

---

## 5. Features by Role

### 5.1 Student Portal (`/student`, `/student/apply`)
- **Pre-Clearance Bank Registration**: Saves bank account number, IFSC code, account holder name, and bank branch (`PUT /student/bank-details`), showing masked confirmation (`********1234`). Editing locks automatically once refund status reaches `PROCESSED`.
- **5-Step Application Wizard (`/student/apply`)**:
  - Step 1: Bank details check/confirmation.
  - Step 2: Hostel residency declaration (`is_hosteller`).
  - Step 3: Attended lab/workshop course multi-select (`GET /student/lab-catalog`) plus collapsible fallback selection for unlisted labs/workshops (`lab_workshop_department_ids`).
  - Step 4: Optional additional university facilities (`GET /departments/additional-facilities`) and notes.
  - Step 5: Summary review and submission (`POST /student/requests`). Guarded so students with an active or completed clearance cannot submit duplicate applications.
- **Parallel Clearance Cards & SLA Waiting Indicators**: Real-time office status cards with `PENDING` waiting-time chips (`"Waiting for X h"`, amber near SLA, crimson when `overdue`) computed from `pending_since` / `pending_hours`, `Asia/Kolkata` decision timestamps, remarks, previous rejection callouts, and resubmission counters.
- **Targeted Resubmission & Mid-Clearance Additions**: Resubmit only to rejected offices (`POST /student/requests/{id}/departments/{dept_id}/resubmit`) or HoD (`resubmit-to-hod`), and add missed lab courses or facilities without resetting existing approvals.
- **Certificate Download & 4-Step Refund Tracking**: Download PDF clearance certificate (`GET /student/requests/{id}/certificate.pdf`), inspect 4-stage refund progress (`Clearance complete` -> `Accounts verification` -> `Bank transfer` -> `Completed`), confirm receipt (`"I received the refund"`), or report discrepancies (`"I did not receive it / there is a problem"`).

### 5.2 Officer Portal (`/officer`, `/officer/roster`, `/officer/lab-catalog`, `/officer/requests/:id`)
- **Paginated Multi-Office Clearance Queue (`/officer`)**:
  - Filter tabs (`PENDING`, `APPROVED`, `REJECTED`, `ALL`), multi-office pill selector with live pending counts (`office_counts`), search input, course filter (`programme_options` with counts), and page size selector (25–200).
  - Row SLA chips (`"Waiting for X h"` and `(Overdue)` badges), IST submission timestamps, declared hostel status/subjects, and resubmission counts.
- **HoD Questions Banner & Inline Reply**:
  - Top banner (`"N questions from your Head of Department"`) driven by `GET /department/queries?status=OPEN`, plus row-level `"HoD question · Reply"` badges.
  - Reply dialog (`5–500` characters, `POST /department/queries/{query_id}/reply`). Submitting a decision also notes that any open or answered HoD query on that approval closes automatically.
- **Single Decision & Bulk Approval (`PENDING` Tab)**:
  - Single review modal (`POST /department/approvals/{id}/decision`) with mandatory remarks on rejection and clear guidance on valid approval notes (409 conflict & 400 validation feedback).
  - Bulk selection (`"Select all on this page"`, `"Select all matching"` up to 200 items with cap warning), sticky `"Approve selected (N)"` bar, confirmation modal with office breakdown, optional common remark (max 500 chars), required review checkbox, and result table reporting approved vs skipped items and reasons (`POST /department/approvals/bulk-decision`). Rejections remain individual (`"Reject each student separately so they get clear remarks"`).
- **Academic Officer Only (`/officer/roster`, `/officer/lab-catalog`)**:
  - **Student Roster (`/officer/roster`)**: Academic-department-scoped roster creation (`POST /department/roster`), editing including programme updates (`PATCH /department/roster/{id}`), CSV upload (`POST /department/roster/upload`), template download (`GET /department/roster/template.csv`), and message toast/notices (*"Security deposits are entered by Accounts."*).
  - **Lab Catalog (`/officer/lab-catalog`)**: Lab course CRUD (`GET/POST/PATCH /department/lab-courses`), custom workshop management (`GET/POST/PATCH /department/lab-workshops`), and CSV import with `dry_run` preview and `create_missing_offices` options.
- **Clearance Dossier & Timeline (`/officer/requests/:id`)**:
  - Multi-approval review cards for all offices assigned to the officer, waiting-time SLA badges, full clearance sign-off matrix in `Asia/Kolkata`, Add Office dispatch modal, request cancellation modal (academic officers), and chronological `<Timeline />` (`GET /department/requests/{request_id}/timeline`) rendered when `!detail.is_limited_view`.

### 5.3 Chairperson / HoD Portal (`/hod`, `/hod/monitor`, `/hod/requests/:id`)
- **SLA Monitor (`/hod/monitor`)**:
  - **Top 4 KPI Cards**: `Waiting at offices`, `Overdue (> 24 h)`, `Waiting for you` (links directly to `/hod`), and `Offices with no officer`.
  - **Offices Overview Table (`office_stats`)**: Pending count, overdue count, oldest pending duration, 30-day average response hours, active-officer status; clicking an office filters the request list.
  - **Request List & Filters**: Desktop table + mobile cards filtered by search, course (`programme_options`), office, waiting status, `Overdue only` checkbox, and page size up to 200. Pending office chips show icon + text + duration (neutral under SLA, amber from 75% SLA, crimson when `overdue`, plus `"No officer assigned"` badge).
  - **Ask Why & My Questions**: `"Ask why"` dialog on pending office chips (prefilled `"Why is this clearance still pending?"`, `5–500` chars with counter, 409 cooldown/open-query & 429 rate-limit handling, `POST /hod/approvals/{approval_id}/queries`), plus `"My questions"` tab (`GET /hod/queries`) filterable by `OPEN` / `ANSWERED` / `CLOSED`.
  - **Expandable Row Timeline**: Expanding any student row fetches `GET /hod/requests/{id}/timeline` and renders `<Timeline />` inline.
- **Approval Queue & Bulk Approval (`/hod`)**:
  - Paginated queue (`GET /hod/queue`) with course filter (`programme_options`), academic department filter (for multi-department HoDs), search, and page size (25–200).
  - Row checkboxes, `"Select all on this page"`, `"Select all matching"` (up to 200 with `"First 200 selected, repeat for the rest"` notice), sticky `"Approve selected (N)"` bar, confirmation modal (course breakdown, `"Approvals cannot be undone."`, optional remark max 500, `"I have reviewed these requests"` checkbox), and result table showing approved vs skipped requests and reasons (`POST /hod/requests/bulk-decision`).
- **Request Detail & Timeline (`/hod/requests/:id`)**:
  - Sign-off matrix with IST decision timestamps and pending SLA badges, `<Timeline />`, Add Office dispatch modal (`POST /hod/requests/{id}/add-department`), and final approve (certificate issuance) / reject controls.

### 5.4 Registrar & Accounts Workspace (`/registrar`, `/registrar/requests/:id`)
- **Deposit Ledger (`/registrar`)**:
  - Download template (`GET /registrar/deposit-ledger/template.csv` with `registration_number,deposit_amount`).
  - Upload CSV with `"Check file (Dry run)"` (`dry_run=true`) or `"Upload ledger"` (`POST /registrar/deposit-ledger/upload`), rendering a row-by-row report (`updated`, `unchanged`, `rejected` with reasons and old/new amounts). Applies only to students whose refund is not yet `VERIFIED` or `PROCESSED`.
  - Update single student ledger deposit (`PATCH /registrar/roster/{id}/deposit`).
- **Refund Lifecycle Queue (`/registrar`)**:
  - Tabs (`To verify`, `To pay`, `Paid`, `Failed`, `All`) with live counts, pending/paid totals strip, ledger badges (`From ledger`), `"Student reported a problem"` discrepancy indicator, and masked CSV export (`GET /registrar/refunds/export.csv`).
- **Verify Refund Dialog (`/registrar` & `/registrar/requests/:id`)**:
  - Required `"Security deposit paid by the student (₹)"` numeric input (2 decimals max, `0` to `99,999,999.99`). Pre-fills from `ledger_deposit_amount` (or existing verified deposit if > 0); otherwise stays empty (never pre-fills 0). Zero-deposit requires explicit checkbox confirmation; enforces `0 <= deductions <= deposit_amount`, warns when net refund is ₹0.00, and displays confirmation summary before submitting.
- **Disbursement & Audited Bank Reveal (`/registrar/requests/:id`)**:
  - Roster provenance panel (`roster_source`, `roster_created_by_name`).
  - Audited plain bank account reveal (`POST /registrar/requests/{id}/reveal-bank-details`) with 30-second countdown, manual hide, and 429 protection.
  - Strict state-governed actions: Verify (`POST .../verify-refund`), Reopen Verification (`POST .../reopen-verification`), Mark Paid with UTR/NEFT reference & date (`POST .../mark-processed`), Mark Failed (`POST .../mark-failed`), Retry Payment (`POST .../retry-payment`), and Resolve Student Issue (`POST .../resolve-issue`).

### 5.5 Administration (`/admin`, `/admin/offices`, `/admin/structure`, `/admin/users`, `/admin/roster`, `/admin/lab-courses`)
- **Offices & Staffing Dashboard (`/admin/offices`)**: 5 category tabs, inactive filter, search, staffing health badges (`Needs Officer`, `Needs HoD`), cross-office badges, bulk category update (`POST /admin/departments/bulk-category`), office CRUD, and 409-safe deletion.
- **Academic Structure (`/admin/structure`)**: Full CRUD tabs for Faculties, Academic Departments, and Programmes with active toggles and reference guards.
- **Staff Directory (`/admin/users`)**: Role/department/active filters, create staff with multi-department selection (HoDs limited to academic departments; officers require >= 1 office), bulk CSV user upload, department membership add/remove, Google unlink option on email updates, password reset (single-use modal), and activate/deactivate toggles.
- **Master Roster (`/admin/roster`)**: University-wide roster search, profile edits (`address`, `mobile`), assigned-department updates, and CSV fallback upload. Security deposits remain Accounts-only.
- **Master Lab Catalog (`/admin/lab-courses`)**: Global lab course viewer/creator and CSV upload with dry run & missing-office reporting.

### 5.6 Public Certificate Verification (`/verify`, `/verify/:code`) & Help (`/help`)
- Public QR/code verification (`GET /verify/{certificate_code}`) displaying certificate validity, issue date, masked registration number, programme, and academic department without exposing PII or bank details.
- Built-in student & staff user guide at `/help`.

---

## 6. Architecture & Tech Stack

| Layer | Technology / Module | Role |
| :--- | :--- | :--- |
| **UI Runtime** | React 19 + Vite 8 + React Router v7 | Client SPA with route-level `lazy()` code splitting |
| **Server State** | TanStack Query v5 + TanStack Table v9 | API caching, invalidation, and paginated data tables |
| **Forms & Notifications** | React Hook Form + Sonner + Lucide React | Validation hooks, toast feedback, and consistent iconography |
| **Styling & Components** | Tailwind CSS + Radix UI primitives (`src/components/ui/`) | Editorial light theme (`#ffffff` canvas, `#f5f5f5` surfaces, `#e03127` institutional crimson accent, `#58595b` charcoal copy, `DM Serif Display` + `Source Sans 3` fonts) |
| **Landing Motion** | GSAP + Lenis (dynamically imported) | Subtle hero entrance and smooth scroll strictly on `/` (honors `prefers-reduced-motion`) |
| **Branding Config** | `src/config/brand.js` | Centralized `APP_NAME`, `TAGLINE`, and `FOOTER_DISCLAIMER` |
| **Time & SLA Helpers** | `src/lib/time.js` | `Asia/Kolkata` IST formatters, human durations, SLA visual tiers (`DEFAULT_SLA_HOURS = 24`) |
| **Shared Components** | `src/components/Timeline.jsx`, `AppShell.jsx`, `DataTable.jsx`, `CsvUpload.jsx`, `StatusBadge.jsx` | Vertical event timeline, white header navigation, tables, CSV dry-run uploader |

---

## 7. Quality Checks

Three automated verification scripts guard production quality and run automatically during `npm run build` (plus contract check before deployment):
- **`check:leaks`** (`scripts/check_leaks.mjs`): Ensures built `dist/` files do not ship placeholder domains or development flags (`example.edu`, `DEMO2026`, `dev_otp`).
- **`check:wording`** (`scripts/check_wording.mjs`): Blocks unintended internal jargon, stack names, or unapproved legacy branding inside `src/` and `index.html`.
- **`check:contract`** (`scripts/check_contract.mjs`): Parses all Axios requests in `src/api/*.js` via AST and verifies 100% route, HTTP method, and request-body field alignment against live `http://localhost:8000/openapi.json`.

---

## 8. CORS Note for Local Browser Testing

The local backend CORS allowlist permits `http://localhost:5173`, not `http://127.0.0.1:5173`. Always open and test the frontend at **`http://localhost:5173`** when connecting to the local backend at `http://localhost:8000`.
