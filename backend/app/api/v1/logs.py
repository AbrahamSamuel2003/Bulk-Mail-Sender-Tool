from fastapi import APIRouter, Query

from app.core.log_buffer import log_buffer, query_logs

router = APIRouter(tags=["Logs"])


@router.get("/logs")
def get_server_logs(
    level: str = Query(default="ALL"),
    source: str = Query(default="ALL"),
    search: str = Query(default=""),
    include_polling: bool = Query(default=False),
    limit: int = Query(default=200, ge=1, le=500),
) -> dict:
    """Return recent buffered server and background worker logs."""
    return query_logs(
        level=level,
        source=source,
        search=search,
        include_polling=include_polling,
        limit=limit,
    )


@router.delete("/logs")
def clear_server_logs() -> dict:
    """Clear the in-memory server log buffer."""
    log_buffer.clear()
    return {"cleared": True}

