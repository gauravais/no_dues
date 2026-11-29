"""
Workflow Service: Encapsulates all approval and clearance business logic.
Contains NO FastAPI or Starlette imports so it can be tested in isolation.
"""
import uuid
from datetime import datetime, timezone, timedelta
from typing import Sequence
from sqlalchemy import select, or_, func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, joinedload

from backend.app.core.config import settings
from backend.app.models.university import (
    Department,
    DepartmentKind,
    Programme,
    DepartmentApplicability,
)
from backend.app.models.roster import StudentRoster, RosterAssignedDepartment
from backend.app.models.lab_course import LabCourse
from backend.app.models.user import User, UserRole, UserDepartment
from backend.app.models.clearance import (
    ClearanceRequest,
    DepartmentApproval,
    ClearanceStatus,
    ApprovalStatus,
    HodQuery,
    HodQueryStatus,
)
from backend.app.models.certificate import Certificate
from backend.app.models.refund import Refund, RefundStatus
from backend.app.models.audit import AuditLog
from backend.app.services.exceptions import (
    WorkflowNotFoundError,
    WorkflowConflictError,
    WorkflowBadRequestError,
    WorkflowForbiddenError,
    WorkflowRateLimitError,
)
from backend.app.services.email import (
    notify_officers_new_request,
    notify_student_rejection,
    notify_hod_all_approved,
    notify_student_hod_rejected,
    notify_hod_approved,
    notify_department_added,
    notify_request_cancelled,
    notify_officers_hod_query,
    notify_hod_query_reply,
)


def _utcnow() -> datetime:
    """Central UTC clock helper (overrideable in tests)."""
    return datetime.now(timezone.utc)


def compute_pending_metrics(
    approval_status: ApprovalStatus,
    pending_since: datetime | None,
    now: datetime | None = None,
) -> tuple[float | None, bool]:
    """
    Computes calendar pending_hours and overdue flag for PENDING approvals.
    Decided approvals return (None, False).
    """
    if approval_status != ApprovalStatus.PENDING or pending_since is None:
        return None, False

    ref_now = now or _utcnow()
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=timezone.utc)
    ps = pending_since if pending_since.tzinfo is not None else pending_since.replace(tzinfo=timezone.utc)

    hours_raw = max(0.0, (ref_now - ps).total_seconds() / 3600.0)
    overdue = hours_raw > float(settings.OFFICE_RESPONSE_SLA_HOURS)
    return round(hours_raw, 2), overdue


def user_department_ids(user: User, session: Session | None = None) -> set[int]:
    """
    Returns the set of department IDs that the user belongs to.
    Computes the union of user_departments (via user.department_memberships or DB query)
    and users.department_id fallback.
    """
    dept_ids: set[int] = set()
    if user.department_id is not None:
        dept_ids.add(user.department_id)

    # Check loaded relationship if available
    try:
        memberships = getattr(user, "department_memberships", None)
        if memberships:
            for m in memberships:
                dept_ids.add(m.department_id)
    except Exception:
        pass

    if session is not None and user.id is not None:
        rows = session.execute(
            select(UserDepartment.department_id).where(UserDepartment.user_id == user.id)
        ).scalars().all()
        for did in rows:
            dept_ids.add(did)

    return dept_ids


def active_officers_for(session: Session, department_id: int) -> list[User]:
    """
    Returns list of active users with role dept_officer who have membership in this department
    (via user_departments or fallback users.department_id).
    """
    stmt = (
        select(User)
        .outerjoin(UserDepartment, UserDepartment.user_id == User.id)
        .where(
            User.role == UserRole.dept_officer,
            User.is_active == True,
            or_(
                User.department_id == department_id,
                UserDepartment.department_id == department_id,
            ),
        )
        .distinct()
    )
    return list(session.execute(stmt).scalars().all())


def active_hod_for(session: Session, academic_department_id: int) -> User | None:
    """
    Returns active user with role hod who has membership in this academic department
    (via user_departments or fallback users.department_id).
    """
    stmt = (
        select(User)
        .outerjoin(UserDepartment, UserDepartment.user_id == User.id)
        .where(
            User.role == UserRole.hod,
            User.is_active == True,
            or_(
                User.department_id == academic_department_id,
                UserDepartment.department_id == academic_department_id,
            ),
        )
        .distinct()
    )
    return session.execute(stmt).scalars().first()


def user_academic_department_ids(user: User, session: Session) -> set[int]:
    """
    Returns the subset of department IDs the user belongs to that have kind == DepartmentKind.academic.
    """
    all_dept_ids = user_department_ids(user, session)
    if not all_dept_ids:
        return set()
    academic_ids = session.execute(
        select(Department.id).where(
            Department.id.in_(all_dept_ids),
            Department.kind == DepartmentKind.academic,
        )
    ).scalars().all()
    return set(academic_ids)


def get_user_departments(user: User, session: Session) -> list[Department]:
    """
    Returns the Department models corresponding to all department memberships for the user.
    """
    dept_ids = user_department_ids(user, session)
    if not dept_ids:
        return []
    return list(
        session.execute(
            select(Department).where(Department.id.in_(dept_ids)).order_by(Department.name.asc())
        ).scalars().all()
    )



def get_applicable_departments(
    session: Session,
    roster: StudentRoster,
    declared_is_hosteller: bool = False,
    declared_lab_courses: Sequence[LabCourse] | None = None,
    lab_workshop_departments: Sequence[Department] | None = None,
    other_departments: Sequence[Department] | None = None,
) -> list[Department]:
    """
    Computes all applicable departments for a student from declarations:
    - ALWAYS: all active departments with applicability ALWAYS
    - HOSTELLER_ONLY: if student's DECLARATION declared_is_hosteller == True (active only)
    - Assigned lab departments from declared_lab_courses (active only)
    - Directly declared lab_workshop_departments (active only)
    - Optional other ASSIGNED_ONLY offices declared by student (active only)
    - Optional admin override: only departments mapped in roster_assigned_departments for this student (active only)
    - OWN_ACADEMIC: student's own academic department (via programme -> academic_department_id)
    """
    # 1. ALWAYS departments (active only)
    always_depts = session.execute(
        select(Department).where(
            Department.applicability == DepartmentApplicability.ALWAYS,
            Department.is_active == True,
        )
    ).scalars().all()

    # 2. HOSTELLER_ONLY departments (computed from declaration with roster fallback, active only)
    hostel_depts: Sequence[Department] = []
    effective_is_hosteller = declared_is_hosteller if declared_is_hosteller is not None else roster.is_hosteller
    if effective_is_hosteller:
        hostel_depts = session.execute(
            select(Department).where(
                Department.applicability == DepartmentApplicability.HOSTELLER_ONLY,
                Department.is_active == True,
            )
        ).scalars().all()

    # 3. Lab departments from declared subjects
    lab_dept_ids = set()
    if declared_lab_courses:
        for lc in declared_lab_courses:
            lab_dept_ids.add(lc.lab_department_id)

    # Optional admin override mappings
    assigned_records = session.execute(
        select(RosterAssignedDepartment.department_id).where(RosterAssignedDepartment.roster_id == roster.id)
    ).scalars().all()
    for did in assigned_records:
        lab_dept_ids.add(did)

    assigned_depts: Sequence[Department] = []
    if lab_dept_ids:
        assigned_depts = session.execute(
            select(Department).where(
                Department.id.in_(lab_dept_ids),
                Department.is_active == True,
            )
        ).scalars().all()

    # 4. Student's OWN_ACADEMIC department
    prog = roster.programme
    if not prog:
        prog = session.get(Programme, roster.programme_id)
    
    academic_dept = session.get(Department, prog.academic_department_id)
    if not academic_dept:
        raise WorkflowNotFoundError(f"Academic department {prog.academic_department_id} not found.")

    # Combine unique active departments by ID
    dept_map: dict[int, Department] = {}
    for d in (
        list(always_depts)
        + list(hostel_depts)
        + list(assigned_depts)
        + list(lab_workshop_departments or [])
        + list(other_departments or [])
        + ([academic_dept] if academic_dept.is_active else [])
    ):
        if d.is_active:
            dept_map[d.id] = d

    return sorted(list(dept_map.values()), key=lambda x: x.id)


def recompute_request_status(request: ClearanceRequest) -> ClearanceStatus:
    """
    Recomputes clearance request status strictly in this order:
    1. if status is CLEARED or REFUND_VERIFIED: no change
    2. any approval REJECTED -> ACTION_NEEDED
    3. elif request.hod_remarks is not null (an unresolved HoD rejection) -> stay ACTION_NEEDED
    4. elif all approvals APPROVED -> HOD_REVIEW
    5. else -> SUBMITTED
    """
    if request.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED):
        return request.status

    approvals = request.approvals

    # 2. Any approval REJECTED -> ACTION_NEEDED
    if any(a.status == ApprovalStatus.REJECTED for a in approvals):
        return ClearanceStatus.ACTION_NEEDED

    # 3. Elif unresolved HoD rejection -> ACTION_NEEDED
    if request.hod_remarks is not None:
        return ClearanceStatus.ACTION_NEEDED

    # 4. Elif all approvals APPROVED -> HOD_REVIEW
    if approvals and all(a.status == ApprovalStatus.APPROVED for a in approvals):
        return ClearanceStatus.HOD_REVIEW

    # 5. Else -> SUBMITTED
    return ClearanceStatus.SUBMITTED


def _record_audit(
    session: Session,
    user_id: int | None,
    action: str,
    entity_type: str,
    entity_id: int | None,
    details: dict | None,
    created_at: datetime | None = None,
) -> None:
    """Helper to record an immutable audit_log record."""
    audit = AuditLog(
        user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        details=details,
        created_at=created_at or _utcnow(),
    )
    session.add(audit)


def create_request(
    session: Session,
    student_user: User,
    declared_is_hosteller: bool | None = None,
    declared_lab_course_ids: list[int] | None = None,
    lab_workshop_department_ids: list[int] | None = None,
    other_department_ids: list[int] | None = None,
    others_note: str | None = None,
) -> ClearanceRequest:
    """
    Creates a clearance request for the student from their declarations.
    Refuses if student already has a request whose status is not REFUND_VERIFIED (409 Conflict).
    Creates:
    - 1 clearance_requests (SUBMITTED) with declared_is_hosteller, others_note, declared_lab_courses
    - 1 department_approvals per applicable department (PENDING)
    - 1 refunds row (PENDING_VERIFICATION)
    """
    if not student_user.roster_id:
        raise WorkflowBadRequestError("Student user has no linked roster profile.")

    # 1. Lock the student's roster row (FOR UPDATE) to serialize request creation per student
    roster = session.execute(
        select(StudentRoster)
        .where(StudentRoster.id == student_user.roster_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not roster:
        raise WorkflowNotFoundError("Student roster entry not found.")

    if not roster.bank_detail:
        raise WorkflowBadRequestError("Bank details must be provided before applying for clearance.")

    # Check existing non-cancelled requests (only one non-cancelled request allowed per student)
    existing_request = session.execute(
        select(ClearanceRequest).where(
            ClearanceRequest.roster_id == roster.id,
            ClearanceRequest.status != ClearanceStatus.CANCELLED,
        )
    ).scalars().first()

    if existing_request:
        raise WorkflowConflictError(
            "Student already has an existing clearance request. Only one non-cancelled clearance request is permitted per student."
        )

    # Validate active HoD for academic department
    prog = roster.programme
    if not prog:
        prog = session.get(Programme, roster.programme_id)
    if not prog:
        raise WorkflowNotFoundError(f"Programme {roster.programme_id} not found.")

    academic_dept = session.get(Department, prog.academic_department_id)
    if not academic_dept:
        raise WorkflowNotFoundError(f"Academic department {prog.academic_department_id} not found.")

    active_hod = active_hod_for(session, academic_dept.id)
    if not active_hod:
        raise WorkflowConflictError(
            f"Academic department '{academic_dept.name}' has no active Head of Department (HoD). Cannot submit clearance request."
        )

    declared_courses = []
    if declared_lab_course_ids:
        declared_courses = session.execute(
            select(LabCourse).where(
                LabCourse.id.in_(declared_lab_course_ids),
                LabCourse.is_active == True,
            )
        ).scalars().all()

    # Validate directly declared active LAB_WORKSHOP offices
    lab_workshop_depts = []
    if lab_workshop_department_ids:
        for did in lab_workshop_department_ids:
            d = session.get(Department, did)
            if not d or not d.is_active:
                raise WorkflowNotFoundError(f"Department ID {did} not found or is inactive.")

            if d.applicability != DepartmentApplicability.LAB_WORKSHOP:
                raise WorkflowBadRequestError(
                    f"Department '{d.name}' cannot be declared as a lab/workshop. Only active Lab / Workshop departments are allowed."
                )

            active_officers = active_officers_for(session, d.id)
            if not active_officers:
                raise WorkflowConflictError(
                    f"Department '{d.name}' has no active dealing officer. Cannot submit clearance request."
                )

            lab_workshop_depts.append(d)

    # Validate other active ASSIGNED_ONLY offices (additional facilities)
    other_depts = []
    if other_department_ids:
        for did in other_department_ids:
            d = session.get(Department, did)
            if not d or not d.is_active:
                raise WorkflowNotFoundError(f"Department ID {did} not found or is inactive.")

            # 1. only active ASSIGNED_ONLY offices
            if d.applicability != DepartmentApplicability.ASSIGNED_ONLY:
                raise WorkflowBadRequestError(
                    f"Department '{d.name}' cannot be declared as an other office. Only ASSIGNED_ONLY departments are allowed."
                )

            # 2. active officer check
            active_officers = active_officers_for(session, d.id)
            if not active_officers:
                raise WorkflowConflictError(
                    f"Department '{d.name}' has no active dealing officer. Cannot submit clearance request."
                )

            other_depts.append(d)

    applicable_depts = get_applicable_departments(
        session,
        roster,
        declared_is_hosteller=declared_is_hosteller,
        declared_lab_courses=declared_courses,
        lab_workshop_departments=lab_workshop_depts,
        other_departments=other_depts,
    )

    # Validate that every applicable department has at least one active officer
    for dept in applicable_depts:
        active_officers = active_officers_for(session, dept.id)
        if not active_officers:
            raise WorkflowConflictError(
                f"Department '{dept.name}' has no active dealing officer. Cannot submit clearance request."
            )


    now = _utcnow()
    effective_is_hosteller = declared_is_hosteller if declared_is_hosteller is not None else roster.is_hosteller

    request = ClearanceRequest(
        roster_id=roster.id,
        status=ClearanceStatus.SUBMITTED,
        declared_is_hosteller=effective_is_hosteller,
        others_note=others_note.strip() if others_note else None,
        submitted_at=now,
        created_at=now,
        updated_at=now,
    )
    request.declared_lab_courses.extend(declared_courses)
    session.add(request)
    session.flush()

    # Create approvals
    for dept in applicable_depts:
        approval = DepartmentApproval(
            request_id=request.id,
            department_id=dept.id,
            status=ApprovalStatus.PENDING,
            resubmission_count=0,
            pending_since=now,
            created_at=now,
            updated_at=now,
        )
        session.add(approval)

    # Create refund record (provisional deposit; verified by registrar from university records)
    deposit = roster.security_deposit_amount or 0
    refund = Refund(
        request_id=request.id,
        deposit_amount=deposit,
        deductions=0,
        final_amount=deposit,
        status=RefundStatus.PENDING_VERIFICATION,
        updated_at=now,
    )
    session.add(refund)

    _record_audit(
        session=session,
        user_id=student_user.id,
        action="REQUEST_CREATED",
        entity_type="ClearanceRequest",
        entity_id=request.id,
        details={
            "initial_status": request.status.value,
            "department_count": len(applicable_depts),
            "declared_is_hosteller": declared_is_hosteller,
            "declared_subjects_count": len(declared_courses),
            "others_note": request.others_note,
        },
    )

    session.flush()
    notify_officers_new_request(session, request)

    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise WorkflowConflictError("Student already has an active clearance request.")

    session.refresh(request)
    return request


def _close_queries_for_approval(
    session: Session,
    approval: DepartmentApproval,
    req: ClearanceRequest,
    now: datetime,
    actor_user_id: int | None,
) -> None:
    """Automatically closes any OPEN or ANSWERED HoD queries when the approval is decided."""
    open_or_answered = session.execute(
        select(HodQuery).where(
            HodQuery.approval_id == approval.id,
            HodQuery.status.in_([HodQueryStatus.OPEN, HodQueryStatus.ANSWERED]),
        )
    ).scalars().all()

    dept_name = approval.department.name if approval.department else None
    for q in open_or_answered:
        q.status = HodQueryStatus.CLOSED
        q.closed_at = now
        q.close_reason = "decided"
        _record_audit(
            session=session,
            user_id=actor_user_id,
            action="HOD_QUERY_CLOSED",
            entity_type="HodQuery",
            entity_id=q.id,
            details={
                "request_id": req.id,
                "approval_id": approval.id,
                "department_id": approval.department_id,
                "department_name": dept_name,
                "close_reason": "decided",
            },
            created_at=now,
        )


def _decide_approval_locked(
    session: Session,
    officer_user: User,
    req: ClearanceRequest,
    approval: DepartmentApproval,
    decision: ApprovalStatus,
    remarks: str | None,
    now: datetime,
    extra_audit_details: dict | None = None,
) -> DepartmentApproval:
    """Applies a decision to an already-locked request & approval, closes queries, recomputes status, and audits."""
    cleaned_remarks = remarks.strip() if remarks else ""
    if decision == ApprovalStatus.REJECTED and not cleaned_remarks:
        raise WorkflowBadRequestError("Remarks are mandatory when rejecting an approval.")

    old_request_status = req.status.value
    dept_name = approval.department.name if approval.department else f"Department #{approval.department_id}"

    approval.status = decision
    approval.remarks = cleaned_remarks if decision == ApprovalStatus.REJECTED else (remarks.strip() if remarks else None)
    approval.decided_by = officer_user.id
    approval.decided_at = now
    approval.updated_at = now

    _close_queries_for_approval(session, approval, req, now, officer_user.id)

    session.flush()
    session.refresh(req)
    req.status = recompute_request_status(req)
    req.updated_at = now

    audit_details = {
        "request_id": req.id,
        "department_id": approval.department_id,
        "department_name": dept_name,
        "decision": decision.value,
        "remarks": approval.remarks,
        "old_request_status": old_request_status,
        "new_request_status": req.status.value,
    }
    if extra_audit_details:
        audit_details.update(extra_audit_details)

    _record_audit(
        session=session,
        user_id=officer_user.id,
        action="APPROVAL_DECIDED",
        entity_type="DepartmentApproval",
        entity_id=approval.id,
        details=audit_details,
        created_at=now,
    )

    if decision == ApprovalStatus.REJECTED:
        notify_student_rejection(session, req, dept_name, approval.remarks or "")
    elif req.status == ClearanceStatus.HOD_REVIEW and old_request_status != ClearanceStatus.HOD_REVIEW.value:
        notify_hod_all_approved(session, req)

    return approval


def decide_approval(
    session: Session,
    officer_user: User,
    approval_id: int,
    decision: ApprovalStatus,
    remarks: str | None,
) -> DepartmentApproval:
    """
    Officer decides a pending department approval.
    - Prevents stale-read race conditions by:
        1. Finding the approval's request_id.
        2. Locking the clearance_requests row with SELECT ... FOR UPDATE.
        3. Reloading the approval with populate_existing=True.
        4. Validating ownership (404), PENDING status (409), and rejection remarks (400).
    - Auto-closes open/answered queries on the approval with close_reason="decided".
    - Recomputes request status and records audit log.
    """
    # 1. Find the approval's request_id
    req_id = session.execute(
        select(DepartmentApproval.request_id).where(DepartmentApproval.id == approval_id)
    ).scalar_one_or_none()

    if not req_id:
        raise WorkflowNotFoundError(f"Department approval {approval_id} not found.")

    # 2. Lock that clearance_requests row with SELECT ... FOR UPDATE
    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == req_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req:
        raise WorkflowNotFoundError(f"Clearance request {req_id} not found.")

    # 3. RELOAD the approval with populate_existing=True
    approval = session.execute(
        select(DepartmentApproval)
        .where(DepartmentApproval.id == approval_id)
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()

    if not approval:
        raise WorkflowNotFoundError(f"Department approval {approval_id} not found.")

    # 4. Check ownership (404)
    if approval.department_id not in user_department_ids(officer_user, session):
        raise WorkflowNotFoundError("Approval does not belong to your assigned department.")

    # 5. Check PENDING status (409)
    if approval.status != ApprovalStatus.PENDING or req.status == ClearanceStatus.CANCELLED:
        raise WorkflowConflictError("Approval is not pending decision.")

    now = _utcnow()
    _decide_approval_locked(
        session=session,
        officer_user=officer_user,
        req=req,
        approval=approval,
        decision=decision,
        remarks=remarks,
        now=now,
    )

    session.commit()
    session.refresh(approval)
    return approval


def resubmit_department(
    session: Session,
    student_user: User,
    request_id: int,
    department_id: int,
) -> DepartmentApproval:
    """
    Student resubmits only to a specific rejected department.
    - Request must belong to student (otherwise 404).
    - Approval must be REJECTED (otherwise 409).
    - Sets approval to PENDING, preserves old remarks in previous_remarks, clears remarks,
      increments resubmission_count, clears decided_by/decided_at.
    - Keeps old remarks in audit log.
    - Recomputes request status.
    """
    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req or req.roster_id != student_user.roster_id:
        raise WorkflowNotFoundError("Clearance request not found.")

    approval = session.execute(
        select(DepartmentApproval).where(
            DepartmentApproval.request_id == request_id,
            DepartmentApproval.department_id == department_id,
        )
    ).scalar_one_or_none()

    if not approval:
        raise WorkflowNotFoundError("Department approval not found for this request.")

    if approval.status != ApprovalStatus.REJECTED:
        raise WorkflowConflictError("Only rejected department approvals can be resubmitted.")

    now = _utcnow()
    old_remarks = approval.remarks
    old_req_status = req.status.value
    dept_name = approval.department.name if approval.department else f"Department #{department_id}"

    # Reset approval: preserve previous rejection reason, clear current decision remarks
    approval.status = ApprovalStatus.PENDING
    approval.previous_remarks = old_remarks
    approval.remarks = None
    approval.resubmission_count += 1
    approval.pending_since = now
    approval.decided_by = None
    approval.decided_at = None
    approval.updated_at = now

    # Recompute request status
    session.flush()
    session.refresh(req)
    req.status = recompute_request_status(req)
    req.updated_at = now

    _record_audit(
        session=session,
        user_id=student_user.id,
        action="DEPARTMENT_RESUBMITTED",
        entity_type="DepartmentApproval",
        entity_id=approval.id,
        details={
            "request_id": req.id,
            "department_id": department_id,
            "department_name": dept_name,
            "old_remarks": old_remarks,
            "previous_remarks": old_remarks,
            "resubmission_count": approval.resubmission_count,
            "old_request_status": old_req_status,
            "new_request_status": req.status.value,
        },
        created_at=now,
    )

    session.commit()
    session.refresh(approval)
    return approval


def _hod_decide_locked(
    session: Session,
    hod_user: User,
    req: ClearanceRequest,
    decision: ApprovalStatus,
    remarks: str | None,
    now: datetime,
    academic_dept_id: int | None = None,
    academic_dept_name: str | None = None,
    extra_audit_details: dict | None = None,
) -> ClearanceRequest:
    """Applies HoD decision to an already-locked request in HOD_REVIEW status."""
    cleaned_remarks = remarks.strip() if remarks else ""

    if decision == ApprovalStatus.APPROVED:
        req.status = ClearanceStatus.CLEARED
        req.hod_user_id = hod_user.id
        req.hod_decided_at = now
        req.hod_remarks = None
        req.updated_at = now

        cert = Certificate(
            request_id=req.id,
            certificate_code=str(uuid.uuid4()),
            issued_at=now,
            hod_user_id=hod_user.id,
        )
        session.add(cert)

        audit_details = {
            "status": ClearanceStatus.CLEARED.value,
            "certificate_code": cert.certificate_code,
            "department_id": academic_dept_id,
            "department_name": academic_dept_name,
        }
        if cleaned_remarks:
            audit_details["remarks"] = cleaned_remarks
        if extra_audit_details:
            audit_details.update(extra_audit_details)

        _record_audit(
            session=session,
            user_id=hod_user.id,
            action="HOD_APPROVED",
            entity_type="ClearanceRequest",
            entity_id=req.id,
            details=audit_details,
            created_at=now,
        )
        notify_hod_approved(session, req)
    elif decision == ApprovalStatus.REJECTED:
        if not cleaned_remarks:
            raise WorkflowBadRequestError("Remarks are mandatory when rejecting a clearance request.")

        req.status = ClearanceStatus.ACTION_NEEDED
        req.hod_remarks = cleaned_remarks
        req.hod_user_id = hod_user.id
        req.hod_decided_at = now
        req.updated_at = now

        audit_details = {
            "status": ClearanceStatus.ACTION_NEEDED.value,
            "hod_remarks": cleaned_remarks,
            "department_id": academic_dept_id,
            "department_name": academic_dept_name,
        }
        if extra_audit_details:
            audit_details.update(extra_audit_details)

        _record_audit(
            session=session,
            user_id=hod_user.id,
            action="HOD_REJECTED",
            entity_type="ClearanceRequest",
            entity_id=req.id,
            details=audit_details,
            created_at=now,
        )
        notify_student_hod_rejected(session, req, cleaned_remarks)
    else:
        raise WorkflowBadRequestError("Decision must be APPROVED or REJECTED.")

    return req


def hod_decide(
    session: Session,
    hod_user: User,
    request_id: int,
    decision: ApprovalStatus,
    remarks: str | None,
) -> ClearanceRequest:
    """
    HoD final decision on a request.
    - Check request belongs to HoD's academic department (404) BEFORE checking status (409).
    - Status check raises generic "Request is not awaiting HoD review." (409).
    - APPROVED:
        * status = CLEARED
        * set hod_user_id and hod_decided_at
        * create exactly one Certificate (code = UUID)
        * clear hod_remarks
    - REJECTED:
        * remarks mandatory (otherwise 400)
        * status = ACTION_NEEDED
        * set hod_remarks, hod_user_id, hod_decided_at
    """
    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req:
        raise WorkflowNotFoundError("Clearance request not found.")

    # 1. Check student academic department FIRST (404)
    roster = session.get(StudentRoster, req.roster_id)
    if not roster or not roster.programme_id:
        raise WorkflowNotFoundError("Student roster entry not found.")

    prog = session.get(Programme, roster.programme_id)
    if not prog or prog.academic_department_id not in user_academic_department_ids(hod_user, session):
        raise WorkflowNotFoundError("Clearance request does not belong to your academic department.")

    # 2. Check status with generic message (409)
    if req.status != ClearanceStatus.HOD_REVIEW:
        raise WorkflowConflictError("Request is not awaiting HoD review.")

    acad_dept = session.get(Department, prog.academic_department_id)
    now = _utcnow()
    _hod_decide_locked(
        session=session,
        hod_user=hod_user,
        req=req,
        decision=decision,
        remarks=remarks,
        now=now,
        academic_dept_id=prog.academic_department_id,
        academic_dept_name=acad_dept.name if acad_dept else None,
    )

    session.commit()
    session.refresh(req)
    return req


def student_resubmit_to_hod(
    session: Session,
    student_user: User,
    request_id: int,
) -> ClearanceRequest:
    """
    Student resubmits to HoD after addressing HoD rejection remarks.
    - Only allowed when request status is ACTION_NEEDED.
    - No approval is REJECTED.
    - hod_remarks is NOT null.
    - Clears hod_remarks (copies it to audit log) and sets status = HOD_REVIEW.
    """
    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req or req.roster_id != student_user.roster_id:
        raise WorkflowNotFoundError("Clearance request not found.")

    if req.status != ClearanceStatus.ACTION_NEEDED:
        raise WorkflowConflictError("Request is not in ACTION_NEEDED status.")

    if req.hod_remarks is None:
        raise WorkflowConflictError("No pending HoD remarks to resubmit for.")

    # Verify no department approval is currently REJECTED
    if any(a.status == ApprovalStatus.REJECTED for a in req.approvals):
        raise WorkflowConflictError("Cannot resubmit to HoD while department approvals are still rejected.")

    now = _utcnow()
    old_hod_remarks = req.hod_remarks
    req.hod_remarks = None
    req.status = ClearanceStatus.HOD_REVIEW
    req.updated_at = now

    _record_audit(
        session=session,
        user_id=student_user.id,
        action="RESUBMIT_TO_HOD",
        entity_type="ClearanceRequest",
        entity_id=req.id,
        details={
            "previous_hod_remarks": old_hod_remarks,
            "status": ClearanceStatus.HOD_REVIEW.value,
        },
    )

    session.commit()
    session.refresh(req)
    return req


def add_department_to_request(
    session: Session,
    request_id: int,
    department_id: int,
    acting_user: User,
) -> DepartmentApproval:
    """
    Adds an ASSIGNED_ONLY or applicable department to an active clearance request.
    Verifies:
    1. Request exists and belongs to the student (or acting user has permission).
    2. Request is active (not CLEARED or REFUND_VERIFIED).
    3. Target department exists.
    4. Target department is not already in the clearance request (409 Conflict).
    5. Target department has at least one active dealing officer (409 Conflict).
    Creates:
    - DepartmentApproval (PENDING)
    - RosterAssignedDepartment if not present
    Recomputes request status and records audit log.
    """
    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req:
        raise WorkflowNotFoundError(f"Clearance request {request_id} not found.")

    # If student, verify request ownership
    if acting_user.role == UserRole.student and req.roster_id != acting_user.roster_id:
        raise WorkflowNotFoundError("Clearance request not found.")

    if req.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED):
        raise WorkflowConflictError("Cannot add department to a finalized clearance request.")

    dept = session.get(Department, department_id)
    if not dept or not dept.is_active:
        raise WorkflowNotFoundError(f"Department {department_id} not found or is inactive.")

    if dept.applicability not in (DepartmentApplicability.LAB_WORKSHOP, DepartmentApplicability.ASSIGNED_ONLY):
        raise WorkflowBadRequestError(
            f"Department '{dept.name}' cannot be added. Only active Lab / Workshop and Additional Facility departments can be added."
        )

    # Check if department is already part of the request
    existing_approval = session.execute(
        select(DepartmentApproval).where(
            DepartmentApproval.request_id == req.id,
            DepartmentApproval.department_id == dept.id,
        )
    ).scalar_one_or_none()
    if existing_approval:
        raise WorkflowConflictError(f"Department '{dept.name}' is already part of this clearance request.")

    # Active officer check
    active_officers = active_officers_for(session, dept.id)
    if not active_officers:
        raise WorkflowConflictError(
            f"Department '{dept.name}' has no active dealing officer. Cannot add to clearance request."
        )


    now = _utcnow()
    approval = DepartmentApproval(
        request_id=req.id,
        department_id=dept.id,
        status=ApprovalStatus.PENDING,
        resubmission_count=0,
        pending_since=now,
        created_at=now,
        updated_at=now,
    )
    session.add(approval)

    # Ensure mapped in roster_assigned_departments
    assigned_exists = session.execute(
        select(RosterAssignedDepartment).where(
            RosterAssignedDepartment.roster_id == req.roster_id,
            RosterAssignedDepartment.department_id == dept.id,
        )
    ).scalar_one_or_none()
    if not assigned_exists:
        session.add(
            RosterAssignedDepartment(
                roster_id=req.roster_id,
                department_id=dept.id,
            )
        )

    session.flush()
    session.refresh(req)
    req.status = recompute_request_status(req)

    _record_audit(
        session=session,
        user_id=acting_user.id,
        action="DEPARTMENT_ADDED_TO_REQUEST",
        entity_type="DepartmentApproval",
        entity_id=approval.id,
        details={
            "request_id": req.id,
            "department_id": dept.id,
            "department_name": dept.name,
            "new_status": req.status.value,
        },
    )

    notify_department_added(session, req, dept, "Added by academic officer")

    session.commit()
    session.refresh(approval)
    return approval


def add_office_to_request(
    session: Session,
    request_id: int,
    department_id: int,
    acting_user: User,
    reason: str,
) -> DepartmentApproval:
    """
    Academic department officer or HoD adds an office to a clearance request.
    Validations:
    - reason must be non-empty (400 WorkflowBadRequestError)
    - request must exist and student must belong to acting_user's academic department (404 WorkflowNotFoundError)
    - request status must NOT be CLEARED or REFUND_VERIFIED (409 WorkflowConflictError)
    - target department must exist (404 WorkflowNotFoundError)
    - department must NOT already be part of the request approvals (409 WorkflowConflictError)
    - target department must have at least one active officer (409 WorkflowConflictError)
    Records:
    - DepartmentApproval with added_by_user_id and added_reason
    - Audit log
    - Recomputes request status (e.g. HOD_REVIEW -> SUBMITTED)
    """
    clean_reason = reason.strip() if reason else ""
    if not clean_reason:
        raise WorkflowBadRequestError("Reason is mandatory when adding an office to a clearance request.")

    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req:
        raise WorkflowNotFoundError(f"Clearance request {request_id} not found.")

    # Scoped strictly to acting user's academic department
    student_acad_dept_id = (
        req.roster_entry.programme.academic_department_id
        if (req.roster_entry and req.roster_entry.programme)
        else None
    )
    if student_acad_dept_id not in user_academic_department_ids(acting_user, session):
        raise WorkflowNotFoundError("Clearance request not found in your academic department.")


    if req.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED):
        raise WorkflowConflictError("Cannot add department to a finalized clearance request.")

    dept = session.get(Department, department_id)
    if not dept or not dept.is_active:
        raise WorkflowNotFoundError(f"Department {department_id} not found or is inactive.")

    if dept.applicability not in (DepartmentApplicability.LAB_WORKSHOP, DepartmentApplicability.ASSIGNED_ONLY):
        raise WorkflowBadRequestError(
            f"Department '{dept.name}' cannot be added. Only active Lab / Workshop and Additional Facility departments can be added."
        )

    # Check duplicate
    existing_approval = session.execute(
        select(DepartmentApproval).where(
            DepartmentApproval.request_id == req.id,
            DepartmentApproval.department_id == dept.id,
        )
    ).scalar_one_or_none()
    if existing_approval:
        raise WorkflowConflictError(f"Department '{dept.name}' is already part of this clearance request.")

    # Active officer check
    active_officers = active_officers_for(session, dept.id)
    if not active_officers:
        raise WorkflowConflictError(
            f"Department '{dept.name}' has no active dealing officer. Cannot add to clearance request."
        )


    now = _utcnow()
    approval = DepartmentApproval(
        request_id=req.id,
        department_id=dept.id,
        status=ApprovalStatus.PENDING,
        added_by_user_id=acting_user.id,
        added_reason=clean_reason,
        resubmission_count=0,
        pending_since=now,
        created_at=now,
        updated_at=now,
    )
    session.add(approval)

    session.flush()
    session.refresh(req)
    req.status = recompute_request_status(req)

    _record_audit(
        session=session,
        user_id=acting_user.id,
        action="OFFICE_ADDED_BY_STAFF",
        entity_type="DepartmentApproval",
        entity_id=approval.id,
        details={
            "request_id": req.id,
            "department_id": dept.id,
            "department_name": dept.name,
            "reason": clean_reason,
            "new_status": req.status.value,
        },
    )

    notify_department_added(session, req, dept, clean_reason)

    session.commit()
    session.refresh(approval)
    return approval


def student_declare_lab_courses(
    session: Session,
    student_user: User,
    request_id: int,
    lab_course_ids: list[int],
) -> ClearanceRequest:
    """
    Student declares more lab subjects while the request is not CLEARED/REFUND_VERIFIED.
    Adds new subjects to declared_lab_courses; for any new lab department, adds a PENDING approval.
    Recomputes request status (HOD_REVIEW drops back to SUBMITTED).
    """
    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req or req.roster_id != student_user.roster_id:
        raise WorkflowNotFoundError("Clearance request not found.")

    if req.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED):
        raise WorkflowConflictError("Cannot declare subjects for a finalized clearance request.")

    if not lab_course_ids:
        return req

    courses = session.execute(
        select(LabCourse).where(LabCourse.id.in_(lab_course_ids), LabCourse.is_active == True)
    ).scalars().all()

    existing_course_ids = {c.id for c in req.declared_lab_courses}
    existing_dept_ids = {a.department_id for a in req.approvals}
    new_depts_added = []
    now = _utcnow()

    for c in courses:
        if c.id not in existing_course_ids:
            req.declared_lab_courses.append(c)
            existing_course_ids.add(c.id)

        if c.lab_department_id not in existing_dept_ids:
            lab_dept = session.get(Department, c.lab_department_id)
            active_officers = active_officers_for(session, c.lab_department_id)
            if not active_officers:
                dept_name = lab_dept.name if lab_dept else f"#{c.lab_department_id}"
                raise WorkflowConflictError(
                    f"Department '{dept_name}' has no active dealing officer. Cannot add to clearance request."
                )


            approval = DepartmentApproval(
                request_id=req.id,
                department_id=c.lab_department_id,
                status=ApprovalStatus.PENDING,
                resubmission_count=0,
                pending_since=now,
                created_at=now,
                updated_at=now,
            )
            session.add(approval)
            existing_dept_ids.add(c.lab_department_id)
            new_depts_added.append(c.lab_department_id)

    session.flush()
    session.refresh(req)
    req.status = recompute_request_status(req)

    _record_audit(
        session=session,
        user_id=student_user.id,
        action="STUDENT_DECLARED_LAB_COURSES",
        entity_type="ClearanceRequest",
        entity_id=req.id,
        details={
            "declared_lab_course_ids": lab_course_ids,
            "new_departments_added": new_depts_added,
            "new_status": req.status.value,
        },
    )

    session.commit()
    session.refresh(req)
    return req


def student_cancel_request(
    session: Session,
    request_id: int,
    student_user: User,
    reason: str | None = None,
) -> ClearanceRequest:
    """
    Student cancels their clearance request.
    Permitted ONLY when all departmental approvals are still in PENDING status.
    Forbidden if any approval was approved/rejected or request reached HOD_REVIEW / CLEARED.
    """
    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req:
        raise WorkflowNotFoundError(f"Clearance request {request_id} not found.")

    if req.roster_id != student_user.roster_id:
        raise WorkflowForbiddenError("You can only cancel your own clearance request.")

    if req.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED, ClearanceStatus.CANCELLED):
        raise WorkflowBadRequestError("Cannot cancel a completed, verified, or already cancelled request.")

    # Check that all approvals are still PENDING
    any_non_pending = any(a.status != ApprovalStatus.PENDING for a in req.approvals)
    if any_non_pending or req.status != ClearanceStatus.SUBMITTED:
        raise WorkflowBadRequestError("Student can cancel only when all approvals are still PENDING.")

    req.status = ClearanceStatus.CANCELLED
    now = _utcnow()
    req.updated_at = now

    cancel_reason = reason.strip() if reason else "Cancelled by student"
    _record_audit(
        session=session,
        user_id=student_user.id,
        action="CANCELLED_BY_STUDENT",
        entity_type="ClearanceRequest",
        entity_id=req.id,
        details={"reason": cancel_reason},
    )

    notify_request_cancelled(session, req, cancel_reason)

    session.commit()
    session.refresh(req)
    return req


def staff_cancel_request(
    session: Session,
    request_id: int,
    staff_user: User,
    reason: str,
) -> ClearanceRequest:
    """
    Department officer or administrator cancels a clearance request.
    Rules:
    - Reason is mandatory (WorkflowBadRequestError)
    - Forbidden if status is CLEARED, REFUND_VERIFIED, or CANCELLED (WorkflowBadRequestError)
    - If acting user is dept_officer:
      Must belong to academic department matching student's enrolled programme (WorkflowForbiddenError)
    - If acting user is admin: allowed
    - Records audit entry and queues notification email to student.
    """
    clean_reason = reason.strip() if reason else ""
    if not clean_reason:
        raise WorkflowBadRequestError("Cancellation reason is mandatory.")

    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not req:
        raise WorkflowNotFoundError(f"Clearance request {request_id} not found.")

    if req.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED, ClearanceStatus.CANCELLED):
        raise WorkflowBadRequestError("Cannot cancel a cleared, verified, or already cancelled request.")

    # Check role permissions
    if staff_user.role == UserRole.dept_officer:
        # Academic officer can cancel only own students
        student_acad_id = (
            req.roster_entry.programme.academic_department_id
            if (req.roster_entry and req.roster_entry.programme)
            else None
        )
        officer_acad_ids = user_academic_department_ids(staff_user, session)
        if not student_acad_id or student_acad_id not in officer_acad_ids:
            raise WorkflowForbiddenError("Academic officers can only cancel clearance requests of their own students.")

    elif staff_user.role != UserRole.admin:
        raise WorkflowForbiddenError("Only academic department officers or administrators can cancel clearance requests.")

    req.status = ClearanceStatus.CANCELLED
    now = _utcnow()
    req.updated_at = now

    _record_audit(
        session=session,
        user_id=staff_user.id,
        action="CANCELLED_BY_STAFF",
        entity_type="ClearanceRequest",
        entity_id=req.id,
        details={"reason": clean_reason, "cancelled_by_role": staff_user.role.value},
    )

    notify_request_cancelled(session, req, clean_reason)

    session.commit()
    session.refresh(req)
    return req


def create_hod_query(
    session: Session,
    hod_user: User,
    approval_id: int,
    message: str,
) -> HodQuery:
    """
    HoD raises a query against a PENDING approval for a student of their academic department.
    Enforces:
    - Message 5..500 chars after stripping.
    - Request locked first (SELECT ... FOR UPDATE).
    - Approval belongs to student in HoD's academic departments (otherwise 404).
    - Approval must be PENDING and request not CANCELLED (otherwise 409).
    - Rate limit: max 30 queries per hour per HoD (429).
    - Only one OPEN query per approval (409).
    - At least 12 hours since previous query on same approval was created (409).
    """
    clean_msg = (message or "").strip()
    if len(clean_msg) < 5 or len(clean_msg) > 500:
        raise WorkflowBadRequestError("Query message must be between 5 and 500 characters.")

    req_id = session.execute(
        select(DepartmentApproval.request_id).where(DepartmentApproval.id == approval_id)
    ).scalar_one_or_none()
    if not req_id:
        raise WorkflowNotFoundError("Department approval not found.")

    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == req_id)
        .with_for_update()
    ).scalar_one_or_none()
    if not req:
        raise WorkflowNotFoundError("Clearance request not found.")

    roster = session.get(StudentRoster, req.roster_id)
    prog = session.get(Programme, roster.programme_id) if (roster and roster.programme_id) else None
    if not prog or prog.academic_department_id not in user_academic_department_ids(hod_user, session):
        raise WorkflowNotFoundError("Department approval not found in your academic department.")

    approval = session.execute(
        select(DepartmentApproval)
        .where(DepartmentApproval.id == approval_id)
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if not approval:
        raise WorkflowNotFoundError("Department approval not found.")

    if req.status == ClearanceStatus.CANCELLED or approval.status != ApprovalStatus.PENDING:
        raise WorkflowConflictError("Queries can only be sent for pending approvals on active requests.")

    now = _utcnow()

    # Check hourly limit (30 queries/hour per HoD)
    one_hour_ago = now - timedelta(hours=1)
    recent_count = session.execute(
        select(func.count(HodQuery.id)).where(
            HodQuery.asked_by_user_id == hod_user.id,
            HodQuery.created_at >= one_hour_ago,
        )
    ).scalar() or 0
    if recent_count >= 30:
        raise WorkflowRateLimitError(
            "Hourly query limit reached (maximum 30 queries per hour).",
            retry_after=3600,
        )

    # Only ONE open query per approval
    open_query = session.execute(
        select(HodQuery).where(
            HodQuery.approval_id == approval.id,
            HodQuery.status == HodQueryStatus.OPEN,
        )
    ).scalars().first()
    if open_query:
        raise WorkflowConflictError("An open query already exists for this approval.")

    # 12-hour cooldown since previous query was created
    latest_query = session.execute(
        select(HodQuery)
        .where(HodQuery.approval_id == approval.id)
        .order_by(HodQuery.created_at.desc())
    ).scalars().first()
    if latest_query is not None:
        prev_created = (
            latest_query.created_at
            if latest_query.created_at.tzinfo is not None
            else latest_query.created_at.replace(tzinfo=timezone.utc)
        )
        if (now - prev_created) < timedelta(hours=12):
            raise WorkflowConflictError(
                "A new query on this approval can only be sent 12 hours after the previous query was created."
            )

    dept = session.get(Department, approval.department_id)
    query = HodQuery(
        approval_id=approval.id,
        request_id=req.id,
        asked_by_user_id=hod_user.id,
        message=clean_msg,
        status=HodQueryStatus.OPEN,
        created_at=now,
    )
    session.add(query)
    session.flush()

    _record_audit(
        session=session,
        user_id=hod_user.id,
        action="HOD_QUERY_ASKED",
        entity_type="HodQuery",
        entity_id=query.id,
        details={
            "request_id": req.id,
            "approval_id": approval.id,
            "department_id": approval.department_id,
            "department_name": dept.name if dept else None,
            "message": clean_msg,
        },
        created_at=now,
    )

    if dept:
        notify_officers_hod_query(session, query, req, dept, hod_user)

    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise WorkflowConflictError("An open query already exists for this approval.")

    session.refresh(query)
    return query


def reply_hod_query(
    session: Session,
    officer_user: User,
    query_id: int,
    message: str,
) -> HodQuery:
    """
    Department officer replies to an OPEN HoD query belonging to one of their offices.
    Sets status = ANSWERED, records audit entry, and queues outbox email to the HoD.
    """
    clean_reply = (message or "").strip()
    if len(clean_reply) < 5 or len(clean_reply) > 500:
        raise WorkflowBadRequestError("Reply message must be between 5 and 500 characters.")

    req_id = session.execute(
        select(HodQuery.request_id).where(HodQuery.id == query_id)
    ).scalar_one_or_none()
    if not req_id:
        raise WorkflowNotFoundError("Query not found.")

    req = session.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == req_id)
        .with_for_update()
    ).scalar_one_or_none()
    if not req:
        raise WorkflowNotFoundError("Clearance request not found.")

    query = session.execute(
        select(HodQuery)
        .where(HodQuery.id == query_id)
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if not query:
        raise WorkflowNotFoundError("Query not found.")

    approval = session.execute(
        select(DepartmentApproval)
        .where(DepartmentApproval.id == query.approval_id)
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if not approval:
        raise WorkflowNotFoundError("Department approval not found.")

    if approval.department_id not in user_department_ids(officer_user, session):
        raise WorkflowNotFoundError("Query does not belong to your assigned office.")

    if query.status != HodQueryStatus.OPEN or approval.status != ApprovalStatus.PENDING:
        raise WorkflowConflictError("Only open queries on pending approvals can be answered.")

    now = _utcnow()
    dept = session.get(Department, approval.department_id)

    query.status = HodQueryStatus.ANSWERED
    query.reply_message = clean_reply
    query.replied_by_user_id = officer_user.id
    query.replied_at = now

    _record_audit(
        session=session,
        user_id=officer_user.id,
        action="HOD_QUERY_ANSWERED",
        entity_type="HodQuery",
        entity_id=query.id,
        details={
            "request_id": req.id,
            "approval_id": approval.id,
            "department_id": approval.department_id,
            "department_name": dept.name if dept else None,
            "reply_message": clean_reply,
        },
        created_at=now,
    )

    if dept:
        notify_hod_query_reply(session, query, req, dept, officer_user)

    session.commit()
    session.refresh(query)
    return query


def hod_bulk_decide(
    session: Session,
    hod_user: User,
    request_ids: list[int],
    remarks: str | None,
) -> dict:
    """
    Bulk-approves clearance requests for an HoD, one transaction per request.
    Unavailable/invalid requests are skipped with a generic reason without revealing
    other departments' data. Writes one audit entry per approved request + one summary entry.
    """
    hod_id = hod_user.id
    hod_dept_ids = user_academic_department_ids(hod_user, session)
    batch_id = str(uuid.uuid4())
    results: list[dict] = []
    approved_count = 0
    skipped_count = 0

    for request_id in request_ids:
        try:
            req = session.execute(
                select(ClearanceRequest)
                .where(ClearanceRequest.id == request_id)
                .with_for_update()
            ).scalar_one_or_none()

            if not req:
                session.rollback()
                skipped_count += 1
                results.append(
                    {"request_id": request_id, "outcome": "SKIPPED", "reason": "Request is not available for approval."}
                )
                continue

            roster = session.get(StudentRoster, req.roster_id)
            prog = session.get(Programme, roster.programme_id) if (roster and roster.programme_id) else None
            if not prog or prog.academic_department_id not in hod_dept_ids:
                session.rollback()
                skipped_count += 1
                results.append(
                    {"request_id": request_id, "outcome": "SKIPPED", "reason": "Request is not available for approval."}
                )
                continue

            if req.status != ClearanceStatus.HOD_REVIEW:
                session.rollback()
                skipped_count += 1
                results.append(
                    {"request_id": request_id, "outcome": "SKIPPED", "reason": "Request is not awaiting HoD review."}
                )
                continue

            actor = session.get(User, hod_id)
            acad_dept = session.get(Department, prog.academic_department_id)
            now = _utcnow()
            _hod_decide_locked(
                session=session,
                hod_user=actor,
                req=req,
                decision=ApprovalStatus.APPROVED,
                remarks=remarks,
                now=now,
                academic_dept_id=prog.academic_department_id,
                academic_dept_name=acad_dept.name if acad_dept else None,
                extra_audit_details={"batch_id": batch_id, "bulk": True},
            )
            session.commit()
            approved_count += 1
            results.append({"request_id": request_id, "outcome": "APPROVED", "reason": None})
        except SQLAlchemyError:
            session.rollback()
            skipped_count += 1
            results.append(
                {"request_id": request_id, "outcome": "SKIPPED", "reason": "Request could not be approved."}
            )

    _record_audit(
        session=session,
        user_id=hod_id,
        action="HOD_BULK_APPROVAL",
        entity_type="ClearanceRequest",
        entity_id=None,
        details={
            "batch_id": batch_id,
            "requested": len(request_ids),
            "approved": approved_count,
            "skipped": skipped_count,
            "request_ids": request_ids,
        },
        created_at=_utcnow(),
    )
    session.commit()

    return {
        "batch_id": batch_id,
        "requested": len(request_ids),
        "approved": approved_count,
        "skipped": skipped_count,
        "results": results,
    }


def officer_bulk_decide(
    session: Session,
    officer_user: User,
    approval_ids: list[int],
    remarks: str | None,
) -> dict:
    """
    Bulk-approves department approvals for an officer, one transaction per approval.
    Maintains the exact request row lock order and recompute logic of decide_approval.
    """
    officer_id = officer_user.id
    officer_dept_ids = user_department_ids(officer_user, session)
    batch_id = str(uuid.uuid4())
    results: list[dict] = []
    approved_count = 0
    skipped_count = 0

    for approval_id in approval_ids:
        try:
            req_id = session.execute(
                select(DepartmentApproval.request_id).where(DepartmentApproval.id == approval_id)
            ).scalar_one_or_none()
            if not req_id:
                session.rollback()
                skipped_count += 1
                results.append(
                    {"approval_id": approval_id, "outcome": "SKIPPED", "reason": "Approval is not available for decision."}
                )
                continue

            req = session.execute(
                select(ClearanceRequest)
                .where(ClearanceRequest.id == req_id)
                .with_for_update()
            ).scalar_one_or_none()
            if not req:
                session.rollback()
                skipped_count += 1
                results.append(
                    {"approval_id": approval_id, "outcome": "SKIPPED", "reason": "Approval is not available for decision."}
                )
                continue

            approval = session.execute(
                select(DepartmentApproval)
                .where(DepartmentApproval.id == approval_id)
                .execution_options(populate_existing=True)
            ).scalar_one_or_none()
            if not approval or approval.department_id not in officer_dept_ids:
                session.rollback()
                skipped_count += 1
                results.append(
                    {"approval_id": approval_id, "outcome": "SKIPPED", "reason": "Approval is not available for decision."}
                )
                continue

            if approval.status != ApprovalStatus.PENDING or req.status == ClearanceStatus.CANCELLED:
                session.rollback()
                skipped_count += 1
                results.append(
                    {"approval_id": approval_id, "outcome": "SKIPPED", "reason": "Approval is not pending decision."}
                )
                continue

            actor = session.get(User, officer_id)
            now = _utcnow()
            _decide_approval_locked(
                session=session,
                officer_user=actor,
                req=req,
                approval=approval,
                decision=ApprovalStatus.APPROVED,
                remarks=remarks,
                now=now,
                extra_audit_details={"batch_id": batch_id, "bulk": True},
            )
            session.commit()
            approved_count += 1
            results.append({"approval_id": approval_id, "outcome": "APPROVED", "reason": None})
        except SQLAlchemyError:
            session.rollback()
            skipped_count += 1
            results.append(
                {"approval_id": approval_id, "outcome": "SKIPPED", "reason": "Approval could not be decided."}
            )

    _record_audit(
        session=session,
        user_id=officer_id,
        action="OFFICER_BULK_APPROVAL",
        entity_type="DepartmentApproval",
        entity_id=None,
        details={
            "batch_id": batch_id,
            "requested": len(approval_ids),
            "approved": approved_count,
            "skipped": skipped_count,
            "approval_ids": approval_ids,
        },
        created_at=_utcnow(),
    )
    session.commit()

    return {
        "batch_id": batch_id,
        "requested": len(approval_ids),
        "approved": approved_count,
        "skipped": skipped_count,
        "results": results,
    }


def build_request_timeline(session: Session, req: ClearanceRequest) -> list[dict]:
    """
    Constructs a chronological timeline of events for a clearance request from audit_log
    and fallback approval/certificate/refund timestamps. Never exposes bank details.
    """
    approvals = list(req.approvals or [])
    approval_ids = [a.id for a in approvals]
    approval_map = {a.id: a for a in approvals}

    queries = list(
        session.execute(
            select(HodQuery).where(HodQuery.request_id == req.id)
        ).scalars().all()
    )
    query_ids = [q.id for q in queries]
    query_map = {q.id: q for q in queries}

    conditions = [
        ((AuditLog.entity_type.in_(["ClearanceRequest", "clearance_requests"])) & (AuditLog.entity_id == req.id)),
    ]
    if approval_ids:
        conditions.append((AuditLog.entity_type == "DepartmentApproval") & (AuditLog.entity_id.in_(approval_ids)))
    if query_ids:
        conditions.append((AuditLog.entity_type == "HodQuery") & (AuditLog.entity_id.in_(query_ids)))

    audit_rows = list(
        session.execute(
            select(AuditLog)
            .where(or_(*conditions))
            .order_by(AuditLog.created_at.asc(), AuditLog.id.asc())
        ).scalars().all()
    )

    # Batch load actors
    user_ids: set[int] = set()
    for al in audit_rows:
        if al.user_id:
            user_ids.add(al.user_id)
    for a in approvals:
        if a.decided_by:
            user_ids.add(a.decided_by)
        if a.added_by_user_id:
            user_ids.add(a.added_by_user_id)
    for q in queries:
        user_ids.add(q.asked_by_user_id)
        if q.replied_by_user_id:
            user_ids.add(q.replied_by_user_id)
    if req.hod_user_id:
        user_ids.add(req.hod_user_id)
    if req.certificate and req.certificate.hod_user_id:
        user_ids.add(req.certificate.hod_user_id)
    if req.refund:
        if req.refund.verified_by_user_id:
            user_ids.add(req.refund.verified_by_user_id)
        if req.refund.paid_by_user_id:
            user_ids.add(req.refund.paid_by_user_id)

    user_name_map: dict[int, str] = {}
    if user_ids:
        users = session.execute(select(User).where(User.id.in_(user_ids))).scalars().all()
        user_name_map = {u.id: (u.full_name or u.email) for u in users}

    def actor_label(uid: int | None) -> str:
        if uid and uid in user_name_map:
            return user_name_map[uid]
        return "recorded by the system"

    # Department names lookup for audit details lacking department_name
    dept_ids = {a.department_id for a in approvals}
    for al in audit_rows:
        if al.details and isinstance(al.details, dict) and al.details.get("department_id"):
            dept_ids.add(al.details["department_id"])
    dept_name_map: dict[int, str] = {}
    if dept_ids:
        depts = session.execute(select(Department).where(Department.id.in_(dept_ids))).scalars().all()
        dept_name_map = {d.id: d.name for d in depts}

    seen_actions: set[str] = set()
    seen_added_approval_ids: set[int] = set()
    seen_decided_approval_ids: set[int] = set()
    seen_query_asked_ids: set[int] = set()
    seen_query_answered_ids: set[int] = set()
    events: list[dict] = []

    excluded_actions = {"UPDATE_BANK_DETAILS", "BANK_DETAILS_REVEALED"}

    for al in audit_rows:
        if al.action in excluded_actions:
            continue
        seen_actions.add(al.action)
        details = al.details if isinstance(al.details, dict) else {}
        actor = actor_label(al.user_id)

        app_obj = approval_map.get(al.entity_id) if al.entity_type == "DepartmentApproval" else None
        q_obj = query_map.get(al.entity_id) if al.entity_type == "HodQuery" else None
        if q_obj and not app_obj:
            app_obj = approval_map.get(q_obj.approval_id)

        office_id = details.get("department_id") or (app_obj.department_id if app_obj else None)
        office_name = details.get("department_name") or (dept_name_map.get(office_id) if office_id else None)

        if al.action == "REQUEST_CREATED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REQUEST_SUBMITTED",
                "label": "Clearance request submitted",
                "actor_name": actor,
                "office_id": None,
                "office_name": None,
                "remarks": None,
                "details": f"{details.get('department_count', len(approvals))} offices assigned",
            })
        elif al.action in ("DEPARTMENT_ADDED_TO_REQUEST", "OFFICE_ADDED_BY_STAFF"):
            if app_obj:
                seen_added_approval_ids.add(app_obj.id)
            reason = details.get("reason") or (app_obj.added_reason if app_obj else None)
            events.append({
                "timestamp": al.created_at,
                "event_type": "OFFICE_ADDED",
                "label": f"Office added: {office_name or 'Office'}",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": reason,
                "details": f"Added to request by {actor}" + (f" ({reason})" if reason else ""),
            })
        elif al.action == "STUDENT_DECLARED_LAB_COURSES":
            events.append({
                "timestamp": al.created_at,
                "event_type": "LAB_COURSES_DECLARED",
                "label": "Additional lab courses declared",
                "actor_name": actor,
                "office_id": None,
                "office_name": None,
                "remarks": None,
                "details": None,
            })
        elif al.action == "APPROVAL_DECIDED":
            if app_obj:
                seen_decided_approval_ids.add(app_obj.id)
            dec = details.get("decision", "DECIDED")
            ev_type = "OFFICE_APPROVED" if dec == "APPROVED" else "OFFICE_REJECTED"
            events.append({
                "timestamp": al.created_at,
                "event_type": ev_type,
                "label": f"{office_name or 'Office'} {dec.lower()}",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": details.get("remarks"),
                "details": f"{dec} by {actor}",
            })
        elif al.action == "DEPARTMENT_RESUBMITTED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "DEPARTMENT_RESUBMITTED",
                "label": f"Resubmitted to {office_name or 'Office'}",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": None,
                "details": f"Resubmission #{details.get('resubmission_count', 1)}",
            })
        elif al.action == "HOD_QUERY_ASKED":
            if q_obj:
                seen_query_asked_ids.add(q_obj.id)
            events.append({
                "timestamp": al.created_at,
                "event_type": "HOD_QUERY_ASKED",
                "label": f"HoD query sent to {office_name or 'Office'}",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": details.get("message"),
                "details": details.get("message"),
            })
        elif al.action == "HOD_QUERY_ANSWERED":
            if q_obj:
                seen_query_answered_ids.add(q_obj.id)
            events.append({
                "timestamp": al.created_at,
                "event_type": "HOD_QUERY_ANSWERED",
                "label": f"{office_name or 'Office'} replied to HoD query",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": details.get("reply_message"),
                "details": details.get("reply_message"),
            })
        elif al.action == "HOD_QUERY_CLOSED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "HOD_QUERY_CLOSED",
                "label": f"HoD query closed ({office_name or 'Office'})",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": details.get("close_reason"),
                "details": f"Close reason: {details.get('close_reason', 'decided')}",
            })
        elif al.action == "HOD_APPROVED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "HOD_APPROVED",
                "label": "HoD approved final clearance",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": details.get("remarks"),
                "details": f"Certificate code: {details.get('certificate_code')}" if details.get("certificate_code") else None,
            })
        elif al.action == "HOD_REJECTED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "HOD_REJECTED",
                "label": "HoD rejected clearance request",
                "actor_name": actor,
                "office_id": office_id,
                "office_name": office_name,
                "remarks": details.get("hod_remarks"),
                "details": details.get("hod_remarks"),
            })
        elif al.action == "RESUBMIT_TO_HOD":
            events.append({
                "timestamp": al.created_at,
                "event_type": "RESUBMIT_TO_HOD",
                "label": "Student resubmitted to HoD",
                "actor_name": actor,
                "office_id": None,
                "office_name": None,
                "remarks": None,
                "details": None,
            })
        elif al.action in ("CANCELLED_BY_STUDENT", "CANCELLED_BY_STAFF"):
            events.append({
                "timestamp": al.created_at,
                "event_type": "REQUEST_CANCELLED",
                "label": "Clearance request cancelled",
                "actor_name": actor,
                "office_id": None,
                "office_name": None,
                "remarks": details.get("reason"),
                "details": details.get("reason"),
            })
        elif al.action == "VERIFY_REFUND":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_VERIFIED",
                "label": "Accounts verified security deposit refund",
                "actor_name": actor,
                "office_id": None,
                "office_name": "Accounts",
                "remarks": details.get("remarks"),
                "details": f"Final amount: {details.get('final_amount')}" if details.get("final_amount") is not None else None,
            })
        elif al.action == "REOPEN_REFUND_VERIFICATION":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_REOPENED",
                "label": "Accounts reopened refund verification",
                "actor_name": actor,
                "office_id": None,
                "office_name": "Accounts",
                "remarks": details.get("reason"),
                "details": details.get("reason"),
            })
        elif al.action == "MARK_REFUND_PROCESSED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_PROCESSED",
                "label": "Refund payment processed",
                "actor_name": actor,
                "office_id": None,
                "office_name": "Accounts",
                "remarks": None,
                "details": f"Ref: {details.get('payment_reference')} ({details.get('payment_mode') or 'Transfer'})",
            })
        elif al.action == "MARK_REFUND_FAILED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_FAILED",
                "label": "Refund payment failed",
                "actor_name": actor,
                "office_id": None,
                "office_name": "Accounts",
                "remarks": details.get("failure_reason") or details.get("reason"),
                "details": details.get("failure_reason") or details.get("reason"),
            })
        elif al.action == "RETRY_REFUND_PAYMENT":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_RETRIED",
                "label": "Accounts retried refund payment",
                "actor_name": actor,
                "office_id": None,
                "office_name": "Accounts",
                "remarks": None,
                "details": None,
            })
        elif al.action == "CONFIRM_REFUND_RECEIVED":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_CONFIRMED",
                "label": "Student confirmed refund receipt",
                "actor_name": actor,
                "office_id": None,
                "office_name": None,
                "remarks": None,
                "details": None,
            })
        elif al.action == "REPORT_REFUND_ISSUE":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_ISSUE_REPORTED",
                "label": "Student reported a refund issue",
                "actor_name": actor,
                "office_id": None,
                "office_name": None,
                "remarks": details.get("note"),
                "details": details.get("note"),
            })
        elif al.action == "RESOLVE_STUDENT_ISSUE":
            events.append({
                "timestamp": al.created_at,
                "event_type": "REFUND_ISSUE_RESOLVED",
                "label": "Accounts resolved student refund issue",
                "actor_name": actor,
                "office_id": None,
                "office_name": "Accounts",
                "remarks": details.get("resolution_note"),
                "details": details.get("resolution_note"),
            })

    # Fallback events for older data where audit_log entries were absent
    if "REQUEST_CREATED" not in seen_actions:
        student_name = req.roster_entry.name if req.roster_entry else "recorded by the system"
        events.append({
            "timestamp": req.submitted_at or req.created_at,
            "event_type": "REQUEST_SUBMITTED",
            "label": "Clearance request submitted",
            "actor_name": student_name or "recorded by the system",
            "office_id": None,
            "office_name": None,
            "remarks": None,
            "details": f"{len(approvals)} offices assigned",
        })

    req_sub = req.submitted_at or req.created_at
    for a in approvals:
        off_name = dept_name_map.get(a.department_id) or (a.department.name if a.department else f"Department #{a.department_id}")
        if (
            a.id not in seen_added_approval_ids
            and (a.added_by_user_id is not None or a.added_reason is not None or (a.created_at - req_sub).total_seconds() > 5)
        ):
            events.append({
                "timestamp": a.created_at,
                "event_type": "OFFICE_ADDED",
                "label": f"Office added: {off_name}",
                "actor_name": actor_label(a.added_by_user_id),
                "office_id": a.department_id,
                "office_name": off_name,
                "remarks": a.added_reason,
                "details": a.added_reason,
            })

        if a.id not in seen_decided_approval_ids and a.status in (ApprovalStatus.APPROVED, ApprovalStatus.REJECTED) and a.decided_at:
            ev_type = "OFFICE_APPROVED" if a.status == ApprovalStatus.APPROVED else "OFFICE_REJECTED"
            events.append({
                "timestamp": a.decided_at,
                "event_type": ev_type,
                "label": f"{off_name} {a.status.value.lower()}",
                "actor_name": actor_label(a.decided_by),
                "office_id": a.department_id,
                "office_name": off_name,
                "remarks": a.remarks,
                "details": None,
            })

    for q in queries:
        app_obj = approval_map.get(q.approval_id)
        off_id = app_obj.department_id if app_obj else None
        off_name = dept_name_map.get(off_id) if off_id else None
        if q.id not in seen_query_asked_ids:
            events.append({
                "timestamp": q.created_at,
                "event_type": "HOD_QUERY_ASKED",
                "label": f"HoD query sent to {off_name or 'Office'}",
                "actor_name": actor_label(q.asked_by_user_id),
                "office_id": off_id,
                "office_name": off_name,
                "remarks": q.message,
                "details": q.message,
            })
        if q.id not in seen_query_answered_ids and q.replied_at:
            events.append({
                "timestamp": q.replied_at,
                "event_type": "HOD_QUERY_ANSWERED",
                "label": f"{off_name or 'Office'} replied to HoD query",
                "actor_name": actor_label(q.replied_by_user_id),
                "office_id": off_id,
                "office_name": off_name,
                "remarks": q.reply_message,
                "details": q.reply_message,
            })

    if "HOD_APPROVED" not in seen_actions and req.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED) and req.hod_decided_at:
        events.append({
            "timestamp": req.hod_decided_at,
            "event_type": "HOD_APPROVED",
            "label": "HoD approved final clearance",
            "actor_name": actor_label(req.hod_user_id),
            "office_id": None,
            "office_name": None,
            "remarks": None,
            "details": None,
        })

    if req.certificate:
        events.append({
            "timestamp": req.certificate.issued_at,
            "event_type": "CERTIFICATE_ISSUED",
            "label": "Clearance certificate issued",
            "actor_name": actor_label(req.certificate.hod_user_id),
            "office_id": None,
            "office_name": None,
            "remarks": None,
            "details": f"Certificate code: {req.certificate.certificate_code}",
        })

    if "CANCELLED_BY_STUDENT" not in seen_actions and "CANCELLED_BY_STAFF" not in seen_actions and req.status == ClearanceStatus.CANCELLED:
        events.append({
            "timestamp": req.updated_at,
            "event_type": "REQUEST_CANCELLED",
            "label": "Clearance request cancelled",
            "actor_name": "recorded by the system",
            "office_id": None,
            "office_name": None,
            "remarks": None,
            "details": None,
        })

    if req.refund:
        r = req.refund
        if "VERIFY_REFUND" not in seen_actions and r.verified_at:
            events.append({
                "timestamp": r.verified_at,
                "event_type": "REFUND_VERIFIED",
                "label": "Accounts verified security deposit refund",
                "actor_name": actor_label(r.verified_by_user_id),
                "office_id": None,
                "office_name": "Accounts",
                "remarks": r.accounts_note,
                "details": f"Final amount: {r.final_amount}",
            })
        if "MARK_REFUND_PROCESSED" not in seen_actions and r.paid_at:
            events.append({
                "timestamp": r.paid_at,
                "event_type": "REFUND_PROCESSED",
                "label": "Refund payment processed",
                "actor_name": actor_label(r.paid_by_user_id),
                "office_id": None,
                "office_name": "Accounts",
                "remarks": None,
                "details": f"Ref: {r.payment_reference}" if r.payment_reference else None,
            })
        if "MARK_REFUND_FAILED" not in seen_actions and r.failed_at:
            events.append({
                "timestamp": r.failed_at,
                "event_type": "REFUND_FAILED",
                "label": "Refund payment failed",
                "actor_name": "recorded by the system",
                "office_id": None,
                "office_name": "Accounts",
                "remarks": r.failure_reason,
                "details": r.failure_reason,
            })
        if "CONFIRM_REFUND_RECEIVED" not in seen_actions and r.student_confirmed_at:
            student_name = req.roster_entry.name if req.roster_entry else "recorded by the system"
            events.append({
                "timestamp": r.student_confirmed_at,
                "event_type": "REFUND_CONFIRMED",
                "label": "Student confirmed refund receipt",
                "actor_name": student_name or "recorded by the system",
                "office_id": None,
                "office_name": None,
                "remarks": None,
                "details": None,
            })
        if "REPORT_REFUND_ISSUE" not in seen_actions and r.student_issue_at:
            student_name = req.roster_entry.name if req.roster_entry else "recorded by the system"
            events.append({
                "timestamp": r.student_issue_at,
                "event_type": "REFUND_ISSUE_REPORTED",
                "label": "Student reported a refund issue",
                "actor_name": student_name or "recorded by the system",
                "office_id": None,
                "office_name": None,
                "remarks": r.student_issue_note,
                "details": r.student_issue_note,
            })

    def _ts_key(ev: dict) -> tuple[datetime, int]:
        ts = ev["timestamp"]
        if ts is None:
            ts = datetime.min.replace(tzinfo=timezone.utc)
        elif ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        # Ensure CERTIFICATE_ISSUED orders right after HOD_APPROVED if identical timestamp
        rank = 1 if ev["event_type"] == "CERTIFICATE_ISSUED" else 0
        return (ts, rank)

    events.sort(key=_ts_key)
    return events

