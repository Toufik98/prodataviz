"""Every solution is accepted, right answers written differently too, wrong ones never."""
import re

import pytest

from app.routers.sql_lab import CHALLENGES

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
