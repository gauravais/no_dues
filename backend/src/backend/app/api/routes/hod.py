"""Chairperson / HoD endpoints: queue of student requests in HOD_REVIEW, inspection, SLA monitor, queries, timeline, and bulk/single clearance approval."""
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select, func, or_, exists
from sqlalchemy.orm import Session, joinedload, selectinload

from backend.app.api.deps import SessionDep, require_roles
from backend.app.api.formatters import format_approval_item, format_hod_query_item
from backend.app.core.config import settings
from backend.app.models.user import User, UserRole, UserDepartment
from backend.app.models.clearance import (
    ClearanceRequest,
    ClearanceStatus,
    DepartmentApproval,
    ApprovalStatus,
    HodQuery,
    HodQueryStatus,
)
from backend.app.models.roster import StudentRoster
from backend.app.models.university import Department, Programme, DepartmentApplicability
from backend.app.schemas.workflow import (
    HoDQueueItem,
    HoDQueueResponse,
    ProgrammeOption,
    HoDRequestDetailResponse,
    DecisionRequest,
    DepartmentApprovalItem,
    AddOfficeRequest,
    DepartmentResponse,
    HodQueryCreateRequest,
    HodQueryItem,
    HodQueryListResponse,
    MonitorOpenQuerySummary,
    MonitorPendingApproval,
    MonitorRequestItem,
    MonitorSummaryCounts,
    MonitorOfficeStat,
    MonitorResponse,
    RequestTimelineResponse,
    TimelineEventItem,
    HodBulkDecisionRequest,
    HodBulkDecisionResponse,
)
from backend.app.schemas.common import ErrorResponse
from backend.app.services.exceptions import (
    WorkflowNotFoundError,
    WorkflowConflictError,
    WorkflowBadRequestError,
    WorkflowRateLimitError,
)
from backend.app.services import workflow as workflow_svc
from backend.app.services.workflow import (
    hod_decide,
    hod_bulk_decide,
    add_office_to_request,
    user_academic_department_ids,
    create_hod_query,
    build_request_timeline,
    compute_pending_metrics,
)


router = APIRouter(prefix="/hod", tags=["HoD"])
require_hod = require_roles(UserRole.hod)


def _format_hod_detail(req: ClearanceRequest, db: Session | None = None) -> HoDRequestDetailResponse:
    r = req.roster_entry
    prog_name = r.programme.name if (r and r.programme) else "Unknown"

    now = workflow_svc._utcnow()
    approval_items = [format_approval_item(a, now=now) for a in (req.approvals or [])]

    declared_subs = [
        f"{c.code}: {c.name}" if c.code else c.name
        for c in (req.declared_lab_courses or [])
    ]

    can_add = []
    if db:
        existing_dept_ids = {a.department_id for a in (req.approvals or [])}
        can_depts = db.execute(
            select(Department)
            .where(
                Department.applicability.in_([DepartmentApplicability.LAB_WORKSHOP, DepartmentApplicability.ASSIGNED_ONLY]),
                Department.is_active == True,
            )
            .order_by(Department.name.asc())
        ).scalars().all()
        can_add = [
            DepartmentResponse(
                id=d.id,
                name=d.name,
                kind=d.kind.value,
                applicability=d.applicability.value,
                description=d.description,
                category=d.category,
                label=d.category_label,
                is_active=d.is_active,
            )
            for d in can_depts
            if d.id not in existing_dept_ids
        ]

    cert_code = None
    if req.status in (ClearanceStatus.CLEARED, ClearanceStatus.REFUND_VERIFIED) and req.certificate:
        cert_code = req.certificate.certificate_code

    return HoDRequestDetailResponse(
        request_id=req.id,
        status=req.status,
        student_name=r.name if r else "Unknown",
        registration_number=r.registration_number if r else "Unknown",
        programme_name=prog_name,
        is_hosteller=req.declared_is_hosteller,
        declared_is_hosteller=req.declared_is_hosteller,
        declared_subjects=declared_subs,
        others_note=req.others_note,
        submitted_at=req.submitted_at,
        hod_remarks=req.hod_remarks,
        certificate_code=cert_code,
        approvals=approval_items,
        can_add_departments=can_add,
    )


@router.get(
    "/queue",
    response_model=HoDQueueResponse,
    status_code=status.HTTP_200_OK,
    operation_id="get_hod_clearance_queue",
    summary="Get HoD Review Queue",
    description=(
        "Returns paginated clearance requests in HOD_REVIEW status for students enrolled under "
        "the Chairperson / HoD's academic department(s), plus programme filter options with counts."
    ),
    responses={
        400: {"model": ErrorResponse, "description": "HoD has no assigned academic department"},
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
        404: {"model": ErrorResponse, "description": "Requested academic department is not assigned to this HoD"},
    },
)
def get_hod_queue(
    db: SessionDep,
    current_user: User = Depends(require_hod),
    programme_id: int | None = Query(None, description="Filter queue to a specific programme"),
    department_id: int | None = Query(None, description="Filter queue to one of HoD's academic departments"),
    search: str | None = Query(None, description="Search by student name or registration number"),
    page: int = Query(1, ge=1, description="1-indexed page number"),
    page_size: int = Query(50, ge=1, le=200, description="Page size (up to 200)"),
) -> HoDQueueResponse:
    hod_dept_ids = user_academic_department_ids(current_user, db)
    if not hod_dept_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="HoD user is not associated with an academic department.",
        )

    if department_id is not None:
        if department_id not in hod_dept_ids:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Academic department not assigned to this HoD.",
            )
        target_dept_ids = {department_id}
    else:
        target_dept_ids = hod_dept_ids

    scope_query = (
        select(ClearanceRequest)
        .join(StudentRoster, StudentRoster.id == ClearanceRequest.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .where(
            ClearanceRequest.status == ClearanceStatus.HOD_REVIEW,
            Programme.academic_department_id.in_(target_dept_ids),
        )
    )
    if search and search.strip():
        term = f"%{search.strip()}%"
        scope_query = scope_query.where(
            or_(
                StudentRoster.name.ilike(term),
                StudentRoster.registration_number.ilike(term),
            )
        )

    prog_subq = scope_query.subquery()
    prog_rows = db.execute(
        select(
            Programme.id,
            Programme.name,
            func.count(prog_subq.c.id).label("cnt"),
        )
        .select_from(prog_subq)
        .join(StudentRoster, StudentRoster.id == prog_subq.c.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .group_by(Programme.id, Programme.name)
        .order_by(Programme.name.asc())
    ).all()
    programme_options = [
        ProgrammeOption(id=row.id, name=row.name, count=row.cnt)
        for row in prog_rows
    ]

    filtered_query = scope_query
    if programme_id is not None:
        filtered_query = filtered_query.where(StudentRoster.programme_id == programme_id)

    total = db.execute(select(func.count()).select_from(filtered_query.subquery())).scalar() or 0

    requests = db.execute(
        filtered_query.options(
            joinedload(ClearanceRequest.roster_entry).joinedload(StudentRoster.programme)
        )
        .order_by(ClearanceRequest.updated_at.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).scalars().all()

    items = []
    for req in requests:
        r = req.roster_entry
        prog_name = r.programme.name if (r and r.programme) else "Unknown"
        items.append(
            HoDQueueItem(
                request_id=req.id,
                student_name=r.name if r else "Unknown",
                registration_number=r.registration_number if r else "Unknown",
                programme_id=r.programme_id if r else None,
                programme_name=prog_name,
                submitted_at=req.submitted_at,
                status=req.status,
            )
        )

    return HoDQueueResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        programme_options=programme_options,
    )


@router.get(
    "/requests/{request_id}",
    response_model=HoDRequestDetailResponse,
    status_code=status.HTTP_200_OK,
    operation_id="get_hod_request_detail",
    summary="Inspect Clearance Request Details",
    description=(
        "Returns the full departmental approval history and student details for an academic clearance request. "
        "Accessible only if the student belongs to the HoD's department."
    ),
    responses={
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
        404: {"model": ErrorResponse, "description": "Clearance request not found or belongs to another department"},
    },
)
def get_hod_request_detail(
    request_id: int,
    db: SessionDep,
    current_user: User = Depends(require_hod),
) -> HoDRequestDetailResponse:
    req = db.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .options(
            joinedload(ClearanceRequest.roster_entry).joinedload(StudentRoster.programme),
            joinedload(ClearanceRequest.approvals).joinedload(DepartmentApproval.department),
            joinedload(ClearanceRequest.approvals).joinedload(DepartmentApproval.decided_by_user),
            joinedload(ClearanceRequest.approvals).joinedload(DepartmentApproval.added_by_user),
            selectinload(ClearanceRequest.declared_lab_courses),
            joinedload(ClearanceRequest.certificate),
        )
    ).unique().scalar_one_or_none()

    if not req:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Clearance request not found.",
        )

    # Validate HoD department matches student's academic department
    hod_dept_ids = user_academic_department_ids(current_user, db)
    student_academic_dept_id = req.roster_entry.programme.academic_department_id
    if student_academic_dept_id not in hod_dept_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Clearance request does not belong to your academic department.",
        )


    return _format_hod_detail(req, db=db)


@router.post(
    "/requests/{request_id}/decision",
    response_model=HoDRequestDetailResponse,
    status_code=status.HTTP_200_OK,
    operation_id="decide_hod_clearance",
    summary="Submit Chairperson / HoD Final Clearance Decision",
    description=(
        "Chairperson / HoD grants final approval or rejection of the clearance application. "
        "Approval sets status to CLEARED and generates an official Certificate record. "
        "Rejection (with mandatory remarks) sets status to ACTION_NEEDED."
    ),
    responses={
        400: {"model": ErrorResponse, "description": "Mandatory remarks missing for rejection"},
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
        404: {"model": ErrorResponse, "description": "Request not found or not in HoD's department"},
        409: {"model": ErrorResponse, "description": "Request is not in HOD_REVIEW status"},
    },
)
def decide_hod_endpoint(
    request_id: int,
    body: DecisionRequest,
    db: SessionDep,
    current_user: User = Depends(require_hod),
) -> HoDRequestDetailResponse:
    try:
        req = hod_decide(
            session=db,
            hod_user=current_user,
            request_id=request_id,
            decision=body.decision,
            remarks=body.remarks,
        )
        return _format_hod_detail(req, db=db)
    except WorkflowNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=e.message)
    except WorkflowConflictError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=e.message)
    except WorkflowBadRequestError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=e.message)


@router.post(
    "/requests/{request_id}/add-department",
    response_model=DepartmentApprovalItem,
    status_code=status.HTTP_200_OK,
    operation_id="hod_add_department",
    summary="HoD Adds Office to Active Clearance Request",
    description=(
        "Chairperson / HoD adds an office to an active clearance request for a student "
        "enrolled under their academic department. Justification reason is strictly mandatory."
    ),
    responses={
        400: {"model": ErrorResponse, "description": "Mandatory reason missing"},
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
        404: {"model": ErrorResponse, "description": "Request not found or not in HoD's department"},
        409: {"model": ErrorResponse, "description": "Target office already exists, has no active officer, or request finalized"},
    },
)
def add_department_by_hod(
    request_id: int,
    body: AddOfficeRequest,
    db: SessionDep,
    current_user: User = Depends(require_hod),
) -> DepartmentApprovalItem:
    try:
        approval = add_office_to_request(
            session=db,
            request_id=request_id,
            department_id=body.department_id,
            acting_user=current_user,
            reason=body.reason,
        )
        return format_approval_item(approval)
    except WorkflowNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=e.message)
    except WorkflowConflictError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=e.message)
    except WorkflowBadRequestError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=e.message)


@router.post(
    "/requests/bulk-decision",
    response_model=HodBulkDecisionResponse,
    status_code=status.HTTP_200_OK,
    operation_id="bulk_decide_hod_requests",
    summary="Bulk Approve HoD Clearance Requests",
    description=(
        "Approves a batch of 1 to 200 unique clearance requests awaiting HoD review within the HoD's "
        "academic department(s). Each request executes in its own transaction, creating one Certificate "
        "and outbox notification identically to the single approval endpoint. Unavailable or out-of-scope "
        "requests are skipped without revealing other departments' data."
    ),
    responses={
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
    },
)
def bulk_decide_hod_requests(
    body: HodBulkDecisionRequest,
    db: SessionDep,
    current_user: User = Depends(require_hod),
) -> HodBulkDecisionResponse:
    result = hod_bulk_decide(
        session=db,
        hod_user=current_user,
        request_ids=body.request_ids,
        remarks=body.remarks,
    )
    return HodBulkDecisionResponse(**result)


@router.post(
    "/approvals/{approval_id}/queries",
    response_model=HodQueryItem,
    status_code=status.HTTP_201_CREATED,
    operation_id="create_hod_query",
    summary="Send HoD Query to Pending Office",
    description=(
        "Allows an Academic HoD to send a query (5 to 500 chars) to a PENDING office approval on a request "
        "of a student in their academic department. Enforces one OPEN query per approval, a 12-hour cooldown "
        "since the previous query on the same approval was created, and 30 queries/hour per HoD."
    ),
    responses={
        400: {"model": ErrorResponse, "description": "Invalid query message"},
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
        404: {"model": ErrorResponse, "description": "Approval not found or outside HoD's academic department"},
        409: {"model": ErrorResponse, "description": "Approval not pending, open query already exists, or 12-hour cooldown active"},
        429: {"model": ErrorResponse, "description": "Hourly query limit exceeded (30 per hour)"},
    },
)
def create_hod_query_endpoint(
    approval_id: int,
    body: HodQueryCreateRequest,
    db: SessionDep,
    current_user: User = Depends(require_hod),
) -> HodQueryItem:
    try:
        q = create_hod_query(db, current_user, approval_id, body.message)
        loaded = db.execute(
            select(HodQuery)
            .where(HodQuery.id == q.id)
            .options(
                joinedload(HodQuery.approval).joinedload(DepartmentApproval.department),
                joinedload(HodQuery.request).joinedload(ClearanceRequest.roster_entry).joinedload(StudentRoster.programme),
                joinedload(HodQuery.asked_by_user),
                joinedload(HodQuery.replied_by_user),
            )
        ).scalar_one()
        return format_hod_query_item(loaded)
    except WorkflowNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=e.message)
    except WorkflowConflictError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=e.message)
    except WorkflowBadRequestError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=e.message)
    except WorkflowRateLimitError as e:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=e.message,
            headers={"Retry-After": str(e.retry_after)},
        )


@router.get(
    "/queries",
    response_model=HodQueryListResponse,
    status_code=status.HTTP_200_OK,
    operation_id="list_hod_queries",
    summary="List HoD Queries",
    description="Lists queries for students in the HoD's academic department(s) with student, office, age, and replies.",
    responses={
        400: {"model": ErrorResponse, "description": "HoD has no assigned academic department"},
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
    },
)
def list_hod_queries_endpoint(
    db: SessionDep,
    current_user: User = Depends(require_hod),
    query_status: HodQueryStatus | None = Query(None, alias="status", description="Filter by query status (OPEN, ANSWERED, CLOSED)"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
) -> HodQueryListResponse:
    hod_dept_ids = user_academic_department_ids(current_user, db)
    if not hod_dept_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="HoD user is not associated with an academic department.",
        )

    base = (
        select(HodQuery)
        .join(ClearanceRequest, ClearanceRequest.id == HodQuery.request_id)
        .join(StudentRoster, StudentRoster.id == ClearanceRequest.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .where(Programme.academic_department_id.in_(hod_dept_ids))
    )
    if query_status is not None:
        base = base.where(HodQuery.status == query_status)

    total = db.execute(select(func.count()).select_from(base.subquery())).scalar() or 0
    rows = db.execute(
        base.options(
            joinedload(HodQuery.approval).joinedload(DepartmentApproval.department),
            joinedload(HodQuery.request).joinedload(ClearanceRequest.roster_entry).joinedload(StudentRoster.programme),
            joinedload(HodQuery.asked_by_user),
            joinedload(HodQuery.replied_by_user),
        )
        .order_by(HodQuery.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).scalars().all()

    now = workflow_svc._utcnow()
    return HodQueryListResponse(
        items=[format_hod_query_item(q, now=now) for q in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


_MONITOR_ALLOWED_STATUSES = (
    ClearanceStatus.SUBMITTED,
    ClearanceStatus.ACTION_NEEDED,
    ClearanceStatus.HOD_REVIEW,
)


@router.get(
    "/monitor",
    response_model=MonitorResponse,
    status_code=status.HTTP_200_OK,
    operation_id="get_hod_monitor",
    summary="HoD Pending Clearance & SLA Monitor",
    description=(
        "Shows active clearance requests (SUBMITTED, ACTION_NEEDED, HOD_REVIEW) for students of the HoD's "
        "academic department(s), pending office SLA durations, overdue counts, active officers, open queries, "
        "and 30-day average turnaround statistics per office."
    ),
    responses={
        400: {"model": ErrorResponse, "description": "HoD has no academic department or invalid status filter"},
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
        404: {"model": ErrorResponse, "description": "Requested academic department is not assigned to this HoD"},
    },
)
def get_hod_monitor(
    db: SessionDep,
    current_user: User = Depends(require_hod),
    programme_id: int | None = Query(None, description="Filter by student programme"),
    department_id: int | None = Query(None, description="Filter to one of HoD's academic departments"),
    office_id: int | None = Query(None, description="Filter requests with a PENDING approval at this office"),
    overdue_only: bool = Query(False, description="Only requests with at least one overdue pending approval"),
    status_filter: list[ClearanceStatus] | None = Query(
        None,
        alias="status",
        description="Filter statuses (SUBMITTED, ACTION_NEEDED, HOD_REVIEW; defaults to all three)",
    ),
    search: str | None = Query(None, description="Search by student name or registration number"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
) -> MonitorResponse:
    hod_dept_ids = user_academic_department_ids(current_user, db)
    if not hod_dept_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="HoD user is not associated with an academic department.",
        )

    if department_id is not None:
        if department_id not in hod_dept_ids:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Academic department not assigned to this HoD.",
            )
        scoped_acad_dept_ids = {department_id}
    else:
        scoped_acad_dept_ids = hod_dept_ids

    if status_filter:
        invalid = [s for s in status_filter if s not in _MONITOR_ALLOWED_STATUSES]
        if invalid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Monitor status filter may only include SUBMITTED, ACTION_NEEDED, or HOD_REVIEW.",
            )
        target_statuses = list(dict.fromkeys(status_filter))
    else:
        target_statuses = list(_MONITOR_ALLOWED_STATUSES)

    now = workflow_svc._utcnow()
    sla_cutoff = now - timedelta(hours=float(settings.OFFICE_RESPONSE_SLA_HOURS))

    # 1. Batch load active officers per office in ONE query (zero N+1)
    officer_rows = db.execute(
        select(User.id, User.full_name, User.email, User.department_id, UserDepartment.department_id)
        .outerjoin(UserDepartment, UserDepartment.user_id == User.id)
        .where(
            User.role == UserRole.dept_officer,
            User.is_active == True,
        )
    ).all()
    officers_by_dept: dict[int, dict[int, str]] = {}
    for uid, full_name, email, primary_did, member_did in officer_rows:
        display = full_name or email
        if primary_did is not None:
            officers_by_dept.setdefault(primary_did, {})[uid] = display
        if member_did is not None:
            officers_by_dept.setdefault(member_did, {})[uid] = display
    officer_names_map: dict[int, list[str]] = {
        did: sorted(members.values()) for did, members in officers_by_dept.items()
    }

    # 2. Summary counts & office_stats across scoped_acad_dept_ids (active requests)
    pending_rows = db.execute(
        select(
            DepartmentApproval.id,
            DepartmentApproval.request_id,
            DepartmentApproval.department_id,
            DepartmentApproval.pending_since,
            ClearanceRequest.status.label("req_status"),
            Department.name.label("dept_name"),
            Department.kind.label("dept_kind"),
            Department.applicability.label("dept_app"),
        )
        .join(ClearanceRequest, ClearanceRequest.id == DepartmentApproval.request_id)
        .join(StudentRoster, StudentRoster.id == ClearanceRequest.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .join(Department, Department.id == DepartmentApproval.department_id)
        .where(
            Programme.academic_department_id.in_(scoped_acad_dept_ids),
            ClearanceRequest.status.in_(_MONITOR_ALLOWED_STATUSES),
            DepartmentApproval.status == ApprovalStatus.PENDING,
        )
    ).all()

    waiting_request_ids: set[int] = set()
    overdue_office_ids: set[int] = set()
    no_officer_office_ids: set[int] = set()
    office_agg: dict[int, dict] = {}

    for row in pending_rows:
        waiting_request_ids.add(row.request_id)
        p_hours, is_overdue = compute_pending_metrics(ApprovalStatus.PENDING, row.pending_since, now=now)
        p_hours_val = p_hours or 0.0
        off_names = officer_names_map.get(row.department_id, [])
        no_off = len(off_names) == 0
        if is_overdue:
            overdue_office_ids.add(row.department_id)
        if no_off:
            no_officer_office_ids.add(row.department_id)

        if row.department_id not in office_agg:
            # Compute category_label using Department logic without extra query
            temp_dept = Department(
                id=row.department_id,
                name=row.dept_name,
                kind=row.dept_kind,
                applicability=row.dept_app,
            )
            office_agg[row.department_id] = {
                "office_id": row.department_id,
                "office_name": row.dept_name,
                "category_label": temp_dept.category_label,
                "pending_count": 0,
                "overdue_count": 0,
                "oldest_pending_hours": 0.0,
                "no_active_officer": no_off,
            }
        agg = office_agg[row.department_id]
        agg["pending_count"] += 1
        if is_overdue:
            agg["overdue_count"] += 1
        if p_hours_val > agg["oldest_pending_hours"]:
            agg["oldest_pending_hours"] = p_hours_val

    requests_waiting_for_hod = db.execute(
        select(func.count(ClearanceRequest.id))
        .join(StudentRoster, StudentRoster.id == ClearanceRequest.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .where(
            Programme.academic_department_id.in_(scoped_acad_dept_ids),
            ClearanceRequest.status == ClearanceStatus.HOD_REVIEW,
        )
    ).scalar() or 0

    summary = MonitorSummaryCounts(
        requests_waiting_at_offices=len(waiting_request_ids),
        overdue_offices=len(overdue_office_ids),
        requests_waiting_for_hod=requests_waiting_for_hod,
        offices_with_no_active_officer=len(no_officer_office_ids),
    )

    # 3. 30-day avg_response_hours per office (decided approvals scoped to HoD's academic depts)
    thirty_days_ago = now - timedelta(days=30)
    avg_rows = db.execute(
        select(
            DepartmentApproval.department_id,
            Department.name.label("dept_name"),
            Department.kind.label("dept_kind"),
            Department.applicability.label("dept_app"),
            (func.avg(func.extract("epoch", DepartmentApproval.decided_at - DepartmentApproval.pending_since)) / 3600.0).label("avg_hours"),
        )
        .join(ClearanceRequest, ClearanceRequest.id == DepartmentApproval.request_id)
        .join(StudentRoster, StudentRoster.id == ClearanceRequest.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .join(Department, Department.id == DepartmentApproval.department_id)
        .where(
            Programme.academic_department_id.in_(scoped_acad_dept_ids),
            DepartmentApproval.status.in_([ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]),
            DepartmentApproval.decided_at.isnot(None),
            DepartmentApproval.decided_at >= thirty_days_ago,
        )
        .group_by(
            DepartmentApproval.department_id,
            Department.name,
            Department.kind,
            Department.applicability,
        )
    ).all()

    avg_map: dict[int, float] = {}
    for row in avg_rows:
        avg_val = round(max(0.0, float(row.avg_hours or 0.0)), 2)
        avg_map[row.department_id] = avg_val
        if row.department_id not in office_agg:
            temp_dept = Department(
                id=row.department_id,
                name=row.dept_name,
                kind=row.dept_kind,
                applicability=row.dept_app,
            )
            no_off = len(officer_names_map.get(row.department_id, [])) == 0
            office_agg[row.department_id] = {
                "office_id": row.department_id,
                "office_name": row.dept_name,
                "category_label": temp_dept.category_label,
                "pending_count": 0,
                "overdue_count": 0,
                "oldest_pending_hours": None,
                "no_active_officer": no_off,
            }

    office_stats = [
        MonitorOfficeStat(
            office_id=val["office_id"],
            office_name=val["office_name"],
            category_label=val["category_label"],
            pending_count=val["pending_count"],
            overdue_count=val["overdue_count"],
            oldest_pending_hours=val["oldest_pending_hours"] if val["pending_count"] > 0 else None,
            avg_response_hours=avg_map.get(val["office_id"]),
            no_active_officer=val["no_active_officer"],
        )
        for val in office_agg.values()
    ]
    office_stats.sort(key=lambda s: (-s.overdue_count, -s.pending_count, s.office_name))

    # 4. Filtered request list query + programme_options
    scope_reqs = (
        select(ClearanceRequest)
        .join(StudentRoster, StudentRoster.id == ClearanceRequest.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .where(
            Programme.academic_department_id.in_(scoped_acad_dept_ids),
            ClearanceRequest.status.in_(target_statuses),
        )
    )
    if search and search.strip():
        term = f"%{search.strip()}%"
        scope_reqs = scope_reqs.where(
            or_(
                StudentRoster.name.ilike(term),
                StudentRoster.registration_number.ilike(term),
            )
        )
    if office_id is not None:
        scope_reqs = scope_reqs.where(
            exists(
                select(DepartmentApproval.id).where(
                    DepartmentApproval.request_id == ClearanceRequest.id,
                    DepartmentApproval.department_id == office_id,
                    DepartmentApproval.status == ApprovalStatus.PENDING,
                )
            )
        )
    if overdue_only:
        scope_reqs = scope_reqs.where(
            exists(
                select(DepartmentApproval.id).where(
                    DepartmentApproval.request_id == ClearanceRequest.id,
                    DepartmentApproval.status == ApprovalStatus.PENDING,
                    DepartmentApproval.pending_since < sla_cutoff,
                )
            )
        )

    prog_subq = scope_reqs.subquery()
    prog_rows = db.execute(
        select(
            Programme.id,
            Programme.name,
            func.count(prog_subq.c.id).label("cnt"),
        )
        .select_from(prog_subq)
        .join(StudentRoster, StudentRoster.id == prog_subq.c.roster_id)
        .join(Programme, Programme.id == StudentRoster.programme_id)
        .group_by(Programme.id, Programme.name)
        .order_by(Programme.name.asc())
    ).all()
    programme_options = [
        ProgrammeOption(id=row.id, name=row.name, count=row.cnt)
        for row in prog_rows
    ]

    filtered_reqs = scope_reqs
    if programme_id is not None:
        filtered_reqs = filtered_reqs.where(StudentRoster.programme_id == programme_id)

    total = db.execute(select(func.count()).select_from(filtered_reqs.subquery())).scalar() or 0

    req_rows = db.execute(
        filtered_reqs.options(
            joinedload(ClearanceRequest.roster_entry).joinedload(StudentRoster.programme),
            selectinload(ClearanceRequest.approvals).joinedload(DepartmentApproval.department),
        )
        .order_by(ClearanceRequest.submitted_at.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).unique().scalars().all()

    # Batch fetch latest query for all PENDING approvals in this page
    pending_app_ids = [
        a.id
        for req in req_rows
        for a in (req.approvals or [])
        if a.status == ApprovalStatus.PENDING
    ]
    latest_query_by_app: dict[int, HodQuery] = {}
    if pending_app_ids:
        q_rows = db.execute(
            select(HodQuery)
            .where(HodQuery.approval_id.in_(pending_app_ids))
            .order_by(HodQuery.created_at.desc())
        ).scalars().all()
        for q in q_rows:
            if q.approval_id not in latest_query_by_app:
                latest_query_by_app[q.approval_id] = q

    monitor_items: list[MonitorRequestItem] = []
    for req in req_rows:
        r = req.roster_entry
        prog = r.programme if r else None
        sub_ts = req.submitted_at if req.submitted_at.tzinfo else req.submitted_at.replace(tzinfo=timezone.utc)
        age_hours = round(max(0.0, (now - sub_ts).total_seconds() / 3600.0), 2)

        pending_list: list[MonitorPendingApproval] = []
        for a in sorted(
            [ap for ap in (req.approvals or []) if ap.status == ApprovalStatus.PENDING],
            key=lambda ap: (ap.pending_since, ap.department.name if ap.department else ""),
        ):
            p_hours, is_overdue = compute_pending_metrics(a.status, a.pending_since, now=now)
            off_names = officer_names_map.get(a.department_id, [])
            q = latest_query_by_app.get(a.id)
            q_summary = (
                MonitorOpenQuerySummary(
                    id=q.id,
                    status=q.status,
                    message=q.message,
                    created_at=q.created_at,
                    reply_message=q.reply_message,
                    replied_at=q.replied_at,
                )
                if q and q.status in (HodQueryStatus.OPEN, HodQueryStatus.ANSWERED)
                else None
            )
            pending_list.append(
                MonitorPendingApproval(
                    approval_id=a.id,
                    office_id=a.department_id,
                    office_name=a.department.name if a.department else f"Department #{a.department_id}",
                    category_label=a.department.category_label if a.department else "Office",
                    pending_since=a.pending_since,
                    pending_hours=p_hours or 0.0,
                    overdue=is_overdue,
                    officer_names=off_names,
                    no_active_officer=len(off_names) == 0,
                    open_query=q_summary,
                )
            )

        monitor_items.append(
            MonitorRequestItem(
                request_id=req.id,
                student_name=r.name if r else "Unknown",
                registration_number=r.registration_number if r else "Unknown",
                programme_id=r.programme_id if r else 0,
                programme_name=prog.name if prog else "Unknown",
                request_status=req.status,
                submitted_at=req.submitted_at,
                age_hours=age_hours,
                pending_approvals=pending_list,
            )
        )

    return MonitorResponse(
        summary=summary,
        office_stats=office_stats,
        programme_options=programme_options,
        items=monitor_items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/requests/{request_id}/timeline",
    response_model=RequestTimelineResponse,
    status_code=status.HTTP_200_OK,
    operation_id="get_hod_request_timeline",
    summary="Get Request Event Timeline (HoD)",
    description=(
        "Returns chronological audit and lifecycle events for a clearance request belonging to "
        "a student in the HoD's academic department(s). Never exposes bank details."
    ),
    responses={
        403: {"model": ErrorResponse, "description": "Forbidden for non-HoD roles"},
        404: {"model": ErrorResponse, "description": "Request not found or outside HoD's academic department"},
    },
)
def get_hod_request_timeline(
    request_id: int,
    db: SessionDep,
    current_user: User = Depends(require_hod),
) -> RequestTimelineResponse:
    req = db.execute(
        select(ClearanceRequest)
        .where(ClearanceRequest.id == request_id)
        .options(
            joinedload(ClearanceRequest.roster_entry).joinedload(StudentRoster.programme),
            joinedload(ClearanceRequest.approvals).joinedload(DepartmentApproval.department),
            joinedload(ClearanceRequest.certificate),
            joinedload(ClearanceRequest.refund),
        )
    ).unique().scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clearance request not found.")

    hod_dept_ids = user_academic_department_ids(current_user, db)
    acad_dept_id = (
        req.roster_entry.programme.academic_department_id
        if (req.roster_entry and req.roster_entry.programme)
        else None
    )
    if acad_dept_id not in hod_dept_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Clearance request does not belong to your academic department.",
        )

    events = build_request_timeline(db, req)
    return RequestTimelineResponse(
        request_id=req.id,
        status=req.status,
        events=[TimelineEventItem(**ev) for ev in events],
    )
