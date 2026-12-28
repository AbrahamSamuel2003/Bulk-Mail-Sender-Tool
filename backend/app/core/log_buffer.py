from collections import deque
from datetime import datetime, timezone
import logging
import threading
from typing import Any


class InMemoryLogBuffer(logging.Handler):
    """Thread-safe ring buffer capturing recent application and Uvicorn logs."""

    def __init__(self, maxlen: int = 1000) -> None:
        super().__init__()
        self._lock = threading.Lock()
        self._entries: deque[dict[str, Any]] = deque(maxlen=maxlen)
        self._seq = 0
        self.setFormatter(logging.Formatter("%(message)s"))

    def emit(self, record: logging.LogRecord) -> None:
        try:
            msg = self.format(record)
            ts = datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat()
            level = record.levelname.upper()
            if level == "WARN":
                level = "WARNING"
            with self._lock:
                self._seq += 1
                self._entries.append(
                    {
                        "id": self._seq,
                        "timestamp": ts,
                        "level": level,
                        "logger": record.name,
                        "message": msg,
                    }
                )
        except Exception:
            self.handleError(record)

    def snapshot(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._entries)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


log_buffer = InMemoryLogBuffer(maxlen=1000)


def _is_polling_access_log(entry: dict[str, Any]) -> bool:
    """Return True for noisy 2xx/3xx GET /api polling lines."""
    if entry.get("logger") != "uvicorn.access":
        return False
    msg = entry.get("message", "")
    if '"GET /api/' not in msg:
        return False
    return '" 200 ' in msg or '" 304 ' in msg or msg.endswith('" 200') or msg.endswith('" 304')


def _matches_source(entry: dict[str, Any], source: str) -> bool:
    norm = (source or "ALL").strip().upper()
    if norm == "ALL":
        return True
    logger_name = entry.get("logger", "")
    if norm == "WORKERS":
        return logger_name.startswith("app.workers") or logger_name.startswith("app.services")
    if norm == "HTTP":
        return logger_name.startswith("uvicorn") or logger_name == "app.http"
    if norm == "AI":
        return (
            logger_name.startswith("httpx")
            or "groq" in logger_name.lower()
            or "gemini" in logger_name.lower()
            or "ai_service" in logger_name.lower()
        )
    return True


def query_logs(
    *,
    level: str = "ALL",
    source: str = "ALL",
    search: str = "",
    include_polling: bool = False,
    limit: int = 200,
) -> dict[str, Any]:
    """Filter buffered log entries and compute level counts."""
    entries = log_buffer.snapshot()
    total_buffered = len(entries)

    if not include_polling:
        entries = [e for e in entries if not _is_polling_access_log(e)]

    entries = [e for e in entries if _matches_source(e, source)]

    counts = {
        "total": len(entries),
        "error": sum(1 for e in entries if e["level"] in ("ERROR", "CRITICAL")),
        "warning": sum(1 for e in entries if e["level"] == "WARNING"),
        "info": sum(1 for e in entries if e["level"] == "INFO"),
    }

    norm_level = (level or "ALL").strip().upper()
    if norm_level == "ERROR":
        entries = [e for e in entries if e["level"] in ("ERROR", "CRITICAL")]
    elif norm_level in ("WARNING", "INFO"):
        entries = [e for e in entries if e["level"] == norm_level]

    needle = (search or "").strip().lower()
    if needle:
        entries = [
            e
            for e in entries
            if needle in e["message"].lower() or needle in e["logger"].lower()
        ]

    clamped_limit = max(1, min(limit, 500))
    # Return newest entries first for immediate visibility in the UI
    items = list(reversed(entries[-clamped_limit:]))
    return {
        "items": items,
        "counts": counts,
        "total_buffered": total_buffered,
    }


def install_log_buffer() -> None:
    """Attach log_buffer to root and Uvicorn loggers without duplicating handlers."""
    root = logging.getLogger()
    if root.level == logging.NOTSET or root.level > logging.INFO:
        root.setLevel(logging.INFO)
    if log_buffer not in root.handlers:
        root.addHandler(log_buffer)

    for logger_name in ("uvicorn", "uvicorn.error", "uvicorn.access", "app"):
        target = logging.getLogger(logger_name)
        if not target.propagate and log_buffer not in target.handlers:
            target.addHandler(log_buffer)

