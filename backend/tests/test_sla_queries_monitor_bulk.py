"""Comprehensive tests for pending SLA clock, HoD queries, HoD monitor,
request timeline, bulk approvals, queue programme filtering, and migration 0014."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from decimal import Decimal
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from alembic.config import Config
from alembic import command

from backend.app.core.config import settings
from backend.app.core.security import hash_password
from backend.app.models.audit import AuditLog
from backend.app.models.bank import BankDetail
from backend.app.models.certificate import Certificate
from backend.app.models.clearance import (
    ApprovalStatus,
    ClearanceRequest,
    ClearanceStatus,
    DepartmentApproval,
    HodQuery,
    HodQueryStatus,
)
from backend.app.models.email import EmailOutbox, OutboxStatus
from backend.app.models.refund import Refund, RefundStatus
from backend.app.models.roster import StudentRoster
from backend.app.models.university import (
    Department,
    DepartmentApplicability,
    DepartmentKind,
    Programme,
)
from backend.app.models.user import User, UserRole
from backend.app.services import workflow as workflow_svc
from backend.app.services.email import deliver_outbox_email
from backend.app.services.exceptions import WorkflowConflictError
from backend.app.services.workflow import (
    add_office_to_request,
    create_request,
    decide_approval,
    hod_decide,
    officer_bulk_decide,
    resubmit_department,
)
from tests.conftest import TEST_DATABASE_URL, make_auth_headers


def _make_student(
    db: Session,
    reg_num: str,
    email: str,
    programme: Programme | None = None,
    is_hosteller: bool = False,
) -> tuple[User, StudentRoster]:
    if programme is None:
        programme = db.execute(
            select(Programme).where(Programme.name.like("%Computer%"))
        ).scalars().first()
    pw = hash_password("Secret123!")
    roster = StudentRoster(
        registration_number=reg_num,
        name=f"Student {reg_num}",
        email=email,
        mobile="9800001234",
        address="Campus Road 10",
        programme_id=programme.id,
        is_hosteller=is_hosteller,
        security_deposit_amount=Decimal("5000.00"),
    )
    db.add(roster)
    db.flush()

    db.add(
        BankDetail(
            roster_id=roster.id,
            account_holder_name=f"Student {reg_num}",
            account_number="998877665544",
            ifsc_code="SBIN0001234",
            bank_address="Palwal Secret Bank Branch",
        )
    )
    user = User(
        email=email,
        full_name=f"Student {reg_num}",
        password_hash=pw,
        role=UserRole.student,
        roster_id=roster.id,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    db.refresh(roster)
    return user, roster


def _approve_all_but_one(
    db: Session,
    req: ClearanceRequest,
    keep_dept_name: str = "Library",
) -> DepartmentApproval:
    """Approves all approvals on req except the named office; returns that remaining PENDING approval."""
    kept: DepartmentApproval | None = None
    for a in list(req.approvals):
        dept = db.get(Department, a.department_id)
        if dept and dept.name == keep_dept_name:
            kept = a
            continue
        officer = db.execute(
            select(User).where(
                User.department_id == a.department_id,
                User.role == UserRole.dept_officer,
                User.is_active == True,
            )
        ).scalars().first()
        if not officer:
            officer = User(
                email=f"autooff.{a.department_id}@example.edu",
                full_name=f"Officer {a.department_id}",
                password_hash=hash_password("Secret123!"),
                role=UserRole.dept_officer,
                department_id=a.department_id,
                is_active=True,
            )
            db.add(officer)
            db.flush()
        decide_approval(db, officer, a.id, ApprovalStatus.APPROVED, None)
    assert kept is not None
    db.refresh(kept)
    return kept


def _approve_all(db: Session, req: ClearanceRequest) -> ClearanceRequest:
    for a in list(req.approvals):
        if a.status != ApprovalStatus.PENDING:
            continue
        officer = db.execute(
            select(User).where(
                User.department_id == a.department_id,
                User.role == UserRole.dept_officer,
                User.is_active == True,
            )
        ).scalars().first()
        if not officer:
            officer = User(
                email=f"autooff.{a.department_id}@example.edu",
                full_name=f"Officer {a.department_id}",
                password_hash=hash_password("Secret123!"),
                role=UserRole.dept_officer,
                department_id=a.department_id,
                is_active=True,
            )
            db.add(officer)
            db.flush()
        decide_approval(db, officer, a.id, ApprovalStatus.APPROVED, None)
    db.refresh(req)
    return req


# ---------------------------------------------------------------------------
# 1. MIGRATION 0014 WITH DATA (BACKFILL & ROUNDTRIP)
# ---------------------------------------------------------------------------


def test_migration_0014_backfill_and_roundtrip(db_session: Session, test_engine):
    """
    Tests upgrade -> downgrade -> upgrade for 0014_sla_queries_monitor_bulk on a database
    that already contains PENDING (fresh & resubmitted) and decided DepartmentApproval rows.
    """
    # Create seed student + request on current schema, then downgrade to 0013 and insert raw rows
    alembic_cfg = Config("alembic.ini")
    alembic_cfg.set_main_option("sqlalchemy.url", TEST_DATABASE_URL)

    prog = db_session.execute(select(Programme)).scalars().first()
    depts = db_session.execute(select(Department).where(Department.kind == DepartmentKind.service)).scalars().all()
    assert len(depts) >= 3

    roster = StudentRoster(
        registration_number="MIG0014_1",
        name="Migration Test Student",
        email="mig0014@example.edu",
        mobile="9800001111",
        address="Migration Hostel",
        programme_id=prog.id,
        is_hosteller=False,
        security_deposit_amount=Decimal("5000.00"),
    )
    db_session.add(roster)
    db_session.commit()
    roster_id = roster.id
    dept_ids = [d.id for d in depts[:3]]
    db_session.close()

    try:
        # Downgrade to 0013
        command.downgrade(alembic_cfg, "0013_complete_refund_loop")

        t_created = datetime(2026, 11, 1, 8, 0, 0, tzinfo=timezone.utc)
        t_updated = datetime(2026, 11, 1, 14, 0, 0, tzinfo=timezone.utc)

        with test_engine.begin() as conn:
            req_id = conn.execute(
                text(
                    "INSERT INTO clearance_requests "
                    "(roster_id, status, submitted_at, created_at, updated_at, declared_is_hosteller) "
                    "VALUES (:rid, 'SUBMITTED', :c, :c, :c, false) RETURNING id"
                ),
                {"rid": roster_id, "c": t_created},
            ).scalar_one()

            # Row 1: PENDING, resubmission_count=0 -> should backfill pending_since = created_at
            app1_id = conn.execute(
                text(
                    "INSERT INTO department_approvals "
                    "(request_id, department_id, status, resubmission_count, created_at, updated_at) "
                    "VALUES (:req, :dept, 'PENDING', 0, :c, :u) RETURNING id"
                ),
                {"req": req_id, "dept": dept_ids[0], "c": t_created, "u": t_updated},
            ).scalar_one()

            # Row 2: PENDING, resubmission_count=2 -> should backfill pending_since = updated_at
            app2_id = conn.execute(
                text(
                    "INSERT INTO department_approvals "
                    "(request_id, department_id, status, resubmission_count, created_at, updated_at) "
                    "VALUES (:req, :dept, 'PENDING', 2, :c, :u) RETURNING id"
                ),
                {"req": req_id, "dept": dept_ids[1], "c": t_created, "u": t_updated},
            ).scalar_one()

            # Row 3: APPROVED, resubmission_count=1 -> should backfill pending_since = created_at
            app3_id = conn.execute(
                text(
                    "INSERT INTO department_approvals "
                    "(request_id, department_id, status, resubmission_count, decided_at, created_at, updated_at) "
                    "VALUES (:req, :dept, 'APPROVED', 1, :u, :c, :u) RETURNING id"
                ),
                {"req": req_id, "dept": dept_ids[2], "c": t_created, "u": t_updated},
            ).scalar_one()

        # Upgrade to 0014 and verify backfill
        command.upgrade(alembic_cfg, "head")

        with test_engine.connect() as conn:
            rows = conn.execute(
                text("SELECT id, pending_since FROM department_approvals WHERE id IN (:a1, :a2, :a3)"),
                {"a1": app1_id, "a2": app2_id, "a3": app3_id},
            ).fetchall()
            ps_map = {r[0]: r[1] for r in rows}
            assert ps_map[app1_id] == t_created
            assert ps_map[app2_id] == t_updated
            assert ps_map[app3_id] == t_created

        # Verify downgrade -> upgrade reversibility cleanly
        command.downgrade(alembic_cfg, "0013_complete_refund_loop")
        command.upgrade(alembic_cfg, "head")
    finally:
        # Clean up raw rows inserted directly via SQL
        with test_engine.begin() as conn:
            conn.execute(text("DELETE FROM department_approvals WHERE request_id IN (SELECT id FROM clearance_requests WHERE roster_id = :rid)"), {"rid": roster_id})
            conn.execute(text("DELETE FROM clearance_requests WHERE roster_id = :rid"), {"rid": roster_id})
            conn.execute(text("DELETE FROM student_roster WHERE id = :rid"), {"rid": roster_id})


# ---------------------------------------------------------------------------
# 2. PENDING CLOCK TESTS (CREATE, ADD-OFFICE, RESUBMIT, CONTROLLABLE CLOCK)
# ---------------------------------------------------------------------------


def test_pending_clock_lifecycle_and_views(client: TestClient, db_session: Session, monkeypatch):
    t0 = datetime(2026, 11, 10, 10, 0, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t0)

    student, _ = _make_student(db_session, "CLK001", "clk001@example.edu")
    req = create_request(db_session, student)

    lib_app = next(a for a in req.approvals if db_session.get(Department, a.department_id).name == "Library")
    assert lib_app.pending_since == t0

    # Add-office sets pending_since = t0 + 2h
    t_add = t0 + timedelta(hours=2)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t_add)
    hod_cs = db_session.execute(select(User).where(User.email == "hod.csit@example.edu")).scalar_one()
    lab1_dept = db_session.execute(select(Department).where(Department.name == "Lab-1")).scalar_one()
    added_app = add_office_to_request(db_session, req.id, lab1_dept.id, hod_cs, "Special check")
    assert added_app.pending_since == t_add

    # Reject and resubmit sets pending_since = t0 + 5h
    lib_officer = db_session.execute(select(User).where(User.email == "library.officer@example.edu")).scalar_one()
    t_rej = t0 + timedelta(hours=4)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t_rej)
    decide_approval(db_session, lib_officer, lib_app.id, ApprovalStatus.REJECTED, "Return book #12")

    # Decided approval has pending_hours=None, overdue=False
    student_headers = make_auth_headers(student.id)
    cur_decided = client.get("/student/requests/current", headers=student_headers).json()
    lib_item = next(a for a in cur_decided["approvals"] if a["id"] == lib_app.id)
    assert lib_item["pending_hours"] is None
    assert lib_item["overdue"] is False

    t_resub = t0 + timedelta(hours=5)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t_resub)
    resub_res = resubmit_department(db_session, student, req.id, lib_app.department_id)
    assert resub_res.pending_since == t_resub

    # Clock at t_resub + 23.5h -> NOT overdue
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t_resub + timedelta(hours=23, minutes=30))
    cur_before = client.get("/student/requests/current", headers=student_headers).json()
    lib_before = next(a for a in cur_before["approvals"] if a["id"] == lib_app.id)
    assert lib_before["pending_hours"] == pytest.approx(23.5, abs=0.05)
    assert lib_before["overdue"] is False

    # Clock at t_resub + 24.5h -> overdue=True across Student, Officer Queue, Officer Detail, and HoD Detail
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t_resub + timedelta(hours=24, minutes=30))
    cur_after = client.get("/student/requests/current", headers=student_headers).json()
    lib_after = next(a for a in cur_after["approvals"] if a["id"] == lib_app.id)
    assert lib_after["pending_hours"] == pytest.approx(24.5, abs=0.05)
    assert lib_after["overdue"] is True

    # Officer queue
    lib_headers = make_auth_headers(lib_officer.id)
    oq = client.get("/department/queue", headers=lib_headers).json()
    oq_item = next(i for i in oq["items"] if i["approval_id"] == lib_app.id)
    assert oq_item["pending_hours"] == pytest.approx(24.5, abs=0.05)
    assert oq_item["overdue"] is True
    assert oq_item["pending_since"] is not None

    # Officer detail (limited dossier for Library officer)
    od = client.get(f"/department/requests/{req.id}", headers=lib_headers).json()
    od_item = next(a for a in od["approvals"] if a["id"] == lib_app.id)
    assert od_item["overdue"] is True
    assert od_item["pending_hours"] == pytest.approx(24.5, abs=0.05)

    # HoD detail
    hod_headers = make_auth_headers(hod_cs.id)
    hd = client.get(f"/hod/requests/{req.id}", headers=hod_headers).json()
    hd_item = next(a for a in hd["approvals"] if a["id"] == lib_app.id)
    assert hd_item["overdue"] is True
    assert hd_item["pending_hours"] == pytest.approx(24.5, abs=0.05)


# ---------------------------------------------------------------------------
# 3. HoD QUERIES & OFFICER REPLIES
# ---------------------------------------------------------------------------


def test_hod_queries_rules_scope_cooldown_rate_limit_and_autoclose(
    client: TestClient,
    db_session: Session,
    monkeypatch,
):
    base_time = datetime(2026, 11, 15, 9, 0, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: base_time)

    cs_prog = db_session.execute(select(Programme).where(Programme.name.like("%Computer%"))).scalars().first()
    auto_prog = db_session.execute(select(Programme).where(Programme.name.like("%Mechanical%"))).scalars().first()

    student_cs, _ = _make_student(db_session, "QRYCS01", "qrycs01@example.edu", cs_prog)
    student_auto, _ = _make_student(db_session, "QRYAU01", "qryau01@example.edu", auto_prog)

    req_cs = create_request(db_session, student_cs)
    req_auto = create_request(db_session, student_auto)

    lib_app_cs = _approve_all_but_one(db_session, req_cs, keep_dept_name="Library")
    sports_app_cs = next(a for a in req_cs.approvals if db_session.get(Department, a.department_id).name == "Sports")
    lib_app_auto = next(a for a in req_auto.approvals if db_session.get(Department, a.department_id).name == "Library")

    hod_cs = db_session.execute(select(User).where(User.email == "hod.csit@example.edu")).scalar_one()
    hod_auto = db_session.execute(select(User).where(User.email == "hod.auto@example.edu")).scalar_one()
    lib_officer = db_session.execute(select(User).where(User.email == "library.officer@example.edu")).scalar_one()
    sports_officer = db_session.execute(select(User).where(User.email == "sports.officer@example.edu")).scalar_one()

    hod_cs_headers = make_auth_headers(hod_cs.id)
    lib_headers = make_auth_headers(lib_officer.id)
    sports_headers = make_auth_headers(sports_officer.id)

    # Validation: too short / whitespace / >500 -> 422
    assert client.post(f"/hod/approvals/{lib_app_cs.id}/queries", json={"message": "hi"}, headers=hod_cs_headers).status_code == 422
    assert client.post(f"/hod/approvals/{lib_app_cs.id}/queries", json={"message": "     "}, headers=hod_cs_headers).status_code == 422
    assert client.post(f"/hod/approvals/{lib_app_cs.id}/queries", json={"message": "x" * 501}, headers=hod_cs_headers).status_code == 422

    # Scope 404: CS HoD cannot query Automotive student's approval
    r_other = client.post(
        f"/hod/approvals/{lib_app_auto.id}/queries",
        json={"message": "Why is this still pending?"},
        headers=hod_cs_headers,
    )
    assert r_other.status_code == 404

    # Non-PENDING approval -> 409
    r_decided = client.post(
        f"/hod/approvals/{sports_app_cs.id}/queries",
        json={"message": "Checking status on decided office"},
        headers=hod_cs_headers,
    )
    assert r_decided.status_code == 409

    # Valid query created -> 201 + outbox email queued (masked reg, no bank info)
    r_ok = client.post(
        f"/hod/approvals/{lib_app_cs.id}/queries",
        json={"message": "Student awaits clearance for graduation, please expedite."},
        headers=hod_cs_headers,
    )
    assert r_ok.status_code == 201
    q_data = r_ok.json()
    q_id = q_data["id"]
    assert q_data["status"] == "OPEN"

    # Only ONE open query per approval -> 409
    r_dup = client.post(
        f"/hod/approvals/{lib_app_cs.id}/queries",
        json={"message": "Following up immediately on open query"},
        headers=hod_cs_headers,
    )
    assert r_dup.status_code == 409

    # Verify officer outbox email queued with masked reg & no bank details
    q_emails = db_session.execute(
        select(EmailOutbox).where(
            EmailOutbox.related_request_id == req_cs.id,
            EmailOutbox.kind == "hod_query_asked",
        )
    ).scalars().all()
    assert len(q_emails) == 1
    assert q_emails[0].to_email == lib_officer.email
    assert "QRYCS01" not in q_emails[0].body
    assert "998877665544" not in q_emails[0].body
    assert "QR****01" in q_emails[0].body

    # Officer queue includes open_queries and open_query_count
    dq = client.get("/department/queue", headers=lib_headers).json()
    assert dq["open_query_count"] >= 1
    dq_cs = next(i for i in dq["items"] if i["approval_id"] == lib_app_cs.id)
    assert len(dq_cs["open_queries"]) == 1
    assert dq_cs["open_queries"][0]["id"] == q_id
    assert dq_cs["open_queries"][0]["status"] == "OPEN"

    # Officer queries endpoint shows OPEN query; unrelated officer cannot reply (404)
    dq_list = client.get("/department/queries", headers=lib_headers).json()
    assert any(it["id"] == q_id for it in dq_list["items"])
    assert client.post(
        f"/department/queries/{q_id}/reply",
        json={"message": "Wrong office trying to reply"},
        headers=sports_headers,
    ).status_code == 404

    # Library officer replies -> status ANSWERED, outbox email sent to HoD
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: base_time + timedelta(hours=2))
    rep_res = client.post(
        f"/department/queries/{q_id}/reply",
        json={"message": "Waiting on verification of damaged reference book."},
        headers=lib_headers,
    )
    assert rep_res.status_code == 200
    assert rep_res.json()["status"] == "ANSWERED"
    assert rep_res.json()["reply_message"] == "Waiting on verification of damaged reference book."

    # Replying a second time returns 409
    assert client.post(
        f"/department/queries/{q_id}/reply",
        json={"message": "Duplicate reply attempt"},
        headers=lib_headers,
    ).status_code == 409

    rep_emails = db_session.execute(
        select(EmailOutbox).where(
            EmailOutbox.related_request_id == req_cs.id,
            EmailOutbox.kind == "hod_query_replied",
        )
    ).scalars().all()
    assert len(rep_emails) == 1
    assert rep_emails[0].to_email == hod_cs.email
    assert "QR****01" in rep_emails[0].body
    assert "QRYCS01" not in rep_emails[0].body

    # Answered query stays visible in GET /hod/queries?status=ANSWERED
    hq = client.get("/hod/queries?status=ANSWERED", headers=hod_cs_headers).json()
    assert any(it["id"] == q_id and it["reply_message"] is not None for it in hq["items"])

    # 12-hour cooldown: asking again at +11h fails (409); at +12h+1min succeeds!
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: base_time + timedelta(hours=11))
    assert client.post(
        f"/hod/approvals/{lib_app_cs.id}/queries",
        json={"message": "Too early second query within 12 hours"},
        headers=hod_cs_headers,
    ).status_code == 409

    t_second = base_time + timedelta(hours=12, minutes=1)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t_second)
    r_second = client.post(
        f"/hod/approvals/{lib_app_cs.id}/queries",
        json={"message": "Second query after 12 hour cooldown elapsed."},
        headers=hod_cs_headers,
    )
    assert r_second.status_code == 201
    q2_id = r_second.json()["id"]

    # Deciding approval (APPROVED) automatically closes BOTH OPEN and ANSWERED queries with close_reason="decided"
    dec_res = client.post(
        f"/department/approvals/{lib_app_cs.id}/decision",
        json={"decision": "APPROVED", "remarks": "Book returned and verified"},
        headers=lib_headers,
    )
    assert dec_res.status_code == 200
    db_session.expire_all()
    q1_db = db_session.get(HodQuery, q_id)
    q2_db = db_session.get(HodQuery, q2_id)
    assert q1_db.status == HodQueryStatus.CLOSED
    assert q1_db.close_reason == "decided"
    assert q2_db.status == HodQueryStatus.CLOSED
    assert q2_db.close_reason == "decided"

    # Hourly rate limit: 30 queries allowed per hour for an HoD, 31st -> 429
    # Seed 30 recent queries for hod_auto across a single dummy approval or distinct timestamps
    t_rate = base_time + timedelta(days=5)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t_rate)
    for i in range(30):
        db_session.add(
            HodQuery(
                approval_id=lib_app_auto.id,
                request_id=req_auto.id,
                asked_by_user_id=hod_auto.id,
                message=f"Rate seed query #{i}",
                status=HodQueryStatus.CLOSED,
                closed_at=t_rate,
                close_reason="seed",
                created_at=t_rate - timedelta(minutes=10),
            )
        )
    db_session.commit()
    hod_auto_headers = make_auth_headers(hod_auto.id)
    r_limit = client.post(
        f"/hod/approvals/{lib_app_auto.id}/queries",
        json={"message": "31st query inside same hour should be 429"},
        headers=hod_auto_headers,
    )
    assert r_limit.status_code == 429

    # Deliver outbox respects EMAIL_ALLOWLIST & EMAIL_BACKEND
    monkeypatch.setattr(settings, "EMAIL_BACKEND", "console")
    monkeypatch.setattr(settings, "MAIL_CONSOLE_ONLY", True)
    monkeypatch.setattr(settings, "EMAIL_ALLOWLIST", lib_officer.email)
    q_mail = db_session.get(EmailOutbox, q_emails[0].id)
    rep_mail = db_session.get(EmailOutbox, rep_emails[0].id)
    assert deliver_outbox_email(db_session, q_mail) is True
    assert deliver_outbox_email(db_session, rep_mail) is True
    db_session.refresh(q_mail)
    db_session.refresh(rep_mail)
    assert q_mail.status == OutboxStatus.SENT
    assert rep_mail.status == OutboxStatus.SKIPPED
    assert "EMAIL_ALLOWLIST" in (rep_mail.last_error or "")

    # Also test EMAIL_BACKEND="disabled" skips delivery even when allowlist permits
    monkeypatch.setattr(settings, "EMAIL_ALLOWLIST", "")
    monkeypatch.setattr(settings, "EMAIL_BACKEND", "disabled")
    q_mail2 = db_session.execute(
        select(EmailOutbox).where(
            EmailOutbox.related_request_id == req_cs.id,
            EmailOutbox.id != q_mail.id,
            EmailOutbox.id != rep_mail.id,
        )
    ).scalars().first()
    assert q_mail2 is not None
    assert deliver_outbox_email(db_session, q_mail2) is True
    db_session.refresh(q_mail2)
    assert q_mail2.status == OutboxStatus.SKIPPED
    assert q_mail2.last_error == "email disabled"


# ---------------------------------------------------------------------------
# 4. HoD MONITOR
# ---------------------------------------------------------------------------


def test_hod_monitor_scope_filters_stats_and_no_officer_flag(
    client: TestClient,
    db_session: Session,
    monkeypatch,
):
    t0 = datetime(2026, 11, 20, 8, 0, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t0)

    cs_prog = db_session.execute(select(Programme).where(Programme.name.like("%Computer%"))).scalars().first()
    auto_prog = db_session.execute(select(Programme).where(Programme.name.like("%Mechanical%"))).scalars().first()

    # Add a second CS programme to verify programme_id filter and programme_options
    cs_prog2 = Programme(name="M.Tech Artificial Intelligence", academic_department_id=cs_prog.academic_department_id)
    db_session.add(cs_prog2)
    db_session.commit()

    s_cs1, _ = _make_student(db_session, "MONCS01", "moncs01@example.edu", cs_prog)
    s_cs2, _ = _make_student(db_session, "MONCS02", "moncs02@example.edu", cs_prog2)
    s_auto, _ = _make_student(db_session, "MONAU01", "monau01@example.edu", auto_prog)

    req_cs1 = create_request(db_session, s_cs1)
    req_cs2 = create_request(db_session, s_cs2)
    req_auto = create_request(db_session, s_auto)

    # Approve Sports on cs1 after 4 hours so avg_response_hours is populated
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t0 + timedelta(hours=4))
    sports_officer = db_session.execute(select(User).where(User.email == "sports.officer@example.edu")).scalar_one()
    cs1_sports = next(a for a in req_cs1.approvals if db_session.get(Department, a.department_id).name == "Sports")
    decide_approval(db_session, sports_officer, cs1_sports.id, ApprovalStatus.APPROVED, None)

    # Approve all on cs2 so cs2 enters HOD_REVIEW
    _approve_all(db_session, req_cs2)

    # Deactivate Lab-1 officer after adding Lab-1? Better: deactivate Sports officer, check no_active_officer flag on cs_prog's remaining Sports approval or another office!
    # Actually cs1 still has Library PENDING and CS/IT PENDING; let's deactivate CS/IT officer so CS/IT office shows no_active_officer=True!
    cs_officer = db_session.execute(select(User).where(User.email == "officer.csit@example.edu")).scalar_one()
    cs_officer.is_active = False
    db_session.commit()

    # Advance clock to t0 + 30h -> cs1's remaining PENDING approvals are overdue (>24h)
    monkeypatch.setattr(workflow_svc, "_utcnow", lambda: t0 + timedelta(hours=30))

    hod_cs = db_session.execute(select(User).where(User.email == "hod.csit@example.edu")).scalar_one()
    hod_cs_headers = make_auth_headers(hod_cs.id)

    res = client.get("/hod/monitor", headers=hod_cs_headers)
    assert res.status_code == 200
    data = res.json()

    # Scope isolation: Automotive student NEVER appears
    item_ids = {i["request_id"] for i in data["items"]}
    assert req_cs1.id in item_ids
    assert req_cs2.id in item_ids
    assert req_auto.id not in item_ids

    # Passing Automotive department_id -> 404
    assert client.get(f"/hod/monitor?department_id={auto_prog.academic_department_id}", headers=hod_cs_headers).status_code == 404

    # Summary counts
    summary = data["summary"]
    assert summary["requests_waiting_at_offices"] == 1
    assert summary["requests_waiting_for_hod"] == 1
    assert summary["overdue_offices"] >= 1
    assert summary["offices_with_no_active_officer"] >= 1

    # Check office_stats: Sports has avg_response_hours == 4.0, CS/IT has no_active_officer == True
    sports_stat = next(s for s in data["office_stats"] if s["office_name"] == "Sports")
    assert sports_stat["avg_response_hours"] == pytest.approx(4.0, abs=0.05)
    cs_stat = next(s for s in data["office_stats"] if s["office_name"] == "Skill Department of CS/IT")
    assert cs_stat["no_active_officer"] is True
    assert cs_stat["overdue_count"] == 1

    # Check item pending_approvals includes no_active_officer flag
    cs1_item = next(i for i in data["items"] if i["request_id"] == req_cs1.id)
    cs_pa = next(p for p in cs1_item["pending_approvals"] if p["office_name"] == "Skill Department of CS/IT")
    assert cs_pa["no_active_officer"] is True
    assert cs_pa["overdue"] is True
    assert cs_pa["officer_names"] == []

    # Filters: overdue_only, programme_id, status, search
    res_od = client.get("/hod/monitor?overdue_only=true", headers=hod_cs_headers).json()
    assert [i["request_id"] for i in res_od["items"]] == [req_cs1.id]

    res_prog = client.get(f"/hod/monitor?programme_id={cs_prog2.id}", headers=hod_cs_headers).json()
    assert [i["request_id"] for i in res_prog["items"]] == [req_cs2.id]
    assert len(res_prog["programme_options"]) == 2

    res_status = client.get("/hod/monitor?status=HOD_REVIEW", headers=hod_cs_headers).json()
    assert [i["request_id"] for i in res_status["items"]] == [req_cs2.id]

    res_search = client.get("/hod/monitor?search=MONCS01", headers=hod_cs_headers).json()
    assert [i["request_id"] for i in res_search["items"]] == [req_cs1.id]


# ---------------------------------------------------------------------------
# 5. REQUEST TIMELINE (HOD, ACADEMIC OFFICER, ADMIN + LEGACY FALLBACK)
# ---------------------------------------------------------------------------


def test_request_timeline_events_fallback_and_scope(client: TestClient, db_session: Session):
    cs_prog = db_session.execute(select(Programme).where(Programme.name.like("%Computer%"))).scalars().first()
    auto_prog = db_session.execute(select(Programme).where(Programme.name.like("%Mechanical%"))).scalars().first()

    s_cs, _ = _make_student(db_session, "TLCS01", "tlcs01@example.edu", cs_prog)
    s_auto, _ = _make_student(db_session, "TLAU01", "tlau01@example.edu", auto_prog)
    req_cs = create_request(db_session, s_cs)
    req_auto = create_request(db_session, s_auto)

    hod_cs = db_session.execute(select(User).where(User.email == "hod.csit@example.edu")).scalar_one()
    acad_off_cs = db_session.execute(select(User).where(User.email == "officer.csit@example.edu")).scalar_one()
    lib_off = db_session.execute(select(User).where(User.email == "library.officer@example.edu")).scalar_one()
    admin = db_session.execute(select(User).where(User.role == UserRole.admin)).scalar_one()
    reg_user = db_session.execute(select(User).where(User.role == UserRole.registrar_accounts)).scalar_one()
    lab1_dept = db_session.execute(select(Department).where(Department.name == "Lab-1")).scalar_one()

    hod_headers = make_auth_headers(hod_cs.id)
    acad_headers = make_auth_headers(acad_off_cs.id)
    lib_headers = make_auth_headers(lib_off.id)
    admin_headers = make_auth_headers(admin.id)
    reg_headers = make_auth_headers(reg_user.id)

    # 1. Add office
    add_res = client.post(
        f"/hod/requests/{req_cs.id}/add-department",
        json={"department_id": lab1_dept.id, "reason": "Verify misc receipt"},
        headers=hod_headers,
    )
    assert add_res.status_code == 200
    db_session.refresh(req_cs)
    lib_app = next(a for a in req_cs.approvals if db_session.get(Department, a.department_id).name == "Library")

    # 2. Query & reply on Library
    q_res = client.post(
        f"/hod/approvals/{lib_app.id}/queries",
        json={"message": "Please check Library clearance status."},
        headers=hod_headers,
    )
    assert q_res.status_code == 201
    q_id = q_res.json()["id"]
    client.post(f"/department/queries/{q_id}/reply", json={"message": "Checking book returns today."}, headers=lib_headers)

    # 3. Reject & resubmit & approve all
    decide_approval(db_session, lib_off, lib_app.id, ApprovalStatus.REJECTED, "Overdue book fine")
    resubmit_department(db_session, s_cs, req_cs.id, lib_app.department_id)
    _approve_all(db_session, req_cs)

    # 4. HoD approve & Refund verify
    hod_decide(db_session, hod_cs, req_cs.id, ApprovalStatus.APPROVED, "Cleared")
    client.post(
        f"/registrar/requests/{req_cs.id}/verify-refund",
        json={"deductions": 100.0, "remarks": "Book fine deducted"},
        headers=reg_headers,
    )

    # Check timeline via HoD, Academic Officer, Admin
    for ep, hdrs in [
        (f"/hod/requests/{req_cs.id}/timeline", hod_headers),
        (f"/department/requests/{req_cs.id}/timeline", acad_headers),
        (f"/admin/requests/{req_cs.id}/timeline", admin_headers),
    ]:
        res = client.get(ep, headers=hdrs)
        assert res.status_code == 200
        body = res.json()
        event_types = [e["event_type"] for e in body["events"]]
        assert "REQUEST_SUBMITTED" in event_types
        assert "OFFICE_ADDED" in event_types
        assert "HOD_QUERY_ASKED" in event_types
        assert "HOD_QUERY_ANSWERED" in event_types
        assert "OFFICE_REJECTED" in event_types
        assert "DEPARTMENT_RESUBMITTED" in event_types
        assert "OFFICE_APPROVED" in event_types
        assert "HOD_APPROVED" in event_types
        assert "CERTIFICATE_ISSUED" in event_types
        assert "REFUND_VERIFIED" in event_types
        # Never expose bank details
        assert "998877665544" not in res.text
        assert "SBIN0001234" not in res.text
        assert "Palwal Secret Bank Branch" not in res.text

    # Scope guards: CS HoD and CS Academic officer get 404 for Auto student; service officer gets 403
    assert client.get(f"/hod/requests/{req_auto.id}/timeline", headers=hod_headers).status_code == 404
    assert client.get(f"/department/requests/{req_auto.id}/timeline", headers=acad_headers).status_code == 404
    assert client.get(f"/department/requests/{req_cs.id}/timeline", headers=lib_headers).status_code == 403

    # Fallback test for older data without audit_log / unknown actors
    db_session.execute(text("DELETE FROM audit_log"))
    db_session.execute(
        text("UPDATE department_approvals SET decided_by = NULL WHERE request_id = :rid"),
        {"rid": req_cs.id},
    )
    db_session.commit()
    fb = client.get(f"/admin/requests/{req_cs.id}/timeline", headers=admin_headers).json()
    fb_types = [e["event_type"] for e in fb["events"]]
    assert "REQUEST_SUBMITTED" in fb_types
    assert "OFFICE_APPROVED" in fb_types
    assert "CERTIFICATE_ISSUED" in fb_types
    assert any(e["actor_name"] == "recorded by the system" for e in fb["events"])


# ---------------------------------------------------------------------------
# 6. BULK APPROVALS (HOD & OFFICER) + CONCURRENCY + QUEUE PROGRAMME OPTIONS
# ---------------------------------------------------------------------------


def test_hod_and_officer_bulk_decisions_mixed_validation_and_queue_filters(
    client: TestClient,
    db_session: Session,
):
    cs_prog = db_session.execute(select(Programme).where(Programme.name.like("%Computer%"))).scalars().first()
    auto_prog = db_session.execute(select(Programme).where(Programme.name.like("%Mechanical%"))).scalars().first()
    cs_prog2 = Programme(name="BCA Cloud Computing", academic_department_id=cs_prog.academic_department_id)
    db_session.add(cs_prog2)
    db_session.commit()

    s1, _ = _make_student(db_session, "BLKCS01", "blkcs01@example.edu", cs_prog)
    s2, _ = _make_student(db_session, "BLKCS02", "blkcs02@example.edu", cs_prog2)
    s3, _ = _make_student(db_session, "BLKCS03", "blkcs03@example.edu", cs_prog)
    s4, _ = _make_student(db_session, "BLKCS04", "blkcs04@example.edu", cs_prog)
    s_auto, _ = _make_student(db_session, "BLKAU01", "blkau01@example.edu", auto_prog)

    r1 = create_request(db_session, s1)
    r2 = create_request(db_session, s2)
    r3 = create_request(db_session, s3)  # stays SUBMITTED
    r4 = create_request(db_session, s4)  # already CLEARED
    r_auto = create_request(db_session, s_auto)

    hod_cs = db_session.execute(select(User).where(User.email == "hod.csit@example.edu")).scalar_one()
    lib_off = db_session.execute(select(User).where(User.email == "library.officer@example.edu")).scalar_one()
    sports_off = db_session.execute(select(User).where(User.email == "sports.officer@example.edu")).scalar_one()

    hod_headers = make_auth_headers(hod_cs.id)
    lib_headers = make_auth_headers(lib_off.id)

    # Raise an OPEN query on r1's Library approval so bulk-decision tests auto-close!
    r1_lib = next(a for a in r1.approvals if db_session.get(Department, a.department_id).name == "Library")
    r2_lib = next(a for a in r2.approvals if db_session.get(Department, a.department_id).name == "Library")
    r1_sports = next(a for a in r1.approvals if db_session.get(Department, a.department_id).name == "Sports")
    r3_lib = next(a for a in r3.approvals if db_session.get(Department, a.department_id).name == "Library")
    decide_approval(db_session, sports_off, r1_sports.id, ApprovalStatus.APPROVED, None)

    q_res = client.post(
        f"/hod/approvals/{r1_lib.id}/queries",
        json={"message": "Checking Library status before bulk approval"},
        headers=hod_headers,
    )
    assert q_res.status_code == 201
    q_id = q_res.json()["id"]

    # Department queue programme_id filter, page_size up to 200, and programme_options
    dq_all = client.get("/department/queue?page_size=200", headers=lib_headers)
    assert dq_all.status_code == 200
    dq_data = dq_all.json()
    assert dq_data["page_size"] == 200
    assert {p["id"] for p in dq_data["programme_options"]} >= {cs_prog.id, cs_prog2.id, auto_prog.id}

    dq_filt = client.get(f"/department/queue?programme_id={cs_prog2.id}&page_size=200", headers=lib_headers).json()
    assert [i["request_id"] for i in dq_filt["items"]] == [r2.id]

    # Officer bulk validation errors (422): 0 ids, 201 ids, duplicate ids, REJECTED decision
    assert client.post("/department/approvals/bulk-decision", json={"approval_ids": [], "decision": "APPROVED"}, headers=lib_headers).status_code == 422
    assert client.post("/department/approvals/bulk-decision", json={"approval_ids": list(range(1, 202)), "decision": "APPROVED"}, headers=lib_headers).status_code == 422
    assert client.post("/department/approvals/bulk-decision", json={"approval_ids": [r1_lib.id, r1_lib.id], "decision": "APPROVED"}, headers=lib_headers).status_code == 422
    assert client.post("/department/approvals/bulk-decision", json={"approval_ids": [r1_lib.id], "decision": "REJECTED"}, headers=lib_headers).status_code == 422

    # Officer bulk mixed batch: r1_lib (PENDING), r2_lib (PENDING), r1_sports (wrong office -> SKIPPED), 999999 (missing -> SKIPPED)
    off_bulk = client.post(
        "/department/approvals/bulk-decision",
        json={"approval_ids": [r1_lib.id, r2_lib.id, r1_sports.id, 999999], "decision": "APPROVED", "remarks": "Bulk ok"},
        headers=lib_headers,
    )
    assert off_bulk.status_code == 200
    ob = off_bulk.json()
    assert ob["requested"] == 4
    assert ob["approved"] == 2
    assert ob["skipped"] == 2
    assert [x["outcome"] for x in ob["results"]] == ["APPROVED", "APPROVED", "SKIPPED", "SKIPPED"]

    db_session.expire_all()
    assert db_session.get(HodQuery, q_id).status == HodQueryStatus.CLOSED
    assert db_session.get(HodQuery, q_id).close_reason == "decided"

    # Now finish approvals on r1, r2, r4, r_auto; clear r4 early
    _approve_all(db_session, r1)
    _approve_all(db_session, r2)
    _approve_all(db_session, r4)
    _approve_all(db_session, r_auto)
    hod_decide(db_session, hod_cs, r4.id, ApprovalStatus.APPROVED, None)

    # Test HoD queue programme_id filter, page_size=200, and programme_options
    hq_all = client.get("/hod/queue?page_size=200", headers=hod_headers)
    assert hq_all.status_code == 200
    hq_data = hq_all.json()
    assert hq_data["total"] == 2
    assert {p["id"] for p in hq_data["programme_options"]} == {cs_prog.id, cs_prog2.id}

    hq_filt = client.get(f"/hod/queue?programme_id={cs_prog2.id}&page_size=200", headers=hod_headers).json()
    assert [i["request_id"] for i in hq_filt["items"]] == [r2.id]
    assert len(hq_filt["programme_options"]) == 2

    # HoD bulk validation errors -> 422
    assert client.post("/hod/requests/bulk-decision", json={"request_ids": [], "decision": "APPROVED"}, headers=hod_headers).status_code == 422
    assert client.post("/hod/requests/bulk-decision", json={"request_ids": list(range(1, 202)), "decision": "APPROVED"}, headers=hod_headers).status_code == 422
    assert client.post("/hod/requests/bulk-decision", json={"request_ids": [r1.id, r1.id], "decision": "APPROVED"}, headers=hod_headers).status_code == 422
    assert client.post("/hod/requests/bulk-decision", json={"request_ids": [r1.id], "decision": "REJECTED"}, headers=hod_headers).status_code == 422

    # HoD mixed batch: r1 (HOD_REVIEW), r2 (HOD_REVIEW), r3 (SUBMITTED -> SKIPPED), r4 (CLEARED -> SKIPPED), r_auto (wrong dept -> SKIPPED)
    hod_bulk = client.post(
        "/hod/requests/bulk-decision",
        json={"request_ids": [r1.id, r2.id, r3.id, r4.id, r_auto.id], "decision": "APPROVED"},
        headers=hod_headers,
    )
    assert hod_bulk.status_code == 200
    hb = hod_bulk.json()
    assert hb["requested"] == 5
    assert hb["approved"] == 2
    assert hb["skipped"] == 3
    assert [x["outcome"] for x in hb["results"]] == ["APPROVED", "APPROVED", "SKIPPED", "SKIPPED", "SKIPPED"]
    # Generic skip message must not leak other dept name
    assert "Automotive" not in (hb["results"][4]["reason"] or "")

    # Verify exactly 1 certificate each & outbox emails created
    db_session.expire_all()
    for rid in (r1.id, r2.id):
        certs = db_session.execute(select(Certificate).where(Certificate.request_id == rid)).scalars().all()
        assert len(certs) == 1
        mails = db_session.execute(select(EmailOutbox).where(EmailOutbox.related_request_id == rid, EmailOutbox.kind == "hod_approved_student")).scalars().all()
        assert len(mails) == 1

    # Verify batch summary + per-request audit entries
    batch_id = hb["batch_id"]
    summary_audit = db_session.execute(
        select(AuditLog).where(AuditLog.action == "HOD_BULK_APPROVAL")
    ).scalars().all()
    assert any(a.details and a.details.get("batch_id") == batch_id and a.details.get("approved") == 2 and a.details.get("skipped") == 3 for a in summary_audit)

    # Confirm r3 still has pending Library approval (unused warning guard)
    assert db_session.get(DepartmentApproval, r3_lib.id).status == ApprovalStatus.PENDING


def test_concurrency_single_approval_vs_bulk_approval(db_session: Session, TestingSessionLocal):
    """Simultaneous single decide_approval and officer_bulk_decide on the same approval_id: exactly one wins."""
    cs_prog = db_session.execute(select(Programme).where(Programme.name.like("%Computer%"))).scalars().first()
    student, _ = _make_student(db_session, "CONC001", "conc001@example.edu", cs_prog)
    req = create_request(db_session, student)

    lib_app = next(a for a in req.approvals if db_session.get(Department, a.department_id).name == "Library")
    lib_off = db_session.execute(select(User).where(User.email == "library.officer@example.edu")).scalar_one()
    app_id = lib_app.id
    off_id = lib_off.id

    def run_single():
        s = TestingSessionLocal()
        try:
            u = s.get(User, off_id)
            decide_approval(s, u, app_id, ApprovalStatus.APPROVED, "Single win")
            return "single_approved"
        except WorkflowConflictError:
            return "single_conflict_409"
        finally:
            s.close()

    def run_bulk():
        s = TestingSessionLocal()
        try:
            u = s.get(User, off_id)
            res = officer_bulk_decide(s, u, [app_id], "Bulk win")
            return "bulk_approved" if res["approved"] == 1 else "bulk_skipped"
        finally:
            s.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(run_single)
        f2 = pool.submit(run_bulk)
        r_single = f1.result()
        r_bulk = f2.result()

    # Exactly one won and the other observed conflict/skipped
    assert (
        (r_single == "single_approved" and r_bulk == "bulk_skipped")
        or (r_single == "single_conflict_409" and r_bulk == "bulk_approved")
    ), f"Unexpected race outcome: single={r_single}, bulk={r_bulk}"


# ---------------------------------------------------------------------------
# 7. ROLE GUARDS ON EVERY NEW ENDPOINT
# ---------------------------------------------------------------------------


def test_role_guards_on_all_new_endpoints(client: TestClient, db_session: Session):
    student, _ = _make_student(db_session, "GRD001", "grd001@example.edu")
    req = create_request(db_session, student)

    hod_cs = db_session.execute(select(User).where(User.email == "hod.csit@example.edu")).scalar_one()
    lib_off = db_session.execute(select(User).where(User.email == "library.officer@example.edu")).scalar_one()
    reg_user = db_session.execute(select(User).where(User.role == UserRole.registrar_accounts)).scalar_one()
    admin = db_session.execute(select(User).where(User.role == UserRole.admin)).scalar_one()

    student_h = make_auth_headers(student.id)
    hod_h = make_auth_headers(hod_cs.id)
    off_h = make_auth_headers(lib_off.id)
    reg_h = make_auth_headers(reg_user.id)
    admin_h = make_auth_headers(admin.id)

    hod_endpoints = [
        ("POST", "/hod/approvals/1/queries", {"message": "Checking status"}),
        ("GET", "/hod/queries", None),
        ("GET", "/hod/monitor", None),
        ("GET", f"/hod/requests/{req.id}/timeline", None),
        ("POST", "/hod/requests/bulk-decision", {"request_ids": [req.id], "decision": "APPROVED"}),
    ]
    for method, path, payload in hod_endpoints:
        for hdrs in (student_h, off_h, reg_h, admin_h):
            res = client.request(method, path, json=payload, headers=hdrs)
            assert res.status_code == 403, f"{method} {path} returned {res.status_code} instead of 403"

    officer_endpoints = [
        ("GET", "/department/queries", None),
        ("POST", "/department/queries/1/reply", {"message": "Reply check"}),
        ("POST", "/department/approvals/bulk-decision", {"approval_ids": [1], "decision": "APPROVED"}),
    ]
    for method, path, payload in officer_endpoints:
        for hdrs in (student_h, hod_h, reg_h, admin_h):
            res = client.request(method, path, json=payload, headers=hdrs)
            assert res.status_code == 403, f"{method} {path} returned {res.status_code} instead of 403"

    # Academic officer timeline -> 403 for student, service officer, hod, reg, admin
    for hdrs in (student_h, off_h, hod_h, reg_h, admin_h):
        assert client.get(f"/department/requests/{req.id}/timeline", headers=hdrs).status_code == 403

    # Admin timeline -> 403 for non-admins
    for hdrs in (student_h, off_h, hod_h, reg_h):
        assert client.get(f"/admin/requests/{req.id}/timeline", headers=hdrs).status_code == 403
