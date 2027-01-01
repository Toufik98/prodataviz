"""Every solution is accepted, right answers written differently too, wrong ones never."""
import json
import re
from pathlib import Path

import pytest

from app.answers import NO_TOTALS, is_correct
from app.routers.sql_lab import CHALLENGES

LESSONS = (Path(__file__).parents[2] / "frontend/app/[locale]/apprendre-sql/page.js").read_text()
BY_ID = {c["id"]: c for c in CHALLENGES}


def submit(api, id_, sql, lang="fr"):
    r = api.post(f"/sql/challenges/{id_}/submit", params={"lang": lang}, json={"sql": sql})
    assert r.status_code == 200, r.text
    return r.json()


def solution(id_, *changes):
    sql = BY_ID[id_]["optimal_query"]
    for old, new in changes:
        assert old in sql
        sql = sql.replace(old, new)
    return sql


@pytest.mark.parametrize("challenge", CHALLENGES, ids=lambda c: str(c["id"]))
def test_solution(api, challenge):
    r = submit(api, challenge["id"], challenge["optimal_query"])
    assert r["correct"] and r["user_row_count"] > 0
    assert r["user_row_count"] == r["expected_row_count"]
    assert challenge["expected_row_count"] in (None, r["expected_row_count"])
    assert list(r["user_rows"][0]) == challenge["expected_columns"]
    # A filter quoted in a hint works as it is written.
    for hint in challenge["hints"]["fr"] + challenge["hints"]["en"]:
        for text in re.findall(r"situation = '([^']*)'", hint):
            assert f"situation = '{text}'" in challenge["optimal_query"]


@pytest.mark.parametrize("challenge", CHALLENGES, ids=lambda c: str(c["id"]))
def test_empty_answer(api, challenge):
    assert not submit(api, challenge["id"], f"SELECT * FROM ({challenge['optimal_query']}) WHERE 0")["correct"]


def mixes_disciplines(sql):
    """Averages, sums or counts rows of the fact table without choosing one discipline."""
    return "FROM statistique" in sql and re.search(r"(AVG|SUM|COUNT)\(", sql) and "code_discipline = 'disc" not in sql


@pytest.mark.parametrize("challenge", [c for c in CHALLENGES if mixes_disciplines(c["optimal_query"])],
                         ids=lambda c: str(c["id"]))
def test_totals_are_left_out_and_the_question_says_so(challenge):
    assert "est_total = 0" in challenge["optimal_query"]
    assert "hors totaux de domaine" in challenge["question"]["fr"] and "excluding domain totals" in challenge["question"]["en"]
    assert all(any("est_total = 0" in hint for hint in challenge["hints"][lang]) for lang in ("fr", "en"))


@pytest.mark.parametrize("challenge", [c for c in CHALLENGES if "AVG(" in c["optimal_query"]], ids=lambda c: str(c["id"]))
def test_averages_are_at_30_months_and_the_question_says_so(challenge):
    assert "situation = '30 mois après le diplôme'" in challenge["optimal_query"]
    assert "30 mois" in challenge["question"]["fr"] and "30 months" in challenge["question"]["en"]


def test_challenges_7_and_16_are_two_exercises(api):
    """Same tables and same grouping: the answer to one must not solve the other."""
    assert not submit(api, 7, solution(16))["correct"] and not submit(api, 16, solution(7))["correct"]


def test_an_answer_that_counts_totals_twice_is_told_why(api):
    # In 15, no total has the best salary of its domain: the result is the same, so the answer is right.
    concerned = {c["id"] for c in CHALLENGES if NO_TOTALS in c["optimal_query"]}
    assert concerned == {7, 8, 10, 13, 14, 15, 16, 18, 19, 20}
    for id_ in concerned - {15}:
        r = submit(api, id_, solution(id_, (NO_TOTALS, "")))
        assert not r["correct"] and "est_total = 0" in r["message"], id_
    other_ties = solution(13, (NO_TOTALS, ""), (TOP3[1], TOP3[1] + ", d.nom DESC"))
    assert "est_total = 0" in submit(api, 13, other_ties)["message"]
    sql = solution(7, (NO_TOTALS, ""))
    assert "twice" in submit(api, 7, sql, "en")["message"]
    assert submit(api, 7, solution(7))["message"] is None
    assert "est_total" not in submit(api, 7, "SELECT 'x', 1")["message"]  # wrong for another reason


def test_the_solution_is_given_on_request_only(api):
    for path in ["/sql/challenges"] + [f"/sql/challenges/{id_}" for id_ in BY_ID]:
        assert "FROM statistique" not in api.get(path).text and "optimal_query" not in api.get(path).text


LESSON_QUERIES = [json.loads(q) for q in re.findall(r'^ +(?:query|solution): ("(?:[^"\\]|\\.)*")', LESSONS, re.M)]


def test_lesson_queries(api):
    assert len(LESSON_QUERIES) == 20
    for sql in LESSON_QUERIES:
        r = api.post("/sql/execute", json={"sql": sql})
        assert r.status_code == 200 and r.json()["rows"], sql
        if mixes_disciplines(sql):
            assert sql.count("est_total = 0") == sql.count("FROM statistique"), sql
        if "AVG(" in sql and "JOIN" in sql:
            assert sql.count("30 mois après le diplôme") == sql.count("FROM statistique"), sql


def test_figures_quoted_in_the_lesson_on_totals(api):
    r = api.post("/sql/execute", json={"sql": """SELECT SUM(nombre_reponses) AS tout,
        SUM(CASE WHEN est_total = 0 THEN nombre_reponses END) AS details FROM donnees_nationales n
        JOIN enquete q ON q.id = n.id_enquete WHERE q.annee = '2018' AND q.diplome = 'MASTER LMD'
        AND q.situation = '30 mois après le diplôme'"""}).json()["rows"][0]
    for text in (f"{r['tout']:,}", f"{r['details']:,}"):
        assert text in LESSONS and text.replace(",", " ") in LESSONS


AVERAGE = "ROUND(AVG(s.salaire_net_median))"
AVERAGES = ["AVG(s.salaire_net_median)", "ROUND(AVG(s.salaire_net_median), 1)", "ROUND(AVG(s.salaire_net_median), 2)"]
CS_SALARIES = """FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id
    WHERE s.code_discipline = 'disc16' AND q.situation = '30 mois après le diplôme'"""
BEST = "SELECT id, id_etablissement, code_discipline, taux_insertion FROM statistique"
TOP3 = ("ROW_NUMBER()", "ORDER BY AVG(s.taux_insertion) DESC")


@pytest.mark.parametrize("id_, sql", [
    # Equal counts or rates, in another order
    (2, solution(2, ("ORDER BY nb_universites DESC", "ORDER BY nb_universites DESC, academie DESC"))),
    (3, solution(3, ("ORDER BY taux_insertion DESC", "ORDER BY taux_insertion DESC, id DESC"))),
    (5, f"{BEST} ORDER BY taux_insertion DESC, id DESC LIMIT 10"),
    (13, solution(13, (TOP3[1], TOP3[1] + ", d.nom DESC"))),
    (13, solution(13, (TOP3[1], TOP3[1] + ", d.nom"))),
    (13, solution(13, (TOP3[0], "RANK()"))),
    # The question does not say what to do with a missing rate
    (3, solution(3, (" AND taux_insertion IS NOT NULL", ""))),
    # The question asks for no order
    (6, f"SELECT * FROM ({solution(6)}) ORDER BY universite"),
    (8, solution(8, (" ORDER BY nb_disciplines DESC", ""))),
    (9, solution(9, ("salaire_moyen DESC", "salaire_moyen"))),
    (14, solution(14, (" ORDER BY ea.salaire_moyen DESC", ""))),
    (11, solution(11, (" ORDER BY rang", " ORDER BY universite"))),
    # Five universities, each with its best salary, found another way
    (6, f"""WITH notes AS (SELECT e.nom AS universite, s.salaire_net_median, ROW_NUMBER() OVER
        (PARTITION BY e.nom ORDER BY s.salaire_net_median DESC) AS n {CS_SALARIES})
        SELECT universite, salaire_net_median FROM notes WHERE n = 1 ORDER BY 2 DESC LIMIT 5"""),
    # The hint offers both functions, and equal salaries may come in any order
    (11, solution(11, ("RANK()", "ROW_NUMBER()"))),
    (11, solution(11, ("RANK()", "ROW_NUMBER()"), ("median DESC)", "median DESC, e.nom DESC)"))),
    (11, solution(11, ("RANK()", "ROW_NUMBER()"), ("median DESC)", "median DESC, e.nom)"))),
    (11, solution(11, ("RANK()", "DENSE_RANK()"))),
    # The question asks for no rounding
    *[(9, solution(9, (AVERAGE, average))) for average in AVERAGES],
    *[(12, solution(12, (AVERAGE, average))) for average in AVERAGES],
    (12, f"""WITH y AS (SELECT annee, salaire_moyen AS m FROM ({solution(12, (AVERAGE, AVERAGES[0]))}))
        SELECT annee, ROUND(m), ROUND(m - LAG(m) OVER (ORDER BY annee)) FROM y"""),
    (12, f"""WITH y AS (SELECT annee, salaire_moyen AS m FROM ({solution(12, (AVERAGE, AVERAGES[0]))}))
        SELECT annee, ROUND(m), m - LAG(m) OVER (ORDER BY annee) FROM y"""),
], ids=str)
def test_other_right_answers(api, id_, sql):
    r = submit(api, id_, sql)
    assert r["correct"], r["message"]
    assert r["message"] is None and r["user_score"] is not None and r["user_feedback"]


MONTHS = ("30 mois après le diplôme", "18 mois après le diplôme")
COLUMNS, ORDER, ROWS, TWICE, ROUNDING, VALUES, TOGETHER = (
    "colonne", "pas dans l'ordre demandé. Relisez le tri", "la question en demande", "une seule fois", "arrondi", "valeurs inattendues", "mais pas dans ces lignes")


BY_NAME = {8: ("GROUP BY e.id, e.nom", "GROUP BY e.nom"), 14: ("GROUP BY s.id_etablissement, e.nom,", "GROUP BY e.nom,")}


def test_names_with_two_codes(api):
    rows = api.post("/sql/execute", json={"sql": "SELECT nom FROM etablissement GROUP BY nom HAVING COUNT(*) > 1"}).json()
    assert rows["row_count"] == 5  # as the hints say
    for id_, change in BY_NAME.items():
        r = submit(api, id_, solution(id_, change))
        assert not r["correct"] and "Vous avez regroupé par nom" in r["message"] and "filtre" not in r["message"]
        assert "You grouped by name" in submit(api, id_, solution(id_, change), "en")["message"]
        challenge = api.get(f"/sql/challenges/{id_}").json(), api.get(f"/sql/challenges/{id_}", params={"lang": "en"}).json()
        assert "identifiée par son code" in challenge[0]["question"] and "identified by its code" in challenge[1]["question"]
        assert any("par e.id" in h for h in challenge[0]["hints"]) and any("by e.id" in h for h in challenge[1]["hints"])
    # 6 wants the opposite, and says so.
    six = api.get("/sql/challenges/6").json()
    assert "Chaque nom n'apparaît qu'une fois" in six["question"] and any("par e.nom et non par e.id" in h for h in six["hints"])


def test_the_counts_shown_agree_with_the_reason(api):
    ranks = solution(13, (TOP3[0], "DENSE_RANK()"))
    r = submit(api, 13, ranks)
    assert f"{r['user_row_count']} lignes, la question en demande {r['expected_row_count']}" in r["message"]
    r = submit(api, 13, solution(13, (TOP3[0], "RANK()")))
    assert r["correct"] and r["user_row_count"] == r["expected_row_count"]


@pytest.mark.parametrize("id_, sql, reason", [
    # A right number written as text, and the other way round
    (17, solution(17, ("ROUND(AVG(s.taux_insertion), 1)", "printf('%.1f', AVG(s.taux_insertion))")), "taux_moyen\u00a0» contient du texte"),
    (4, "SELECT CAST(MAX(salaire_net_median) AS TEXT) FROM statistique", "attend un nombre"),
    (17, solution(17, ("SELECT q.annee", "SELECT CAST(q.annee AS INT)")), "attend du texte"),
    (1, f"SELECT id, '{'x' * 300}' FROM academie", "«\u00a0" + "x" * 60 + "\u00a0» revient"),
    # The question asks for an order
    (1, "SELECT id, nom FROM academie ORDER BY nom DESC", ORDER),
    (1, "SELECT id, nom FROM academie ORDER BY id DESC", ORDER),
    (2, solution(2, ("nb_universites DESC", "nb_universites")), ORDER),
    (3, solution(3, ("taux_insertion DESC", "id")), ORDER),
    (7, solution(7, ("salaire_moyen DESC", "salaire_moyen")), ORDER),
    (16, solution(16, ("salaire_moyen DESC", "salaire_moyen")), ORDER),
    (17, solution(17, ("ORDER BY q.annee", "ORDER BY q.annee DESC")), ORDER),
    (18, f"SELECT * FROM ({solution(18)}) ORDER BY salaire", ORDER),
    (19, solution(19, ("pct_femmes DESC", "pct_femmes")), ORDER),
    (20, solution(20, ("ORDER BY q.annee", "ORDER BY q.annee DESC")), ORDER),
    # Too few columns, too many, swapped
    (1, "SELECT id FROM academie ORDER BY nom", COLUMNS),
    (1, "SELECT id, nom, 1 FROM academie ORDER BY nom", COLUMNS),
    (1, "SELECT nom, id FROM academie ORDER BY nom", "pas dans l'ordre demandé : id, nom"),
    # Too few rows, too many, far too many, none
    (1, "SELECT id, nom FROM academie ORDER BY nom LIMIT 28", ROWS),
    (3, solution(3, (" AND nombre_reponses > 50", "")), ROWS),
    (5, f"{BEST} ORDER BY taux_insertion DESC LIMIT 9", ROWS),
    (13, solution(13, ("rang <= 3", "rang <= 2")), ROWS),
    (11, "SELECT 1, 'x', 2 FROM statistique", "trop long"),
    (1, "SELECT id, nom FROM academie WHERE 0", "aucune ligne"),
    # Repeated rows
    (1, "SELECT a.id, a.nom FROM academie a JOIN etablissement e ON e.id_academie = a.id ORDER BY a.nom", TWICE),
    (6, f"SELECT e.nom, s.salaire_net_median {CS_SALARIES} ORDER BY 2 DESC LIMIT 5", TWICE),
    (6, f"SELECT e.nom, MAX(s.salaire_net_median) {CS_SALARIES} GROUP BY e.id ORDER BY 2 DESC LIMIT 5", TWICE),
    # Rounded otherwise than the question asks
    (7, solution(7, (AVERAGE, AVERAGES[0])), ROUNDING),
    (10, solution(10, ("taux_insertion), 1)", "taux_insertion), 2)")), "1 décimale"),
    (17, solution(17, ("taux_insertion), 1)", "taux_insertion))")), "1 décimale"),
    # Other survey, other calculation, invented values
    (1, "SELECT id, 'x' FROM academie ORDER BY nom", TWICE),
    (1, "SELECT id, nom || '.' FROM academie ORDER BY nom", VALUES),
    (4, "SELECT MIN(salaire_net_median) FROM statistique", VALUES),
    (5, f"{BEST} WHERE taux_insertion < 100 ORDER BY taux_insertion DESC LIMIT 10", VALUES),
    (5, "SELECT id, 'x', code_discipline, taux_insertion FROM statistique ORDER BY taux_insertion DESC LIMIT 10", VALUES),
    (6, solution(6, MONTHS), VALUES),
    (6, solution(6, ("MAX(s.salaire_net_median) AS", "MIN(s.salaire_net_median) AS")), VALUES),
    (7, solution(7, MONTHS), VALUES),
    (9, solution(9, MONTHS), VALUES),
    (9, solution(9, MONTHS, (AVERAGE, AVERAGES[0])), VALUES),
    (9, solution(9, (AVERAGE, "AVG(s.salaire_net_median) + 0.3")), VALUES),
    (9, solution(9, ("'Paris' ELSE 'Province'", "'Province' ELSE 'Paris'")), TOGETHER),
    (11, solution(11, ("median DESC) AS", "median) AS")), VALUES),
    (11, solution(11, ("RANK()", "ROW_NUMBER()"), ("s.salaire_net_median DESC)", "e.nom)")), TOGETHER),
    (11, solution(11, ("RANK() OVER (ORDER BY s.salaire_net_median DESC)", "1")), VALUES),
    (12, solution(12, MONTHS, (AVERAGE, AVERAGES[0])), ROWS),
    (12, solution(12, (AVERAGE, "AVG(s.salaire_net_median) + 0.3")), VALUES),
    (12, solution(12, ("salaire_moyen - LAG(salaire_moyen)", "LAG(salaire_moyen)")), VALUES),
    (12, solution(12, ("salaire_moyen - LAG(salaire_moyen) OVER (ORDER BY annee)",
                       "salaire_moyen - LAG(salaire_moyen) OVER (ORDER BY annee) + 1")), VALUES),
    (13, solution(13, ("AVG(s.taux_insertion) DESC", "AVG(s.taux_insertion)")), VALUES),
    # One record ten times
    (5, f"SELECT s.* FROM ({BEST} WHERE taux_insertion = 100 LIMIT 1) s, (SELECT 1 FROM academie LIMIT 10)", TOGETHER),
], ids=str)
def test_wrong_answers_are_refused_and_told_why(api, id_, sql, reason):
    r = submit(api, id_, sql)
    assert not r["correct"]
    assert reason in r["message"], r["message"]
    # No opinion on the speed of a query that does not answer.
    assert r["user_score"] is r["user_grade"] is r["optimal_score"] is None
    assert r["user_feedback"] == r["optimal_feedback"] == []
    english = submit(api, id_, sql, "en")["message"]
    assert english and english != r["message"] and not re.search("[éèà«]", re.sub('"[^"]*"|example .*', "", english))


@pytest.mark.parametrize("challenge", CHALLENGES, ids=lambda c: str(c["id"]))
def test_a_refusal_always_has_a_reason(api, challenge):
    columns = len(challenge["expected_columns"])
    for sql in (f"SELECT * FROM ({challenge['optimal_query']}) LIMIT 1 OFFSET 1", "SELECT 1",
                "SELECT " + ", ".join(["NULL"] * columns),
                f"SELECT {', '.join(['NULL'] * columns)} FROM ({challenge['optimal_query']})",
                f"SELECT {', '.join(['0.5'] * columns)} FROM ({challenge['optimal_query']})"):
        r = submit(api, challenge["id"], sql)
        assert not r["correct"] and len(r["message"]) > 20


def test_beyond_200_rows():
    """No solution is that long today, so the comparison is called directly."""
    rows = [(i, i / 3) for i in range(1000)]
    challenge = {"optimal_query": "", "sorted_by": 0}
    assert is_correct(challenge, [list(r) for r in rows], lambda _: rows)
    assert not is_correct(challenge, [*rows[:-1], (999, 0.0)], lambda _: rows)


def test_same_first_rows_then_more(api):
    r = submit(api, 3, solution(3, (" AND nombre_reponses > 50", "")))
    assert not r["correct"] and r["user_row_count"] > 200


def test_columns_with_the_same_name(api):
    r = submit(api, 1, "SELECT id AS nom, nom FROM academie ORDER BY academie.nom")
    assert r["correct"] and len(r["user_rows"][0]) == 2


@pytest.mark.parametrize("challenge", CHALLENGES, ids=lambda c: str(c["id"]))
def test_shown_solution(api, challenge):
    """What the page shows can be read, pasted into the editor and accepted."""
    for lang in "fr", "en":
        r = api.get(f"/sql/challenges/{challenge['id']}/solution", params={"lang": lang})
        assert r.status_code == 200, r.text
        assert r.json()["explanation"] == challenge["explanation"][lang]
    sql = r.json()["sql"]
    assert re.sub(r"\s+", "", sql) == re.sub(r"\s+", "", challenge["optimal_query"])
    assert "\nFROM " in sql and "\n'" not in sql
    assert submit(api, challenge["id"], sql)["correct"]


def test_solution_of_an_unknown_challenge(api):
    assert api.get("/sql/challenges/99/solution").status_code == 404


@pytest.mark.parametrize("challenge", CHALLENGES, ids=lambda c: str(c["id"]))
def test_the_reference_query_has_the_best_grade(api, challenge):
    """No answer can avoid what the question itself costs, so nothing blames the reference for it."""
    r = submit(api, challenge["id"], challenge["optimal_query"])
    assert (r["user_score"], r["user_grade"], r["optimal_score"], r["optimal_grade"]) == (100, "A", 100, "A")
    assert not [f for f in r["user_feedback"] + r["optimal_feedback"] if f[0] in "❌⚠💡"]


@pytest.mark.parametrize("id_, change, kind", [
    (5, ("taux_insertion IS NOT NULL ORDER BY t", "+taux_insertion IS NOT NULL ORDER BY +t"), "`statistique`"),  # the index is no longer used
    (6, ("s.code_discipline =", "+s.code_discipline ="), "`statistique`"),
    (17, ("q.situation = ", "q.situation LIKE '%mois%' AND q.situation = "), "LIKE"),
])
def test_a_cost_the_reference_avoids_is_counted(api, id_, change, kind):
    r = submit(api, id_, solution(id_, change))
    assert r["correct"] and r["user_score"] < 100 == r["optimal_score"]
    assert [f for f in r["user_feedback"] if f[0] in "❌⚠" and kind in f]


def test_the_question_says_where_missing_rates_go():
    assert "à la fin" in BY_ID[3]["question"]["fr"] and "last" in BY_ID[3]["question"]["en"]
