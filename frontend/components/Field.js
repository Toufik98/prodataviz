/** A labelled list of choices. `options`: [value, text] pairs. */
export default function SelectField({ label, value, onChange, options, disabled }) {
    return (
        <label className="field">
            <span>{label}</span>
            <select className="select-input" value={value} onChange={e => onChange(e.target.value)} disabled={disabled}>
                {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
        </label>
    );
}
