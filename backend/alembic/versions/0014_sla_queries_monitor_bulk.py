"""sla_queries_monitor_bulk

Revision ID: 0014_sla_queries_monitor_bulk
Revises: 0013_complete_refund_loop
Create Date: 2026-11-29

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "0014_sla_queries_monitor_bulk"
down_revision = "0013_complete_refund_loop"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()

    # 1. Add department_approvals.pending_since nullable first for safe backfill
    op.add_column(
        "department_approvals",
        sa.Column("pending_since", sa.DateTime(timezone=True), nullable=True),
    )

    # 2. Backfill existing rows:
    #    - PENDING rows: updated_at when resubmission_count > 0 else created_at
    #    - decided rows (APPROVED / REJECTED): created_at
    bind.execute(
        sa.text(
            """
            UPDATE department_approvals
            SET pending_since = CASE
                WHEN status = 'PENDING' AND resubmission_count > 0 THEN updated_at
                ELSE created_at
            END
            WHERE pending_since IS NULL;
            """
        )
    )

    # 3. Enforce NOT NULL and index on pending_since
    op.alter_column("department_approvals", "pending_since", nullable=False)
    op.create_index(
        "ix_department_approvals_pending_since",
        "department_approvals",
        ["pending_since"],
    )

    # 4. Create hod_queries table (and hod_query_status enum)
    op.create_table(
        "hod_queries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("approval_id", sa.Integer(), nullable=False),
        sa.Column("request_id", sa.Integer(), nullable=False),
        sa.Column("asked_by_user_id", sa.Integer(), nullable=False),
        sa.Column("message", sa.String(length=500), nullable=False),
        sa.Column(
            "status",
            sa.Enum("OPEN", "ANSWERED", "CLOSED", name="hod_query_status"),
            nullable=False,
        ),
        sa.Column("reply_message", sa.String(length=500), nullable=True),
        sa.Column("replied_by_user_id", sa.Integer(), nullable=True),
        sa.Column("replied_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("close_reason", sa.String(length=100), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["approval_id"], ["department_approvals.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["request_id"], ["clearance_requests.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["asked_by_user_id"], ["users.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["replied_by_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_index("ix_hod_queries_approval_id", "hod_queries", ["approval_id"])
    op.create_index("ix_hod_queries_request_id", "hod_queries", ["request_id"])
    op.create_index("ix_hod_queries_asked_by_user_id", "hod_queries", ["asked_by_user_id"])
    op.create_index("ix_hod_queries_status", "hod_queries", ["status"])
    op.create_index("ix_hod_queries_created_at", "hod_queries", ["created_at"])
    op.create_index(
        "uq_hod_queries_open_approval",
        "hod_queries",
        ["approval_id"],
        unique=True,
        postgresql_where=sa.text("status = 'OPEN'"),
    )


def downgrade() -> None:
    bind = op.get_bind()

    op.drop_index("uq_hod_queries_open_approval", table_name="hod_queries")
    op.drop_index("ix_hod_queries_created_at", table_name="hod_queries")
    op.drop_index("ix_hod_queries_status", table_name="hod_queries")
    op.drop_index("ix_hod_queries_asked_by_user_id", table_name="hod_queries")
    op.drop_index("ix_hod_queries_request_id", table_name="hod_queries")
    op.drop_index("ix_hod_queries_approval_id", table_name="hod_queries")
    op.drop_table("hod_queries")

    if bind.dialect.name == "postgresql":
        sa.Enum(name="hod_query_status").drop(bind, checkfirst=True)

    op.drop_index("ix_department_approvals_pending_since", table_name="department_approvals")
    op.drop_column("department_approvals", "pending_since")
