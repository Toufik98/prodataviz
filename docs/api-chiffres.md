# Les chiffres de l'API : ce qu'ils disent, ce que l'interface affiche

Contrat entre `backend/` et `frontend/`. Tests : `backend/tests/test_chiffres.py`.

## Règles

1. **Un total n'est jamais mêlé à ses détails.** `est_total` vaut vrai si la même enquête contient les détails de la ligne : `disc01`, `disc07` et `disc12` chaque année, `disc18` (masters enseignement) en 2011 seulement. Les autres années, `disc18` est la seule ligne de son domaine et n'est donc pas un total.
2. **Une seule situation à la fois.** Les mêmes diplômés répondent à 18 et à 30 mois : leurs réponses ne s'additionnent pas. Sans choix, l'évolution, les classements et la comparaison portent sur 30 mois.
3. **La valeur nationale est celle du ministère**, lue dans `donnees_nationales`. Une moyenne simple s'appelle toujours « moyenne simple » et porte sa couverture.
4. **Une valeur absente est `null`, avec une raison.** Ne pas écrire `valeur || 0` : un vrai 0 existe.
5. **Un filtre vide est ignoré, un filtre inconnu est refusé** (422).

## Routes

Toutes sous `/api`. Les anciens champs restent ; seuls les ajouts et les changements de valeur sont décrits.

### `GET /statistiques`

- `niveau` : `detail` (défaut, sans les totaux) ou `domaine` (une ligne par domaine). Sans effet si `discipline` est choisie.
- `tri` (une colonne) et `ordre` (`asc`, `desc`) : défaut `annee` `desc`. Les valeurs absentes sont à la fin, l'ordre est le même d'une page à l'autre.
- Réponse : `total`, `niveau`, `tri`, `ordre`, `fragiles_exclues`, `exclues_par_raison`, `data`.
- Chaque ligne a en plus `est_total` et `raison_absence`, la raison de ses cases vides (`null` si les six indicateurs comparés sont remplis).

À afficher : « N lignes, dont M écartées car fragiles ou non exploitables » dès que `fragiles_exclues` > 0, et le niveau choisi. `total` ne compte pas les lignes écartées.

### `GET /statistiques/export.csv`

Mêmes filtres et même tri, sans `limit` ni `offset`. Séparateur `;`, UTF-8 avec BOM. Les premières lignes, qui commencent par `#`, donnent la source, les filtres, le nombre de lignes et le nombre de lignes écartées. Un simple lien suffit.

### `GET /analytics/evolution`

Une liste de points, un par enquête existante (18 mois : à partir de 2012). `nature` dit ce qu'est `valeur` :

| `nature` | Quand | Texte à afficher |
|---|---|---|
| `nationale` | une discipline, pas d'université | « Valeur nationale publiée » |
| `universite` | une discipline et une université | « Valeur publiée pour l'université » |
| `moyenne_simple` | pas de discipline | « Moyenne simple de `nb_valeurs` valeurs publiées » |

- Avec `nationale`, `moyenne_simple` est donnée à titre de comparaison : « moyenne simple de `nb_valeurs` universités sur `nb_universites` » (informatique 2017 à 30 mois : 2 359,4 € pour 16 universités sur 53, valeur nationale 2 330 €). Ne pas la montrer sans cette couverture.
- `nb_fragiles` : valeurs de la moyenne qui viennent d'une ligne fragile.
- `valeur` peut être `null`, avec `raison` : laisser un trou dans la courbe (`spanGaps: false`).
- `nb_reponses` : répondants d'une seule situation.

### `GET /analytics/classement`

`indicateur`, `limit`, `annee` (défaut : la dernière), `discipline`, `situation`, `diplome`, `niveau`. Réponse : `perimetre`, `indicateur`, `national` (`null` sans discipline), `total`, `fragiles_exclues`, `data` (`rang`, `valeur`, `nombre_reponses`…). Seules les lignes d'au moins 30 répondants et sans remarque sont classées.

À afficher : l'année, la situation, « au moins 30 répondants » et `fragiles_exclues`.

`/analytics/top-salaires` et `/analytics/top-insertion` gardent leur forme (une liste). Sans `annee`, elles mêlent toutes les années : à écrire sur la page, ou passer à `/classement`.

### `GET /analytics/comparaison`

`ids` (1 à 10), `annee` (défaut : la dernière), `situation`, `discipline`, `diplome` (défaut : celui de la discipline, sinon MASTER LMD).

- `perimetre` : à afficher en entier.
- `nature` : `publiee` avec une discipline ; `moyenne_simple` sans. Dans ce cas, chaque indicateur est la moyenne des disciplines où toutes les universités qui publient des valeurs en ont une ; `disciplines_communes` donne leurs codes, par indicateur. À afficher : « moyenne simple de N disciplines communes ».
- `national` : la ligne nationale, avec une discipline seulement. Il n'existe pas de valeur nationale toutes disciplines.
- `data` : une ligne par université demandée, dans l'ordre demandé, même sans donnée. `raison` si rien n'est disponible, `raisons` par indicateur manquant, `fragile` à signaler.

`/analytics/comparer` renvoie seulement `data`. **Changement :** sans `annee`, elle porte sur la dernière enquête, et non plus sur la moyenne de toutes les années ; l'année est dans chaque ligne.

Sur un graphique radar, une valeur `null` reste `null`, jamais 0.

### `GET /disciplines`, `/domaines`, `/etablissements`

- Discipline : `annees_total`, les années où ce code est un total (`[]` : jamais). À écrire dans la liste, par exemple « Ensemble sciences (total) ».
- Domaine : `nb_details`, le nombre de disciplines sans les totaux (16 en tout) ; à afficher à la place de `nb_disciplines` (20, totaux compris).
- Université : `premiere_annee` et `derniere_annee`. Cinq noms existent deux fois, avant et après un changement de statut (Nantes 2010-2018 et 2019-2020) : afficher ces années à côté du nom et utiliser `id` comme clé.

## Raisons d'une absence

| Code | Français | English |
|---|---|---|
| `non_participation` | N'a pas participé à l'enquête | Did not take part in the survey |
| `effectif_trop_petit` | Effectif trop petit pour être exploité | Too few graduates to be usable |
| `taux_reponse_insuffisant` | Taux de réponse insuffisant | Response rate too low |
| `aucun_repondant` | Aucun répondant | No respondent |
| `moins_de_30_repondants` | Moins de 30 répondants | Fewer than 30 respondents |
| `non_publie` | Non publié pour cet indicateur | Not published for this indicator |
| `aucune_valeur_publiee` | Aucune valeur publiée | No published value |
| `aucune_discipline_commune` | Aucune discipline commune | No discipline in common |
| `discipline_absente` | Discipline absente de l'enquête pour cette université | No such discipline for this university in the survey |
| `absente_de_l_enquete` | Université absente de cette enquête | University not in this survey |
| `enquete_inexistante` | Pas d'enquête pour ce choix | No survey for this choice |
| `etablissement_inconnu` | Université inconnue | Unknown university |

`exclues_par_raison` utilise les codes du ministère, plus `fragile` : taux de réponse inférieur à 50 %.

## Insertion et emploi : deux taux, deux courbes

Définitions du [ministère](https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-insertion_professionnelle-master/) (fiche du jeu de données, lue le 31 décembre 2026) :

- `taux_insertion` : diplômés en emploi, sur les diplômés présents sur le marché du travail. Les inactifs ne comptent pas. Publié de 2010 à 2020.
- `taux_emploi` : diplômés en emploi, sur l'ensemble des diplômés, actifs ou inactifs. Publié pour 2020 seulement.
- `taux_emploi_salarie` : diplômés en emploi salarié en France, sur le même ensemble. Publié pour 2020 seulement.

Le dénominateur change : informatique 2020 à 30 mois donne 96 % d'insertion, 93 % d'emploi, 84 % d'emploi salarié en France. **Ne jamais relier ces taux par une ligne.** L'évolution de `taux_emploi` et de `taux_emploi_salarie` n'a qu'un point.

## Ce que le chargement vérifie

`backend/scripts/seed.py` arrête la construction, sans toucher à la base existante, si un nombre, une remarque ou une clé est inattendu, ou si un total diffère de la somme de ses détails. « 1 710 » est lu 1710 ; `ns`, `nd`, `fe` et `.` sont des absences.

Sur 4 092 totaux, 4 068 égalent la somme de leurs détails. Les 24 autres :

- **sciences 2018, écart de 10** (4 totaux, aux deux situations) : 9 032 réponses au niveau national pour 9 022 détaillées. L'écart vient de Versailles Saint-Quentin, qui déclare 71 réponses et en détaille 61. La source ne dit pas de quelle discipline sont les 10 autres.
- **20 totaux de 2010** : un nombre de réponses manque dans la source, la somme n'est pas vérifiable.

Les 26 lignes de Paris-Dauphine sans participation (2010 et 2012) sont gardées, vides, avec leur remarque. Elles étaient écartées auparavant.
