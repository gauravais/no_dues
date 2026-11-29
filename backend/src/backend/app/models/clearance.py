"""ClearanceRequest and DepartmentApproval models."""
import enum
from datetime import datetime, timezone
from sqlalchemy import (
    Column, Integer, String, Boolean, ForeignKey, Enum as SAEnum,
    DateTime, CheckConstraint, UniqueConstraint, Index, Table, text
)
from sqlalchemy.orm import relationship
from backend.app.core.database import Base


request_lab_courses = Table(
    "request_lab_courses",
    Base.metadata,
    Column("request_id", Integer, ForeignKey("clearance_requests.id", ondelete="CASCADE"), primary_key=True),
    Column("lab_course_id", Integer, ForeignKey("lab_courses.id", ondelete="RESTRICT"), primary_key=True),
)


class ClearanceStatus(str, enum.Enum):
    SUBMITTED = "SUBMITTED"
    ACTION_NEEDED = "ACTION_NEEDED"
    HOD_REVIEW = "HOD_REVIEW"
    CLEARED = "CLEARED"
    REFUND_VERIFIED = "REFUND_VERIFIED"
    CANCELLED = "CANCELLED"


class ApprovalStatus(str, enum.Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class HodQueryStatus(str, enum.Enum):
    OPEN = "OPEN"
    ANSWERED = "ANSWERED"
    CLOSED = "CLOSED"


class ClearanceRequest(Base):
    __tablename__ = "clearance_requests"

    id = Column(Integer, primary_key=True)
    roster_id = Column(Integer, ForeignKey("student_roster.id"), nullable=False)
    status = Column(
        SAEnum(ClearanceStatus, name="clearance_status"), nullable=False,
        default=ClearanceStatus.SUBMITTED
    )
    submitted_at = Column(DateTime(timezone=True), nullable=False,
                          default=lambda: datetime.now(timezone.utc))
    created_at = Column(DateTime(timezone=True), nullable=False,
                        default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False,
                        default=lambda: datetime.now(timezone.utc),
                        onupdate=lambda: datetime.now(timezone.utc))
    hod_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    hod_decided_at = Column(DateTime(timezone=True), nullable=True)
    hod_remarks = Column(String(1000), nullable=True)
    declared_is_hosteller = Column(Boolean, nullable=False, default=False)
    others_note = Column(String(1000), nullable=True)

    __table_args__ = (
        Index("ix_clearance_requests_roster_id", "roster_id"),
        Index("ix_clearance_requests_status", "status"),
        Index(
            "uq_clearance_requests_active_roster",
            "roster_id",
            unique=True,
            postgresql_where=text("status <> 'CANCELLED'"),
        ),
    )

    roster_entry = relationship("StudentRoster", back_populates="clearance_requests")
    hod_user = relationship(
        "User", back_populates="hod_clearances",
        foreign_keys=[hod_user_id]
    )
    approvals = relationship("DepartmentApproval", back_populates="request")
    certificate = relationship("Certificate", back_populates="request", uselist=False)
    refund = relationship("Refund", back_populates="request", uselist=False)
    declared_lab_courses = relationship(
        "LabCourse",
        secondary=request_lab_courses,
        backref="clearance_requests",
    )


class DepartmentApproval(Base):
    __tablename__ = "department_approvals"

    id = Column(Integer, primary_key=True)
    request_id = Column(Integer, ForeignKey("clearance_requests.id"), nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    status = Column(
        SAEnum(ApprovalStatus, name="approval_status"), nullable=False,
        default=ApprovalStatus.PENDING
    )
    remarks = Column(String(1000), nullable=True)
    previous_remarks = Column(String(1000), nullable=True)
    decided_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)
    added_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    added_reason = Column(String(500), nullable=True)
    resubmission_count = Column(Integer, nullable=False, default=0)
    pending_since = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    created_at = Column(DateTime(timezone=True), nullable=False,
                        default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False,
                        default=lambda: datetime.now(timezone.utc),
                        onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("request_id", "department_id", name="uq_approval_request_department"),
        CheckConstraint(
            "status != 'REJECTED' OR (remarks IS NOT NULL AND remarks != '')",
            name="ck_approval_rejected_requires_remarks",
        ),
        Index("ix_department_approvals_request_id", "request_id"),
        Index("ix_department_approvals_department_id", "department_id"),
        Index("ix_department_approvals_status", "status"),
        Index("ix_department_approvals_pending_since", "pending_since"),
    )

    request = relationship("ClearanceRequest", back_populates="approvals")
    department = relationship("Department", back_populates="approvals")
    decided_by_user = relationship(
        "User", back_populates="decided_approvals",
        foreign_keys=[decided_by]
    )
    added_by_user = relationship(
        "User",
        foreign_keys=[added_by_user_id],
    )
    queries = relationship("HodQuery", back_populates="approval")


class HodQuery(Base):
    """Query raised by an Academic HoD to a pending office approval."""
    __tablename__ = "hod_queries"

    id = Column(Integer, primary_key=True)
    approval_id = Column(
        Integer,
        ForeignKey("department_approvals.id", ondelete="CASCADE"),
        nullable=False,
    )
    request_id = Column(
        Integer,
        ForeignKey("clearance_requests.id", ondelete="CASCADE"),
        nullable=False,
    )
    asked_by_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    message = Column(String(500), nullable=False)
    status = Column(
        SAEnum(HodQueryStatus, name="hod_query_status"),
        nullable=False,
        default=HodQueryStatus.OPEN,
    )
    reply_message = Column(String(500), nullable=True)
    replied_by_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    replied_at = Column(DateTime(timezone=True), nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)
    close_reason = Column(String(100), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    __table_args__ = (
        Index("ix_hod_queries_approval_id", "approval_id"),
        Index("ix_hod_queries_request_id", "request_id"),
        Index("ix_hod_queries_asked_by_user_id", "asked_by_user_id"),
        Index("ix_hod_queries_status", "status"),
        Index("ix_hod_queries_created_at", "created_at"),
        Index(
            "uq_hod_queries_open_approval",
            "approval_id",
            unique=True,
            postgresql_where=text("status = 'OPEN'"),
        ),
    )

    approval = relationship("DepartmentApproval", back_populates="queries")
    request = relationship("ClearanceRequest")
    asked_by_user = relationship("User", foreign_keys=[asked_by_user_id])
    replied_by_user = relationship("User", foreign_keys=[replied_by_user_id])
