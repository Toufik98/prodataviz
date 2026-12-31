"""Router for analytics endpoints — rankings, evolution, comparisons."""
from typing import Annotated, List, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from ..database import get_db
from .. import crud
from ..filtres import Annee, CodeDiscipline, Diplome, Niveau, Situation

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])

Ids = Annotated[List[str], Query(min_length=1, max_length=10, description="N° UAI des établissements à comparer")]
Limite = Annotated[int, Query(ge=1, le=50)]


@router.get("/classement")
def classement(
    indicateur: Literal[crud.COMPARES] = "salaire_net_median",
    limit: Limite = 10,
    annee: Annee = None,
    discipline: CodeDiscipline = None,
    situation: Situation = None,
    diplome: Diplome = None,
    niveau: Niveau = "detail",
    db: Session = Depends(get_db),
):
    """Classement sur une seule enquête (par défaut la dernière année, à 30 mois), avec ce qui en est exclu."""
    return crud.get_classement(db, indicateur, limit=limit, annee=annee or crud.derniere_annee(db),
                               discipline=discipline, situation=situation, diplome=diplome, niveau=niveau)


@router.get("/top-salaires")
def top_salaires(
    limit: Limite = 10,
    annee: Annee = None,
    discipline: CodeDiscipline = None,
    situation: Situation = None,
    db: Session = Depends(get_db),
):
    """Top N établissements par salaire net médian. Sans année, toutes les années sont mêlées."""
    return crud.get_top(db, "salaire_net_median", limit=limit, annee=annee,
                        discipline=discipline, situation=situation)


@router.get("/top-insertion")
def top_insertion(
    limit: Limite = 10,
    annee: Annee = None,
    discipline: CodeDiscipline = None,
    situation: Situation = None,
    db: Session = Depends(get_db),
):
    """Top N établissements par taux d'insertion (≥30 répondants). Sans année, toutes les années sont mêlées."""
    return crud.get_top(db, "taux_insertion", limit=limit, annee=annee,
                        discipline=discipline, situation=situation)


@router.get("/evolution")
def evolution(
    indicateur: Literal[crud.EVOLUTION] = "salaire_net_median",
    discipline: CodeDiscipline = None,
    etablissement: str = Query(None),
    situation: Situation = None,
    diplome: Diplome = None,
    db: Session = Depends(get_db),
):
    """Évolution d'un indicateur par année, à 30 mois par défaut. « nature » dit ce qu'est la valeur."""
    return crud.get_evolution(db, indicateur=indicateur, discipline=discipline, etablissement=etablissement,
                              situation=situation, diplome=diplome)


@router.get("/comparaison")
def comparaison(
    ids: Ids,
    annee: Annee = None,
    discipline: CodeDiscipline = None,
    situation: Situation = None,
    diplome: Diplome = None,
    db: Session = Depends(get_db),
):
    """Comparer des établissements sur une seule enquête et un périmètre commun."""
    return crud.get_comparaison(db, etablissement_ids=ids, annee=annee, discipline=discipline,
                                situation=situation, diplome=diplome)


@router.get("/comparer")
def comparer(resultat: dict = Depends(comparaison)):
    """Ancienne forme de /comparaison : seulement la liste des établissements."""
    return resultat["data"]
