"""Pydantic schemas for clearance requests, approvals, and queue management."""
from datetime import datetime, date
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, Field, field_validator
from backend.app.models.clearance import ApprovalStatus, ClearanceStatus, HodQueryStatus
from backend.app.models.refund import RefundStatus


class DepartmentApprovalItem(BaseModel):
    """Detailed approval status for an applicable university department."""
    id: int = Field(..., description="Approval record ID", examples=[101])
    department_id: int = Field(..., description="Department ID", examples=[1])
    department_name: str = Field(..., description="Department title", examples=["Library"])
    department_kind: str = Field(..., description="Department category: academic or service", examples=["service"])
    department_category: str | None = Field(None, description="Department computed category", examples=["UNIVERSITY_OFFICE"])
    department_label: str | None = Field(None, description="Department human-readable category label", examples=["University office"])
    status: ApprovalStatus = Field(..., description="Current approval status", examples=[ApprovalStatus.PENDING])
    remarks: str | None = Field(None, description="Department officer remarks (mandatory on rejection)", examples=["Fine pending: Rs. 150"])
    previous_remarks: str | None = Field(None, description="Previous rejection reason before student resubmitted", examples=["Fine pending: Rs. 150"])
    decided_at: datetime | None = Field(None, description="Timestamp when decision was rendered")
    decided_by_name: str | None = Field(None, description="Full name of officer who decided approval", examples=["Library Officer (Demo)"])
    added_by_user_id: int | None = Field(None, description="User ID of officer or HoD who added this department", examples=[10])
    added_by_name: str | None = Field(None, description="Name of officer or HoD who added this department", examples=["Dr. Meenakshi Sharma"])
    added_reason: str | None = Field(None, description="Reason why department was added to request", examples=["Hardware Lab dues pending"])
    resubmission_count: int = Field(..., description="Number of times student resubmitted to this department", examples=[0])
    pending_since: datetime | None = Field(None, description="Timestamp when approval entered current PENDING review cycle")
    pending_hours: float | None = Field(None, description="Calendar hours elapsed while PENDING (null once decided)")
    overdue: bool = Field(False, description="True if PENDING longer than OFFICE_RESPONSE_SLA_HOURS")


class CurrentRequestResponse(BaseModel):
    """Status summary and department-by-department breakdown of a clearance request."""
    id: int = Field(..., description="Clearance request ID", examples=[1])
    status: ClearanceStatus = Field(..., description="Overall clearance lifecycle status", examples=[ClearanceStatus.SUBMITTED])
    progress: str = Field(..., description="Progress indicator of approved departments", examples=["8 of 12 approved"])
    submitted_at: datetime = Field(..., description="Timestamp of initial submission")
    hod_remarks: str | None = Field(None, description="Chairperson / HoD remarks (if rejected during HOD review)", examples=["Subject project submission verification pending"])
    approvals: list[DepartmentApprovalItem] = Field(..., description="List of all department clearance reviews")
    refund_status: RefundStatus | None = Field(None, description="Security deposit refund status", examples=[RefundStatus.PENDING_VERIFICATION])
    deposit_amount: Decimal | None = Field(None, description="Security deposit amount", examples=[Decimal("5000.00")])
    deductions: Decimal | None = Field(None, description="Total deductions applied by accounts", examples=[Decimal("250.00")])
    final_amount: Decimal | None = Field(None, description="Net refund amount to be paid to student", examples=[Decimal("4750.00")])
    accounts_note: str | None = Field(None, description="Remarks from accounts branch explaining verification or deductions", examples=["Hostel clearance complete"])
    payment_reference: str | None = Field(None, description="Payment reference (NEFT/RTGS transaction ID) when PROCESSED", examples=["NEFT_TXN_20261030_0099"])
    paid_on: date | None = Field(None, description="Date payment was disbursed to bank", examples=["2026-11-08"])
    payment_mode: str | None = Field(None, description="Disbursement payment mode: NEFT, IMPS, UPI, CHEQUE, OTHER", examples=["NEFT"])
    failure_reason: str | None = Field(None, description="Reason why bank transaction failed (when PAYMENT_FAILED)", examples=["Bank account inactive"])
    student_confirmed_at: datetime | None = Field(None, description="Timestamp when student confirmed receipt of funds")
    student_issue_note: str | None = Field(None, description="Note provided by student reporting a refund issue")
    student_issue_at: datetime | None = Field(None, description="Timestamp when student reported issue")


class StudentRefundConfirmRequest(BaseModel):
    """Payload for student to confirm refund receipt or report an issue."""
    received: bool = Field(..., description="True if student confirmed funds received, False if reporting issue")
    note: str | None = Field(None, max_length=500, description="Mandatory issue description if received is False")


class DecisionRequest(BaseModel):
    """Payload submitted by a department officer or HoD to record a decision."""
    decision: ApprovalStatus = Field(
        ...,
        description="Approval decision: APPROVED or REJECTED",
        examples=[ApprovalStatus.APPROVED],
    )
    remarks: str | None = Field(
        None,
        description="Remarks explaining the decision (MANDATORY if decision is REJECTED)",
        examples=["All lab instruments returned and verified."],
    )


class OfficePendingCount(BaseModel):
    """Pending count for a single office belonging to an officer."""
    department_id: int = Field(..., description="Office department ID", examples=[4])
    department_name: str = Field(..., description="Office department name", examples=["Central Library"])
    pending: int = Field(..., description="Count of pending approvals in this office", examples=[2])


class ProgrammeOption(BaseModel):
    """Degree programme filter option with matching record count."""
    id: int = Field(..., description="Programme ID")
    name: str = Field(..., description="Programme name")
    count: int = Field(..., description="Matching items count in current scope")


class DepartmentQueueQuerySummary(BaseModel):
    """Open HoD query summary attached to a department queue item."""
    id: int = Field(..., description="Query ID")
    message: str = Field(..., description="HoD query message")
    asked_by_name: str = Field(..., description="Name of HoD who sent the query")
    created_at: datetime = Field(..., description="When the query was sent")
    status: HodQueryStatus = Field(..., description="Query status (OPEN)")


class DepartmentQueueItem(BaseModel):
    """Queue entry for department officers reviewing clearances."""
    approval_id: int = Field(..., description="Approval row ID", examples=[10])
    request_id: int = Field(..., description="Parent clearance request ID", examples=[1])
    department_id: int = Field(..., description="Department ID of this approval", examples=[4])
    department_name: str = Field(..., description="Department name of this approval", examples=["Central Library"])
    student_name: str = Field(..., description="Student full name", examples=["Arjun Mehta"])
    registration_number: str = Field(..., description="Student registration number", examples=["DEMO2026001"])
    programme_name: str = Field(..., description="Student enrolled programme", examples=["Bachelor of Technology (B.Tech.) Computer Engineering"])
    declared_subjects: list[str] = Field(default_factory=list, description="Subject codes and names belonging to officer's lab department", examples=[["CSE-L101: Data Structures Lab"]])
    declared_is_hosteller: bool | None = Field(None, description="Student hostel residency declaration (boolean for hostel office, null otherwise)", examples=[True])
    others_note: str | None = Field(None, description="Student note for unmapped/additional facilities (null if office is linked to a declared lab subject)", examples=["Robotics workshop access needed"])
    status: ApprovalStatus = Field(..., description="Approval status", examples=[ApprovalStatus.PENDING])
    submitted_at: datetime = Field(..., description="Request submission timestamp")
    resubmission_count: int = Field(..., description="Number of resubmissions", examples=[0])
    pending_since: datetime | None = Field(None, description="Timestamp when approval entered current PENDING review cycle")
    pending_hours: float | None = Field(None, description="Calendar hours elapsed while PENDING (null once decided)")
    overdue: bool = Field(False, description="True if PENDING longer than OFFICE_RESPONSE_SLA_HOURS")
    open_queries: list[DepartmentQueueQuerySummary] = Field(default_factory=list, description="Open HoD queries on this approval")


class DepartmentQueueResponse(BaseModel):
    """Paginated list of department clearance queue items."""
    items: list[DepartmentQueueItem] = Field(..., description="Pending or reviewed clearances for this department")
    total: int = Field(..., description="Total records matching query filter", examples=[1])
    limit: int = Field(..., description="Page size limit", examples=[50])
    offset: int = Field(..., description="Page offset", examples=[0])
    page: int = Field(1, description="1-indexed page number")
    page_size: int = Field(50, description="Page size used")
    open_query_count: int = Field(0, description="Total open HoD queries across scoped office(s)")
    office_counts: list[OfficePendingCount] = Field(default_factory=list, description="Pending clearance counts across officer's assigned offices")
    programme_options: list[ProgrammeOption] = Field(default_factory=list, description="Degree programmes with item counts in current queue scope")


class HoDQueueItem(BaseModel):
    """Queue entry for Chairperson / HoD reviewing completed departmental clearances."""
    request_id: int = Field(..., description="Clearance request ID", examples=[1])
    student_name: str = Field(..., description="Student full name", examples=["Arjun Mehta"])
    registration_number: str = Field(..., description="Student registration number", examples=["DEMO2026001"])
    programme_id: int | None = Field(None, description="Enrolled academic programme ID")
    programme_name: str = Field(..., description="Enrolled academic course", examples=["Bachelor of Technology (B.Tech.) Computer Engineering"])
    submitted_at: datetime = Field(..., description="Initial submission timestamp")
    status: ClearanceStatus = Field(..., description="Request status (should be HOD_REVIEW)", examples=[ClearanceStatus.HOD_REVIEW])


class HoDQueueResponse(BaseModel):
    """Paginated HoD queue response with programme filter options."""
    items: list[HoDQueueItem] = Field(..., description="Clearance requests awaiting HoD review")
    total: int = Field(..., description="Total matching requests")
    page: int = Field(..., description="1-indexed page number")
    page_size: int = Field(..., description="Page size")
    programme_options: list[ProgrammeOption] = Field(default_factory=list, description="Programmes with counts in current HoD queue scope")


class DepartmentResponse(BaseModel):
    """University department basic metadata."""
    id: int = Field(..., description="Department ID", examples=[1])
    name: str = Field(..., description="Department name", examples=["Central Library"])
    kind: str = Field(..., description="Department kind: academic or service", examples=["service"])
    applicability: str = Field(..., description="Applicability rule", examples=["ALWAYS"])
    description: str | None = Field(None, description="Department description or location")
    category: str = Field(..., description="Computed category: ACADEMIC, UNIVERSITY_OFFICE, HOSTEL, LAB_WORKSHOP, ADDITIONAL_FACILITY", examples=["UNIVERSITY_OFFICE"])
    label: str = Field(..., description="Human-readable category label", examples=["University office"])
    is_active: bool = Field(True, description="Whether department is active")
    has_active_officer: bool = Field(True, description="Whether department has at least one active dealing officer")


class HoDRequestDetailResponse(BaseModel):
    """Full detail view for HoD and Academic Officer review of a student clearance request."""
    request_id: int = Field(..., description="Clearance request ID", examples=[1])
    status: ClearanceStatus = Field(..., description="Overall clearance lifecycle status", examples=[ClearanceStatus.HOD_REVIEW])
    student_name: str = Field(..., description="Student full name", examples=["Arjun Mehta"])
    registration_number: str = Field(..., description="Student registration number", examples=["DEMO2026001"])
    programme_name: str = Field(..., description="Enrolled course", examples=["Bachelor of Technology (B.Tech.) Computer Engineering"])
    academic_department: str | None = Field(None, description="Student's academic department name", examples=["Skill Department of CS/IT"])
    is_hosteller: bool | None = Field(None, description="Hosteller status (declared)", examples=[True])
    declared_is_hosteller: bool | None = Field(None, description="Student hostel residency declaration", examples=[True])
    declared_subjects: list[str] = Field(default_factory=list, description="All declared lab course codes and names", examples=[["CSE-L101: Data Structures Lab"]])
    others_note: str | None = Field(None, description="Special declaration note from student", examples=["Project submitted in Lab-2"])
    submitted_at: datetime = Field(..., description="Initial submission timestamp")
    hod_remarks: str | None = Field(None, description="Previous HoD rejection remarks if any")
    certificate_code: str | None = Field(None, description="Official clearance certificate UUID code if cleared", examples=["c8e54701-d70c-43a4-8490-6ce3b49725f8"])
    approvals: list[DepartmentApprovalItem] = Field(..., description="Full table of all departmental clearance decisions")
    can_add_departments: list[DepartmentResponse] = Field(default_factory=list, description="Offices that can still be added to the request")


AcademicRequestDetailResponse = HoDRequestDetailResponse


class AddOfficeRequest(BaseModel):
    """Payload for staff to add an office to an active clearance request."""
    department_id: int = Field(..., description="ID of department to add", examples=[5])
    reason: str = Field(..., min_length=1, max_length=500, description="Mandatory justification for adding office", examples=["Workshop dues pending"])


class DeclareLabCoursesRequest(BaseModel):
    """Payload for student to declare additional lab subjects."""
    lab_course_ids: list[int] = Field(..., description="List of lab course IDs to declare", examples=[[1, 2]])


class StudentCancelRequest(BaseModel):
    """Optional payload when student cancels request."""
    reason: str | None = Field(None, description="Optional cancellation reason", examples=["Want to re-declare lab subjects"])


class StaffCancelRequest(BaseModel):
    """Payload when department officer or admin cancels request."""
    reason: str = Field(..., min_length=1, max_length=1000, description="Mandatory reason for cancellation", examples=["Student withdrew application"])


class CancelResponse(BaseModel):
    """Response returned upon cancelling a clearance request."""
    detail: str = Field("Clearance request successfully cancelled.", description="Status message")
    request_id: int = Field(..., description="ID of cancelled request")
    status: ClearanceStatus = Field(ClearanceStatus.CANCELLED, description="Updated status")


# ---------------------------------------------------------------------------
# HoD Queries, SLA Monitor, Timeline & Bulk Approval Schemas
# ---------------------------------------------------------------------------


def _validate_query_message_text(v: str) -> str:
    cleaned = (v or "").strip()
    if len(cleaned) < 5 or len(cleaned) > 500:
        raise ValueError("Message must be between 5 and 500 characters.")
    return cleaned


class HodQueryCreateRequest(BaseModel):
    """Payload for HoD to ask an overdue or pending office why a clearance is pending."""
    message: str = Field(..., min_length=5, max_length=500, description="Query message (5 to 500 characters)")

    @field_validator("message")
    @classmethod
    def check_message(cls, v: str) -> str:
        return _validate_query_message_text(v)


class HodQueryReplyRequest(BaseModel):
    """Payload for department officer to reply to an open HoD query."""
    message: str = Field(..., min_length=5, max_length=500, description="Reply message (5 to 500 characters)")

    @field_validator("message")
    @classmethod
    def check_message(cls, v: str) -> str:
        return _validate_query_message_text(v)


class HodQueryItem(BaseModel):
    """Full representation of an HoD query and its optional reply or closure."""
    id: int = Field(..., description="Query ID")
    approval_id: int = Field(..., description="Target approval ID")
    request_id: int = Field(..., description="Parent clearance request ID")
    department_id: int = Field(..., description="Office department ID")
    office_name: str = Field(..., description="Office department name")
    student_name: str = Field(..., description="Student full name")
    registration_number: str = Field(..., description="Student registration number")
    programme_name: str = Field(..., description="Student programme name")
    message: str = Field(..., description="Query message sent by HoD")
    status: HodQueryStatus = Field(..., description="OPEN, ANSWERED, or CLOSED")
    asked_by_name: str = Field(..., description="Name of HoD who created the query")
    reply_message: str | None = Field(None, description="Reply message from office officer")
    replied_by_name: str | None = Field(None, description="Name of officer who replied")
    replied_at: datetime | None = Field(None, description="Reply timestamp")
    closed_at: datetime | None = Field(None, description="Auto-closure timestamp")
    close_reason: str | None = Field(None, description="Closure reason (e.g. 'decided')")
    created_at: datetime = Field(..., description="Query creation timestamp")
    age_hours: float = Field(..., description="Calendar age of query in hours")


class HodQueryListResponse(BaseModel):
    """Paginated list of HoD queries."""
    items: list[HodQueryItem] = Field(..., description="Matching HoD queries")
    total: int = Field(..., description="Total matching queries")
    page: int = Field(1, description="1-indexed page number")
    page_size: int = Field(50, description="Page size")


class MonitorOpenQuerySummary(BaseModel):
    """Latest query summary attached to a pending approval in HoD monitor."""
    id: int = Field(..., description="Query ID")
    status: HodQueryStatus = Field(..., description="Query status")
    message: str = Field(..., description="Query text")
    created_at: datetime = Field(..., description="Query creation timestamp")
    reply_message: str | None = Field(None, description="Officer reply if answered")
    replied_at: datetime | None = Field(None, description="Reply timestamp if answered")


class MonitorPendingApproval(BaseModel):
    """Pending office approval entry inside HoD SLA monitor."""
    approval_id: int = Field(..., description="Approval ID")
    office_id: int = Field(..., description="Office department ID")
    office_name: str = Field(..., description="Office department name")
    category_label: str = Field(..., description="Office category label")
    pending_since: datetime = Field(..., description="Timestamp when approval entered PENDING")
    pending_hours: float = Field(..., description="Calendar hours pending")
    overdue: bool = Field(..., description="Whether pending_hours exceeds SLA")
    officer_names: list[str] = Field(default_factory=list, description="Active dealing officers for this office")
    no_active_officer: bool = Field(..., description="True if no active officer is assigned to this office")
    open_query: MonitorOpenQuerySummary | None = Field(None, description="Open or latest query on this approval")


class MonitorRequestItem(BaseModel):
    """Active student request row inside HoD SLA monitor."""
    request_id: int = Field(..., description="Clearance request ID")
    student_name: str = Field(..., description="Student full name")
    registration_number: str = Field(..., description="Student registration number")
    programme_id: int = Field(..., description="Enrolled programme ID")
    programme_name: str = Field(..., description="Enrolled programme name")
    request_status: ClearanceStatus = Field(..., description="SUBMITTED, ACTION_NEEDED, or HOD_REVIEW")
    submitted_at: datetime = Field(..., description="Request submission timestamp")
    age_hours: float = Field(..., description="Calendar age since submission in hours")
    pending_approvals: list[MonitorPendingApproval] = Field(default_factory=list, description="Currently pending offices on this request")


class MonitorSummaryCounts(BaseModel):
    """Top-level SLA monitor counters for HoD's academic department(s)."""
    requests_waiting_at_offices: int = Field(..., description="Active requests waiting on one or more office approvals")
    overdue_offices: int = Field(..., description="Distinct offices currently holding overdue pending approvals")
    requests_waiting_for_hod: int = Field(..., description="Requests currently awaiting final HoD review")
    offices_with_no_active_officer: int = Field(..., description="Distinct offices holding pending approvals with zero active officers")


class MonitorOfficeStat(BaseModel):
    """Per-office SLA and turnaround metrics scoped to the HoD's students."""
    office_id: int = Field(..., description="Office department ID")
    office_name: str = Field(..., description="Office department name")
    category_label: str = Field(..., description="Office category label")
    pending_count: int = Field(..., description="Current PENDING approval count")
    overdue_count: int = Field(..., description="Current overdue PENDING approval count")
    oldest_pending_hours: float | None = Field(None, description="Hours waited by oldest PENDING approval")
    avg_response_hours: float | None = Field(None, description="Average decision turnaround hours over the last 30 days")
    no_active_officer: bool = Field(..., description="True if this office currently has zero active officers")


class MonitorResponse(BaseModel):
    """Full HoD SLA monitor payload."""
    summary: MonitorSummaryCounts
    office_stats: list[MonitorOfficeStat] = Field(default_factory=list)
    programme_options: list[ProgrammeOption] = Field(default_factory=list)
    items: list[MonitorRequestItem] = Field(default_factory=list)
    total: int = Field(..., description="Total matching requests")
    page: int = Field(..., description="1-indexed page number")
    page_size: int = Field(..., description="Page size")


class TimelineEventItem(BaseModel):
    """Single chronological event on a clearance request timeline."""
    timestamp: datetime = Field(..., description="Event timestamp")
    event_type: str = Field(..., description="Normalized event type identifier")
    label: str = Field(..., description="Human-readable summary of event")
    actor_name: str = Field(..., description="Name of user who performed action or 'recorded by the system'")
    office_id: int | None = Field(None, description="Related office ID if applicable")
    office_name: str | None = Field(None, description="Related office name if applicable")
    remarks: str | None = Field(None, description="Remarks, reason, query message, or reply text")
    details: str | None = Field(None, description="Additional non-sensitive context")


class RequestTimelineResponse(BaseModel):
    """Full chronological audit & lifecycle timeline for a clearance request."""
    request_id: int = Field(..., description="Clearance request ID")
    status: ClearanceStatus = Field(..., description="Current request status")
    events: list[TimelineEventItem] = Field(default_factory=list, description="Chronological list of events")


def _validate_unique_id_list(ids: list[int], label: str) -> list[int]:
    if len(set(ids)) != len(ids):
        raise ValueError(f"{label} must not contain duplicate IDs.")
    return ids


class HodBulkDecisionRequest(BaseModel):
    """Bulk approval payload for HoD (approve only)."""
    request_ids: list[int] = Field(..., min_length=1, max_length=200, description="1 to 200 unique clearance request IDs")
    decision: Literal["APPROVED"] = Field(..., description="Bulk decision (only APPROVED is allowed)")
    remarks: str | None = Field(None, max_length=500, description="Optional remarks")

    @field_validator("request_ids")
    @classmethod
    def check_unique_ids(cls, v: list[int]) -> list[int]:
        return _validate_unique_id_list(v, "request_ids")


class HodBulkDecisionItemResult(BaseModel):
    """Per-request outcome in an HoD bulk approval batch."""
    request_id: int
    outcome: Literal["APPROVED", "SKIPPED"]
    reason: str | None = None


class HodBulkDecisionResponse(BaseModel):
    """Result summary for an HoD bulk approval batch."""
    batch_id: str
    requested: int
    approved: int
    skipped: int
    results: list[HodBulkDecisionItemResult]


class OfficerBulkDecisionRequest(BaseModel):
    """Bulk approval payload for department officers (approve only)."""
    approval_ids: list[int] = Field(..., min_length=1, max_length=200, description="1 to 200 unique approval IDs")
    decision: Literal["APPROVED"] = Field(..., description="Bulk decision (only APPROVED is allowed)")
    remarks: str | None = Field(None, max_length=500, description="Optional remarks")

    @field_validator("approval_ids")
    @classmethod
    def check_unique_ids(cls, v: list[int]) -> list[int]:
        return _validate_unique_id_list(v, "approval_ids")


class OfficerBulkDecisionItemResult(BaseModel):
    """Per-approval outcome in a department officer bulk approval batch."""
    approval_id: int
    outcome: Literal["APPROVED", "SKIPPED"]
    reason: str | None = None


class OfficerBulkDecisionResponse(BaseModel):
    """Result summary for a department officer bulk approval batch."""
    batch_id: str
    requested: int
    approved: int
    skipped: int
    results: list[OfficerBulkDecisionItemResult]


