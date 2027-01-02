import { dateLabel, validDate } from "@/src/lib/guide/calendar";

export function DateFields({ label, date, onChange, error }: {
  label: string; date: string; onChange: (date: string) => void; error: string;
}) {
  const [year, month, day] = date.split("-");
  const fields = [
    { name: "年", value: year, first: 2000, count: 100 },
    { name: "月", value: month, first: 1, count: 12 },
    { name: "日", value: day, first: 1, count: 31 },
  ];
  return <fieldset className="guide-date">
    <legend>{label}</legend>
    <div className="guide-date-fields">
      {fields.map(({ name, value, first, count }, index) =>
        <select aria-label={label + "の" + name} required value={value ?? ""} key={name} onChange={event => {
          const changed = [year, month, day];
          changed[index] = event.target.value;
          onChange(changed.join("-"));
        }}>
          <option value="">{name}</option>
          {Array.from({ length: count }, (_, i) => {
            const number = first + i;
            return <option key={number} value={String(number).padStart(2, "0")}>{number}{name}</option>;
          })}
        </select>)}
    </div>
    {validDate(date) && <strong className="guide-date-label">{dateLabel(date)}</strong>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
