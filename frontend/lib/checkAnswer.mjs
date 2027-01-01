const cells = ({ columns, rows }) => rows.map(row => columns.map(name => (typeof row[name] === 'number' ? Number(row[name].toFixed(6)) : row[name])));
const text = row => JSON.stringify(row);

/** The rows of `some` that are not in `all`, each row of `all` being used once. */
function extra(some, all) {
    const left = new Map();
    for (const row of all) left.set(text(row), (left.get(text(row)) || 0) + 1);
    return some.filter(row => {
        const count = left.get(text(row)) || 0;
        left.set(text(row), count - 1);
        return count <= 0;
    });
}

/**
 * Compares the answer to an exercise with every row the exercise allows: the result of its solution without LIMIT.
 * `limit`: how many of them it asks for. `sortedBy`: the columns it asks to sort by; without them any order is right.
 * Returns null for a right answer, else why it is not: a message of SqlLearn and its values.
 */
export function checkAnswer(answer, allowed, { limit = Infinity, sortedBy = [] } = {}) {
    const names = allowed.columns.join(', ');
    const lower = answer.columns.map(name => name.toLowerCase());
    if (answer.columns.length !== allowed.columns.length) {
        return ['why_columns', { count: answer.columns.length, expected: allowed.columns.length, names }];
    }
    if (text(lower) !== text(allowed.columns) && text([...lower].sort()) === text([...allowed.columns].sort())) {
        return ['why_column_order', { names }];
    }
    const user = cells(answer), right = cells(allowed);
    const expected = Math.min(limit, right.length);
    if (user.length === 0) return ['why_empty', {}];
    if (user.length !== expected) return ['why_rows', { count: user.length, expected }];
    const [wrong] = extra(user, right);
    if (wrong) return ['why_values', { example: wrong.map(value => value ?? 'NULL').join(', ').slice(0, 100) }];
    const order = rows => text(rows.slice(0, expected).map(row => sortedBy.map(column => row[column])));
    if (order(user) !== order(right)) return ['why_order', { names: sortedBy.map(column => allowed.columns[column]).join(', ') }];
    return null;
}
