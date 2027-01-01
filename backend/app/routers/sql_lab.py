"""
SQL Lab router — DBeaver-inspired SQL editor backend.

Endpoints:
  - POST /api/sql/execute   — run SELECT queries (read-only)
  - POST /api/sql/explain    — EXPLAIN QUERY PLAN + complexity scoring
  - GET  /api/sql/schema     — database schema for TreeView
  - GET  /api/sql/challenges — list challenges
  - GET  /api/sql/challenges/{id} — get a challenge
  - GET  /api/sql/challenges/{id}/solution — the reference query and why it works
  - POST /api/sql/challenges/{id}/submit — submit solution + score
"""
import re
import time
from collections import Counter
from functools import cache
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session
from ..answers import is_correct, why_refused
from ..database import get_db
from ..models import Base
from ..sandbox import clean, run, steps_of
from ..schemas import SqlQuery

router = APIRouter(prefix="/api/sql", tags=["SQL Lab"])

# ──────────────────────────────────────────────
# Complexity scoring algorithm
# ──────────────────────────────────────────────

LARGE_TABLE = "statistique"  # 19,242 rows. The others have 361 at most: reading or sorting them whole costs nothing.
TABLES = {LARGE_TABLE, "academie", "etablissement", "domaine", "discipline", "enquete", "donnees_nationales"}
COLUMNS = {name: set(Base.metadata.tables[name].columns.keys()) for name in TABLES}

# A right answer, by how many times more SQLite instructions it takes than the reference query. Measured on 83 right
# answers: the same idea written otherwise takes up to 2.5 times more. The others come in groups, and the limits are
# between them: 3.3 to 6.3, 9.6 to 14, 31 to 94, then 127 and more.
SCORES = [(3, 100), (8, 80), (20, 65), (100, 45)]
LOWEST = 25
NEGLIGIBLE = 10_000  # instructions, less than a millisecond: below, nobody waits


def grade_of(score: int) -> str:
    """A(≥90), B(≥75), C(≥60), D(≥40), F(<40)."""
    return next((grade for least, grade in ((90, "A"), (75, "B"), (60, "C"), (40, "D")) if score >= least), "F")


def read_plan(sql: str, plan: list, lang: str) -> list:
    """What an EXPLAIN QUERY PLAN says, as (kind, points it is worth in the workshop, text). Kinds "good", "unused" and "built" cost nothing."""
    sql = re.sub(r"'[^']*'", "''", sql)  # a word inside a text is not SQL
    sql = re.sub(r'["`\[](\w+)["`\]]', r"\1", sql)
    large = re.search(rf"\b{LARGE_TABLE}\b", sql, re.IGNORECASE)
    found = []

    def say(kind, points, fr, en):
        found.append((kind, points, fr if lang == "fr" else en))

    # The text is read once, whatever the plan: a query may have 10,000 characters and hundreds of steps.
    lower = sql.lower()
    aliases = {}
    for name, alias in re.findall(r"(?:\b(?:from|join)|,)\s*(?=(?:main\.)?(\w+)\s+(?:as\s+)?(\w+))", lower):
        aliases.setdefault(alias, name)
    prefixes = set(re.findall(r"\b(\w+)\.", lower))
    words = set(re.findall(r"(?<![.\w])\w+", re.sub(r"\bas\s+\w+", "", lower)))  # written without a table
    starred = set()  # what follows a SELECT *
    for part in re.split(r"[()]", lower):
        if star := re.search(r"(?:\bselect|\bdistinct|,)\s*\*", part):
            starred.update(re.findall(r"\w+", part[star.end():]))
    equals = re.findall(r"(?<![\w.])((?:\w+\.)?[a-z_]\w*)\s*==?\s*(?=((?:\w+\.)?[a-z_]\w*)\b(?!\s*\())", lower)
    using = set(re.findall(r"\w+", " ".join(re.findall(r"\busing\s*\(([\w\s,]*)", lower))))

    def table(name):
        """The table behind a name of the plan, which may be an alias. None for a subquery or a WITH."""
        name = aliases.get(name.lower(), name.lower())
        return name if name in TABLES else None

    def unused(name):
        """Nothing in the query names this table, nor one of its columns: no condition can link it to the others."""
        return not (name.lower() in prefixes or COLUMNS[table(name)] & words or "natural" in words or table(name) in starred)

    @cache
    def linked(name):
        """
        One of its columns, written without the table, equals a column of another one. The names decide: a column that a
        subquery renames is not recognized, and the same name in a subquery (id, nom) passes for the one of this table.
        """
        own = COLUMNS[name]
        others = set().union(*COLUMNS.values()) - own
        return bool(own & using) or any(one in own and ("." in other or other in others)
                                        for pair in equals for one, other in (pair, pair[::-1]))

    # The tables read one inside the other, and how many of them are read whole, by the step they belong to.
    loops, whole = {}, Counter()
    for step in plan:
        loop = re.match(r"(?:SCAN|SEARCH) (\w+)", step["detail"])
        if loop and table(loop.group(1)):
            loops.setdefault(step["parent"], []).append(loop.group(1))
            whole[step["parent"]] += step["detail"].startswith("SCAN")

    for step in plan:
        detail = step["detail"]
        scan = re.match(r"SCAN (\w+)", detail)
        if scan and table(scan.group(1)):
            name, around = scan.group(1), loops[step["parent"]]
            # Read whole inside another loop. Or the outer loop, when no other is read whole, under an alias that no
            # condition uses, if none of its columns is linked without it.
            alone = whole[step["parent"]] == 1 and name.lower() != table(name) and name.lower() not in prefixes and not linked(table(name))
            if len(around) > 1 and (name != around[0] or alone):
                say("product", 30, f"❌ Chaque ligne est associée à toutes celles de `{table(name)}` → vérifiez la condition du JOIN",
                    f"❌ Each row is paired with every row of `{table(name)}` → check the JOIN condition")
            if table(name) == LARGE_TABLE:
                say("scan", 0 if "USING" in detail else 25,
                    f"❌ Lecture complète de `{LARGE_TABLE}` → filtrez sur une colonne indexée, si la question ne porte pas sur toutes les lignes",
                    f"❌ The whole `{LARGE_TABLE}` table is read → filter on an indexed column, unless the question is about every row")
        loop = re.match(r"(?:SCAN|SEARCH) (\w+)", detail)  # not a subquery: its name is in parentheses
        name = loop and table(loop.group(1))
        if name and len(loops[step["parent"]]) > 1 and "?" not in detail and unused(loop.group(1)):
            say("unused", 0, f"⚠️ Produit cartésien : rien ne relie `{name}` aux autres tables, ses lignes multiplient les leurs → ajoutez la condition du JOIN, ou retirez cette table",
                f"⚠️ Cartesian product: nothing links `{name}` to the other tables, its rows multiply theirs → add the JOIN condition, or remove this table")
        if detail.startswith("CORRELATED") and large:
            say("correlated", 10, "⚠️ Sous-requête recalculée pour chaque ligne → calculez-la une seule fois, avec un JOIN, un WITH ou une fenêtre",
                "⚠️ Subquery run again for each row → compute it once, with a JOIN, a WITH or a window function")

        if name == LARGE_TABLE and "USING AUTOMATIC" in detail and any("LEFT-JOIN" in other["detail"] for other in plan):
            say("built", 0, f"❌ Toute la table `{LARGE_TABLE}` est lue pour créer un index temporaire → LEFT JOIN impose l'ordre des tables : avec JOIN, SQLite peut partir de celle que le WHERE filtre",
                f"❌ The whole `{LARGE_TABLE}` table is read to build a temporary index → LEFT JOIN imposes the order of the tables: with JOIN, SQLite can start from the one that the WHERE filters")

        index = re.search(r"USING (COVERING )?INDEX (\w+)", detail)
        if index and index.group(1):
            say("good", 0, f"🌟 L'index `{index.group(2)}` suffit, sans lire la table", f"🌟 Index `{index.group(2)}` is enough, without reading the table")
        elif index:
            say("good", 0, f"✅ Index utilisé : `{index.group(2)}`", f"✅ Index used: `{index.group(2)}`")
        elif "PRIMARY KEY" in detail:
            say("good", 0, "✅ Recherche par clé primaire", "✅ Primary key search")

        # TEMP B-TREE = sorting without appropriate index
        if "TEMP B-TREE" in detail and large:
            if "ORDER BY" in detail:
                say("sort", 10, "⚠️ Tri temporaire (ORDER BY sans index adapté)", "⚠️ Temporary sort (ORDER BY without suitable index)")
            elif "GROUP BY" in detail:
                say("sort", 10, "⚠️ Regroupement temporaire (GROUP BY sans index adapté)", "⚠️ Temporary grouping (GROUP BY without suitable index)")
            else:
                say("sort", 10, "⚠️ Dédoublonnage temporaire (DISTINCT coûteux)", "⚠️ Temporary deduplication (expensive DISTINCT)")
    return found


def read_text(sql: str, lang: str) -> list:
    """What the text of a query of the workshop says, in the same form."""
    found = []

    def say(points, fr, en):
        found.append(("text", points, fr if lang == "fr" else en))

    if re.search(r"LIKE\s+'%", sql, re.IGNORECASE):
        say(10, "⚠️ `LIKE '%...'` → empêche l'utilisation d'index (wildcard en début)", "⚠️ `LIKE '%...'` → prevents index use (leading wildcard)")
    sql = re.sub(r"'[^']*'", "''", sql).upper()
    if "SELECT *" in sql:
        say(15, "⚠️ `SELECT *` → spécifiez uniquement les colonnes nécessaires", "⚠️ `SELECT *` → specify only the necessary columns")
    if LARGE_TABLE.upper() in sql and not re.search(r"\b(LIMIT|GROUP\s+BY|(COUNT|AVG|MAX|MIN|SUM)\s*\()", sql):
        say(10, "⚠️ Pas de LIMIT → risque de résultat volumineux", "⚠️ No LIMIT → risk of large result set")
    joins = len(re.findall(r"\bJOIN\b", sql))
    if joins > 3:
        say(5 * (joins - 3), f"⚠️ {joins} JOINs → envisagez de décomposer la requête", f"⚠️ {joins} JOINs → consider breaking down the query")
    if sql.count("SELECT") > 2:
        say(0, "💡 Sous-requêtes multiples détectées → vérifiez si un JOIN serait plus efficace", "💡 Multiple subqueries detected → check if a JOIN is more efficient")
    if "DISTINCT" in sql and joins > 1:
        say(5, "⚠️ DISTINCT avec JOINs multiples → vérifiez la cardinalité des jointures", "⚠️ DISTINCT with multiple JOINs → check join cardinality")
    return found


def compute_complexity_score(sql: str, plan_rows: list, lang: str = "fr") -> dict:
    """
    The workshop has no reference to compare with: its score, 0-100, comes from the plan and the text of the query.
    """
    plan = read_plan(sql, plan_rows, lang)
    found = [f for f in plan + read_text(sql, lang) if f[0] in ("good", "text") or f[1]]
    score = max(0, 100 - sum(points for _, points, _ in found))
    good = "✅ Requête bien optimisée !" if lang == "fr" else "✅ Query well optimized!"
    return {
        "score": score,
        "grade": grade_of(score),
        "feedback": list(dict.fromkeys(text for _, _, text in found)) or [good],  # the same advice once
        "uses_index": any(kind == "good" for kind, _, _ in plan),
        "cost": len(plan_rows),
    }


def score_answer(sql: str, plan: list, steps: int, reference: str, reference_plan: list, lang: str) -> dict:
    """
    A right answer to a challenge is judged on the work it gives SQLite, counted, next to the reference query.
    The plan only helps to say why, and when it does not show it, nothing is made up.
    """
    expected = steps_of(reference)
    ratio = steps / max(expected, NEGLIGIBLE)
    score = next((score for most, score in SCORES if ratio <= most), LOWEST)
    found = read_plan(sql, plan, lang)
    feedback = [text for kind, _, text in found if kind == "good"]
    if score == 100:
        # On small tables, a product costs nothing: it is told, not punished.
        feedback = [text for kind, _, text in found if kind == "unused"] + feedback or ["✅ Requête bien optimisée !" if lang == "fr" else "✅ Query well optimized!"]
    else:
        def count(n):
            return f"{n:,}" if lang != "fr" else f"{n:,}".replace(",", "\u202f")

        work = (f"❌ Environ {count(steps)} instructions pour SQLite, contre {count(expected) if expected else 'moins de 100'} avec la requête de référence"
                if lang == "fr" else
                f"❌ About {count(steps)} instructions for SQLite, against {count(expected) if expected else 'fewer than 100'} with the reference query")

        usual = [kind for kind, _, _ in read_plan(reference, reference_plan, lang)]

        def more(*kinds):
            """What the plan has of these kinds, beyond what the reference has too."""
            texts = [text for kind, _, text in found if kind in kinds]
            return texts[sum(kind in kinds for kind in usual):]

        # The strongest reason only. A sort reads its rows once more: it cannot explain a large ratio.
        why = more("product", "correlated") or more("scan") or (more("sort") if ratio <= 20 else []) or more("built")
        unknown = ("⚠️ Le plan de votre requête ne montre pas la cause : comparez-la à la solution" if lang == "fr" else
                   "⚠️ The plan of your query does not show the cause: compare it with the solution")
        feedback = [work, *(why or [unknown]), *feedback]
    return {"score": score, "grade": grade_of(score), "feedback": list(dict.fromkeys(feedback))}


# ──────────────────────────────────────────────
# SQL Challenges
# ──────────────────────────────────────────────

CHALLENGES = [
    {
        "id": 1,
        "level": 1,
        "title": {"fr": "Lister les académies", "en": "List academies"},
        "question": {"fr": "Listez toutes les académies par ordre alphabétique. Retournez leurs colonnes 'id' et 'nom'.", "en": "List all academies in alphabetical order. Return their 'id' and 'nom' columns."},
        "expected_columns": ["id", "nom"],
        "expected_row_count": 29,
        "hints": {"fr": ["Utilisez SELECT et ORDER BY", "La table s'appelle 'academie'"], "en": ["Use SELECT and ORDER BY", "The table is named 'academie'"]},
        "optimal_query": "SELECT id, nom FROM academie ORDER BY nom",
        "sorted_by": 1,
        "explanation": {"fr": "Requête simple sans JOIN ni filtre. L'ORDER BY sur 29 lignes est instantané.", "en": "Simple query without JOIN or filter. ORDER BY on 29 rows is instantaneous."},
    },
    {
        "id": 2,
        "level": 1,
        "title": {"fr": "Universités par académie", "en": "Universities by academy"},
        "question": {"fr": "Combien d'universités y a-t-il dans chaque académie ? Retournez le nom de l'académie ('academie') et le nombre ('nb_universites'), trié par nombre décroissant.", "en": "How many universities are there in each academy? Return the academy name ('academie') and the count ('nb_universites'), sorted by descending count."},
        "expected_columns": ["academie", "nb_universites"],
        "expected_row_count": 29,
        "hints": {"fr": ["Joignez 'academie' et 'etablissement'", "Utilisez COUNT() et GROUP BY"], "en": ["Join 'academie' and 'etablissement'", "Use COUNT() and GROUP BY"]},
        "optimal_query": "SELECT a.nom AS academie, COUNT(e.id) AS nb_universites FROM academie a LEFT JOIN etablissement e ON a.id = e.id_academie GROUP BY a.id, a.nom ORDER BY nb_universites DESC",
        "sorted_by": 1,
        "explanation": {"fr": "LEFT JOIN pour inclure les académies sans établissement. GROUP BY sur la PK est optimal.", "en": "LEFT JOIN to include academies without establishments. GROUP BY on the PK is optimal."},
    },
    {
        "id": 3,
        "level": 1,
        "title": {"fr": "Statistiques Informatique", "en": "Computer Science Stats"},
        "question": {"fr": "Trouvez toutes les statistiques pour l'Informatique (code 'disc16') avec plus de 50 répondants. Retournez les colonnes 'id', 'id_etablissement', 'nombre_reponses', 'taux_insertion'. Triez par taux d'insertion décroissant. Si vous gardez les lignes sans taux, mettez-les à la fin.", "en": "Find all statistics for Computer Science (code 'disc16') with more than 50 respondents. Return 'id', 'id_etablissement', 'nombre_reponses', 'taux_insertion'. Sort by descending placement rate. If you keep the rows without a rate, put them last."},
        "expected_columns": ["id", "id_etablissement", "nombre_reponses", "taux_insertion"],
        "expected_row_count": None,
        "hints": {"fr": ["Filtrez avec WHERE sur code_discipline et nombre_reponses", "N'oubliez pas que taux_insertion peut être NULL"], "en": ["Filter with WHERE on code_discipline and nombre_reponses", "Don't forget taux_insertion can be NULL"]},
        "optimal_query": "SELECT id, id_etablissement, nombre_reponses, taux_insertion FROM statistique WHERE code_discipline = 'disc16' AND nombre_reponses > 50 AND taux_insertion IS NOT NULL ORDER BY taux_insertion DESC",
        # The question lets the visitor keep the rows without a rate, at the end.
        "also_accepted": ["SELECT id, id_etablissement, nombre_reponses, taux_insertion FROM statistique WHERE code_discipline = 'disc16' AND nombre_reponses > 50 ORDER BY taux_insertion DESC"],
        "sorted_by": 3,
        "explanation": {"fr": "L'index idx_stat_disc accélère le filtre sur code_discipline. Le WHERE élimine les NULL.", "en": "The idx_stat_disc index speeds up filtering on code_discipline. The WHERE clause eliminates NULLs."},
    },
    {
        "id": 4,
        "level": 1,
        "title": {"fr": "Salaire maximal", "en": "Maximum Salary"},
        "question": {"fr": "Quel est le salaire net médian le plus élevé de toute la base ? Retournez une seule colonne 'max_salaire'.", "en": "What is the highest median net salary in the entire database? Return a single column 'max_salaire'."},
        "expected_columns": ["max_salaire"],
        "expected_row_count": 1,
        "hints": {"fr": ["Utilisez la fonction MAX()", "Colonne : salaire_net_median dans la table statistique"], "en": ["Use the MAX() function", "Column: salaire_net_median in the statistique table"]},
        "optimal_query": "SELECT MAX(salaire_net_median) AS max_salaire FROM statistique",
        "explanation": {"fr": "MAX() avec l'index idx_stat_salaire est très rapide (dernier élément du B-tree).", "en": "MAX() with the idx_stat_salaire index is extremely fast (last element of the B-tree)."},
    },
    {
        "id": 5,
        "level": 1,
        "title": {"fr": "Top 10 insertions", "en": "Top 10 Placements"},
        "question": {"fr": "Listez les 10 enregistrements avec le meilleur taux d'insertion (hors NULL). Retournez 'id', 'id_etablissement', 'code_discipline', 'taux_insertion'.", "en": "List the 10 records with the best placement rate (excluding NULL). Return 'id', 'id_etablissement', 'code_discipline', 'taux_insertion'."},
        "expected_columns": ["id", "id_etablissement", "code_discipline", "taux_insertion"],
        "expected_row_count": 10,
        "hints": {"fr": ["Filtrez les NULL avec WHERE ... IS NOT NULL", "Utilisez ORDER BY ... DESC LIMIT 10"], "en": ["Filter NULLs with WHERE ... IS NOT NULL", "Use ORDER BY ... DESC LIMIT 10"]},
        "optimal_query": "SELECT id, id_etablissement, code_discipline, taux_insertion FROM statistique WHERE taux_insertion IS NOT NULL ORDER BY taux_insertion DESC LIMIT 10",
        # 410 records share the best rate: any 10 of them will do.
        "ties": {
            "query": "SELECT id, id_etablissement, code_discipline, taux_insertion FROM statistique WHERE taux_insertion = (SELECT MAX(taux_insertion) FROM statistique)",
            "columns": [0, 1, 2, 3], "fixed": [3],
        },
        "explanation": {"fr": "L'index idx_stat_insertion couvre exactement cette requête. Pas de scan nécessaire.", "en": "The idx_stat_insertion index covers this query exactly. No scan is needed."},
    },
    {
        "id": 6,
        "level": 2,
        "title": {"fr": "Top 5 salaires en Informatique", "en": "Top 5 salaries in CS"},
        "question": {"fr": "Trouvez les 5 universités avec le meilleur salaire net médian en Informatique (disc16) à 30 mois, toutes années confondues. Chaque nom n'apparaît qu'une fois, avec son meilleur salaire. Retournez 'universite' (nom de l'établissement) et 'salaire_net_median'.", "en": "Find the 5 universities with the best median net salary in Computer Science (disc16) at 30 months, all years combined. Each name appears only once, with its best salary. Return 'universite' (establishment name) and 'salaire_net_median'."},
        "expected_columns": ["universite", "salaire_net_median"],
        "expected_row_count": 5,
        "hints": {"fr": ["Joignez statistique, etablissement et enquete (3 tables)", "Filtrez sur code_discipline = 'disc16' et situation = '30 mois après le diplôme'", "Une université a une ligne par enquête : gardez la meilleure avec MAX(). Ici, regroupez par e.nom et non par e.id : la question veut chaque nom une seule fois, et cinq noms ont deux codes"], "en": ["Join statistique, etablissement and enquete (3 tables)", "Filter on code_discipline = 'disc16' and situation = '30 mois après le diplôme'", "A university has one row per survey: keep the best one with MAX(). Here, group by e.nom, not by e.id: the question wants each name only once, and five names have two codes"]},
        "optimal_query": "SELECT e.nom AS universite, MAX(s.salaire_net_median) AS salaire_net_median FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.situation = '30 mois après le diplôme' GROUP BY e.nom ORDER BY MAX(s.salaire_net_median) DESC LIMIT 5",
        "explanation": {"fr": "GROUP BY sur le nom, car une université qui change de statut change de code. MAX() ignore les valeurs absentes.", "en": "GROUP BY on the name, because a university that changes status changes code. MAX() ignores missing values."},
    },
    {
        "id": 7,
        "level": 2,
        "title": {"fr": "Salaire moyen par domaine en 2020", "en": "Average salary by domain in 2020"},
        "question": {"fr": "Calculez le salaire net médian moyen par domaine de formation, en 2020, à 30 mois et hors totaux de domaine, trié du plus élevé au plus bas. Retournez 'domaine' et 'salaire_moyen' (arrondi à l'entier).", "en": "Calculate the average median net salary by training domain, in 2020, at 30 months and excluding domain totals, sorted from highest to lowest. Return 'domaine' and 'salaire_moyen' (rounded to integer)."},
        "expected_columns": ["domaine", "salaire_moyen"],
        "expected_row_count": 5,
        "hints": {"fr": ["Joignez statistique → discipline → domaine, et enquete pour l'année et la situation", "Utilisez AVG() et GROUP BY", "Fonction ROUND() pour arrondir", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Join statistique → discipline → domaine, and enquete for the year and the situation", "Use AVG() and GROUP BY", "ROUND() function to round", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "SELECT d.nom AS domaine, ROUND(AVG(s.salaire_net_median)) AS salaire_moyen FROM statistique s JOIN discipline disc ON s.code_discipline = disc.code JOIN domaine d ON disc.code_domaine = d.code JOIN enquete q ON s.id_enquete = q.id WHERE q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL AND s.est_total = 0 GROUP BY d.code, d.nom ORDER BY salaire_moyen DESC",
        "sorted_by": 1,
        "explanation": {"fr": "Trois JOIN sur des clés. Les mêmes diplômés répondent à 18 et à 30 mois : on choisit une situation. GROUP BY sur la PK du domaine.", "en": "Three JOINs on keys. The same graduates answer at 18 and at 30 months: choose one. GROUP BY on the domain PK."},
    },
    {
        "id": 8,
        "level": 2,
        "title": {"fr": "Universités performantes", "en": "High-performing universities"},
        "question": {"fr": "Trouvez les universités qui ont un taux d'insertion > 95% dans au moins 3 disciplines différentes (hors totaux de domaine, toutes années et situations confondues). Une université est identifiée par son code (etablissement.id) : certaines en ont changé, leur nom peut donc revenir deux fois. Retournez 'universite' (nom) et 'nb_disciplines'.", "en": "Find universities that have a placement rate > 95% in at least 3 different disciplines (excluding domain totals, all years and situations combined). A university is identified by its code (etablissement.id): some of them changed it, so their name may appear twice. Return 'universite' (name) and 'nb_disciplines'."},
        "expected_columns": ["universite", "nb_disciplines"],
        "expected_row_count": None,
        "hints": {"fr": ["Utilisez GROUP BY et HAVING avec COUNT(DISTINCT ...)", "Le filtre sur le nombre de disciplines doit être dans HAVING, pas WHERE", "Regroupez par e.id et non par e.nom : cinq noms ont deux codes", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Use GROUP BY and HAVING with COUNT(DISTINCT ...)", "The filter on the number of disciplines must be in HAVING, not WHERE", "Group by e.id, not by e.nom: five names have two codes", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "SELECT e.nom AS universite, COUNT(DISTINCT s.code_discipline) AS nb_disciplines FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id WHERE s.taux_insertion > 95 AND s.taux_insertion IS NOT NULL AND s.est_total = 0 GROUP BY e.id, e.nom HAVING COUNT(DISTINCT s.code_discipline) >= 3 ORDER BY nb_disciplines DESC",
        "by_name": ("GROUP BY e.id, e.nom", "GROUP BY e.nom"),
        "explanation": {"fr": "HAVING filtre après le GROUP BY. COUNT(DISTINCT) est nécessaire pour éviter les doublons par année.", "en": "HAVING filters after the GROUP BY. COUNT(DISTINCT) is necessary to avoid duplicates by year."},
    },
    {
        "id": 9,
        "level": 2,
        "title": {"fr": "Paris vs Province", "en": "Paris vs Provinces"},
        "question": {"fr": "Comparez le salaire net médian moyen entre les universités de Paris (académie A01) et le reste de la France, pour le Droit (disc02) à 30 mois. Retournez 'zone' ('Paris' ou 'Province') et 'salaire_moyen'.", "en": "Compare the average median net salary between universities in Paris (academy A01) and the rest of France, for Law (disc02) at 30 months. Return 'zone' ('Paris' or 'Province') and 'salaire_moyen'."},
        "expected_columns": ["zone", "salaire_moyen"],
        "expected_row_count": 2,
        "hints": {"fr": ["Utilisez CASE WHEN sur id_academie pour créer la colonne 'zone'", "Joignez etablissement pour accéder à l'académie"], "en": ["Use CASE WHEN on id_academie to create the 'zone' column", "Join etablissement to access the academy"]},
        "optimal_query": "SELECT CASE WHEN e.id_academie = 'A01' THEN 'Paris' ELSE 'Province' END AS zone, ROUND(AVG(s.salaire_net_median)) AS salaire_moyen FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc02' AND q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL GROUP BY zone ORDER BY salaire_moyen DESC",
        # The question asks for no rounding.
        "free_rounding": {"columns": [1], "query": "SELECT CASE WHEN e.id_academie = 'A01' THEN 'Paris' ELSE 'Province' END AS zone, AVG(s.salaire_net_median) AS salaire_moyen FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc02' AND q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL GROUP BY zone"},
        "explanation": {"fr": "CASE WHEN dans le SELECT crée un champ calculé. GROUP BY sur la zone agrège correctement.", "en": "CASE WHEN in SELECT creates a calculated field. GROUP BY on the zone aggregates correctly."},
    },
    {
        "id": 10,
        "level": 2,
        "title": {"fr": "Au-dessus de la moyenne", "en": "Above average"},
        "question": {"fr": "Trouvez les disciplines dont le taux d'insertion moyen est supérieur à la moyenne de toutes les lignes, sur le même périmètre : 30 mois, MASTER LMD, hors totaux de domaine. Retournez 'discipline' et 'taux_moyen' (arrondi à 1 décimale).", "en": "Find disciplines whose average placement rate is higher than the average of all rows, over the same scope: 30 months, MASTER LMD, excluding domain totals. Return 'discipline' and 'taux_moyen' (rounded to 1 decimal)."},
        "expected_columns": ["discipline", "taux_moyen"],
        "expected_row_count": None,
        "hints": {"fr": ["Utilisez une sous-requête (SELECT AVG(...)) dans la clause HAVING", "Une CTE (WITH ...) évite d'écrire deux fois les mêmes filtres", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Use a subquery (SELECT AVG(...)) in the HAVING clause", "A CTE (WITH ...) avoids writing the same filters twice", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "WITH lignes AS (SELECT s.code_discipline, s.taux_insertion FROM statistique s JOIN enquete q ON s.id_enquete = q.id WHERE q.situation = '30 mois après le diplôme' AND q.diplome = 'MASTER LMD' AND s.taux_insertion IS NOT NULL AND s.est_total = 0) SELECT d.nom AS discipline, ROUND(AVG(l.taux_insertion), 1) AS taux_moyen FROM lignes l JOIN discipline d ON l.code_discipline = d.code GROUP BY d.code, d.nom HAVING AVG(l.taux_insertion) > (SELECT AVG(taux_insertion) FROM lignes) ORDER BY taux_moyen DESC",
        "explanation": {"fr": "La CTE fixe le périmètre une seule fois, pour les disciplines et pour la moyenne générale. La sous-requête scalaire du HAVING n'est évaluée qu'une fois.", "en": "The CTE sets the scope once, for the disciplines and for the overall average. The scalar subquery in HAVING is evaluated only once."},
    },
    {
        "id": 11,
        "level": 3,
        "title": {"fr": "Classement par rang", "en": "Ranking by rank"},
        "question": {"fr": "Classez les universités par salaire net médian en Informatique (disc16, 30 mois, MASTER LMD), le plus récent (2020), en ajoutant un rang. Retournez 'rang', 'universite', 'salaire_net_median'.", "en": "Rank universities by median net salary in Computer Science (disc16, 30 months, MASTER LMD), the most recent (2020), adding a rank. Return 'rang', 'universite', 'salaire_net_median'."},
        "expected_columns": ["rang", "universite", "salaire_net_median"],
        "expected_row_count": None,
        "hints": {"fr": ["Utilisez RANK() ou ROW_NUMBER() avec OVER(ORDER BY ...)", "Ce sont des fonctions de fenêtrage (window functions)"], "en": ["Use RANK() or ROW_NUMBER() with OVER(ORDER BY ...)", "These are window functions"]},
        "optimal_query": "SELECT RANK() OVER (ORDER BY s.salaire_net_median DESC) AS rang, e.nom AS universite, s.salaire_net_median FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND q.diplome = 'MASTER LMD' AND s.salaire_net_median IS NOT NULL ORDER BY rang",
        # The question does not say how to number equal salaries, and the hint offers both functions.
        "also_accepted": [
            "SELECT ROW_NUMBER() OVER (ORDER BY s.salaire_net_median DESC) AS rang, e.nom AS universite, s.salaire_net_median FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND q.diplome = 'MASTER LMD' AND s.salaire_net_median IS NOT NULL ORDER BY rang",
            "SELECT DENSE_RANK() OVER (ORDER BY s.salaire_net_median DESC) AS rang, e.nom AS universite, s.salaire_net_median FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND q.diplome = 'MASTER LMD' AND s.salaire_net_median IS NOT NULL ORDER BY rang",
        ],
        "ties": {
            "query": "SELECT e.nom AS universite, s.salaire_net_median FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND q.diplome = 'MASTER LMD' AND s.salaire_net_median IS NOT NULL",
            "columns": [1, 2], "fixed": [0, 2],
        },
        "explanation": {"fr": "RANK() gère automatiquement les ex æquo. OVER() définit la fenêtre de tri.", "en": "RANK() automatically handles ties. OVER() defines the sort window."},
    },
    {
        "id": 12,
        "level": 3,
        "title": {"fr": "Évolution annuelle", "en": "Yearly evolution"},
        "question": {"fr": "Montrez l'évolution du salaire net médian moyen en Informatique (disc16) par année (30 mois), avec la variation par rapport à l'année précédente. Retournez 'annee', 'salaire_moyen', 'variation' (différence N vs N-1).", "en": "Show the evolution of the average median net salary in CS (disc16) by year (30 months), with the variation compared to the previous year. Return 'annee', 'salaire_moyen', 'variation' (difference N vs N-1)."},
        "expected_columns": ["annee", "salaire_moyen", "variation"],
        "expected_row_count": None,
        "hints": {"fr": ["Utilisez LAG() OVER (ORDER BY annee) pour obtenir l'année précédente", "La variation = valeur actuelle - LAG()", "Encapsulez dans une CTE pour calculer la différence"], "en": ["Use LAG() OVER (ORDER BY annee) to get the previous year", "Variation = current value - LAG()", "Wrap in a CTE to calculate the difference"]},
        "optimal_query": "WITH yearly AS (SELECT q.annee, ROUND(AVG(s.salaire_net_median)) AS salaire_moyen FROM statistique s JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL GROUP BY q.annee) SELECT annee, salaire_moyen, salaire_moyen - LAG(salaire_moyen) OVER (ORDER BY annee) AS variation FROM yearly ORDER BY annee",
        # The question asks for no rounding, neither of the averages nor of their difference.
        "free_rounding": {"columns": [1, 2], "difference": 2, "query": "WITH yearly AS (SELECT q.annee, AVG(s.salaire_net_median) AS salaire_moyen FROM statistique s JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL GROUP BY q.annee) SELECT annee, salaire_moyen, salaire_moyen - LAG(salaire_moyen) OVER (ORDER BY annee) AS variation FROM yearly"},
        "explanation": {"fr": "CTE 'yearly' calcule les moyennes. LAG() accède à la ligne précédente dans la fenêtre.", "en": "CTE 'yearly' calculates the averages. LAG() accesses the previous row in the ordered window."},
    },
    {
        "id": 13,
        "level": 3,
        "title": {"fr": "Top 3 par académie", "en": "Top 3 by academy"},
        "question": {"fr": "Pour chaque académie, trouvez les 3 meilleures disciplines par taux d'insertion moyen (30 mois, 2020, hors totaux de domaine). Retournez 'academie', 'discipline', 'taux_moyen' (arrondi à 1 décimale), 'rang'.", "en": "For each academy, find the top 3 disciplines by average placement rate (30 months, 2020, excluding domain totals). Return 'academie', 'discipline', 'taux_moyen' (rounded to 1 decimal), 'rang'."},
        "expected_columns": ["academie", "discipline", "taux_moyen", "rang"],
        "expected_row_count": None,
        "hints": {"fr": ["Utilisez ROW_NUMBER() avec PARTITION BY académie ORDER BY taux DESC", "Filtrez ensuite avec WHERE rang <= 3 dans une requête englobante", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Use ROW_NUMBER() with PARTITION BY académie ORDER BY taux DESC", "Then filter with WHERE rang <= 3 in an enclosing query", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "WITH ranked AS (SELECT a.nom AS academie, d.nom AS discipline, ROUND(AVG(s.taux_insertion), 1) AS taux_moyen, ROW_NUMBER() OVER (PARTITION BY a.id ORDER BY AVG(s.taux_insertion) DESC) AS rang FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN academie a ON e.id_academie = a.id JOIN discipline d ON s.code_discipline = d.code JOIN enquete q ON s.id_enquete = q.id WHERE q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND s.taux_insertion IS NOT NULL AND s.est_total = 0 GROUP BY a.id, a.nom, d.code, d.nom) SELECT academie, discipline, taux_moyen, rang FROM ranked WHERE rang <= 3 ORDER BY academie, rang",
        # Several disciplines often share the third rate. RANK() then keeps them all.
        "also_accepted": ["WITH ranked AS (SELECT a.nom AS academie, d.nom AS discipline, ROUND(AVG(s.taux_insertion), 1) AS taux_moyen, RANK() OVER (PARTITION BY a.id ORDER BY AVG(s.taux_insertion) DESC) AS rang FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN academie a ON e.id_academie = a.id JOIN discipline d ON s.code_discipline = d.code JOIN enquete q ON s.id_enquete = q.id WHERE q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND s.taux_insertion IS NOT NULL AND s.est_total = 0 GROUP BY a.id, a.nom, d.code, d.nom) SELECT academie, discipline, taux_moyen, rang FROM ranked WHERE rang <= 3 ORDER BY academie, rang"],
        "ties": {
            "query": "WITH ranked AS (SELECT a.nom AS academie, d.nom AS discipline, ROUND(AVG(s.taux_insertion), 1) AS taux_moyen, RANK() OVER (PARTITION BY a.id ORDER BY AVG(s.taux_insertion) DESC) AS rang FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN academie a ON e.id_academie = a.id JOIN discipline d ON s.code_discipline = d.code JOIN enquete q ON s.id_enquete = q.id WHERE q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND s.taux_insertion IS NOT NULL AND s.est_total = 0 GROUP BY a.id, a.nom, d.code, d.nom) SELECT academie, discipline, taux_moyen FROM ranked WHERE rang <= 3",
            "columns": [0, 1, 2], "fixed": [0, 2, 3],
        },
        "explanation": {"fr": "PARTITION BY crée une fenêtre par académie. ROW_NUMBER est préféré à RANK ici.", "en": "PARTITION BY creates a window per academy. ROW_NUMBER is preferred to RANK here."},
    },
    {
        "id": 14,
        "level": 3,
        "title": {"fr": "Au-dessus de la moyenne de l'académie", "en": "Above the academy average"},
        "question": {"fr": "Trouvez les universités dont le salaire net médian moyen (30 mois, toutes disciplines, hors totaux de domaine) dépasse la moyenne de leur académie. Arrondissez à l'entier le salaire moyen de chaque université, puis la moyenne de ces salaires par académie. Une université est identifiée par son code (etablissement.id) : certaines en ont changé, leur nom peut donc revenir deux fois. Retournez 'universite', 'academie', 'salaire_moyen', 'moyenne_academie'.", "en": "Find universities whose average median net salary (30 months, all disciplines, excluding domain totals) is above the average of their academy. Round the average salary of each university to an integer, then the average of these salaries by academy. A university is identified by its code (etablissement.id): some of them changed it, so their name may appear twice. Return 'universite', 'academie', 'salaire_moyen', 'moyenne_academie'."},
        "expected_columns": ["universite", "academie", "salaire_moyen", "moyenne_academie"],
        "expected_row_count": None,
        "hints": {"fr": ["Une première CTE calcule le salaire moyen de chaque université", "Regroupez par e.id et non par e.nom : cinq noms ont deux codes", "Une seconde calcule la moyenne de ces salaires par académie", "Comparez ensuite le salaire de chaque université à la moyenne de son académie", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["A first CTE calculates the average salary of each university", "Group by e.id, not by e.nom: five names have two codes", "A second one calculates the average of these salaries by academy", "Then compare the salary of each university to the average of its academy", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "WITH etab_avg AS (SELECT s.id_etablissement, e.nom AS universite, a.nom AS academie, a.id AS id_academie, ROUND(AVG(s.salaire_net_median)) AS salaire_moyen FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN academie a ON e.id_academie = a.id JOIN enquete q ON s.id_enquete = q.id WHERE q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL AND s.est_total = 0 GROUP BY s.id_etablissement, e.nom, a.nom, a.id), acad_avg AS (SELECT id_academie, ROUND(AVG(salaire_moyen)) AS moyenne_academie FROM etab_avg GROUP BY id_academie) SELECT ea.universite, ea.academie, ea.salaire_moyen, aa.moyenne_academie FROM etab_avg ea JOIN acad_avg aa ON ea.id_academie = aa.id_academie WHERE ea.salaire_moyen > aa.moyenne_academie ORDER BY ea.salaire_moyen DESC",
        "by_name": ("GROUP BY s.id_etablissement, e.nom,", "GROUP BY e.nom,"),
        "explanation": {"fr": "Deux CTEs chaînées : une pour le salaire moyen par établissement, une pour la moyenne par académie.", "en": "Two chained CTEs: one for the average salary by establishment, one for the average per academy."},
    },
    {
        "id": 15,
        "level": 3,
        "title": {"fr": "Rapport complet par domaine", "en": "Comprehensive domain report"},
        "question": {"fr": "Pour chaque domaine, trouvez l'université et la discipline au salaire net médian le plus élevé, et ce salaire (2020, 30 mois, MASTER LMD, hors totaux de domaine). Retournez 'domaine', 'meilleur_etablissement', 'meilleure_discipline', 'salaire_moyen'.", "en": "For each domain, find the university and the discipline with the highest median net salary, and that salary (2020, 30 months, MASTER LMD, excluding domain totals). Return 'domaine', 'meilleur_etablissement', 'meilleure_discipline', 'salaire_moyen'."},
        "expected_columns": ["domaine", "meilleur_etablissement", "meilleure_discipline", "salaire_moyen"],
        "expected_row_count": None,
        "hints": {"fr": ["Commencez par calculer le salaire moyen par (domaine, établissement, discipline)", "Puis utilisez ROW_NUMBER() PARTITION BY domaine pour prendre le meilleur", "Vous aurez besoin de JOIN sur 5 tables", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Start by calculating the average salary by (domain, establishment, discipline)", "Then use ROW_NUMBER() PARTITION BY domain to take the best", "You will need JOIN on 5 tables", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "WITH detail AS (SELECT dom.nom AS domaine, dom.code AS code_domaine, e.nom AS etablissement, d.nom AS discipline, ROUND(AVG(s.salaire_net_median)) AS salaire_moyen, ROW_NUMBER() OVER (PARTITION BY dom.code ORDER BY AVG(s.salaire_net_median) DESC) AS rang FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN discipline d ON s.code_discipline = d.code JOIN domaine dom ON d.code_domaine = dom.code JOIN enquete q ON s.id_enquete = q.id WHERE q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND q.diplome = 'MASTER LMD' AND s.salaire_net_median IS NOT NULL AND s.est_total = 0 GROUP BY dom.code, dom.nom, e.id, e.nom, d.code, d.nom) SELECT domaine, etablissement AS meilleur_etablissement, discipline AS meilleure_discipline, salaire_moyen FROM detail WHERE rang = 1 ORDER BY salaire_moyen DESC",
        "explanation": {"fr": "Requête complexe justifiée : 5 JOINs nécessaires pour traverser tout le schéma. CTE + ROW_NUMBER par domaine.", "en": "Complex query justified: 5 JOINs needed to traverse the entire schema. CTE + ROW_NUMBER by domain."},
    },
    # ── Visualization challenges (16-20) ────────────
    {
        "id": 16,
        "level": 2,
        "title": {"fr": "Salaire par domaine (graphique)", "en": "Salary by domain (chart)"},
        "question": {"fr": "Créez un résultat visualisable : le salaire net médian moyen par domaine de formation (30 mois, hors totaux de domaine). Retournez 'domaine' et 'salaire_moyen' (arrondi à l'entier), trié du plus élevé au plus bas.", "en": "Create a visualizable result: the average median net salary by training domain (30 months, excluding domain totals). Return 'domaine' and 'salaire_moyen' (rounded to integer), sorted highest to lowest."},
        "expected_columns": ["domaine", "salaire_moyen"],
        "expected_row_count": 5,
        "hints": {"fr": ["Joignez statistique -> discipline -> domaine et enquete", "Filtrez sur situation = '30 mois après le diplôme'", "GROUP BY domaine, ORDER BY salaire_moyen DESC", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Join statistique -> discipline -> domaine and enquete", "Filter on situation = '30 mois après le diplôme'", "GROUP BY domain, ORDER BY salaire_moyen DESC", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "SELECT dom.nom AS domaine, ROUND(AVG(s.salaire_net_median)) AS salaire_moyen FROM statistique s JOIN discipline d ON s.code_discipline = d.code JOIN domaine dom ON d.code_domaine = dom.code JOIN enquete q ON s.id_enquete = q.id WHERE q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL AND s.est_total = 0 GROUP BY dom.code, dom.nom ORDER BY salaire_moyen DESC",
        "sorted_by": 1,
        "explanation": {"fr": "Triple JOIN efficace. GROUP BY sur la PK du domaine.", "en": "Efficient triple JOIN. GROUP BY on the domain PK."},
        "viz_type": "bar",
        "viz_config": {"x": "domaine", "y": "salaire_moyen", "label": {"fr": "Salaire moyen (EUR)", "en": "Average salary (EUR)"}},
    },
    {
        "id": 17,
        "level": 2,
        "title": {"fr": "Évolution du taux d'insertion (graphique)", "en": "Placement rate evolution (chart)"},
        "question": {"fr": "Montrez l'évolution du taux d'insertion moyen par année pour l'Informatique (disc16) à 30 mois. Retournez 'annee' et 'taux_moyen' (arrondi à 1 décimale), trié par année.", "en": "Show the evolution of the average placement rate per year for Computer Science (disc16) at 30 months. Return 'annee' and 'taux_moyen' (rounded to 1 decimal), sorted by year."},
        "expected_columns": ["annee", "taux_moyen"],
        "expected_row_count": None,
        "hints": {"fr": ["Joignez statistique et enquete", "Filtrez : code_discipline, situation, taux_insertion IS NOT NULL", "GROUP BY annee, ORDER BY annee"], "en": ["Join statistique and enquete", "Filter: code_discipline, situation, taux_insertion IS NOT NULL", "GROUP BY annee, ORDER BY annee"]},
        "optimal_query": "SELECT q.annee, ROUND(AVG(s.taux_insertion), 1) AS taux_moyen FROM statistique s JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16' AND q.situation = '30 mois après le diplôme' AND s.taux_insertion IS NOT NULL GROUP BY q.annee ORDER BY q.annee",
        "sorted_by": 0,
        "explanation": {"fr": "Requête simple avec index sur code_discipline. GROUP BY annee est optimal.", "en": "Simple query with index on code_discipline. GROUP BY year is optimal."},
        "viz_type": "line",
        "viz_config": {"x": "annee", "y": "taux_moyen", "label": {"fr": "Taux d'insertion (%)", "en": "Placement rate (%)"}},
    },
    {
        "id": 18,
        "level": 2,
        "title": {"fr": "Top 10 universités 2020 (graphique)", "en": "Top 10 universities 2020 (chart)"},
        "question": {"fr": "Classement visuel : les 10 universités avec le meilleur salaire net médian moyen en 2020 (30 mois, toutes disciplines, hors totaux de domaine). Retournez 'universite' et 'salaire' (arrondi à l'entier), trié par salaire décroissant.", "en": "Visual ranking: the 10 universities with the best average median net salary in 2020 (30 months, all disciplines, excluding domain totals). Return 'universite' and 'salaire' (rounded to integer), sorted by descending salary."},
        "expected_columns": ["universite", "salaire"],
        "expected_row_count": 10,
        "hints": {"fr": ["Joignez statistique, etablissement et enquete", "Filtrez annee='2020', situation='30 mois...'", "GROUP BY universite avec AVG, ORDER BY DESC LIMIT 10", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Join statistique, etablissement and enquete", "Filter annee='2020', situation='30 mois...'", "GROUP BY university with AVG, ORDER BY DESC LIMIT 10", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "SELECT e.nom AS universite, ROUND(AVG(s.salaire_net_median)) AS salaire FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN enquete q ON s.id_enquete = q.id WHERE q.annee = '2020' AND q.situation = '30 mois après le diplôme' AND s.salaire_net_median IS NOT NULL AND s.est_total = 0 GROUP BY e.id, e.nom ORDER BY salaire DESC LIMIT 10",
        "sorted_by": 1,
        "explanation": {"fr": "GROUP BY sur la PK de l'établissement. L'index idx_stat_etab accélère le JOIN.", "en": "GROUP BY on the establishment PK. The idx_stat_etab index speeds up the JOIN."},
        "viz_type": "horizontal_bar",
        "viz_config": {"x": "salaire", "y": "universite", "label": {"fr": "Salaire médian (EUR)", "en": "Median salary (EUR)"}},
    },
    {
        "id": 19,
        "level": 3,
        "title": {"fr": "Parité par domaine (graphique)", "en": "Gender ratio by domain (chart)"},
        "question": {"fr": "Visualisez le pourcentage moyen de femmes par domaine de formation (toutes années, 30 mois, MASTER LMD, hors totaux de domaine). Retournez 'domaine' et 'pct_femmes' (arrondi à 1 décimale), trié par pourcentage décroissant.", "en": "Visualize the average percentage of women by training domain (all years, 30 months, MASTER LMD, excluding domain totals). Return 'domaine' and 'pct_femmes' (rounded to 1 decimal), sorted by descending percentage."},
        "expected_columns": ["domaine", "pct_femmes"],
        "expected_row_count": 4,
        "hints": {"fr": ["Joignez statistique, discipline, domaine et enquete", "Filtrez sur situation, diplome et pct_femmes IS NOT NULL", "GROUP BY domaine", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Join statistique, discipline, domaine and enquete", "Filter on situation, diplome and pct_femmes IS NOT NULL", "GROUP BY domain", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "SELECT dom.nom AS domaine, ROUND(AVG(s.pct_femmes), 1) AS pct_femmes FROM statistique s JOIN discipline d ON s.code_discipline = d.code JOIN domaine dom ON d.code_domaine = dom.code JOIN enquete q ON s.id_enquete = q.id WHERE q.situation = '30 mois après le diplôme' AND q.diplome = 'MASTER LMD' AND s.pct_femmes IS NOT NULL AND s.est_total = 0 GROUP BY dom.code, dom.nom ORDER BY pct_femmes DESC",
        "sorted_by": 1,
        "explanation": {"fr": "Analyse sociologique par domaine. 4 JOINs nécessaires pour traverser le schéma.", "en": "Sociological analysis by domain. 4 JOINs needed to traverse the schema."},
        "viz_type": "doughnut",
        "viz_config": {"x": "domaine", "y": "pct_femmes", "label": {"fr": "% Femmes", "en": "% Women"}},
    },
    {
        "id": 20,
        "level": 3,
        "title": {"fr": "Stabilité de l'emploi par année (graphique)", "en": "Employment stability by year (chart)"},
        "question": {"fr": "Montrez l'évolution de 3 indicateurs d'emploi par année (30 mois, toutes disciplines, hors totaux de domaine) : taux d'insertion moyen, emplois stables moyens, et emplois cadre moyens. Retournez 'annee', 'taux_insertion', 'emplois_stables', 'emplois_cadre' (tous arrondis à 1 décimale), triés par année.", "en": "Show the evolution of 3 employment indicators per year (30 months, all disciplines, excluding domain totals): average placement rate, average stable employment, and average executive employment. Return 'annee', 'taux_insertion', 'emplois_stables', 'emplois_cadre' (all rounded to 1 decimal), sorted by year."},
        "expected_columns": ["annee", "taux_insertion", "emplois_stables", "emplois_cadre"],
        "expected_row_count": None,
        "hints": {"fr": ["Joignez statistique et enquete", "Utilisez AVG() pour chaque indicateur", "Un seul GROUP BY annee suffit pour les 3 métriques", "Certaines lignes sont le total d'autres lignes : écartez-les avec est_total = 0"], "en": ["Join statistique and enquete", "Use AVG() for each indicator", "A single GROUP BY annee is enough for all 3 metrics", "Some rows are the total of other rows: leave them out with est_total = 0"]},
        "optimal_query": "SELECT q.annee, ROUND(AVG(s.taux_insertion), 1) AS taux_insertion, ROUND(AVG(s.emplois_stables), 1) AS emplois_stables, ROUND(AVG(s.emplois_cadre), 1) AS emplois_cadre FROM statistique s JOIN enquete q ON s.id_enquete = q.id WHERE q.situation = '30 mois après le diplôme' AND s.taux_insertion IS NOT NULL AND s.est_total = 0 GROUP BY q.annee ORDER BY q.annee",
        "sorted_by": 0,
        "explanation": {"fr": "Une seule requête calcule 3 indicateurs en parallèle. GROUP BY annee est très efficace.", "en": "A single query calculates 3 indicators in parallel. GROUP BY year is very efficient."},
        "viz_type": "multi_line",
        "viz_config": {"x": "annee", "y": ["taux_insertion", "emplois_stables", "emplois_cadre"], "label": {"fr": "Indicateurs (%)", "en": "Indicators (%)"}},
    },
]


# ──────────────────────────────────────────────
# Endpoints
# ──────────────────────────────────────────────

@router.get("/schema")
def get_schema(db: Session = Depends(get_db)):
    """Retourne le schéma complet de la base (tables, colonnes, FK, index, row counts)."""
    tables = db.execute(text(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )).fetchall()

    schema = {}
    for (table_name,) in tables:
        cols = db.execute(text(f"PRAGMA table_info('{table_name}')")).fetchall()
        fks = db.execute(text(f"PRAGMA foreign_key_list('{table_name}')")).fetchall()
        indexes = db.execute(text(f"PRAGMA index_list('{table_name}')")).fetchall()
        count = db.execute(text(f"SELECT COUNT(*) FROM \"{table_name}\"")).scalar()

        schema[table_name] = {
            "columns": [
                {"name": c[1], "type": c[2] or "TEXT", "pk": bool(c[5]), "nullable": not c[3]}
                for c in cols
            ],
            "foreign_keys": [
                {"from_col": fk[3], "to_table": fk[2], "to_col": fk[4]}
                for fk in fks
            ],
            "indexes": [idx[1] for idx in indexes if idx[1]],
            "row_count": count,
        }

    return schema


@router.post("/execute")
def execute_sql(query: SqlQuery, lang: str = "fr"):
    """
    Exécute une requête SELECT en lecture seule.
    Retourne colonnes, lignes (max 1000), temps d'exécution.
    """
    result = run(clean(query.sql, lang), lang)
    return {
        "columns": result["columns"],
        "rows": [dict(zip(result["columns"], row)) for row in result["rows"]],
        "row_count": len(result["rows"]),
        "execution_time_ms": result["ms"],
        "truncated": result["truncated"],
    }


def without_explain(sql: str) -> str:
    return re.sub(r"^EXPLAIN\s+(QUERY\s+PLAN\s+)?", "", sql, flags=re.IGNORECASE)


@router.post("/explain")
def explain_sql(query: SqlQuery, lang: str = "fr"):
    """
    Exécute EXPLAIN QUERY PLAN et retourne le plan + score de complexité.
    """
    sql = without_explain(clean(query.sql, lang))
    result = run(f"EXPLAIN QUERY PLAN {sql}", lang)
    plan_rows = [dict(zip(result["columns"], row)) for row in result["rows"]]
    return {"plan": plan_rows, **compute_complexity_score(sql, plan_rows, lang)}


@router.get("/challenges")
def list_challenges(level: Optional[int] = Query(None, ge=1, le=3), lang: str = "fr"):
    """Liste des défis SQL (filtrable par niveau)."""
    challenges = CHALLENGES
    if level is not None:
        challenges = [c for c in challenges if c["level"] == level]

    return [
        {
            "id": c["id"],
            "level": c["level"],
            "title": c["title"].get(lang, c["title"].get("fr")),
            "question": c["question"].get(lang, c["question"].get("fr")),
            "has_viz": "viz_type" in c,
        }
        for c in challenges
    ]


@router.get("/challenges/{challenge_id}")
def get_challenge(challenge_id: int, lang: str = "fr"):
    """Détails d'un défi (question, indices, colonnes attendues)."""
    challenge = next((c for c in CHALLENGES if c["id"] == challenge_id), None)
    if not challenge:
        raise HTTPException(404, f"Défi #{challenge_id} introuvable" if lang == "fr" else f"Challenge #{challenge_id} not found")

    resp = {
        "id": challenge["id"],
        "level": challenge["level"],
        "title": challenge["title"].get(lang, challenge["title"].get("fr")),
        "question": challenge["question"].get(lang, challenge["question"].get("fr")),
        "expected_columns": challenge["expected_columns"],
        "expected_row_count": challenge["expected_row_count"],
        "hints": challenge["hints"].get(lang, challenge["hints"].get("fr")),
    }
    if "viz_type" in challenge:
        resp["viz_type"] = challenge["viz_type"]
        viz_cfg = challenge.get("viz_config", {})
        resp["viz_config"] = {
            **viz_cfg,
            "label": viz_cfg.get("label", {}).get(lang, viz_cfg.get("label", {}).get("fr", "")) if isinstance(viz_cfg.get("label"), dict) else viz_cfg.get("label", ""),
        }
    return resp


def one_clause_per_line(sql: str) -> str:
    """Break before each clause of a SELECT, subqueries indented. Function calls stay on one line."""
    words = r"('[^']*'|\(\s*SELECT\b|\(|\)|\b(?:SELECT|FROM|LEFT JOIN|JOIN|WHERE|GROUP BY|HAVING|ORDER BY|LIMIT)\b)"
    out, open_queries = "", [True]  # one entry per open parenthesis: is it a subquery?
    for token in re.split(words, sql):
        if token.startswith("("):
            open_queries.append(token != "(")
            if token != "(":
                token = "(\n" + "  " * (sum(open_queries) - 1) + "SELECT"
        elif token == ")":
            if open_queries.pop():
                token = "\n" + "  " * (sum(open_queries) - 1) + ")"
        elif re.fullmatch(words, token) and token[0] != "'" and open_queries[-1] and out:
            out = out.rstrip()
            token = "\n" + "  " * (sum(open_queries) - 1) + token
        out += token
    return out


@router.get("/challenges/{challenge_id}/solution")
def get_solution(challenge_id: int, lang: str = "fr"):
    """Requête de référence d'un défi, et pourquoi elle convient."""
    challenge = next((c for c in CHALLENGES if c["id"] == challenge_id), None)
    if not challenge:
        raise HTTPException(404, f"Défi #{challenge_id} introuvable" if lang == "fr" else f"Challenge #{challenge_id} not found")
    return {
        "sql": one_clause_per_line(challenge["optimal_query"]),
        "explanation": challenge["explanation"].get(lang, challenge["explanation"]["fr"]),
    }


@router.post("/challenges/{challenge_id}/submit")
def submit_challenge(challenge_id: int, submission: SqlQuery, lang: str = "fr", db: Session = Depends(get_db)):
    """
    Soumet une solution à un défi SQL.
    Une bonne réponse reçoit les scores, une réponse refusée reçoit la raison ("message") et aucun score.
    """
    challenge = next((c for c in CHALLENGES if c["id"] == challenge_id), None)
    if not challenge:
        raise HTTPException(404, f"Défi #{challenge_id} introuvable" if lang == "fr" else f"Challenge #{challenge_id} not found")

    user_sql = without_explain(clean(submission.sql, lang))
    user_result = run(user_sql, lang, max_rows=5000, plan=True)

    @cache
    def query(sql):
        return [tuple(row) for row in db.execute(text(sql))]

    start = time.perf_counter()
    opt_rows = query(challenge["optimal_query"])
    opt_time = time.perf_counter() - start

    correct = not user_result["truncated"] and is_correct(challenge, user_result["rows"], query)

    message = None
    user_scoring = opt_scoring = {"score": None, "grade": None, "feedback": []}
    if correct:
        reference = challenge["optimal_query"]
        opt_plan = db.execute(text(f"EXPLAIN QUERY PLAN {reference}")).mappings().all()
        opt_scoring = score_answer(reference, opt_plan, steps_of(reference), reference, opt_plan, lang)
        user_scoring = score_answer(user_sql, user_result["plan"], user_result["steps"], reference, opt_plan, lang)
    else:
        message = why_refused(challenge, user_result["columns"], user_result["rows"], user_result["truncated"], query, lang)

    def as_objects(columns, rows):
        return [dict(zip(columns, row)) for row in rows[:20]]

    base_resp = {
        "correct": correct,
        "message": message,
        "user_row_count": len(user_result["rows"]),
        "expected_row_count": len(user_result["rows"]) if correct else len(opt_rows),  # some accept several counts
        "user_rows": as_objects(user_result["columns"], user_result["rows"]),
        "expected_rows": as_objects(challenge["expected_columns"], opt_rows),
        "user_score": user_scoring["score"],
        "user_grade": user_scoring["grade"],
        "optimal_score": opt_scoring["score"],
        "optimal_grade": opt_scoring["grade"],
        "user_time_ms": user_result["ms"],
        "optimal_time_ms": round(opt_time * 1000, 2),
        "user_feedback": user_scoring["feedback"],
        "optimal_feedback": opt_scoring["feedback"],
        "explanation": challenge["explanation"].get(lang, challenge["explanation"].get("fr")),
    }
    if "viz_type" in challenge:
        viz_cfg = challenge.get("viz_config", {})
        base_resp["viz_type"] = challenge["viz_type"]
        base_resp["viz_config"] = {
            **viz_cfg,
            "label": viz_cfg.get("label", {}).get(lang, viz_cfg.get("label", {}).get("fr", "")) if isinstance(viz_cfg.get("label"), dict) else viz_cfg.get("label", ""),
        }
    return base_resp
