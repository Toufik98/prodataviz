"""
Seed script: reads the JSON data, cleans it, and populates the SQLite database.

Pipeline:
  1. Read JSON (19,603 records)
  2. Check every record: an unexpected value stops the build before the database is touched
  3. Separate UNIV (national aggregates) from per-establishment records
  4. Convert ns/nd/fe/. → None, str → int/float ("1 710" is 1710)
  5. Mark, survey by survey, the rows that are the total of others (est_total)
  6. Insert into 7 normalized tables
  7. Create analytical indexes
  8. VACUUM for optimal file size
"""
import json
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

# Add parent dir so we can import app modules
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import text
from app.database import engine, SessionLocal, Base
from app.models import (
    Academie, Etablissement, Domaine, Discipline,
    Enquete, Statistique, DonneesNationales, REMARQUES,
)

# ──────────────────────────────────────────────
# Configuration
# ──────────────────────────────────────────────

DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"
JSON_PATH = DATA_DIR / "fr-esr-insertion_professionnelle-master.json"
DB_PATH = DATA_DIR / "prodataviz.db"

# Absent values: ns = not significant (under 30 respondents), nd = not available, fe and "." = no figure
NULL_VALUES = {"ns", "nd", ".", "", "fe"}

# Column in the database → field in the source
INDICATEURS = {
    "nombre_reponses": "nombre_de_reponses",
    "taux_reponse": "taux_de_reponse",
    "poids_discipline": "poids_de_la_discipline",
    "taux_insertion": "taux_dinsertion",
    "emplois_cadre": "emplois_cadre",
    "emplois_cadre_ou_prof_inter": "emplois_cadre_ou_professions_intermediaires",
    "emplois_stables": "emplois_stables",
    "emplois_temps_plein": "emplois_a_temps_plein",
    "emplois_hors_region": "emplois_exterieurs_a_la_region_de_luniversite",
    "salaire_net_median": "salaire_net_median_des_emplois_a_temps_plein",
    "salaire_brut_annuel": "salaire_brut_annuel_estime",
    "taux_chomage_regional": "taux_de_chomage_regional",
    "salaire_median_regional": "salaire_net_mensuel_median_regional",
    "salaire_regional_q1": "salaire_net_mensuel_regional_1er_quartile",
    "salaire_regional_q3": "salaire_net_mensuel_regional_3eme_quartile",
    "pct_femmes": "femmes",
    "pct_boursiers": "de_diplomes_boursiers",
    "taux_emploi": "taux_d_emploi",
    "taux_emploi_salarie": "taux_d_emploi_salarie_en_france",
}

# (year, establishment, code of the total) → responses in the total that no published detail explains.
# Sciences 2018: Versailles Saint-Quentin declares 71 responses but details only 61. The national rows
# carry the same 10 (9 032 for 9 022).
ECARTS_CONNUS = {("2018", "0781944P", "disc12"): 10, ("2018", "UNIV", "disc12"): 10}


# ──────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────

class RejetInattendu(ValueError):
    """The source holds something this script does not know how to read."""


NOMBRE = re.compile(r"\d+(\.\d+)?|\d{1,3}([ \u00a0\u202f]\d{3})+", re.ASCII)


def nombre(val):
    """Read a number of the source: None if it is absent, ValueError if the text is unexpected."""
    if val is None or val in NULL_VALUES:
        return None
    if not NOMBRE.fullmatch(val):
        raise ValueError(f"unexpected number {val!r}")
    val = re.sub(r"[ \u00a0\u202f]", "", val)
    return float(val) if "." in val else int(val)


def indicateurs(fields):
    return {column: nombre(fields.get(source)) for column, source in INDICATEURS.items()}


def cle_enquete(fields):
    return fields.get("annee"), fields.get("situation"), fields.get("diplome")


def reperer_totaux(rows):
    """
    {(survey, code of the total): codes of its details}, from the rows themselves.

    The code that covers a whole domain is named "Ensemble …" or like the domain. It is a total only in
    the surveys that also hold other codes of the domain: "Masters enseignement" is one in 2011, not after.
    """
    codes = defaultdict(set)
    for f in rows:
        codes[cle_enquete(f), f["code_du_domaine"]].add(f["code_de_la_discipline"])
    domaine_entier = {
        f["code_du_domaine"]: f["code_de_la_discipline"] for f in rows
        if f["discipline"].startswith("Ensemble ") or f["discipline"] == f["domaine"]
    }
    return {
        (enquete, domaine_entier[domaine]): presents - {domaine_entier[domaine]}
        for (enquete, domaine), presents in codes.items()
        if domaine_entier.get(domaine) in presents and len(presents) > 1
    }


def controler(rows):
    """Refuse the file if a key, a number, a remark or a sum is unexpected. Returns the totals."""
    rejets = []
    obligatoires = ("annee", "situation", "diplome", "numero_de_l_etablissement", "etablissement",
                    "code_de_la_discipline", "discipline", "code_du_domaine", "domaine")
    reponses = {}
    for i, f in enumerate(rows):
        absents = [k for k in obligatoires if not f.get(k)]
        if f.get("numero_de_l_etablissement") != "UNIV" and not f.get("code_de_l_academie"):
            absents.append("code_de_l_academie")
        if absents:
            rejets.append(f"record {i}: missing {', '.join(absents)}")
            continue
        cle = (*cle_enquete(f), f["numero_de_l_etablissement"], f["code_de_la_discipline"])
        if cle in reponses:
            rejets.append(f"{cle}: duplicate")
        reponses[cle] = None
        for source in INDICATEURS.values():
            try:
                valeur = nombre(f.get(source))
            except ValueError as e:
                rejets.append(f"{cle}: {source}, {e}")
                continue
            if source == "nombre_de_reponses":
                reponses[cle] = valeur
        if f.get("remarque") and f["remarque"] not in REMARQUES:
            rejets.append(f"{cle}: unknown remark {f['remarque']!r}")
    if rejets:
        raise RejetInattendu(f"{len(rejets)} unexpected values:\n" + "\n".join(rejets[:20]))

    # A total is proved by the sum of its details, for each establishment and at national level.
    totaux = reperer_totaux(rows)
    bilan = Counter()
    for (*enquete, etablissement, code), total in reponses.items():
        details = totaux.get((tuple(enquete), code))
        if not details:
            continue
        valeurs = [reponses[c] for d in details if (c := (*enquete, etablissement, d)) in reponses]
        if total is None or None in valeurs:
            bilan["not comparable, a count is missing"] += 1
            continue
        ecart = total - sum(valeurs)
        if ecart != ECARTS_CONNUS.get((enquete[0], etablissement, code), 0):
            rejets.append(f"{(*enquete, etablissement, code)}: total {total}, details {sum(valeurs)}")
        bilan["known gap" if ecart else "equal to the sum of the details"] += 1
    if rejets:
        raise RejetInattendu(f"{len(rejets)} totals differ from their details:\n" + "\n".join(rejets[:20]))
    print("🧮  Totals: " + ", ".join(f"{n} {quoi}" for quoi, n in bilan.items()))
    return totaux


def safe_text(val):
    """Return text or None."""
    if val is None or val in NULL_VALUES:
        return None
    return str(val).strip() or None


def extract_fields(record):
    """Extract the 'fields' dict from a data.gouv.fr JSON record."""
    return record.get("fields", {})


# ──────────────────────────────────────────────
# Main seed logic
# ──────────────────────────────────────────────

def seed():
    start = time.time()

    # ── 1. Load JSON ──
    print(f"📥  Loading {JSON_PATH.name}...")
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        raw_data = json.load(f)
    print(f"    → {len(raw_data):,} records loaded\n")

    # ── 2. Check, then separate UNIV from per-establishment ──
    raw_fields = [extract_fields(rec) for rec in raw_data]
    totaux = controler(raw_fields)
    univ_records = [f for f in raw_fields if f["numero_de_l_etablissement"] == "UNIV"]
    etab_records = [f for f in raw_fields if f["numero_de_l_etablissement"] != "UNIV"]

    print(f"🔀  Separated: {len(etab_records):,} per-establishment, "
          f"{len(univ_records)} national\n")

    # ── 3. Create database ──
    if DB_PATH.exists():
        DB_PATH.unlink()
        print(f"🗑️   Removed existing {DB_PATH.name}")

    print(f"🏗️   Creating database schema...")
    Base.metadata.create_all(bind=engine)
    print(f"    → 7 tables created\n")

    session = SessionLocal()

    try:
        # ── 4. Insert Academies ──
        print("📍  Inserting Academies...")
        academies = {}
        for fields in etab_records:
            code = fields.get("code_de_l_academie")
            nom = fields.get("academie")
            if code and code not in academies:
                academies[code] = nom
        for code, nom in academies.items():
            session.add(Academie(id=code, nom=nom))
        session.flush()
        print(f"    → {len(academies)} académies\n")

        # ── 5. Insert Domaines ──
        print("📚  Inserting Domaines...")
        domaines = {}
        for fields in raw_data:
            f = extract_fields(fields)
            code = f.get("code_du_domaine")
            nom = f.get("domaine")
            if code and code not in domaines:
                domaines[code] = nom
        for code, nom in domaines.items():
            session.add(Domaine(code=code, nom=nom))
        session.flush()
        print(f"    → {len(domaines)} domaines\n")

        # ── 6. Insert Disciplines ──
        print("🎓  Inserting Disciplines...")
        disciplines = {}
        for fields in raw_data:
            f = extract_fields(fields)
            code = f.get("code_de_la_discipline")
            code_dom = f.get("code_du_domaine")
            nom = f.get("discipline")
            if code and code not in disciplines:
                disciplines[code] = (code_dom, nom)
        for code, (code_dom, nom) in disciplines.items():
            session.add(Discipline(code=code, code_domaine=code_dom, nom=nom))
        session.flush()
        print(f"    → {len(disciplines)} disciplines\n")

        # ── 7. Insert Etablissements ──
        print("🏫  Inserting Etablissements...")
        etablissements = {}
        for fields in etab_records:
            etab_id = fields.get("numero_de_l_etablissement")
            if etab_id and etab_id not in etablissements:
                etablissements[etab_id] = {
                    "id_academie": fields.get("code_de_l_academie"),
                    "nom": fields.get("etablissement"),
                    "nom_actuel": safe_text(fields.get("etablissementactuel")),
                    "id_paysage": safe_text(fields.get("id_paysage")),
                }
        for etab_id, info in etablissements.items():
            session.add(Etablissement(id=etab_id, **info))
        session.flush()
        print(f"    → {len(etablissements)} établissements\n")

        # ── 8. Insert Enquetes ──
        print("📊  Inserting Enquetes...")
        enquetes = {}  # (annee, situation, diplome) → id
        for fields in raw_data:
            f = extract_fields(fields)
            key = cle_enquete(f)
            if key not in enquetes:
                enq = Enquete(annee=key[0], situation=key[1], diplome=key[2])
                session.add(enq)
                session.flush()
                enquetes[key] = enq.id
        print(f"    → {len(enquetes)} enquêtes\n")

        # ── 9. Insert Statistiques ──
        print("📈  Inserting Statistiques...")
        stat_count = 0
        batch = []
        for fields in etab_records:
            enq_key = cle_enquete(fields)
            enq_id = enquetes[enq_key]
            etab_id = fields.get("numero_de_l_etablissement")
            disc_code = fields.get("code_de_la_discipline")

            stat = Statistique(
                id_etablissement=etab_id,
                code_discipline=disc_code,
                id_enquete=enq_id,
                est_total=(enq_key, disc_code) in totaux,
                **indicateurs(fields),
                remarque=safe_text(fields.get("remarque")),
            )
            batch.append(stat)
            stat_count += 1

            # Batch insert every 1000 rows
            if len(batch) >= 1000:
                session.add_all(batch)
                session.flush()
                batch = []

        if batch:
            session.add_all(batch)
            session.flush()
        print(f"    → {stat_count:,} statistiques\n")

        # ── 10. Insert Donnees Nationales ──
        print("🌍  Inserting Données Nationales...")
        nat_count = 0
        batch = []
        for fields in univ_records:
            enq_key = cle_enquete(fields)
            enq_id = enquetes[enq_key]
            disc_code = fields.get("code_de_la_discipline")

            nat = DonneesNationales(
                code_discipline=disc_code,
                id_enquete=enq_id,
                est_total=(enq_key, disc_code) in totaux,
                **indicateurs(fields),
            )
            batch.append(nat)
            nat_count += 1

            if len(batch) >= 500:
                session.add_all(batch)
                session.flush()
                batch = []

        if batch:
            session.add_all(batch)
            session.flush()
        print(f"    → {nat_count} données nationales\n")

        # ── 11. Create analytical indexes ──
        print("🔧  Creating analytical indexes...")
        analytical_indexes = [
            "CREATE INDEX IF NOT EXISTS idx_stat_insertion ON statistique(taux_insertion DESC)",
            "CREATE INDEX IF NOT EXISTS idx_stat_salaire ON statistique(salaire_net_median DESC)",
        ]
        for idx_sql in analytical_indexes:
            session.execute(text(idx_sql))
        print(f"    → {len(analytical_indexes)} analytical indexes\n")

        # ── 12. Commit ──
        session.commit()
        print("✅  All data committed successfully!")

    except Exception as e:
        session.rollback()
        DB_PATH.unlink(missing_ok=True)  # never leave a half-built database behind
        print(f"\n❌  Error: {e}")
        raise
    finally:
        session.close()

    # ── 13. VACUUM ──
    print("🧹  VACUUM for optimal file size...")
    with engine.connect() as conn:
        conn.execute(text("VACUUM"))

    elapsed = time.time() - start
    db_size = DB_PATH.stat().st_size / (1024 * 1024)
    print(f"\n🎉  Done in {elapsed:.1f}s — Database: {db_size:.1f} MB")
    print(f"    {DB_PATH}")

    # ── Summary ──
    session = SessionLocal()
    tables = ["academie", "etablissement", "domaine", "discipline",
              "enquete", "statistique", "donnees_nationales"]
    print("\n📋  Summary:")
    for table in tables:
        count = session.execute(text(f"SELECT COUNT(*) FROM {table}")).scalar()
        print(f"    {table:.<30} {count:>6}")
    session.close()


if __name__ == "__main__":
    seed()
