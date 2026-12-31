"""Query parameters shared by the routes. An empty value means no filter; an unknown one is refused (422)."""
from typing import Annotated, Literal, Optional

from fastapi import Query

Annee = Annotated[Optional[str], Query(pattern="^(20[0-9]{2})?$", description="Année du diplôme (2010…2020)")]
CodeDiscipline = Annotated[Optional[str], Query(pattern="^(disc[0-9]{2})?$",
                                                description="Code discipline (disc01…disc20)")]
Situation = Annotated[Optional[str], Query(pattern="^((18|30) mois après le diplôme)?$",
                                           description="18 ou 30 mois après le diplôme")]
Diplome = Annotated[Optional[str], Query(pattern="^(MASTER (LMD|ENS))?$", description="MASTER LMD ou MASTER ENS")]
Niveau = Annotated[Literal["detail", "domaine"], Query(
    description="detail : jamais les totaux ; domaine : une ligne par domaine. Sans effet si une discipline est choisie")]
