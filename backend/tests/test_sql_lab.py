"""Visitors' SQL: what it may read, what it cannot do, and what it cannot use up."""
import hashlib
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from app import sandbox
from app.routers import sql_lab
from conftest import DATABASE

ENDLESS = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT COUNT(*) FROM n"
TWICE = ", ".join(["c0 AS (SELECT id FROM statistique)"] + [f"c{i} AS (SELECT a.id FROM c{i-1} a, c{i-1} b)" for i in range(1, 16)])


def execute(api, sql, lang="fr"):
    return api.post("/sql/execute", params={"lang": lang}, json={"sql": sql})


def value(api, sql):
    r = execute(api, sql)
    assert r.status_code == 200, r.text
    return list(r.json()["rows"][0].values())[0]


@pytest.mark.parametrize("sql", [
    ENDLESS,
    # SQLite does not look at the clock during these two: a large sort, and the preparation of nested views.
    # The sort is large enough to reach the time or memory limit on a fast machine too.
    "SELECT a.id * b.id % 1000003 AS x FROM statistique a, (SELECT id FROM statistique LIMIT 2000) b ORDER BY x DESC",
    f"WITH {TWICE} SELECT COUNT(*) FROM c15",
], ids=["endless", "large sort", "nested views"])
def test_stopped_in_time_while_the_api_answers(api, sql):
    with ThreadPoolExecutor() as pool:
        start = time.monotonic()
        query = pool.submit(execute, api, sql)
        time.sleep(0.3)
        for _ in range(5):
            before = time.monotonic()
            assert api.get("/academies").status_code == 200
            assert time.monotonic() - before < 1
        r = query.result()
    assert time.monotonic() - start < 3
    assert r.status_code == 400 and ("2 secondes" in r.json()["detail"] or "mémoire" in r.json()["detail"])


@pytest.mark.parametrize("path", ["/sql/explain", "/sql/challenges/1/submit"])
def test_other_entry_points_are_stopped_too(api, path):
    start = time.monotonic()
    r = api.post(path, json={"sql": f"WITH {TWICE} SELECT COUNT(*) FROM c15"})
    assert r.status_code == 400 and time.monotonic() - start < 3


def test_two_queries_at_once(api):
    with ThreadPoolExecutor() as pool:
        running = [pool.submit(execute, api, ENDLESS) for _ in range(2)]
        time.sleep(0.5)
        start = time.monotonic()
        refused = [execute(api, "SELECT 1", lang) for lang in ("fr", "en")]
        assert api.get("/academies").status_code == 200
        assert time.monotonic() - start < 1
        assert [r.result().status_code for r in running] == [400, 400]
    assert [r.status_code for r in refused] == [503, 503]
    assert refused[0].json()["detail"].startswith("Trop de requêtes") and refused[1].json()["detail"].startswith("Too many")
    assert refused[0].headers["retry-after"]
    assert value(api, "SELECT 1") == 1  # the places are free again


@pytest.mark.parametrize("sql", [
    "INSERT INTO domaine VALUES ('x', 'x')",
    "WITH x AS (SELECT 1) DELETE FROM statistique",
    "WITH x AS (SELECT 1) UPDATE domaine SET nom = 'x'",
    "EXPLAIN DELETE FROM statistique",
    "SELECT 1; DELETE FROM statistique",
    "CREATE TEMP TABLE t (x)",
    "ATTACH DATABASE '/tmp/x.db' AS x",
    "VACUUM INTO '/tmp/x.db'",
    "PRAGMA query_only = OFF",
    "/* SELECT */ DROP TABLE statistique",
    "SELECT load_extension('x')",
    "SELECT readfile('/etc/passwd')",
    "SELECT writefile('/tmp/x', 'x')",
])
def test_cannot_write_nor_reach_files(api, sql):
    before = hashlib.sha256(DATABASE.read_bytes()).digest()
    for lang in ("fr", "en"):
        r = execute(api, sql, lang)
        assert r.status_code == 400 and r.json()["detail"]
    assert hashlib.sha256(DATABASE.read_bytes()).digest() == before


def test_writes_are_refused_by_sqlite_itself():
    """Without the check on the first word."""
    import sqlite3
    from app.sandbox_child import open_readonly

    connection = open_readonly(f"{DATABASE.as_uri()}?mode=ro")
    for sql in ("DELETE FROM statistique", "ATTACH ':memory:' AS x", "PRAGMA temp_store = FILE", "CREATE TEMP TABLE t (x)"):
        with pytest.raises(sqlite3.DatabaseError, match="not authorized"):
            connection.execute(sql)
    connection.set_authorizer(None)
    with pytest.raises(sqlite3.OperationalError, match="readonly"):
        connection.execute("DELETE FROM statistique")


@pytest.mark.parametrize("sql, expected", [
    ("SELECT REPLACE('a-b', '-', '+')", "a+b"),
    ("SELECT 'delete; drop -- update' ; -- fin", "delete; drop -- update"),
    ("SELECT 'l''été /* ; */' /* ; delete */", "l'été /* ; */"),
    ("-- un commentaire\nSELECT \"nom\" AS \"create ; --\" FROM academie WHERE id = 'A01'", "Paris"),
    ("SELECT '12:30'", "12:30"),
    ("SELECT x'ff00'", "x'ff00'"),
    ("SELECT 9e999", "inf"),
])
def test_harmless_queries_pass(api, sql, expected):
    assert value(api, sql) == expected


def test_sizes(api):
    r = execute(api, "SELECT group_concat(hex(zeroblob(50))) FROM statistique")
    assert r.status_code == 400 and "trop longue" in r.json()["detail"]
    r = execute(api, "SELECT hex(zeroblob(10000)) FROM statistique")
    assert r.status_code == 200 and r.json()["truncated"] and len(r.content) < 1_200_000
    r = execute(api, "SELECT id FROM statistique LIMIT 1000")
    assert r.json()["row_count"] == 1000 and not r.json()["truncated"]
    r = execute(api, "SELECT id FROM statistique")
    assert r.json()["row_count"] == 1000 and r.json()["truncated"]
    r = execute(api, "SELECT 1 " + " " * 20_000, "en")
    assert r.status_code == 400 and "too long" in r.json()["detail"]


def test_columns_with_the_same_name(api):
    r = execute(api, "SELECT e.nom, a.nom FROM etablissement e JOIN academie a ON a.id = e.id_academie WHERE a.id = 'A01' LIMIT 1").json()
    assert len(r["columns"]) == 2 == len(set(r["columns"])) and r["columns"][0] == "nom"
    assert r["rows"][0][r["columns"][1]] == "Paris" != r["rows"][0]["nom"]


def test_messages_follow_the_language(api):
    assert execute(api, "SELECT nope", "fr").json()["detail"].startswith("Erreur SQL : no such column")
    assert execute(api, "SELECT nope", "en").json()["detail"].startswith("SQL error: no such column")
    assert "2 seconds" in execute(api, ENDLESS, "en").json()["detail"]


def test_explain(api):
    r = api.post("/sql/explain", json={"sql": "EXPLAIN QUERY PLAN SELECT * FROM statistique WHERE code_discipline = 'disc16'"}).json()
    assert r["uses_index"] and r["plan"][0]["detail"].startswith("SEARCH")


def explain(api, sql, lang="fr"):
    return api.post("/sql/explain", params={"lang": lang}, json={"sql": sql}).json()


def test_only_one_table_is_large():
    with sqlite3.connect(f"file:{DATABASE}?mode=ro", uri=True) as base:
        sizes = {t: base.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
                 for (t,) in base.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()}
    assert [t for t, rows in sizes.items() if rows > 1000] == [sql_lab.LARGE_TABLE]


@pytest.mark.parametrize("sql", [
    "SELECT id, nom FROM academie ORDER BY nom",
    "SELECT e.nom, a.nom FROM etablissement e JOIN academie a ON a.id = e.id_academie ORDER BY e.nom",
    "WITH petites AS (SELECT id, nom FROM academie) SELECT nom FROM petites",
    "SELECT MAX(salaire_net_median) FROM statistique",
    "SELECT 'JOIN, SELECT * et LIMIT' AS t, nom FROM academie",
    "SELECT a.nom, x.n FROM academie a CROSS JOIN (SELECT COUNT(*) n FROM etablissement) x",
])
def test_a_cheap_query_is_not_blamed(api, sql):
    r = explain(api, sql)
    assert (r["score"], r["grade"]) == (100, "A"), r["feedback"]


@pytest.mark.parametrize("sql, text", [
    ("SELECT s.id FROM statistique s WHERE s.pct_femmes > 50 LIMIT 5", "`statistique`"),  # the table, not its alias
    ("SELECT id FROM statistique WHERE code_discipline = 'disc16'", "LIMIT"),
    ("SELECT a.nom FROM academie a JOIN domaine d", "JOIN"),
    ("SELECT COUNT(*) FROM statistique s, academie a WHERE s.remarque IS NULL", "JOIN"),
    ("SELECT e.nom, (SELECT AVG(taux_insertion) FROM statistique s WHERE s.id_etablissement = e.id) FROM etablissement e", "WITH"),
    # Reading only an index is good, but does not pay for the rest.
    ("SELECT s.salaire_net_median FROM statistique s", "LIMIT"),
    ("SELECT nom FROM academie WHERE nom LIKE '%a'", "LIKE"),
])
def test_a_real_cost_is_named(api, sql, text):
    for lang in "fr", "en":
        r = explain(api, sql, lang)
        assert r["score"] < 100 and [f for f in r["feedback"] if f[0] in "❌⚠" and text in f], r["feedback"]


def test_a_product_is_blamed_once(api):
    r = explain(api, "SELECT COUNT(*) FROM statistique s, academie a")
    assert len([f for f in r["feedback"] if "JOIN" in f]) == 1 and r["score"] == 70, r["feedback"]


@pytest.mark.parametrize("sql, score", [
    ("SELECT d.nom, taux_insertion FROM statistique s JOIN discipline d ON code_discipline = d.code LIMIT 5", 75),
    ("SELECT d.nom, taux_insertion FROM statistique s JOIN discipline d ON d.code == code_discipline LIMIT 5", 75),
    ("SELECT nom, taux_insertion FROM statistique s JOIN discipline ON code_discipline = code LIMIT 5", 75),
    ("SELECT a.nom FROM etablissement e JOIN academie a ON id_academie = a.id", 100),
])
def test_a_join_without_prefixes_is_not_a_product(api, sql, score):
    r = explain(api, sql)
    assert r["score"] == score and not [f for f in r["feedback"] if "condition du JOIN" in f], r["feedback"]


@pytest.mark.parametrize("sql, score", [
    # A column alone, or compared with something else than a column of another table, links nothing.
    ("SELECT * FROM statistique s CROSS JOIN enquete q WHERE q.id = 3", 20),
    ("SELECT taux_insertion FROM statistique s CROSS JOIN enquete q WHERE q.id = 3", 60),
    ("SELECT nom, taux_insertion FROM domaine o CROSS JOIN statistique s WHERE code_discipline = 'disc16'", 60),
    ("SELECT COUNT(*) FROM statistique s CROSS JOIN enquete q WHERE q.id = 3 AND emplois_cadre = emplois_stables", 45),
    ("SELECT COUNT(*) FROM statistique s CROSS JOIN enquete q WHERE q.id = 3 AND est_total = TRUE", 45),
    ("SELECT taux_insertion x FROM statistique s CROSS JOIN enquete q WHERE q.id = 3 AND taux_insertion = x", 60),
    ("SELECT COUNT(*) FROM domaine o NATURAL CROSS JOIN statistique s WHERE s.id = 3", 70),
])
def test_a_product_without_prefixes_is_still_blamed(api, sql, score):
    r = explain(api, sql)
    assert r["score"] == score and len([f for f in r["feedback"] if "condition du JOIN" in f]) == 1, r["feedback"]


@pytest.mark.parametrize("repeated", [",*", "a=b ", "id=", "a", " ", "USING(", "USING (a,", "SELECT *", '"a', "a.", "(", " UNION ALL SELECT 1 FROM domaine a, academie b"])
def test_the_longest_query_is_read_at_once(repeated):
    sql = ("SELECT 1 FROM statistique s, enquete q WHERE " + repeated * sandbox.MAX_SQL)[:sandbox.MAX_SQL]
    plan = [{"parent": n // 2, "detail": detail} for n, detail in enumerate(["SCAN s", "SEARCH q USING COVERING INDEX i"] * 300)]
    times = []
    for _ in range(3):  # the best of three: the machine may be busy
        start = time.perf_counter()
        sql_lab.read_plan(sql, plan, "fr")
        times.append(time.perf_counter() - start)
    assert min(times) < 0.05


def test_the_work_of_a_query_is_counted_not_timed():
    sql = "SELECT COUNT(*) FROM statistique WHERE pct_femmes > 50"
    first, second = (sandbox.run(sql, "fr")["steps"] for _ in range(2))
    assert first == second == sandbox.steps_of(sql) > 19_242
