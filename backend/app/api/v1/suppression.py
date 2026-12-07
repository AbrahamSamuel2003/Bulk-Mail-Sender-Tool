from datetime import datetime, timedelta, timezone
import json
import random
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.campaign import Campaign
from app.models.email_record import EmailRecord
from app.models.enums import CampaignStatus, EmailStage, JobStatus, LeadStatus, SendStatus, SuppressionReason
from app.models.lead import Lead
from app.models.sending import SendingJob
from app.models.settings import ApplicationSettings
from app.models.suppression import SuppressionList
from app.workers.sending_tasks import dispatch_due_jobs

router = APIRouter(prefix="/suppression", tags=["Suppression"])


class SuppressionCreate(BaseModel):
    email: str
    reason: SuppressionReason = SuppressionReason.MANUAL
    notes: str | None = None


class SuppressionRetryRequest(BaseModel):
    suppression_ids: list[uuid.UUID] | None = None
    retry_all: bool = False


def _serialize_suppression(r: SuppressionList) -> dict:
    details: dict | None = None
    display_notes = r.notes
    if r.notes and r.notes.lstrip().startswith("{"):
        try:
            parsed = json.loads(r.notes)
            if isinstance(parsed, dict):
                details = parsed
                display_notes = parsed.get("error") or r.notes
        except json.JSONDecodeError:
            pass

    return {
        "id": str(r.id),
        "email": r.email,
        "reason": r.reason.value,
        "notes": display_notes,
        "details": details,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


@router.get("")
def list_suppressed(
    search: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(SuppressionList)
    if search:
        stmt = stmt.where(SuppressionList.email.ilike(f"%{search.strip()}%"))
    rows = db.scalars(stmt.order_by(SuppressionList.created_at.desc())).all()
    return [_serialize_suppression(r) for r in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def add_suppressed(payload: SuppressionCreate, db: Session = Depends(get_db)) -> dict:
    normalized = payload.email.strip().lower()
    existing = db.execute(
        select(SuppressionList).where(SuppressionList.email == normalized)
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail="Email is already in suppression list.")

    item = SuppressionList(
        email=normalized,
        reason=payload.reason,
        notes=payload.notes,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {
        "id": str(item.id),
        "email": item.email,
        "reason": item.reason.value,
        "notes": item.notes,
    }


@router.delete("/{suppression_id}")
def remove_suppressed(suppression_id: uuid.UUID, db: Session = Depends(get_db)) -> dict:
    item = db.get(SuppressionList, suppression_id)
    if not item:
        raise HTTPException(status_code=404, detail="Suppression entry not found.")
    db.delete(item)
    db.commit()
    return {"deleted": True}


@router.post("/retry")
def retry_suppressed(
    payload: SuppressionRetryRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict:
    """Remove selected (or all) suppressed entries, reactivate their leads, and re-queue failed emails."""
    if payload.retry_all:
        items = db.scalars(select(SuppressionList)).all()
    elif payload.suppression_ids:
        items = db.scalars(
            select(SuppressionList).where(SuppressionList.id.in_(payload.suppression_ids))
        ).all()
    else:
        raise HTTPException(status_code=400, detail="Select suppressed recipients or choose retry_all.")

    app_settings = db.execute(select(ApplicationSettings)).scalar_one_or_none()
    delay_email_sec = app_settings.delay_between_emails_sec if app_settings else 10
    now = datetime.now(timezone.utc)

    retried_count = 0
    queued_count = 0

    for item in items:
        details: dict = {}
        if item.notes and item.notes.lstrip().startswith("{"):
            try:
                parsed = json.loads(item.notes)
                if isinstance(parsed, dict):
                    details = parsed
            except json.JSONDecodeError:
                pass

        campaign_id_str = details.get("campaign_id")
        stage_str = details.get("stage")

        lead_stmt = select(Lead).where(func.lower(Lead.email) == item.email.lower())
        if campaign_id_str:
            try:
                lead_stmt = lead_stmt.where(Lead.campaign_id == uuid.UUID(str(campaign_id_str)))
            except ValueError:
                pass
        matched_leads = db.scalars(lead_stmt.order_by(Lead.created_at.desc())).all()

        for lead in matched_leads:
            if lead.status == LeadStatus.BOUNCED:
                lead.status = LeadStatus.ACTIVE

        target_lead = matched_leads[0] if matched_leads else None
        if target_lead:
            campaign = db.get(Campaign, target_lead.campaign_id)
            if campaign and campaign.status == CampaignStatus.ACTIVE:
                rec_stmt = select(EmailRecord).where(EmailRecord.lead_id == target_lead.id)
                if stage_str:
                    try:
                        rec_stmt = rec_stmt.where(EmailRecord.stage == EmailStage(stage_str))
                    except ValueError:
                        pass
                else:
                    rec_stmt = rec_stmt.where(EmailRecord.send_status == SendStatus.FAILED)

                record = db.scalars(rec_stmt.order_by(EmailRecord.created_at.desc())).first()
                if record and record.send_status != SendStatus.SENT:
                    jitter = random.randint(0, 5) if queued_count > 0 else 0
                    scheduled_at = now + timedelta(seconds=(queued_count * delay_email_sec) + jitter)
                    record.send_status = SendStatus.QUEUED
                    existing_job = db.execute(
                        select(SendingJob).where(SendingJob.email_record_id == record.id)
                    ).scalar_one_or_none()
                    if existing_job:
                        existing_job.status = JobStatus.PENDING
                        existing_job.scheduled_at = scheduled_at
                        existing_job.last_error = None
                    else:
                        db.add(
                            SendingJob(
                                email_record_id=record.id,
                                scheduled_at=scheduled_at,
                                status=JobStatus.PENDING,
                            )
                        )
                    queued_count += 1

        db.delete(item)
        retried_count += 1

    db.commit()
    if queued_count > 0:
        background_tasks.add_task(dispatch_due_jobs)

    return {"retried_count": retried_count, "queued_count": queued_count}

