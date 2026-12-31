"""Every solution is accepted, right answers written differently too, wrong ones never."""
import json
import re
from pathlib import Path

import pytest

from app.routers.sql_lab import CHALLENGES, NO_TOTALS

LESSONS = (Path(__file__).parents[2] / "frontend/app/[locale]/apprendre-sql/page.js").read_text()
BY_ID = {c["id"]: c for c in CHALLENGES}


def submit(api, id_, sql):
    r = api.post(f"/sql/challenges/{id_}/submit", json={"sql": sql})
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
    english = api.post("/sql/challenges/7/submit", params={"lang": "en"}, json={"sql": sql}).json()["message"]
    assert "twice" in english
    assert submit(api, 7, solution(7))["message"] is None
    assert submit(api, 7, "SELECT 'x', 1")["message"] is None  # wrong for another reason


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
], ids=str)
def test_other_right_answers(api, id_, sql):
    assert submit(api, id_, sql)["correct"]


@pytest.mark.parametrize("id_, sql", [
    # The question asks for an order
    (1, "SELECT id, nom FROM academie ORDER BY nom DESC"),
    (2, solution(2, ("nb_universites DESC", "nb_universites"))),
    (3, solution(3, ("taux_insertion DESC", "id"))),
    (16, solution(16, ("salaire_moyen DESC", "salaire_moyen"))),
    (17, solution(17, ("ORDER BY q.annee", "ORDER BY q.annee DESC"))),
    # Not the best ones, the same one ten times, one missing, an invented one
    (5, f"{BEST} WHERE taux_insertion < 100 ORDER BY taux_insertion DESC LIMIT 10"),
    (5, f"SELECT s.* FROM ({BEST} WHERE taux_insertion = 100 LIMIT 1) s, (SELECT 1 FROM academie LIMIT 10)"),
    (5, f"{BEST} ORDER BY taux_insertion DESC LIMIT 9"),
    (5, f"SELECT id, 'x', code_discipline, taux_insertion FROM statistique ORDER BY taux_insertion DESC LIMIT 10"),
    (13, solution(13, ("rang <= 3", "rang <= 2"))),
    (13, solution(13, ("AVG(s.taux_insertion) DESC", "AVG(s.taux_insertion)"))),
    # Same number of rows, other values; one column too few
    (1, "SELECT id, 'x' FROM academie ORDER BY nom"),
    (1, "SELECT id FROM academie ORDER BY nom"),
], ids=str)
def test_wrong_answers(api, id_, sql):
    assert not submit(api, id_, sql)["correct"]


def test_beyond_200_rows():
    """No solution is that long today, so the comparison is called directly."""
    from app.routers.sql_lab import is_correct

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
