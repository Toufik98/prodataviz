"""
Runs the visitors' SQL: read-only, one statement, bounded in time, size and number.

SQLite enforces the rules (see sandbox_child.py), so the text of a query is not searched for
forbidden words: REPLACE() or a value containing "delete" are fine. Each query gets a process:
SQLite cannot be stopped in the middle of a large sort, or while it prepares a query.
"""
import json
import re
import subprocess
import sys
from contextlib import closing, contextmanager
from functools import cache
from pathlib import Path
from threading import BoundedSemaphore

from fastapi import HTTPException

from .database import DATABASE_PATH
from .sandbox_child import open_readonly, query

MAX_RUNNING = 2    # at once, in this process: the Dockerfile starts a single worker
TIME_LIMIT = 2.0   # seconds
MAX_SQL = 10_000   # characters

MESSAGES = {
    "empty": ("Requête vide.", "Empty query."),
    "too_long": (f"Requête trop longue : {MAX_SQL} caractères au maximum.", f"Query too long: {MAX_SQL} characters at most."),
    "select_only": ("Seules les requêtes SELECT (ou WITH ... SELECT) sont autorisées.", "Only SELECT (or WITH ... SELECT) queries are allowed."),
    "one_statement": ("Une seule instruction à la fois.", "One statement at a time."),
    "denied": ("Lecture seule : cette opération n'est pas autorisée.", "Read-only: this operation is not allowed."),
    "timeout": (f"Requête arrêtée après {TIME_LIMIT:g} secondes. Ajoutez un filtre ou vérifiez les jointures.", f"Query stopped after {TIME_LIMIT:g} seconds. Add a filter or check the joins."),
    "too_big": ("Une valeur du résultat est trop longue.", "A value in the result is too long."),
    "memory": ("Requête arrêtée : elle demande trop de mémoire.", "Query stopped: it needs too much memory."),
    "busy": ("Trop de requêtes en cours. Réessayez dans quelques secondes.", "Too many queries running. Try again in a few seconds."),
    "sql": ("Erreur SQL : ", "SQL error: "),
}

_slots = BoundedSemaphore(MAX_RUNNING)


def _uri() -> str:
    return f"{Path(DATABASE_PATH).resolve().as_uri()}?mode=ro"


def refuse(key: str, lang: str, text: str = "") -> HTTPException:
    message = MESSAGES[key][lang == "en"] + text
    return HTTPException(503, message, {"Retry-After": "2"}) if key == "busy" else HTTPException(400, message)


@contextmanager
def _slot(lang: str):
    """Never waits: waiting requests would use up the threads of the rest of the API."""
    if not _slots.acquire(blocking=False):
        raise refuse("busy", lang)
    try:
        yield
    finally:
        _slots.release()


def clean(sql: str, lang: str) -> str:
    """The query without its comments, once it looks like a SELECT. Strings and quoted names are kept."""
    if len(sql) > MAX_SQL:
        raise refuse("too_long", lang)
    sql = re.sub(r"""('[^']*'|"[^"]*"|`[^`]*`|\[[^\]]*\])|--[^\n]*|/\*.*?(?:\*/|\Z)""",
                 lambda m: m[1] or " ", sql, flags=re.DOTALL).strip()
    if not sql:
        raise refuse("empty", lang)
    if not re.match(r"(SELECT|WITH|EXPLAIN)\b", sql, re.IGNORECASE):
        raise refuse("select_only", lang)
    return sql


def run(sql: str, lang: str, max_rows: int = 1000, plan: bool = False) -> dict:
    """Runs a cleaned query: columns, rows, truncated, ms, steps, and its plan if asked for."""
    with _slot(lang):
        try:
            child = subprocess.run(
                [sys.executable, "-I", "-S", Path(__file__).with_name("sandbox_child.py"),
                 _uri()],
                input=json.dumps({"sql": sql, "max_rows": max_rows, "plan": plan}).encode(),
                capture_output=True, timeout=TIME_LIMIT,
            )
        except subprocess.TimeoutExpired:
            raise refuse("timeout", lang)
    # Killed by the memory limit, the child may not have been able to answer.
    answer = json.loads(child.stdout or '{"error": "memory"}')
    if "error" in answer:
        raise refuse(answer["error"], lang, answer.get("text", ""))
    return answer


@cache
def steps_of(sql: str) -> int:
    """The work of one of our own queries, measured once, as the one of a visitor."""
    with closing(open_readonly(_uri())) as connection:
        return query(connection, sql, 5000)["steps"]
