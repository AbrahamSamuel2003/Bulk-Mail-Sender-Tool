import csv
import io
import json
import uuid
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.campaign import Campaign, CampaignImport
from app.models.email_record import EmailRecord
from app.models.enums import EmailStage, LeadStage, LeadStatus, SendStatus
from app.models.lead import Lead
from app.models.suppression import SuppressionList
from app.services.ai_service import parse_raw_emails_to_leads
from app.services.dns_service import verify_email_domain_dns
from app.services.excel_service import (
    EMAIL_REGEX,
    preview_spreadsheet,
    read_spreadsheet_rows,
    validate_and_map_rows,
)

router = APIRouter(prefix="/campaigns/{campaign_id}/imports", tags=["Imports"])
lead_builder_router = APIRouter(prefix="/imports", tags=["AI Lead Builder"])

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


def _get_campaign_or_404(db: Session, campaign_id: uuid.UUID) -> Campaign:
    campaign = db.get(Campaign, campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    return campaign


@router.post("/preview")
async def preview_import(
    campaign_id: uuid.UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    """Read uploaded .xlsx or .csv and return detected columns + sample rows."""
    _get_campaign_or_404(db, campaign_id)
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename.")

    contents = await file.read()
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds 10 MB limit.")

    try:
        return preview_spreadsheet(contents, file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/commit")
async def commit_import(
    campaign_id: uuid.UUID,
    file: UploadFile = File(...),
    column_mapping: str = Form(...),
    default_subject: str | None = Form(None),
    db: Session = Depends(get_db),
) -> dict:
    """Validate mapped rows and insert valid leads + initial draft email_records."""
    _get_campaign_or_404(db, campaign_id)
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename.")

    try:
        mapping = json.loads(column_mapping)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="Invalid column_mapping JSON.") from exc

    clean_default_subject = (default_subject or "").strip()
    required_keys = {"practice_name", "email", "body"}
    if not clean_default_subject:
        required_keys.add("subject")
    missing_keys = [k for k in sorted(required_keys) if not mapping.get(k)]
    if missing_keys:
        raise HTTPException(
            status_code=400,
            detail=f"Missing required column mappings: {', '.join(missing_keys)}",
        )

    contents = await file.read()
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds 10 MB limit.")

    try:
        _, rows = read_spreadsheet_rows(contents, file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    existing_emails = set(
        db.scalars(select(Lead.email).where(Lead.campaign_id == campaign_id)).all()
    )
    suppressed_emails = set(db.scalars(select(SuppressionList.email)).all())

    valid_rows, invalid_rows = validate_and_map_rows(
        rows=rows,
        column_mapping=mapping,
        existing_campaign_emails=existing_emails,
        suppressed_emails=suppressed_emails,
        default_subject=clean_default_subject,
    )

    for row in valid_rows:
        lead = Lead(
            campaign_id=campaign_id,
            practice_name=row["practice_name"],
            contact_name=row["contact_name"],
            email=row["email"],
            current_stage=LeadStage.NEW,
            status=LeadStatus.ACTIVE,
        )
        db.add(lead)
        db.flush()

        draft = EmailRecord(
            lead_id=lead.id,
            campaign_id=campaign_id,
            stage=EmailStage.INITIAL,
            subject=row["subject"],
            body=row["body"],
            ai_generated=False,
            send_status=SendStatus.DRAFT,
        )
        db.add(draft)

    import_log = CampaignImport(
        campaign_id=campaign_id,
        filename=file.filename,
        total_rows=len(rows),
        imported_rows=len(valid_rows),
        invalid_rows=len(invalid_rows),
        column_mapping=mapping,
        error_report=invalid_rows,
    )
    db.add(import_log)
    db.commit()

    return {
        "total_rows": len(rows),
        "imported_count": len(valid_rows),
        "invalid_count": len(invalid_rows),
        "invalid_rows": invalid_rows,
    }


class AIParseRequest(BaseModel):
    raw_text: str
    campaign_id: uuid.UUID | None = None
    check_dns: bool = True


class LeadRowInput(BaseModel):
    practice_name: str
    contact_name: str | None = None
    email: str
    subject: str
    body: str


class AIExportRequest(BaseModel):
    format: str = "xlsx"  # xlsx | csv
    rows: list[LeadRowInput]


class AICommitRequest(BaseModel):
    campaign_id: uuid.UUID
    rows: list[LeadRowInput]


@lead_builder_router.post("/ai-parse")
def ai_parse_leads(payload: AIParseRequest, db: Session = Depends(get_db)) -> dict:
    """Use Gemini (or Groq fallback) to structure raw text and validate email/DNS/suppression."""
    if not payload.raw_text.strip():
        raise HTTPException(status_code=400, detail="Paste raw email content to parse.")

    try:
        extracted, model_used = parse_raw_emails_to_leads(payload.raw_text)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    existing_emails: set[str] = set()
    if payload.campaign_id:
        existing_emails = {
            e.lower()
            for e in db.scalars(
                select(Lead.email).where(Lead.campaign_id == payload.campaign_id)
            ).all()
        }
    suppressed_emails = {e.lower() for e in db.scalars(select(SuppressionList.email)).all()}

    seen_in_paste: set[str] = set()
    items: list[dict] = []
    valid_count = 0
    invalid_count = 0

    for idx, row in enumerate(extracted, start=1):
        email = row["email"].strip().lower()
        reasons: list[str] = []
        if not row["practice_name"]:
            reasons.append("Missing practice/company name")
        if not email:
            reasons.append("Missing email address")
        elif not EMAIL_REGEX.match(email):
            reasons.append("Invalid email format")
        if not row["subject"]:
            reasons.append("Missing subject")
        if not row["body"]:
            reasons.append("Missing email body")

        if email:
            if email in seen_in_paste:
                reasons.append("Duplicate email in pasted text")
            elif email in existing_emails:
                reasons.append("Already exists in selected campaign")
            elif email in suppressed_emails:
                reasons.append("Email is in Suppressed list")
            elif payload.check_dns and EMAIL_REGEX.match(email):
                dns_ok, dns_msg = verify_email_domain_dns(email)
                if not dns_ok:
                    reasons.append(dns_msg)

        is_valid = len(reasons) == 0
        if is_valid:
            seen_in_paste.add(email)
            valid_count += 1
        else:
            invalid_count += 1

        items.append(
            {
                "row_number": idx,
                "practice_name": row["practice_name"],
                "contact_name": row["contact_name"],
                "email": email,
                "subject": row["subject"],
                "body": row["body"],
                "valid": is_valid,
                "reasons": reasons,
            }
        )

    return {
        "model": model_used,
        "total": len(items),
        "valid_count": valid_count,
        "invalid_count": invalid_count,
        "items": items,
    }


@lead_builder_router.post("/export")
def export_leads_file(payload: AIExportRequest) -> StreamingResponse:
    """Export structured leads to a downloadable .xlsx or .csv file."""
    if not payload.rows:
        raise HTTPException(status_code=400, detail="No rows to export.")

    headers = ["Practice Name", "Contact Person", "Email", "Subject", "Email Body"]
    fmt = payload.format.lower().strip()

    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(headers)
        for r in payload.rows:
            writer.writerow([r.practice_name, r.contact_name or "", r.email, r.subject, r.body])
        data_bytes = buf.getvalue().encode("utf-8-sig")
        return StreamingResponse(
            io.BytesIO(data_bytes),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="outreach_leads.csv"'},
        )

    wb = Workbook()
    ws = wb.active
    ws.title = "Leads"
    ws.append(headers)
    for r in payload.rows:
        ws.append([r.practice_name, r.contact_name or "", r.email, r.subject, r.body])
    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="outreach_leads.xlsx"'},
    )


@lead_builder_router.post("/ai-commit")
def ai_commit_leads(payload: AICommitRequest, db: Session = Depends(get_db)) -> dict:
    """Import validated AI-parsed leads directly into a campaign."""
    _get_campaign_or_404(db, payload.campaign_id)
    existing_emails = {
        e.lower()
        for e in db.scalars(
            select(Lead.email).where(Lead.campaign_id == payload.campaign_id)
        ).all()
    }
    suppressed_emails = {e.lower() for e in db.scalars(select(SuppressionList.email)).all()}

    raw_dicts = [
        {
            "practice_name": r.practice_name,
            "contact_name": r.contact_name or "",
            "email": r.email,
            "subject": r.subject,
            "body": r.body,
        }
        for r in payload.rows
    ]
    mapping = {
        "practice_name": "practice_name",
        "contact_name": "contact_name",
        "email": "email",
        "subject": "subject",
        "body": "body",
    }
    valid_rows, invalid_rows = validate_and_map_rows(
        rows=raw_dicts,
        column_mapping=mapping,
        existing_campaign_emails=existing_emails,
        suppressed_emails=suppressed_emails,
    )

    for row in valid_rows:
        lead = Lead(
            campaign_id=payload.campaign_id,
            practice_name=row["practice_name"],
            contact_name=row["contact_name"],
            email=row["email"],
            current_stage=LeadStage.NEW,
            status=LeadStatus.ACTIVE,
        )
        db.add(lead)
        db.flush()

        db.add(
            EmailRecord(
                lead_id=lead.id,
                campaign_id=payload.campaign_id,
                stage=EmailStage.INITIAL,
                subject=row["subject"],
                body=row["body"],
                ai_generated=True,
                send_status=SendStatus.DRAFT,
            )
        )

    db.add(
        CampaignImport(
            campaign_id=payload.campaign_id,
            filename="ai_lead_builder",
            total_rows=len(raw_dicts),
            imported_rows=len(valid_rows),
            invalid_rows=len(invalid_rows),
            column_mapping=mapping,
            error_report=invalid_rows,
        )
    )
    db.commit()

    return {
        "total_rows": len(raw_dicts),
        "imported_count": len(valid_rows),
        "invalid_count": len(invalid_rows),
        "invalid_rows": invalid_rows,
    }

