import { useEffect, useRef, useState } from "react";
import "./PickerDialog.css";
import "./CalendarDatePicker.css";

type CalendarDatePickerProps = {
  id: string;
  name: string;
  label: string;
  fieldClassName: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
};

const monthNames = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const weekdayNames = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

const parseIsoDate = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
};

const formatIsoDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const formatBuddhistDate = (value: string) => {
  const date = parseIsoDate(value);
  return date ? `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear() + 543}` : "";
};

export default function CalendarDatePicker({ id, name, label, fieldClassName, value, min, onChange }: CalendarDatePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(value);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const dialogRef = useRef<HTMLElement>(null);
  const selectedDate = parseIsoDate(draftDate);
  const minimumDate = parseIsoDate(min || "");
  const firstWeekday = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1).getDay();
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const cellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const today = new Date();
  const sameDate = (first: Date | null, second: Date) => Boolean(first && first.getFullYear() === second.getFullYear() && first.getMonth() === second.getMonth() && first.getDate() === second.getDate());

  useEffect(() => {
    if (!isOpen) return undefined;
    const frame = window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  const openCalendar = () => {
    const minimum = minimumDate;
    const selected = parseIsoDate(value);
    const initialDate = selected && (!minimum || selected >= minimum) ? selected : minimum || new Date();
    setDraftDate(formatIsoDate(initialDate));
    setVisibleMonth(new Date(initialDate.getFullYear(), initialDate.getMonth(), 1));
    setIsOpen(true);
  };

  const chooseDate = (day: number) => {
    setDraftDate(formatIsoDate(new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day)));
  };

  return (
    <>
      <label className={fieldClassName}>{label}
        <span className="calendar-date-input-wrap">
          <input id={id} name={name} className="calendar-date-display" type="text" value={formatBuddhistDate(value)} placeholder="เลือกวันที่" readOnly onClick={openCalendar} required />
          <button type="button" className="calendar-date-button" aria-label={`เลือก${label}`} aria-haspopup="dialog" aria-expanded={isOpen} onClick={openCalendar}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></svg>
          </button>
        </span>
      </label>
      {isOpen && <div className="picker-dialog-backdrop" onClick={() => setIsOpen(false)}>
        <section ref={dialogRef} className="picker-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-calendar-title`} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
          <div className="picker-dialog-heading">
            <div><span>ปฏิทิน พ.ศ.</span><h2 id={`${id}-calendar-title`}>เลือก{label}</h2></div>
            <button type="button" aria-label="ปิดปฏิทิน" onClick={() => setIsOpen(false)}>×</button>
          </div>
          <div className="calendar-date-month-navigation">
            <button type="button" aria-label="เดือนก่อนหน้า" onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg></button>
            <span>{monthNames[visibleMonth.getMonth()]} {visibleMonth.getFullYear() + 543}</span>
            <button type="button" aria-label="เดือนถัดไป" onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg></button>
          </div>
          <div className="calendar-date-grid">
            {weekdayNames.map((weekday) => <span key={weekday} className="calendar-date-weekday">{weekday}</span>)}
            {Array.from({ length: cellCount }, (_, index) => {
              const day = index - firstWeekday + 1;
              if (day < 1 || day > daysInMonth) return <span key={`empty-${index}`} aria-hidden="true" />;
              const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
              const disabled = Boolean(minimumDate && date < minimumDate);
              return <button key={day} type="button" className={`calendar-date-day${sameDate(date, today) ? " is-today" : ""}`} aria-label={`${day} ${monthNames[visibleMonth.getMonth()]} ${visibleMonth.getFullYear() + 543}`} aria-pressed={sameDate(selectedDate, date)} disabled={disabled} onClick={() => chooseDate(day)}>{day}</button>;
            })}
          </div>
          <div className="picker-dialog-actions">
            <button type="button" className="picker-dialog-cancel" onClick={() => setIsOpen(false)}>ยกเลิก</button>
            <button type="button" className="picker-dialog-confirm" disabled={!draftDate || Boolean(minimumDate && (parseIsoDate(draftDate) || minimumDate) < minimumDate)} onClick={() => { onChange(draftDate); setIsOpen(false); }}>เลือกวันที่นี้</button>
          </div>
        </section>
      </div>}
    </>
  );
}
