"""Shared response formatters for clearance approvals and HoD queries."""
from datetime import datetime, timezone
from backend.app.models.clearance import DepartmentApproval, HodQuery
from backend.app.schemas.workflow import DepartmentApprovalItem, HodQueryItem
from backend.app.services import workflow as workflow_svc


def format_approval_item(
    a: DepartmentApproval,
    now: datetime | None = None,
) -> DepartmentApprovalItem:
    """Serialize a DepartmentApproval ORM object including SLA pending clock fields."""
    pending_hours, overdue = workflow_svc.compute_pending_metrics(
        a.status, getattr(a, "pending_since", None), now=now
    )
    return DepartmentApprovalItem(
        id=a.id,
        department_id=a.department_id,
        department_name=a.department.name if a.department else f"Department #{a.department_id}",
        department_kind=a.department.kind.value if a.department else "service",
        department_category=a.department.category if a.department else None,
        department_label=a.department.category_label if a.department else None,
        status=a.status,
        remarks=a.remarks,
        previous_remarks=a.previous_remarks,
        decided_at=a.decided_at,
        decided_by_name=(
            (a.decided_by_user.full_name or a.decided_by_user.email)
            if a.decided_by_user
            else None
        ),
        added_by_user_id=a.added_by_user_id,
        added_by_name=(
            (a.added_by_user.full_name or a.added_by_user.email)
            if a.added_by_user
            else None
        ),
        added_reason=a.added_reason,
        resubmission_count=a.resubmission_count,
        pending_since=getattr(a, "pending_since", None),
        pending_hours=pending_hours,
        overdue=overdue,
    )


def format_hod_query_item(
    q: HodQuery,
    now: datetime | None = None,
) -> HodQueryItem:
    """Serialize a HodQuery ORM object with student, office, age, and reply fields."""
    ref_now = now or workflow_svc._utcnow()
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=timezone.utc)
    q_created = q.created_at if q.created_at.tzinfo is not None else q.created_at.replace(tzinfo=timezone.utc)
    age_hours = round(max(0.0, (ref_now - q_created).total_seconds() / 3600.0), 2)

    approval = q.approval
    dept = approval.department if approval else None
    req = q.request
    roster = req.roster_entry if req else None
    prog = roster.programme if roster else None

    return HodQueryItem(
        id=q.id,
        approval_id=q.approval_id,
        request_id=q.request_id,
        department_id=approval.department_id if approval else 0,
        office_name=dept.name if dept else f"Department #{approval.department_id if approval else ''}",
        student_name=roster.name if roster else "Unknown",
        registration_number=roster.registration_number if roster else "Unknown",
        programme_name=prog.name if prog else "Unknown",
        message=q.message,
        status=q.status,
        asked_by_name=(
            (q.asked_by_user.full_name or q.asked_by_user.email)
            if q.asked_by_user
            else "Head of Department"
        ),
        reply_message=q.reply_message,
        replied_by_name=(
            (q.replied_by_user.full_name or q.replied_by_user.email)
            if q.replied_by_user
            else None
        ),
        replied_at=q.replied_at,
        closed_at=q.closed_at,
        close_reason=q.close_reason,
        created_at=q.created_at,
        age_hours=age_hours,
    )
