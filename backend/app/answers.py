"""Is the answer to a challenge right, and if it is not, why."""
from collections import Counter

# In the solutions that count or average over several disciplines: without it, a domain total is added to its
# details. Written the same way everywhere, so that the check can take it out.
NO_TOTALS = " AND s.est_total = 0"


def same_values(rows) -> list:
    """Comparable rows: the last digits of an average depend on how it was computed."""
    return [tuple(round(v, 6) if isinstance(v, float) else v for v in row) for row in rows]


def decimals(value) -> int:
    return len(f"{value:.6f}".rstrip("0").split(".")[1])


def near(exact, value, digits: int) -> bool:
    """`value` is `exact`, rounded to this number of digits."""
    if not isinstance(exact, (int, float)) or not isinstance(value, (int, float)):
        return exact == value
    return abs(exact - value) <= 0.5 * 10 ** -digits + 2e-6


def rounded_freely(rule: dict, user: list, query) -> bool:
    """
    The question asks for no rounding: each value is right to the digits it shows.
    "columns" are the computed ones, the other ones identify the row. "difference" is the change of the other
    computed column since the row before: taken between two rounded values, it is right too.
    """
    columns, difference = rule["columns"], rule.get("difference")
    exact = same_values(query(rule["query"]))

    def key(row):
        return [v for c, v in enumerate(row) if c not in columns]

    user = sorted(user, key=lambda row: str(key(row)))
    exact.sort(key=lambda row: str(key(row)))
    if [key(row) for row in user] != [key(row) for row in exact]:
        return False
    for i, (row, right) in enumerate(zip(user, exact)):
        for c in columns:
            value = row[c]
            if near(right[c], value, decimals(value) if isinstance(value, (int, float)) else 0):
                continue
            if c != difference or i == 0 or not isinstance(value, (int, float)):
                return False
            [source] = [other for other in columns if other != c]
            if not near(row[source] - user[i - 1][source], value, 6):
                return False
    return True


def solutions(challenge: dict, query) -> list:
    return [same_values(query(sql)) for sql in [challenge["optimal_query"], *challenge.get("also_accepted", [])]]


def is_correct(challenge: dict, user_rows: list, query) -> bool:
    """
    Same rows as the solution, or as another accepted answer. An empty answer never is.
    The order only counts on the column the question asks to sort by ("sorted_by").
    "ties": rows of equal merit are interchangeable. The "fixed" columns must match the solution,
    and the other ones come from the rows listed by "query", each used once.
    """
    user = same_values(user_rows)
    ties, sorted_by = challenge.get("ties"), challenge.get("sorted_by")

    def pick(rows, columns):
        return Counter(tuple(row[c] for c in columns) for row in rows)

    for expected in solutions(challenge, query):
        if not user or len(user) != len(expected) or len(user[0]) != len(expected[0]):
            continue
        if sorted_by is not None and [r[sorted_by] for r in user] != [r[sorted_by] for r in expected]:
            continue
        if Counter(user) == Counter(expected):
            return True
        if ties and pick(user, ties["fixed"]) == pick(expected, ties["fixed"]) \
                and pick(user, ties["columns"]) <= Counter(same_values(query(ties["query"]))):
            return True
        if "free_rounding" in challenge and rounded_freely(challenge["free_rounding"], user, query):
            return True
    return False


def counts_totals_twice(challenge: dict, user_rows: list, query) -> bool:
    """The answer is the one the solution gives when it keeps the domain totals along with their details."""
    def with_totals(sql):
        return sql.replace(NO_TOTALS, "")

    if NO_TOTALS not in challenge["optimal_query"]:
        return False
    mixed = {**challenge, "optimal_query": with_totals(challenge["optimal_query"]),
             "also_accepted": [with_totals(sql) for sql in challenge.get("also_accepted", [])]}
    if "ties" in challenge:
        mixed["ties"] = {**challenge["ties"], "query": with_totals(challenge["ties"]["query"])}
    return is_correct(mixed, user_rows, query)


def groups_by_name(challenge: dict, user_rows: list, query) -> bool:
    """The answer is the one the solution gives when it takes two universities of the same name for one."""
    if "by_name" not in challenge:
        return False
    return is_correct({**challenge, "optimal_query": challenge["optimal_query"].replace(*challenge["by_name"])}, user_rows, query)


def other_rounding(user: list, expected: list):
    """The digits the question asks for, if the values are those of the solution with more or fewer of them."""
    if not all(isinstance(v, (int, float)) for v in user + expected):
        return None
    shown, asked = max(map(decimals, user)), max(map(decimals, expected))
    same = all(near(a, b, min(shown, asked)) for a, b in zip(sorted(user), sorted(expected)))
    return asked if same and shown != asked else None


def why_refused(challenge: dict, columns: list, user_rows: list, truncated: bool, query, lang: str = "fr") -> str:
    """What to look at first in an answer that is not correct. Never the solution, nor a value taken from it."""
    def say(fr, en):
        return fr.replace("« ", "«\u00a0").replace(" »", "\u00a0»") if lang == "fr" else en

    def rows_(n):
        return say(f"{n} ligne{'s' * (n > 1)}", f"{n} row{'s' * (n != 1)}")

    names, user = challenge["expected_columns"], same_values(user_rows)
    asked = ", ".join(names)
    answers = solutions(challenge, query)

    if len(columns) != len(names):
        n, m = len(columns), len(names)
        return say(f"Votre résultat a {n} colonne{'s' * (n > 1)}, la question en demande {m} : {asked}.",
                   f"Your result has {n} column{'s' * (n != 1)}, the question asks for {m}: {asked}.")
    if [c.lower() for c in columns] != names and sorted(c.lower() for c in columns) == sorted(names):
        return say(f"Vos colonnes ne sont pas dans l'ordre demandé : {asked}.",
                   f"Your columns are not in the requested order: {asked}.")

    def column(rows, c):
        return [row[c] for row in rows]

    def unknown(rows):
        return sum((Counter(column(user, c)) - Counter(column(rows, c))).total() for c in range(len(names)))

    def short(value):
        return "NULL" if value is None else f"{value}"[:60]

    # Of the accepted answers with as many rows, the closest one. Else the solution.
    expected = min((rows for rows in answers if len(rows) == len(user)), key=unknown, default=answers[0])
    if not user:
        return say("Votre requête ne renvoie aucune ligne. Vérifiez vos filtres et vos jointures.",
                   "Your query returns no row. Check your filters and your joins.")
    if truncated:
        return say(f"Votre résultat est trop long : la question demande {rows_(len(expected))}. Il manque un filtre ou une condition de jointure.",
                   f"Your result is too long: the question asks for {rows_(len(expected))}. A filter or a join condition is missing.")
    if counts_totals_twice(challenge, user_rows, query):
        return say("Votre résultat mêle les totaux de domaine et leurs détails : les mêmes diplômés y comptent deux fois. "
                   "Écartez les totaux avec est_total = 0.",
                   "Your result mixes the domain totals with their details: the same graduates count twice. "
                   "Leave the totals out with est_total = 0.")
    if groups_by_name(challenge, user_rows, query):
        return say("Vous avez regroupé par nom, mais certaines universités de même nom ont deux codes : elles comptent séparément. Regroupez par e.id.",
                   "You grouped by name, but some universities with the same name have two codes: they count separately. Group by e.id.")
    if "sorted_by" in challenge and is_correct({**challenge, "sorted_by": None}, user_rows, query):
        name = names[challenge["sorted_by"]]
        return say(f"Les lignes sont les bonnes, mais pas dans l'ordre demandé. Relisez le tri de la question : il porte sur « {name} ».",
                   f"These are the right rows, but not in the requested order. Read the sort in the question again: it is on \"{name}\".")

    def types(values):
        return {"text" if isinstance(v, str) else "number" for v in values if v is not None}

    for c, name in enumerate(names):
        given, wanted = types(column(user, c)), types(column(expected, c))
        if given == {"text"} and wanted == {"number"}:
            return say(f"« {name} » contient du texte, la question attend un nombre. Évitez printf() et CAST(… AS TEXT) ; ROUND() garde un nombre.",
                       f"\"{name}\" holds text, the question expects a number. Avoid printf() and CAST(… AS TEXT); ROUND() keeps a number.")
        if given == {"number"} and wanted == {"text"}:
            return say(f"« {name} » contient des nombres, la question attend du texte, comme dans la table.",
                       f"\"{name}\" holds numbers, the question expects text, as in the table.")
        found, right = Counter(column(user, c)), column(expected, c)
        value, times = found.most_common(1)[0]
        if times > 1 and isinstance(value, str) and len(set(right)) == len(right):
            return say(f"« {short(value)} » revient {times} fois dans « {name} » : chaque valeur y est attendue une seule fois.",
                       f"\"{short(value)}\" appears {times} times in \"{name}\": each value is expected only once there.")
    if len(user) != len(expected):
        more = len(user) > len(expected)
        return say(f"Votre résultat a {rows_(len(user))}, la question en demande {len(expected)}. "
                   + ("Il manque peut-être un filtre." if more else "Un filtre ou une jointure en écarte trop."),
                   f"Your result has {rows_(len(user))}, the question asks for {len(expected)}. "
                   + ("A filter may be missing." if more else "A filter or a join leaves out too many."))

    ties = challenge.get("ties")
    for c, name in enumerate(names):
        mine, right = column(user, c), column(expected, c)
        if "free_rounding" not in challenge and (digits := other_rounding(mine, right)) is not None:
            return say(f"« {name} » n'a pas l'arrondi demandé : " + (f"{digits} décimale." if digits else "arrondissez à l'entier."),
                       f"\"{name}\" is not rounded as requested: " + (f"{digits} decimal." if digits else "round to an integer."))
        if ties and c not in ties["fixed"]:
            possible = set(column(same_values(query(ties["query"])), ties["columns"].index(c)))
            unexpected = [v for v in mine if v not in possible]
        else:
            unexpected = list((Counter(mine) - Counter(right)).elements())
        if unexpected:
            example = short(unexpected[0])
            return say(f"Le nombre de lignes est bon, mais « {name} » contient des valeurs inattendues, par exemple {example}. Vérifiez vos filtres et votre calcul.",
                       f"The number of rows is right, but \"{name}\" holds unexpected values, for example {example}. Check your filters and your calculation.")
    return say("Chaque valeur existe bien, mais pas dans ces lignes. Vérifiez vos jointures, vos regroupements et les lignes répétées.",
               "Each value does exist, but not in these rows. Check your joins, your groups and the repeated rows.")
