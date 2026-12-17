export default function Field({ label, value, onChange, required, type = 'text', placeholder, name }) {
  return (
    <label className="field" htmlFor={name}>
      <span className="field-label">{label}{required && <b aria-hidden="true"> *</b>}</span>
      <input
        id={name}
        name={name}
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
      />
    </label>
  )
}
