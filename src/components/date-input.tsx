import type { Dates } from "@/lib/dates";
import { BsDateInput, type DateInputProps } from "./bs-date-input";

/**
 * A date box in the person's calendar (T21): the BS Year | Month | Day picker
 * for BS people, the browser's own date box for AD people. Both take and give
 * AD "YYYY-MM-DD". `className` styles the AD box.
 */
export function DateInput({ dates, className, ...props }: DateInputProps & { dates: Dates; className?: string }) {
  if (dates.cal === "bs") return <BsDateInput {...props} lang={dates.lang} />;
  const { id, name, value, defaultValue, onChange, min, max, invalid } = props;
  return (
    <input id={id} name={name} type="date" value={value} defaultValue={defaultValue} min={min || undefined} max={max || undefined}
      onChange={onChange && ((e) => onChange(e.target.value))} aria-invalid={invalid} className={className} />
  );
}
