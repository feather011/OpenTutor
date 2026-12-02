"""CSV import metadata and knowledge-node links for the question bank.

Revision ID: 0021_question_bank_import
Revises: 0020_question_bank

Existing items are assessment-collected snapshots. Imported items have no original
answer, so those columns become nullable. Every item gets a content fingerprint
(backfilled here) used to skip duplicates during CSV import; imported rows also
carry a project-scoped import fingerprint with a unique constraint.

Downgrade is refused while imported items exist: the older schema required a
non-null original answer, and silently deleting imported data is not acceptable.
"""

from __future__ import annotations

import json

import sqlalchemy as sa
from alembic import op

from app.domain.question_fingerprint import content_fingerprint

revision = "0021_question_bank_import"
down_revision = "0020_question_bank"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("question_bank_items") as batch:
        batch.add_column(
            sa.Column(
                "origin",
                sa.String(length=20),
                nullable=False,
                server_default="assessment",
            )
        )
        batch.add_column(sa.Column("content_fingerprint", sa.String(length=64), nullable=True))
        batch.add_column(sa.Column("import_fingerprint", sa.String(length=64), nullable=True))
        batch.alter_column("original_selected_index", existing_type=sa.Integer(), nullable=True)
        batch.alter_column(
            "original_answered_at",
            existing_type=sa.DateTime(timezone=True),
            nullable=True,
        )
        batch.create_unique_constraint(
            "uq_question_bank_items_import_fingerprint",
            ["user_id", "project_id", "import_fingerprint"],
        )
        batch.create_index(
            "ix_question_bank_items_content",
            ["user_id", "project_id", "content_fingerprint"],
        )

    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT id, prompt, options, correct_index FROM question_bank_items "
            "WHERE content_fingerprint IS NULL"
        )
    ).mappings()
    for row in rows:
        options = row["options"]
        if isinstance(options, str):
            options = json.loads(options)
        fingerprint = content_fingerprint(
            row["prompt"], list(options or ()), int(row["correct_index"])
        )
        bind.execute(
            sa.text(
                "UPDATE question_bank_items SET content_fingerprint = :fingerprint WHERE id = :id"
            ),
            {"fingerprint": fingerprint, "id": row["id"]},
        )

    op.create_table(
        "question_bank_item_nodes",
        sa.Column(
            "bank_item_id",
            sa.String(length=36),
            sa.ForeignKey(
                "question_bank_items.id",
                name="fk_question_bank_item_nodes_item_id",
                ondelete="CASCADE",
            ),
            primary_key=True,
        ),
        sa.Column(
            "node_id",
            sa.String(length=36),
            sa.ForeignKey(
                "knowledge_nodes.id",
                name="fk_question_bank_item_nodes_node_id",
                ondelete="CASCADE",
            ),
            primary_key=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_question_bank_item_nodes_node", "question_bank_item_nodes", ["node_id"])


def downgrade() -> None:
    bind = op.get_bind()
    imported = bind.execute(
        sa.text("SELECT COUNT(*) FROM question_bank_items WHERE origin = 'import'")
    ).scalar_one()
    if imported:
        raise RuntimeError(f"存在 {imported} 道导入题，无法降级到 0020；请先导出或删除这些题目。")

    op.drop_index("ix_question_bank_item_nodes_node", table_name="question_bank_item_nodes")
    op.drop_table("question_bank_item_nodes")

    with op.batch_alter_table("question_bank_items") as batch:
        batch.drop_index("ix_question_bank_items_content")
        batch.drop_constraint("uq_question_bank_items_import_fingerprint", type_="unique")
        batch.drop_column("import_fingerprint")
        batch.drop_column("content_fingerprint")
        batch.drop_column("origin")
        batch.alter_column("original_selected_index", existing_type=sa.Integer(), nullable=False)
        batch.alter_column(
            "original_answered_at",
            existing_type=sa.DateTime(timezone=True),
            nullable=False,
        )
