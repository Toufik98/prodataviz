"""The figures: what is loaded, what counts as a total, and what the routes add up. Contract: docs/api-chiffres.md."""
import copy
import csv
import importlib.util
import io
import json
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND = Path(__file__).parents[1]
DATA = BACKEND.parent / "data"
DATABASE = DATA / "prodataviz.db"
SOURCE = DATA / "fr-esr-insertion_professionnelle-master.json"
SEED = BACKEND / "scripts/seed.py"
M18, M30 = "18 mois après le diplôme", "30 mois après le diplôme"
TOURS, UVSQ, DAUPHINE, NANTES, NANTES_2019 = "0370800U", "0781944P", "0750736T", "0440984F", "0442953W"
GRENOBLE, GRENOBLE_2019 = "0383493R", "0383546Y"


def load_seed():
    spec = importlib.util.spec_from_file_location("seed", SEED)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


seed = load_seed()


@pytest.fixture(scope="session")
def database():
    newest = max(p.stat().st_mtime for p in (SEED, SOURCE, BACKEND / "app/models.py"))
    if not DATABASE.exists() or DATABASE.stat().st_mtime < newest:
        subprocess.run([sys.executable, str(SEED)], cwd=BACKEND, check=True, stdout=subprocess.DEVNULL)
    db = sqlite3.connect(f"file:{DATABASE}?mode=ro", uri=True)
    yield db
    db.close()


@pytest.fixture
def get(database, monkeypatch):
    monkeypatch.chdir(BACKEND)  # the database path is relative to backend/
    from app.main import app
    client = TestClient(app)

    def call(path, status=200, **params):
        r = client.get(f"/api{path}", params=params)
        assert r.status_code == status, r.text
        return r.json() if "json" in r.headers["content-type"] else r
    return call


@pytest.fixture(scope="session")
def source():
    return [r["fields"] for r in json.loads(SOURCE.read_text())]


# ---------------------------------------------------------------- loading

@pytest.mark.parametrize("text, value", [
    ("1\u00a0710", 1710), ("1 710", 1710), ("1\u202f710", 1710), ("1710", 1710), ("8.7", 8.7), ("0", 0),
    ("ns", None), ("nd", None), ("fe", None), (".", None), ("", None), (None, None),
])
def test_numbers(text, value):
    assert seed.nombre(text) == value


@pytest.mark.parametrize("text", ["1 71", "17 10", "n.s.", "12,5", "-3", "1e3", "nan"])
def test_unexpected_text_is_refused(text):
    with pytest.raises(ValueError):
        seed.nombre(text)


def test_the_34_numbers_with_a_space_are_loaded(database):
    lost = "SELECT COUNT(*) FROM {t} s JOIN enquete e ON e.id = s.id_enquete WHERE s.{c} = {v}"
    n = sum(database.execute(lost.format(t=t, c=c, v=v)).fetchone()[0]
            for t in ("statistique", "donnees_nationales")
            for c, v in (("salaire_median_regional", 1710), ("salaire_regional_q1", 1490)))
    raw = [f for f in map(lambda r: r["fields"], json.loads(SOURCE.read_text()))]
    assert n == sum((f.get("salaire_net_mensuel_median_regional") or "").replace("\u00a0", "") == "1710" for f in raw) \
        + sum((f.get("salaire_net_mensuel_regional_1er_quartile") or "").replace("\u00a0", "") == "1490" for f in raw)


@pytest.mark.parametrize("change", [
    {"taux_dinsertion": "environ 80"}, {"remarque": "Remarque inconnue"}, {"annee": None}, {"nombre_de_reponses": "999"},
], ids=["number", "remark", "key", "sum"])
def test_an_unexpected_rejection_stops_the_build(source, change):
    rows = copy.deepcopy([f for f in source if f["annee"] == "2017" and f["numero_de_l_etablissement"] == TOURS])
    seed.controler(rows)
    next(f for f in rows if f["code_de_la_discipline"] == "disc12").update(change)
    with pytest.raises(seed.RejetInattendu):
        seed.controler(rows)


def test_a_duplicate_stops_the_build(source):
    rows = [f for f in source if f["annee"] == "2017" and f["numero_de_l_etablissement"] == TOURS]
    with pytest.raises(seed.RejetInattendu):
        seed.controler(rows + rows[:1])


def test_a_refused_file_leaves_the_database_alone(tmp_path, monkeypatch):
    (tmp_path / "bad.json").write_text(json.dumps([{"fields": {"annee": "2017"}}]))
    kept = tmp_path / "kept.db"
    kept.write_text("previous")
    monkeypatch.setattr(seed, "JSON_PATH", tmp_path / "bad.json")
    monkeypatch.setattr(seed, "DB_PATH", kept)
    with pytest.raises(seed.RejetInattendu):
        seed.seed()
    assert kept.read_text() == "previous"


def test_every_source_row_is_loaded(database, source):
    count = lambda t: database.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
    assert count("statistique") + count("donnees_nationales") == len(source) == 19603


# ---------------------------------------------------------------- totals

def totals(database, table):
    return set(database.execute(f"""SELECT DISTINCT e.annee, e.diplome, s.code_discipline FROM {table} s
        JOIN enquete e ON e.id = s.id_enquete WHERE s.est_total"""))


@pytest.mark.parametrize("table", ["statistique", "donnees_nationales"])
def test_totals_are_marked_per_survey(database, table):
    years = [str(y) for y in range(2010, 2021)]
    assert totals(database, table) == {(y, "MASTER LMD", d) for y in years for d in ("disc01", "disc07", "disc12")} \
        | {("2011", "MASTER ENS", "disc18")}


def test_teaching_2018_is_the_only_national_row_and_not_a_total(database):
    assert database.execute("""SELECT code_discipline, est_total, nombre_reponses FROM donnees_nationales n
        JOIN enquete e ON e.id = n.id_enquete WHERE annee = '2018' AND diplome = 'MASTER ENS' AND situation = ?""",
        (M30,)).fetchall() == [("disc18", 0, 6483)]


def test_national_2018_details_and_totals(database):
    assert database.execute("""SELECT est_total, SUM(nombre_reponses) FROM donnees_nationales n
        JOIN enquete e ON e.id = n.id_enquete WHERE annee = '2018' AND diplome = 'MASTER LMD' AND situation = ?
        GROUP BY est_total ORDER BY est_total""", (M30,)).fetchall() == [(0, 32147), (1, 29325)]


def test_sums_prove_the_totals_except_the_known_gap(database):
    query = """WITH l AS (
          SELECT id_etablissement u, id_enquete, code_discipline, est_total, nombre_reponses FROM statistique
          UNION ALL SELECT 'UNIV', id_enquete, code_discipline, est_total, nombre_reponses FROM donnees_nationales)
        SELECT e.annee, l.u, d.code_domaine, SUM(CASE WHEN est_total THEN nombre_reponses END),
               SUM(CASE WHEN NOT est_total THEN nombre_reponses END), SUM(nombre_reponses IS NULL)
        FROM l JOIN enquete e ON e.id = l.id_enquete JOIN discipline d ON d.code = l.code_discipline
        GROUP BY l.id_enquete, l.u, d.code_domaine HAVING SUM(est_total) = 1"""
    rows = database.execute(query).fetchall()
    assert len(rows) > 4000
    assert {r[:5] for r in rows if not r[5] and r[3] != r[4]} == {
        ("2018", "UNIV", "STS", 9032, 9022), ("2018", UVSQ, "STS", 71, 61)}
    assert {r[0] for r in rows if r[5]} == {"2010"}  # counts missing in the source: nothing to compare


def test_dimensions_say_which_codes_are_totals(get):
    codes = {d["code"]: d["annees_total"] for d in get("/disciplines")}
    assert len(codes) == 20 and len(codes["disc12"]) == 11 and codes["disc18"] == ["2011"] and codes["disc16"] == []
    assert {d["code"]: (d["nb_disciplines"], d["nb_details"]) for d in get("/domaines")} == {
        "DEG": (5, 4), "LLA": (1, 1), "SHS": (5, 4), "STS": (6, 5), "MEEF": (3, 2)}


# ---------------------------------------------------------------- rows

def rows_of(get, **params):
    rows, offset = [], 0
    while True:
        page = get("/statistiques", limit=1000, offset=offset, **params)
        rows += page["data"]
        offset += 1000
        if offset >= page["total"]:
            assert len(rows) == page["total"]
            return rows, page


def test_rows_never_mix_a_total_and_its_details(get):
    survey = dict(annee="2018", situation=M30, diplome="MASTER LMD")
    detail, page = rows_of(get, **survey)
    assert page["niveau"] == "detail" and not any(r["est_total"] for r in detail)
    domain, page = rows_of(get, **survey, niveau="domaine")
    assert page["niveau"] == "domaine"
    assert {r["code_discipline"] for r in domain} == {"disc01", "disc06", "disc07", "disc12"}
    assert sum(r["nombre_reponses"] or 0 for r in domain) - sum(r["nombre_reponses"] or 0 for r in detail) == 10
    asked, _ = rows_of(get, **survey, discipline="disc12")
    assert asked and all(r["est_total"] for r in asked)
    get("/statistiques", 422, niveau="tous")


def test_teaching_rows_at_both_levels(get):
    for niveau, codes in (("detail", {"disc19", "disc20"}), ("domaine", {"disc18"})):
        assert {r["code_discipline"] for r in rows_of(get, annee="2011", domaine="MEEF", niveau=niveau)[0]} == codes
        assert {r["code_discipline"] for r in rows_of(get, annee="2018", domaine="MEEF", niveau=niveau)[0]} == {"disc18"}


def test_tours_2012_is_not_counted_twice(get):
    rows = get("/statistiques", annee="2012", etablissement=TOURS, discipline="disc01")["data"]
    assert sorted((r["situation"], r["nombre_reponses"]) for r in rows) == [(M18, 173), (M30, 173)]


def test_pages_cover_every_row_once(get):
    for tri, ordre in (("salaire_net_median", "desc"), ("taux_insertion", "asc"), ("annee", "desc")):
        params = dict(annee="2017", tri=tri, ordre=ordre)
        whole = get("/statistiques", limit=1000, **params)
        pages = [r for o in range(0, 300, 50) for r in get("/statistiques", limit=50, offset=o, **params)["data"]]
        assert pages == whole["data"][:300] and len({r["id"] for r in pages}) == 300
        values = [r[tri] for r in rows_of(get, **params)[0]]
        known = [v for v in values if v is not None]
        assert known == sorted(known, reverse=ordre == "desc") and values[:len(known)] == known
    get("/statistiques", 422, tri="id_etablissement; DROP")


def test_excluded_fragile_rows_are_counted(get):
    survey = dict(annee="2018", situation=M30)
    everything = get("/statistiques", **survey)
    without = get("/statistiques", **survey, exclude_fragile=True)
    assert everything["fragiles_exclues"] == 0
    assert without["fragiles_exclues"] == everything["total"] - without["total"] > 0
    assert sum(without["exclues_par_raison"].values()) == without["fragiles_exclues"]
    assert set(without["exclues_par_raison"]) == {"fragile", "effectif_trop_petit", "taux_reponse_insuffisant"}


def test_zero_stays_zero_and_absence_stays_absent(get):
    rows, _ = rows_of(get, annee="2012", situation=M30)
    nobody = [r for r in rows if r["nombre_reponses"] == 0 and not r["remarque"]]
    assert nobody and all(r["taux_insertion"] is None and r["raison_absence"] == "aucun_repondant" for r in nobody)
    assert any(r["pct_boursiers"] == 0 for r in rows)
    assert {r["raison_absence"] for r in rows if r["id_etablissement"] == DAUPHINE} == {"non_participation"}
    assert all(r["raison_absence"] is None for r in rows if r["taux_insertion"] and r["salaire_net_median"]
               and r["emplois_cadre"] and r["emplois_stables"] and r["emplois_temps_plein"] and r["emplois_hors_region"])


@pytest.mark.parametrize("params", [
    {"situation": "30"}, {"annee": "deux"}, {"discipline": "Droit"}, {"academie": "=1+1"}, {"min_reponses": -1}])
def test_unknown_filters_are_refused(get, params):
    get("/statistiques", 422, **params)


def test_empty_filters_are_ignored(get):
    assert get("/statistiques", annee="", situation="", discipline="")["total"] == get("/statistiques")["total"]


def test_export_holds_the_filtered_rows_the_source_and_the_filters(get):
    params = dict(annee="2018", situation=M30, domaine="STS", exclude_fragile=True, tri="salaire_net_median", ordre="desc")
    r = get("/statistiques/export.csv", **params)
    assert "attachment" in r.headers["content-disposition"] and r.content.startswith(b"\xef\xbb\xbf")
    lines = r.content.decode("utf-8-sig").splitlines()
    notes = [line for line in lines if line.startswith("#")]
    text = "\n".join(notes)
    page = get("/statistiques", limit=1000, **params)
    for expected in ("Source : ", "data.enseignementsup-recherche.gouv.fr", "30 octobre 2023",
                     "Licence Ouverte v2.0 (Etalab)", "annee = 2018", f"situation = {M30}",
                     "domaine = STS", "niveau = detail", f"Lignes fragiles exclues : {page['fragiles_exclues']}"):
        assert expected in text
    table = list(csv.DictReader(io.StringIO("\n".join(lines[len(notes):])), delimiter=";"))
    assert [int(x["id"]) for x in table] == [x["id"] for x in page["data"]] and len(table) == page["total"] < 1000
    assert [x["salaire_net_median"] for x in table] == [
        "" if x["salaire_net_median"] is None else f"{x['salaire_net_median']:g}" for x in page["data"]]


def test_export_keeps_zeros_and_absences(get):
    r = get("/statistiques/export.csv", annee="2012", situation=M30, etablissement=DAUPHINE, discipline="disc16")
    row = next(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig").split("zéro (voir raison_absence)\r\n")[1]),
                              delimiter=";"))
    assert (row["nombre_reponses"], row["taux_insertion"], row["est_total"]) == ("0", "", "0")
    assert row["raison_absence"] == "non_participation"


# ---------------------------------------------------------------- national value and means

def test_the_curve_shows_the_published_national_value(get):
    points = {p["annee"]: p for p in get("/analytics/evolution", discipline="disc16")}
    assert len(points) == 11 and all(p["nature"] == "nationale" for p in points.values())
    p = points["2017"]
    assert (p["valeur"], p["moyenne_simple"], p["nb_valeurs"], p["nb_universites"]) == (2330, 2359.4, 16, 53)
    assert p["nb_reponses"] == 1573
    p = points["2018"]
    assert (p["valeur"], p["moyenne_simple"], p["nb_universites"]) == (2350, 2336.2, 54)
    assert points["2012"]["nb_universites"] == 59  # 60 rows, but Paris-Dauphine did not take part


def test_one_university_on_the_curve(get):
    points = get("/analytics/evolution", discipline="disc16", etablissement=NANTES)
    assert [p["annee"] for p in points] == [str(y) for y in range(2010, 2021)]
    assert all(p["nature"] == "universite" for p in points)
    assert points[-1]["valeur"] is None and points[-1]["raison"] == "absente_de_l_enquete"


def test_a_mean_over_disciplines_is_named_with_its_coverage(get):
    p = {p["annee"]: p for p in get("/analytics/evolution", etablissement=TOURS)}["2012"]
    assert (p["valeur"], p["nature"], p["nb_valeurs"]) == (1776.7, "moyenne_simple", 3)
    assert p["nb_disciplines"] > 3


def test_18_and_30_months_are_never_added(get):
    m18, m30, empty = (get("/analytics/evolution", discipline="disc16", situation=s) for s in (M18, M30, ""))
    assert [p["annee"] for p in m18] == [str(y) for y in range(2012, 2021)]
    assert empty == m30 and {p["annee"]: p["nb_reponses"] for p in m30}["2018"] == 1737
    get("/analytics/evolution", 422, situation="18 et 30")
    assert {r["situation"] for r in get("/analytics/top-salaires", limit=50)} == {M30}


def test_employment_rates_are_not_joined_to_the_insertion_rate(get):
    for name in ("taux_emploi", "taux_emploi_salarie"):
        assert [p["annee"] for p in get("/analytics/evolution", discipline="disc16", indicateur=name)] == ["2020"]
    assert get("/analytics/evolution", discipline="disc16", indicateur="taux_emploi")[0]["valeur"] == 93
    assert get("/analytics/evolution", discipline="disc16", indicateur="taux_insertion")[-1]["valeur"] == 96
    get("/analytics/evolution", 422, indicateur="salaire")


# ---------------------------------------------------------------- rankings

def test_ranking(get):
    r = get("/analytics/classement", indicateur="taux_insertion", limit=50)
    assert r["perimetre"] == {"annee": "2020", "situation": M30, "diplome": None, "discipline": None, "niveau": "detail"}
    values = [(-x["valeur"], -x["nombre_reponses"]) for x in r["data"]]
    assert values == sorted(values) and len(r["data"]) == 50
    assert not any(x["est_total"] or x["remarque"] or x["nombre_reponses"] < 30 for x in r["data"])
    assert r["fragiles_exclues"] > 0 and r["total"] > 50 and r["national"] is None
    r = get("/analytics/classement", discipline="disc16", annee="2018")
    assert r["national"]["valeur"] == 2350 and r["data"][0]["discipline"] == "Informatique"


def test_equal_values_share_a_rank_and_the_hidden_ones_are_counted(get):
    everything = get("/analytics/classement", indicateur="taux_insertion", limit=50)
    values = [x["valeur"] for x in everything["data"]]
    first = values.count(values[0])
    assert 15 < first < 50
    assert [x["rang"] for x in everything["data"]] == [1 + sum(v > value for v in values) for value in values]
    shown = get("/analytics/classement", indicateur="taux_insertion", limit=15)
    assert {x["rang"] for x in shown["data"]} == {1} and shown["ex_aequo_masques"] == first - 15
    assert get("/analytics/classement", indicateur="taux_insertion", limit=first)["ex_aequo_masques"] == 0


@pytest.mark.parametrize("path, field", [("top-salaires", "salaire_net_median"), ("top-insertion", "taux_insertion")])
def test_former_rankings_keep_their_shape(get, path, field):
    rows = get(f"/analytics/{path}", limit=50, annee="2018")
    assert isinstance(rows, list) and [r["rang"] for r in rows] == list(range(1, 51))
    assert all({"rang", "etablissement", "discipline", "annee", "situation", field} <= set(r) for r in rows)
    assert not any(r["est_total"] for r in rows)
    everything = get(f"/analytics/{path}", limit=50)
    assert len({r["annee"] for r in everything}) > 1  # no year asked: every year, as before


# ---------------------------------------------------------------- comparison

def test_comparison_on_one_survey(get):
    r = get("/analytics/comparaison", ids=[TOURS], annee="2012")
    assert r["perimetre"]["diplome"] == "MASTER LMD" and r["nature"] == "moyenne_simple" and r["national"] is None
    assert r["data"][0]["salaire_net_median"] == 1777 and len(r["disciplines_communes"]["salaire_net_median"]) == 3


def test_comparison_uses_the_disciplines_all_have(get, database):
    ids = [TOURS, NANTES, DAUPHINE]
    r = get("/analytics/comparaison", ids=ids, annee="2012")
    common = r["disciplines_communes"]["salaire_net_median"]
    values = dict.fromkeys(ids[:2])
    for i in values:
        values[i] = [v for (v,) in database.execute(f"""SELECT salaire_net_median FROM statistique s
            JOIN enquete e ON e.id = s.id_enquete WHERE annee = '2012' AND situation = ? AND id_etablissement = ?
            AND code_discipline IN ({','.join('?' * len(common))})""", (M30, i, *common))]
        assert common and len(values[i]) == len(common) and None not in values[i]
    tours, nantes, dauphine = r["data"]
    assert tours["salaire_net_median"] == round(sum(values[TOURS]) / len(common))
    assert nantes["salaire_net_median"] == round(sum(values[NANTES]) / len(common))
    assert dauphine["id"] == DAUPHINE and dauphine["raison"] == "non_participation"
    assert dauphine["taux_insertion"] is None


def test_comparison_on_one_discipline_gives_published_values(get):
    r = get("/analytics/comparaison", ids=[GRENOBLE, GRENOBLE_2019, "9999999Z"], annee="2018", discipline="disc16")
    assert r["nature"] == "publiee" and r["national"]["salaire_net_median"] == 2350
    assert [x["raison"] for x in r["data"]] == [None, "absente_de_l_enquete", "etablissement_inconnu"]
    assert [x["etablissement"] for x in r["data"]] == ["Grenoble Alpes", "Grenoble Alpes", "9999999Z"]
    assert (r["data"][0]["salaire_net_median"], r["data"][0]["nombre_reponses"]) == (2350, 41)


def test_comparison_reasons(get):
    r = get("/analytics/comparaison", ids=[UVSQ, TOURS], annee="2018", discipline="disc16")
    assert r["data"][0]["raison"] == "discipline_absente"
    r = get("/analytics/comparaison", ids=[UVSQ], annee="2018", discipline="disc18")
    assert r["perimetre"]["diplome"] == "MASTER ENS" and r["data"][0]["raison"] == "effectif_trop_petit"
    assert r["data"][0]["nombre_reponses"] == 26
    r = get("/analytics/comparaison", ids=[TOURS], annee="2012", discipline="disc14")
    assert r["data"][0]["raison"] == "moins_de_30_repondants"
    r = get("/analytics/comparaison", ids=[NANTES], annee="2018", discipline="disc16")
    assert r["data"][0]["raison"] is None and r["data"][0]["raisons"]["salaire_net_median"] == "non_publie"
    r = get("/analytics/comparaison", ids=[TOURS], annee="2011", situation=M18)
    assert r["data"][0]["raison"] == "enquete_inexistante"


def test_former_comparison_keeps_its_shape(get):
    rows = get("/analytics/comparer", ids=[TOURS, NANTES_2019])
    assert isinstance(rows, list) and [r["annee"] for r in rows] == ["2020", "2020"]
    assert {"etablissement", "taux_insertion", "salaire_net_median", "emplois_cadre", "emplois_stables",
            "emplois_temps_plein", "emplois_hors_region"} <= set(rows[0])
    get("/analytics/comparer", 422, ids=[TOURS] * 11)


def test_universities_with_the_same_name_can_be_told_apart(get):
    years = {e["id"]: (e["premiere_annee"], e["derniere_annee"]) for e in get("/etablissements", search="Nantes")}
    assert years == {NANTES: ("2010", "2018"), NANTES_2019: ("2019", "2020")}
