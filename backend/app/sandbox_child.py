"""
One visitor query, in a process of its own that sandbox.py kills when time is up.

Standard library only: started for each query, it must start fast.
Usage: python sandbox_child.py <database URI>, request as JSON on stdin, answer as JSON on stdout.
"""
import json
import math
import os
import resource
import sqlite3
import sys
import time

MAX_CELL = 100_000               # bytes
MAX_RESULT = 1_000_000           # characters of JSON
MAX_MEMORY = 160 * 1024 ** 2     # bytes: two queries and the API fit in the 512 MB of the container
MAX_CPU = 3                      # seconds, in case the parent died before killing us
STEPS = 100                      # SQLite instructions between two counts

READ_PRAGMAS = {"table_info", "table_xinfo", "table_list", "index_list", "index_info", "index_xinfo", "foreign_key_list"}
FILE_FUNCTIONS = {"load_extension", "readfile", "writefile", "edit", "fts3_tokenizer"}


def authorize(action, arg1, arg2, _database, _trigger):
    """Everything is refused except reading. ATTACH, writes and settings never get through."""
    if action in (sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_RECURSIVE):
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_FUNCTION and arg2.lower() not in FILE_FUNCTIONS:
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_PRAGMA and arg1.lower() in READ_PRAGMAS:
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


def open_readonly(uri: str) -> sqlite3.Connection:
    connection = sqlite3.connect(uri, uri=True)
    connection.execute("PRAGMA temp_store = MEMORY")  # no temporary file: sorts count as memory
    connection.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, MAX_CELL)
    connection.text_factory = lambda b: b.decode("utf-8", "replace")
    connection.set_authorizer(authorize)
    return connection


def cell(value):
    """What JSON cannot carry becomes text."""
    if isinstance(value, bytes):
        return f"x'{value.hex()}'"
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    return value


def unique(names: list) -> list:
    """Rows are sent as objects, so a repeated column name gets a number: nom, nom_2."""
    result = []
    for name in names:
        candidate, n = name, 1
        while candidate in result:
            n += 1
            candidate = f"{name}_{n}"
        result.append(candidate)
    return result


def query(connection, sql: str, max_rows: int) -> dict:
    """Runs a query. `steps`, its SQLite instructions, measures its work whatever the load of the machine."""
    steps = 0

    def count():
        nonlocal steps
        steps += STEPS

    connection.set_progress_handler(count, STEPS)
    start = time.perf_counter()
    cursor = connection.execute(sql)
    columns = unique([d[0] for d in cursor.description or []])
    names = len(json.dumps(columns)) + 2 * len(columns)  # the names are repeated in every row
    rows, size, truncated = [], 0, False
    for row in cursor:
        row = [cell(v) for v in row]
        size += names + len(json.dumps(row))
        if len(rows) == max_rows or size > MAX_RESULT:
            truncated = True
            break
        rows.append(row)
    return {"columns": columns, "rows": rows, "truncated": truncated, "steps": steps,
            "ms": round((time.perf_counter() - start) * 1000, 2)}


def main() -> dict:
    request = json.load(sys.stdin)
    try:
        connection = open_readonly(sys.argv[1])
        answer = query(connection, request["sql"], request["max_rows"])
        if request["plan"]:
            plan = query(connection, "EXPLAIN QUERY PLAN " + request["sql"], 1000)
            answer["plan"] = [dict(zip(plan["columns"], row)) for row in plan["rows"]]
        return answer
    except MemoryError:
        return {"error": "memory"}
    except (sqlite3.Error, ValueError) as error:
        text, code = str(error), getattr(error, "sqlite_errorcode", None)
        if code in (sqlite3.SQLITE_AUTH, sqlite3.SQLITE_READONLY) or "not authorized" in text:
            return {"error": "denied"}
        if code == sqlite3.SQLITE_TOOBIG:
            return {"error": "too_big"}
        if "one statement" in text:
            return {"error": "one_statement"}
        return {"error": "sql", "text": text[:500]}


if __name__ == "__main__":
    resource.setrlimit(resource.RLIMIT_AS, (MAX_MEMORY, MAX_MEMORY))
    resource.setrlimit(resource.RLIMIT_CPU, (MAX_CPU, MAX_CPU))
    os.nice(10)  # the rest of the API goes first
    print(json.dumps(main()))
