"""Allow multiple sending accounts and per-campaign sender selection.

Revision ID: 0002_multi_sender_accounts
Revises: 0001_initial_schema
Create Date: 2026-12-04
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002_multi_sender_accounts"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE oauth_accounts DROP CONSTRAINT IF EXISTS oauth_accounts_provider_key"
    )
    op.create_unique_constraint(
        "uq_oauth_accounts_provider_email", "oauth_accounts", ["provider", "email"]
    )
    op.add_column(
        "campaigns",
        sa.Column(
            "sender_account_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("oauth_accounts.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("campaigns", "sender_account_id")
    op.drop_constraint("uq_oauth_accounts_provider_email", "oauth_accounts", type_="unique")
    op.create_unique_constraint("oauth_accounts_provider_key", "oauth_accounts", ["provider"])

