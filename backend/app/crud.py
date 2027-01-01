"""
CRUD functions for optimized database queries.

Rules kept by every function (docs/api-chiffres.md):
- a total is never listed, ranked or averaged with its details;
- one survey at a time: the same graduates answer at 18 and at 30 months;
- a national value is read in donnees_nationales, a mean is always named as such, with its coverage;
- a missing value stays None and has a reason, a real 0 stays 0.
"""
import csv
import io
from statistics import mean

from sqlalchemy import and_, exists, func, or_
from sqlalchemy.orm import Session, aliased
from .models import (
    Academie, Etablissement, Domaine, Discipline,
    Enquete, Statistique, DonneesNationales, REMARQUES,
)

SITUATIONS = ("18 mois après le diplôme", "30 mois après le diplôme")
SITUATION_PAR_DEFAUT = SITUATIONS[1]
SOURCE = ("Ministère chargé de l'enseignement supérieur, MESR-SIES, enquête nationale d'insertion professionnelle "
          "des diplômés de Master, "
          "https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-insertion_professionnelle-master/, "
          "mise à jour du 30 octobre 2023, Licence Ouverte v2.0 (Etalab)")

# Indicators compared between universities, then the others the evolution accepts.
COMPARES = ("taux_insertion", "salaire_net_median", "emplois_cadre", "emplois_stables",
            "emplois_temps_plein", "emplois_hors_region")
# The employment rates are first published in 2020. Their denominator includes inactive graduates, the one of
# the insertion rate does not: they are other series, never the continuation of taux_insertion.
PREMIERE_ANNEE = {"taux_emploi": "2020", "taux_emploi_salarie": "2020"}
EVOLUTION = (*COMPARES, "pct_femmes", *PREMIERE_ANNEE)


def raison_absence(remarque, nombre_reponses):
    """Why the empty figures of a row are empty."""
    raison = REMARQUES.get(remarque)
    if raison and raison != "fragile":
        return raison
    if nombre_reponses == 0:
        return "aucun_repondant"
    if nombre_reponses is not None and nombre_reponses < 30:
        return "moins_de_30_repondants"
    return "non_publie"


def arrondi(indicateur, valeur):
    return round(valeur, None if indicateur == "salaire_net_median" else 1)


def derniere_annee(db):
    return db.query(func.max(Enquete.annee)).scalar()


def diplome_de(db, discipline):
    """Each discipline belongs to one diploma; without a discipline, the LMD masters."""
    trouve = discipline and (
        db.query(Enquete.diplome).join(DonneesNationales, DonneesNationales.id_enquete == Enquete.id)
        .filter(DonneesNationales.code_discipline == discipline).order_by(Enquete.annee.desc()).first()
    )
    return trouve[0] if trouve else "MASTER LMD"


# ──────────────────────────────────────────────
# Academies
# ──────────────────────────────────────────────

def get_academies(db: Session):
    """List all académies with count of établissements."""
    results = (
        db.query(
            Academie.id,
            Academie.nom,
            func.count(Etablissement.id).label("nb_etablissements"),
        )
        .outerjoin(Etablissement, Etablissement.id_academie == Academie.id)
        .group_by(Academie.id, Academie.nom)
        .order_by(Academie.nom)
        .all()
    )
    return [{"id": r[0], "nom": r[1], "nb_etablissements": r[2]} for r in results]


# ──────────────────────────────────────────────
# Etablissements
# ──────────────────────────────────────────────

def get_etablissements(db: Session, academie: str = None, search: str = None):
    """List établissements with optional filters."""
    query = (
        db.query(
            Etablissement.id,
            Etablissement.nom,
            Etablissement.nom_actuel,
            Etablissement.id_paysage,
            Etablissement.id_academie,
            Academie.nom.label("academie_nom"),
            func.min(Enquete.annee),
            func.max(Enquete.annee),
        )
        .join(Academie, Etablissement.id_academie == Academie.id)
        .outerjoin(Statistique, Statistique.id_etablissement == Etablissement.id)
        .outerjoin(Enquete, Statistique.id_enquete == Enquete.id)
        .group_by(Etablissement.id)
    )
    if academie:
        query = query.filter(Etablissement.id_academie == academie)
    if search:
        query = query.filter(Etablissement.nom.ilike(f"%{search}%"))
    results = query.order_by(Etablissement.nom, Etablissement.id).all()
    return [
        {
            "id": r[0], "nom": r[1], "nom_actuel": r[2],
            "id_paysage": r[3], "id_academie": r[4], "academie_nom": r[5],
            "premiere_annee": r[6], "derniere_annee": r[7],
        }
        for r in results
    ]


# ──────────────────────────────────────────────
# Domaines & Disciplines
# ──────────────────────────────────────────────

def get_annees_total(db: Session):
    """{code: years in which it is a total}. A code missing here is never a total."""
    annees = {}
    for code, annee in (
        db.query(DonneesNationales.code_discipline, Enquete.annee)
        .join(Enquete, DonneesNationales.id_enquete == Enquete.id)
        .filter(DonneesNationales.est_total).distinct().order_by(Enquete.annee)
    ):
        annees.setdefault(code, []).append(annee)
    return annees


def get_domaines(db: Session):
    totaux = get_annees_total(db)
    details = {}
    for code, domaine in db.query(Discipline.code, Discipline.code_domaine):
        details[domaine] = details.get(domaine, 0) + (code not in totaux)
    results = (
        db.query(
            Domaine.code, Domaine.nom,
            func.count(Discipline.code).label("nb_disciplines"),
        )
        .outerjoin(Discipline, Discipline.code_domaine == Domaine.code)
        .group_by(Domaine.code, Domaine.nom)
        .order_by(Domaine.nom)
        .all()
    )
    return [
        {"code": r[0], "nom": r[1], "nb_disciplines": r[2], "nb_details": details.get(r[0], 0)}
        for r in results
    ]


def get_disciplines(db: Session, domaine: str = None):
    query = (
        db.query(
            Discipline.code, Discipline.nom,
            Discipline.code_domaine, Domaine.nom.label("domaine_nom"),
        )
        .join(Domaine, Discipline.code_domaine == Domaine.code)
    )
    if domaine:
        query = query.filter(Discipline.code_domaine == domaine)
    results = query.order_by(Discipline.code).all()
    totaux = get_annees_total(db)
    return [
        {"code": r[0], "nom": r[1], "code_domaine": r[2], "domaine_nom": r[3],
         "annees_total": totaux.get(r[0], [])}
        for r in results
    ]


# ──────────────────────────────────────────────
# Statistiques
# ──────────────────────────────────────────────

COLONNES = {
    "id": Statistique.id,
    "id_etablissement": Statistique.id_etablissement,
    "etablissement_nom": Etablissement.nom,
    "code_discipline": Statistique.code_discipline,
    "discipline_nom": Discipline.nom,
    "annee": Enquete.annee,
    "situation": Enquete.situation,
    "diplome": Enquete.diplome,
    **{nom: getattr(Statistique, nom) for nom in (
        "nombre_reponses", "taux_reponse", "poids_discipline",
        "taux_insertion", "emplois_cadre", "emplois_cadre_ou_prof_inter",
        "emplois_stables", "emplois_temps_plein", "emplois_hors_region",
        "salaire_net_median", "salaire_brut_annuel",
        "taux_chomage_regional", "salaire_median_regional",
        "salaire_regional_q1", "salaire_regional_q3",
        "pct_femmes", "pct_boursiers",
        "taux_emploi", "taux_emploi_salarie", "remarque", "est_total",
    )},
}
TRIS = tuple(c for c in COLONNES if c not in ("id", "remarque", "est_total"))


def lignes(db: Session, *colonnes):
    return (
        db.query(*colonnes)
        .select_from(Statistique)
        .join(Etablissement, Statistique.id_etablissement == Etablissement.id)
        .join(Discipline, Statistique.code_discipline == Discipline.code)
        .join(Enquete, Statistique.id_enquete == Enquete.id)
    )


def niveau_domaine():
    """Rows that cover a whole domain: its total, or its only code when the survey has no detail."""
    national, discipline = aliased(DonneesNationales), aliased(Discipline)
    return or_(Statistique.est_total, ~exists().where(and_(
        national.id_enquete == Statistique.id_enquete, national.est_total,
        national.code_discipline == discipline.code, discipline.code_domaine == Discipline.code_domaine,
    )))


def filtrer(
    query, annee=None, discipline=None, domaine=None, etablissement=None, academie=None,
    situation=None, diplome=None, min_reponses=None, niveau="detail",
):
    for colonne, valeur in (
        (Enquete.annee, annee), (Statistique.code_discipline, discipline), (Discipline.code_domaine, domaine),
        (Statistique.id_etablissement, etablissement), (Etablissement.id_academie, academie),
        (Enquete.situation, situation), (Enquete.diplome, diplome),
    ):
        if valeur:
            query = query.filter(colonne == valeur)
    if min_reponses is not None:
        query = query.filter(Statistique.nombre_reponses >= min_reponses)
    if not discipline:  # one code never holds a total and its details
        query = query.filter(niveau_domaine() if niveau == "domaine" else ~Statistique.est_total)
    return query


def compter_remarques(query):
    """{reason: rows} among the rows of the query that carry a remark."""
    comptes = (
        query.with_entities(Statistique.remarque, func.count())
        .filter(Statistique.remarque.isnot(None)).group_by(Statistique.remarque).all()
    )
    return {REMARQUES[remarque]: n for remarque, n in comptes}


def get_statistiques(
    db: Session, exclude_fragile: bool = False, tri: str = "annee", ordre: str = "desc",
    limit: int = None, offset: int = 0, **filtres,
):
    """Multi-filter query on statistiques with JOINs. Without a limit: every row."""
    query = filtrer(lignes(db, *COLONNES.values()), **filtres)
    exclues = {}
    if exclude_fragile:
        exclues = compter_remarques(query)
        query = query.filter(Statistique.remarque.is_(None))

    total = query.count()
    colonne = COLONNES[tri]
    query = query.order_by(
        colonne.is_(None), colonne.desc() if ordre == "desc" else colonne.asc(),
        Enquete.annee.desc(), Etablissement.nom, Statistique.id_etablissement,
        Statistique.code_discipline, Enquete.situation, Statistique.id,
    )
    data = []
    for r in query.offset(offset).limit(limit):
        ligne = dict(zip(COLONNES, r))
        vide = any(ligne[c] is None for c in COMPARES)
        ligne["raison_absence"] = raison_absence(ligne["remarque"], ligne["nombre_reponses"]) if vide else None
        data.append(ligne)
    return {
        "total": total,
        "niveau": "discipline" if filtres.get("discipline") else filtres.get("niveau", "detail"),
        "tri": tri,
        "ordre": ordre,
        "fragiles_exclues": sum(exclues.values()),
        "exclues_par_raison": exclues,
        "data": data,
    }


def exporter_statistiques(db: Session, exclude_fragile: bool, tri: str, ordre: str, **filtres):
    """The filtered rows as CSV, after "#" lines that give the source, the filters and the excluded rows."""
    resultat = get_statistiques(db, exclude_fragile=exclude_fragile, tri=tri, ordre=ordre, **filtres)
    choisis = {**filtres, "niveau": resultat["niveau"], "exclude_fragile": "oui" if exclude_fragile else "non",
               "tri": f"{tri} {ordre}"}
    sortie = io.StringIO()
    sortie.write("\ufeff")
    for note in (
        f"Source : {SOURCE}",
        "Filtres : " + " ; ".join(f"{nom} = {valeur}" for nom, valeur in choisis.items() if valeur not in (None, "")),
        f"Lignes : {resultat['total']}",
        f"Lignes fragiles exclues : {resultat['fragiles_exclues']}",
        "Une case vide est une valeur non publiée, pas un zéro (voir raison_absence)",
    ):
        sortie.write(f"# {note}\r\n")
    table = csv.writer(sortie, delimiter=";")
    table.writerow([*COLONNES, "raison_absence"])
    for ligne in resultat["data"]:
        table.writerow([
            "" if v is None else int(v) if isinstance(v, bool) or isinstance(v, float) and v.is_integer() else v
            for v in ligne.values()
        ])
    return sortie.getvalue()


# ──────────────────────────────────────────────
# Analytics
# ──────────────────────────────────────────────

def get_national(db: Session, indicateurs, annee, situation, discipline):
    """Published national row of one discipline in one survey, or None."""
    r = (
        db.query(DonneesNationales.nombre_reponses, *(getattr(DonneesNationales, i) for i in indicateurs))
        .join(Enquete, DonneesNationales.id_enquete == Enquete.id)
        .filter(Enquete.annee == annee, Enquete.situation == situation,
                DonneesNationales.code_discipline == discipline)
        .first()
    )
    return dict(zip(("nombre_reponses", *indicateurs), r)) if r else None


def get_classement(
    db: Session, indicateur: str, limit: int = 10, annee: str = None,
    discipline: str = None, situation: str = None, diplome: str = None, niveau: str = "detail",
):
    """
    Published values from the highest to the lowest, for one situation.

    Rows with a remark or under 30 respondents are left out; the first ones are counted. Without a year,
    every year is ranked. Equal values share a rank; "ex_aequo_masques" counts the rows that equal the last
    one shown and that the limit leaves out.
    """
    situation = situation or SITUATION_PAR_DEFAUT
    colonne = COLONNES[indicateur]
    query = filtrer(
        lignes(db, Etablissement.nom, Discipline.nom, colonne, *(COLONNES[c] for c in (
            "annee", "situation", "id_etablissement", "code_discipline", "nombre_reponses", "remarque", "est_total"))),
        annee=annee, discipline=discipline, situation=situation, diplome=diplome, min_reponses=30, niveau=niveau,
    ).filter(colonne.isnot(None))
    exclues = compter_remarques(query)
    query = query.filter(Statistique.remarque.is_(None))
    total = query.count()
    results = query.order_by(
        colonne.desc(), Statistique.nombre_reponses.desc(), Etablissement.nom, Statistique.id,
    ).limit(limit).all()
    valeurs = [r[2] for r in results]
    ex_aequo = query.filter(colonne == valeurs[-1]).count() - valeurs.count(valeurs[-1]) if valeurs else 0
    national = annee and discipline and get_national(db, [indicateur], annee, situation, discipline)
    return {
        "perimetre": {"annee": annee or None, "situation": situation, "diplome": diplome or None,
                      "discipline": discipline or None, "niveau": "discipline" if discipline else niveau},
        "indicateur": indicateur,
        "national": {"valeur": national[indicateur], "nombre_reponses": national["nombre_reponses"]}
        if national else None,
        "total": total,
        "fragiles_exclues": sum(exclues.values()),
        "ex_aequo_masques": ex_aequo,
        "data": [
            {
                "rang": valeurs.index(r[2]) + 1, "etablissement": r[0], "discipline": r[1], "valeur": r[2],
                "annee": r[3], "situation": r[4], "id_etablissement": r[5], "code_discipline": r[6],
                "nombre_reponses": r[7], "remarque": r[8], "est_total": r[9],
            }
            for r in results
        ],
    }


def get_top(db: Session, indicateur: str, **filtres):
    """Former shape of the rankings: a list numbered from 1, with the value under the name of the indicator."""
    rows = get_classement(db, indicateur, **filtres)["data"]
    return [{**r, "rang": i, indicateur: r["valeur"]} for i, r in enumerate(rows, 1)]


def get_evolution(
    db: Session, indicateur: str = "salaire_net_median",
    discipline: str = None, etablissement: str = None,
    situation: str = None, diplome: str = None,
):
    """
    One point per survey, for one situation. "nature" says what the value is:
    nationale (published for the discipline), universite (published for the university and the discipline) or
    moyenne_simple (no discipline asked: mean over the published details).
    """
    situation = situation or SITUATION_PAR_DEFAUT
    diplome = diplome or diplome_de(db, discipline)
    enquetes = (
        db.query(Enquete.annee).filter(Enquete.situation == situation, Enquete.diplome == diplome)
        .filter(Enquete.annee >= PREMIERE_ANNEE.get(indicateur, "")).order_by(Enquete.annee).all()
    )
    par_annee = {annee: [] for (annee,) in enquetes}
    for annee, *ligne in filtrer(
        lignes(db, Enquete.annee, COLONNES[indicateur], Statistique.nombre_reponses, Statistique.remarque,
               Statistique.id_etablissement, Statistique.code_discipline),
        discipline=discipline, etablissement=etablissement, situation=situation, diplome=diplome,
    ):
        if annee in par_annee:
            par_annee[annee].append(ligne)

    points = []
    for annee, toutes in par_annee.items():
        # A university that did not take part is not in the coverage: "16 universities out of 53".
        presentes = [ligne for ligne in toutes if REMARQUES.get(ligne[2]) != "non_participation"]
        avec_valeur = [ligne for ligne in presentes if ligne[0] is not None]
        moyenne = round(mean(ligne[0] for ligne in avec_valeur), 1) if avec_valeur else None
        point = {
            "annee": annee,
            "nb_valeurs": len(avec_valeur),
            "nb_universites": len({ligne[3] for ligne in presentes}),
            "nb_disciplines": len({ligne[4] for ligne in presentes}),
            "nb_fragiles": sum(ligne[2] is not None for ligne in avec_valeur),
            "raison": None,
        }
        if discipline and not etablissement:
            national = get_national(db, [indicateur], annee, situation, discipline) or {}
            valeur = national.get(indicateur)
            point.update(nature="nationale", valeur=valeur, nb_reponses=national.get("nombre_reponses"),
                         moyenne_simple=moyenne)
            if valeur is None:
                point["raison"] = "non_publie"
        elif discipline:
            valeur, reponses, remarque = toutes[0][:3] if toutes else (None, None, None)
            point.update(nature="universite", valeur=valeur, nb_reponses=reponses, moyenne_simple=None)
            if valeur is None:
                point["raison"] = (raison_absence(remarque, reponses) if toutes else
                                   raison_sans_ligne(db, etablissement, annee, situation, diplome))
        else:
            point.update(nature="moyenne_simple", valeur=moyenne, moyenne_simple=moyenne,
                         nb_reponses=sum(ligne[1] or 0 for ligne in presentes) if presentes else None)
            if moyenne is None:
                point["raison"] = ("aucune_valeur_publiee" if toutes else
                                   raison_sans_ligne(db, etablissement, annee, situation, diplome))
        points.append(point)
    return points


def raison_sans_ligne(db: Session, etablissement, annee, situation, diplome):
    """Why a university has no row at all for what is asked."""
    if not db.get(Etablissement, etablissement):
        return "etablissement_inconnu"
    enquete = db.query(Enquete.id).filter_by(annee=annee, situation=situation, diplome=diplome).scalar()
    if enquete is None:
        return "enquete_inexistante"
    present = db.query(Statistique.id).filter_by(id_etablissement=etablissement, id_enquete=enquete).first()
    return "discipline_absente" if present else "absente_de_l_enquete"


def get_comparaison(
    db: Session, etablissement_ids: list,
    annee: str = None, discipline: str = None, situation: str = None, diplome: str = None,
):
    """
    Several universities on one survey.

    With a discipline: the published values. Without: for each indicator, the simple mean over the disciplines
    for which every university that has published values has one. A university without data keeps its line.
    """
    annee = annee or derniere_annee(db)
    situation = situation or SITUATION_PAR_DEFAUT
    diplome = diplome or diplome_de(db, discipline)
    ids = list(dict.fromkeys(etablissement_ids))
    noms = dict(db.query(Etablissement.id, Etablissement.nom).filter(Etablissement.id.in_(ids)).all())

    par_etab = {i: {} for i in ids}
    for etab, code, reponses, remarque, *valeurs in filtrer(
        lignes(db, Statistique.id_etablissement, Statistique.code_discipline, Statistique.nombre_reponses,
               Statistique.remarque, *(COLONNES[c] for c in COMPARES)),
        annee=annee, discipline=discipline, situation=situation, diplome=diplome,
    ).filter(Statistique.id_etablissement.in_(ids)):
        par_etab[etab][code] = {"reponses": reponses, "remarque": remarque, **dict(zip(COMPARES, valeurs))}

    communes = {}
    for ind in COMPARES:
        publies = [{c for c, r in rows.items() if r[ind] is not None} for rows in par_etab.values()]
        communes[ind] = sorted(set.intersection(*(p for p in publies if p))) if any(publies) else []

    data = []
    for i, rows in par_etab.items():
        reponses = [r["reponses"] for r in rows.values() if r["reponses"] is not None]
        ligne = {
            "id": i, "etablissement": noms.get(i, i), "annee": annee,
            "nombre_reponses": sum(reponses) if reponses else None,
            "fragile": any(REMARQUES.get(r["remarque"]) == "fragile" for r in rows.values()),
            "raison": None, "raisons": {},
        }
        causes = {raison_absence(r["remarque"], r["reponses"]) for r in rows.values()}
        cause = causes.pop() if len(causes) == 1 else "aucune_valeur_publiee"
        for ind in COMPARES:
            valeurs = [rows[c][ind] for c in communes[ind] if c in rows and rows[c][ind] is not None]
            ligne[ind] = arrondi(ind, mean(valeurs)) if valeurs else None
            if not valeurs:
                publiee = any(r[ind] is not None for r in rows.values())
                ligne["raisons"][ind] = "aucune_discipline_commune" if publiee else cause
        if not rows:
            ligne["raison"] = raison_sans_ligne(db, i, annee, situation, diplome)
            ligne["raisons"] = dict.fromkeys(COMPARES, ligne["raison"])
        elif len(ligne["raisons"]) == len(COMPARES):
            raisons = set(ligne["raisons"].values())
            ligne["raison"] = raisons.pop() if len(raisons) == 1 else "aucune_valeur_publiee"
        data.append(ligne)
    return {
        "perimetre": {"annee": annee, "situation": situation, "diplome": diplome, "discipline": discipline or None},
        "nature": "publiee" if discipline else "moyenne_simple",
        "disciplines_communes": communes,
        "national": get_national(db, COMPARES, annee, situation, discipline) if discipline else None,
        "data": data,
    }
