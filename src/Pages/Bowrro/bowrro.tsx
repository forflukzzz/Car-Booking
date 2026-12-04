import { useEffect, useRef, useState, type FormEvent, type RefObject, type UIEvent } from "react";
import carlogo from "../../assets/img/carlogo.png";
import type { Car } from "../../Database/carStorage";
import type { BorrowRecord } from "../History/history";
import { supabase } from "../../Database/supabase";
import { notifyPushActivity } from "../../Database/pushNotifications";
import "./bowrro.css";

export type CarRequest = {
  requester: string;
  startDate: string;
  purpose: string;
};

type CarRequestProps = {
  car: Car;
  requesterName?: string;
  requesterUid?: string;
  records?: BorrowRecord[];
  onCancel: () => void;
  onSaved: (carId: number) => Promise<void>;
};

const toIsoDate = (value: string) => {
  const [day, month, year] = value.split("/");
  const christianYear = Number(year) >= 2400 ? Number(year) - 543 : Number(year);
  return `${christianYear}-${month}-${day}`;
};

const isValidDateInput = (value: string) => {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return false;
  const [day, month, inputYear] = value.split("/").map(Number);
  const year = inputYear >= 2400 ? inputYear - 543 : inputYear;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
};

const isValidTimeInput = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const hourOptions = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const minuteOptions = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0"));
const thaiMonths = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const thaiWeekdays = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

const subtractMinutes = (time: string, minutes: number) => {
  const [hour, minute] = time.split(":").map(Number);
  const total = hour * 60 + minute - minutes;
  return `${String(Math.max(0, Math.floor(total / 60))).padStart(2, "0")}:${String(Math.max(0, total % 60)).padStart(2, "0")}`;
};

const formatDisplayDate = (value?: string) => {
  if (!value || value === "-") return "ยังไม่มีข้อมูล";
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/);
  if (iso) return `${iso[3].padStart(2, "0")}/${iso[2].padStart(2, "0")}/${Number(iso[1]) + 543}`;
  const slash = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (slash) {
    const rawYear = Number(slash[3]);
    const year = slash[3].length === 2 ? 2500 + rawYear - 543 : rawYear;
    return `${slash[1].padStart(2, "0")}/${slash[2].padStart(2, "0")}/${year < 2400 ? year + 543 : year}`;
  }
  return value;
};

type RequestDateFieldProps = {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
};

const RequestDateField = ({ id, name, label, value, onChange }: RequestDateFieldProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(value);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const dialogRef = useRef<HTMLElement>(null);
  const selectedDateParts = draftDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const selectedDate = selectedDateParts && isValidDateInput(draftDate)
    ? new Date(Number(selectedDateParts[3]) >= 2400 ? Number(selectedDateParts[3]) - 543 : Number(selectedDateParts[3]), Number(selectedDateParts[2]) - 1, Number(selectedDateParts[1]))
    : null;
  const firstWeekday = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1).getDay();
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const calendarCellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const today = new Date();
  const isSameDate = (first: Date | null, second: Date) => Boolean(first && first.getFullYear() === second.getFullYear() && first.getMonth() === second.getMonth() && first.getDate() === second.getDate());

  useEffect(() => {
    if (!isOpen) return undefined;
    const frame = window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  const openCalendar = () => {
    const initialDate = isValidDateInput(value)
      ? (() => {
        const [day, month, year] = value.split("/").map(Number);
        return new Date(year >= 2400 ? year - 543 : year, month - 1, day);
      })()
      : new Date();
    setDraftDate(`${String(initialDate.getDate()).padStart(2, "0")}/${String(initialDate.getMonth() + 1).padStart(2, "0")}/${initialDate.getFullYear() + 543}`);
    setVisibleMonth(new Date(initialDate.getFullYear(), initialDate.getMonth(), 1));
    setIsOpen(true);
  };

  const chooseCalendarDate = (day: number) => {
    const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
    setDraftDate(`${String(day).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear() + 543}`);
  };

  return (
    <>
      <label className="car-request-field car-request-date-field">{label}
        <span className="car-request-date-input-wrap">
          <input id={id} name={name} type="text" placeholder="dd/mm/yyyy" value={value} readOnly onClick={openCalendar} required />
          <button type="button" className="car-request-calendar-button" aria-label={`เลือก${label}`} aria-haspopup="dialog" aria-expanded={isOpen} onClick={openCalendar}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></svg></button>
        </span>
      </label>
      {isOpen && <div className="car-request-time-backdrop" onClick={() => setIsOpen(false)}>
        <section ref={dialogRef} className="car-request-time-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-calendar-title`} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
          <div className="car-request-time-dialog-heading">
            <div><span>ปฏิทิน พ.ศ.</span><h2 id={`${id}-calendar-title`}>เลือกวันใช้งาน</h2></div>
            <button type="button" aria-label="ปิดปฏิทิน" onClick={() => setIsOpen(false)}>×</button>
          </div>
          <div className="car-request-calendar-navigation">
            <button type="button" aria-label="เดือนก่อนหน้า" onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg></button>
            <span>{thaiMonths[visibleMonth.getMonth()]} {visibleMonth.getFullYear() + 543}</span>
            <button type="button" aria-label="เดือนถัดไป" onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg></button>
          </div>
          <div className="car-request-calendar-grid">
            {thaiWeekdays.map((weekday) => <span key={weekday} className="car-request-calendar-weekday">{weekday}</span>)}
            {Array.from({ length: calendarCellCount }, (_, index) => {
              const day = index - firstWeekday + 1;
              if (day < 1 || day > daysInMonth) return <span key={`empty-${index}`} aria-hidden="true" />;
              const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
              return <button key={day} type="button" className={`car-request-calendar-day${isSameDate(date, today) ? " is-today" : ""}`} aria-label={`${day} ${thaiMonths[visibleMonth.getMonth()]} ${visibleMonth.getFullYear() + 543}`} aria-pressed={isSameDate(selectedDate, date)} onClick={() => chooseCalendarDate(day)}>{day}</button>;
            })}
          </div>
          <div className="car-request-time-actions">
            <button type="button" className="car-request-time-cancel" onClick={() => setIsOpen(false)}>ยกเลิก</button>
            <button type="button" className="car-request-time-confirm" onClick={() => { onChange(draftDate); setIsOpen(false); }}>เลือกวันที่นี้</button>
          </div>
        </section>
      </div>}
    </>
  );
};

type RequestTimeFieldProps = {
  value: string;
  onChange: (value: string) => void;
};

const RequestTimeField = ({ value, onChange }: RequestTimeFieldProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draftTime, setDraftTime] = useState(value || "09:00");
  const initialTimeRef = useRef(value || "09:00");
  const hourWheelRef = useRef<HTMLDivElement>(null);
  const minuteWheelRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const [hour, minute] = initialTimeRef.current.split(":").map(Number);
    const frame = window.requestAnimationFrame(() => {
      if (hourWheelRef.current) hourWheelRef.current.scrollTop = (hourOptions.length * 2 + hour) * 44;
      if (minuteWheelRef.current) minuteWheelRef.current.scrollTop = (minuteOptions.length * 2 + minute) * 44;
      dialogRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  const openPicker = () => {
    const initialTime = value || "09:00";
    initialTimeRef.current = initialTime;
    setDraftTime(initialTime);
    setIsOpen(true);
  };

  const updateWheel = (kind: "hour" | "minute", index: number) => {
    setDraftTime((current) => {
      const [hour, minute] = current.split(":");
      return kind === "hour" ? `${hourOptions[index]}:${minute}` : `${hour}:${minuteOptions[index]}`;
    });
  };

  const handleWheelScroll = (kind: "hour" | "minute", event: UIEvent<HTMLDivElement>) => {
    const options = kind === "hour" ? hourOptions : minuteOptions;
    const position = Math.round(event.currentTarget.scrollTop / 44);
    const index = ((position % options.length) + options.length) % options.length;
    updateWheel(kind, index);
    if (position < options.length || position >= options.length * 4) {
      const wheel = event.currentTarget;
      window.requestAnimationFrame(() => {
        if (wheel.isConnected) wheel.scrollTop = (options.length * 2 + index) * 44;
      });
    }
  };

  const renderWheel = (kind: "hour" | "minute", options: string[], selectedValue: string, wheelRef: RefObject<HTMLDivElement | null>) => (
    <div className="car-request-time-wheel-column">
      <span className="car-request-time-wheel-label">{kind === "hour" ? "ชั่วโมง" : "นาที"}</span>
      <div ref={wheelRef} className="car-request-time-wheel" role="listbox" aria-label={`เลือก${kind === "hour" ? "ชั่วโมง" : "นาที"}`} onScroll={(event) => handleWheelScroll(kind, event)}>
        {Array.from({ length: 5 }, (_, cycle) => options.map((option, index) => ({ option, index, cycle }))).flat().map(({ option, index, cycle }) => (
          <button
            key={`${cycle}-${option}`}
            type="button"
            className={`car-request-time-wheel-option${option === selectedValue ? " is-selected" : ""}`}
            role="option"
            aria-selected={cycle === 2 && option === selectedValue}
            aria-hidden={cycle !== 2}
            tabIndex={cycle === 2 ? 0 : -1}
            onClick={(event) => {
              updateWheel(kind, index);
              event.currentTarget.parentElement?.scrollTo({ top: (options.length * 2 + index) * 44, behavior: "smooth" });
            }}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );

  const [selectedHour, selectedMinute] = draftTime.split(":");

  return (
    <>
      <button className="car-request-time-trigger" type="button" onClick={openPicker} aria-label={`เลือกเวลา${value ? ` ${value}` : ""}`} aria-haspopup="dialog" aria-expanded={isOpen}>
        <span>{value || "เลือกเวลา"}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      </button>
      {isOpen && <div className="car-request-time-backdrop" onClick={() => setIsOpen(false)}>
        <section ref={dialogRef} className="car-request-time-dialog" role="dialog" aria-modal="true" aria-labelledby="car-request-time-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
          <div className="car-request-time-dialog-heading">
            <div><h2 id="car-request-time-title">เวลาเริ่มใช้</h2></div>
            <button type="button" aria-label="ปิดตัวเลือกเวลา" onClick={() => setIsOpen(false)}>×</button>
          </div>
          <div className="car-request-time-preview" aria-live="polite">{draftTime}</div>
          <div className="car-request-time-wheels">
            {renderWheel("hour", hourOptions, selectedHour, hourWheelRef)}
            <span className="car-request-time-separator" aria-hidden="true">:</span>
            {renderWheel("minute", minuteOptions, selectedMinute, minuteWheelRef)}
          </div>
          <div className="car-request-time-actions">
            <button type="button" className="car-request-time-cancel" onClick={() => setIsOpen(false)}>ยกเลิก</button>
            <button type="button" className="car-request-time-confirm" onClick={() => { onChange(draftTime); setIsOpen(false); }}>เลือกเวลานี้</button>
          </div>
        </section>
      </div>}
    </>
  );
};

export default function Bowrro({ car, requesterName, requesterUid, records = [], onCancel, onSaved }: CarRequestProps) {
  const [requester, setRequester] = useState(requesterName || "");
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [purpose, setPurpose] = useState("");
  const [submitMessage, setSubmitMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);

  const nextReservation = records
    .filter((record) => (record.carId === car.id || (!record.carId && record.plate === car.plate)) && record.status === "reserved" && record.startTime)
    .filter((record) => new Date(`${record.date}T${record.startTime}:00`).getTime() > Date.now())
    .sort((first, second) => `${first.date}T${first.startTime}`.localeCompare(`${second.date}T${second.startTime}`))[0];
  const automaticEndTime = nextReservation?.startTime ? subtractMinutes(nextReservation.startTime, 15) : "";

  const statusText = {
    busy: "กำลังใช้งาน",
    available: "ว่าง",
    reserved: "จองไว้ก่อน",
  }[car.status];

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanRequester = requester.trim();
    const cleanPurpose = purpose.trim();
    if (!cleanRequester || !cleanPurpose || isSubmitting || !isValidDateInput(startDate) || !isValidTimeInput(startTime)) {
      setSubmitMessage("กรุณากรอกวันที่และเวลาให้ครบ เช่น 13:30");
      return;
    }
    if (nextReservation) {
      setSubmitMessage(`รถคันนี้ถูกจองแล้วโดย ${nextReservation.requester.replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim()} วันที่ ${formatDisplayDate(nextReservation.date)} เวลา ${nextReservation.startTime} น. ไม่สามารถขอใช้รถซ้อนได้`);
      return;
    }
    setSubmitMessage("");
    setShowConfirmation(true);
  };

  const confirmSubmit = async () => {
    const cleanRequester = requester.trim();
    const cleanPurpose = purpose.trim();
    if (!cleanRequester || !cleanPurpose || isSubmitting || !isValidDateInput(startDate) || !isValidTimeInput(startTime)) return;
    const isoStartDate = toIsoDate(startDate);
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const startsInFuture = isoStartDate > todayIso || (isoStartDate === todayIso && startTime > currentTime);
    const requestStatus = startsInFuture ? "reserved" : "in-use";
    setIsSubmitting(true);
    setSubmitMessage("");
    setShowConfirmation(false);
    try {
      const { error: borrowError } = await supabase.from("borrow_records").insert({
        date: isoStartDate,
        start_time: startTime,
        end_time: automaticEndTime || null,
        plate: car.plate,
        model: car.model,
        car_id: car.id,
        vehicle_id: car.id,
        requester: requesterUid ? `${cleanRequester} (UID: ${requesterUid})` : cleanRequester,
        purpose: cleanPurpose,
        mileage: car.mileage,
        start_mileage: car.mileage,
        end_mileage: "-",
        return_date: "-",
        distance: "-",
        status: requestStatus,
      });
      if (borrowError) throw new Error([borrowError.message, borrowError.details, borrowError.code ? `code: ${borrowError.code}` : ""].filter(Boolean).join(" | "));
      const { error: carError } = await supabase.from("cars").update({ status: requestStatus === "reserved" ? "reserved" : "busy" }).eq("id", car.id);
      if (carError) throw new Error([carError.message, carError.details, carError.code ? `code: ${carError.code}` : ""].filter(Boolean).join(" | "));
      await onSaved(car.id);
      void notifyPushActivity({ type: "borrow", requester: cleanRequester, requesterUid, model: car.model, plate: car.plate, date: isoStartDate, startTime }).catch((error) => console.warn("Borrow notification failed", error));
      const saved = true;
      if (!saved) throw new Error("บันทึกคำขอไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อฐานข้อมูล");
      setSubmitMessage("บันทึกคำขอใช้รถเรียบร้อยแล้ว");
    } catch (error) {
      setSubmitMessage(error instanceof Error ? error.message : "บันทึกคำขอไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="car-request-page">
      <section className="car-request-card" aria-label="แบบฟอร์มขอใช้รถยนต์">
        <section className="car-request-vehicle" aria-label="ข้อมูลรถที่เลือก">
          <div className="car-request-image"><img src={car.image || carlogo} alt={`${car.model} ${car.plate}`} onError={(event) => { event.currentTarget.src = carlogo; }} /></div>
          <div className="car-request-vehicle-heading"><div><span>รถที่เลือก</span><h2>{car.model}</h2></div><strong className={`car-request-status car-request-status--${car.status}`}><i />{statusText}</strong></div>
          <dl className="car-request-info">
            <div><dt>ทะเบียนรถ</dt><dd>{car.plate}</dd></div>
            <div><dt>เลขไมล์ปัจจุบัน</dt><dd>{car.mileage} กม.</dd></div>
            <div><dt>ใช้งานล่าสุด</dt><dd>{formatDisplayDate(car.lastUsed)}</dd></div>
          </dl>
        </section>
        <section className="car-request-form-panel" aria-labelledby="car-request-title">
          <div className="car-request-form-heading"><span>รายละเอียดการจอง</span><h2 id="car-request-title">กรอกข้อมูลขอใช้รถ</h2><p>ระบุผู้ขอ วันใช้งาน และวัตถุประสงค์</p></div>
          <form onSubmit={handleSubmit}>
            <label className="car-request-field car-request-field--requester">ชื่อผู้ขอใช้รถ
              <input id="borrow-requester" name="requester" type="text" value={requester} onChange={(event) => setRequester(event.target.value)} placeholder="พิมพ์ชื่อผู้ขอใช้รถ" autoComplete="off" required />
            </label>
            <div className="car-request-date-fields">
              <RequestDateField id="borrow-start-date" name="startDate" label="วันที่เริ่มใช้" value={startDate} onChange={setStartDate} />
              <label className="car-request-field">เวลาเริ่มใช้
                <RequestTimeField value={startTime} onChange={setStartTime} />
              </label>
            </div>
            {nextReservation && automaticEndTime && <p className="car-request-queue-notice">รถมีการจอง จะใช้วันที่ <strong>{formatDisplayDate(nextReservation.date)}</strong> เวลา <strong>{nextReservation.startTime} น.</strong> ถ้าคุณจะใช้รถ กรุณาคืนก่อน วันที่ <strong>{formatDisplayDate(nextReservation.date)}</strong> เวลา <strong>{automaticEndTime} น.</strong> (ก่อน15 นาที)</p>}
            <label className="car-request-field car-request-field--purpose">วัตถุประสงค์ในการใช้รถ
              <textarea id="borrow-purpose" name="purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} rows={3} placeholder="ระบุรายละเอียดการเดินทางหรือภารกิจ" required />
            </label>
            <div className="car-request-actions"><button className="car-request-cancel" type="button" onClick={onCancel}>ยกเลิก</button><button className="car-request-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? "กำลังบันทึก..." : "ยืนยันคำขอ"}</button></div>
            {submitMessage && <p className="car-request-message" role="status">{submitMessage}</p>}
          </form>
        </section>
      </section>
      {showConfirmation && <div className="car-request-confirm-backdrop" role="presentation">
        <section className="car-request-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="car-request-confirm-title">
          <span className="car-request-confirm-icon" aria-hidden="true">?</span>
          <h2 id="car-request-confirm-title">ยืนยันคำขอใช้รถ</h2>
          <p>ต้องการส่งคำขอใช้รถ {car.model} ทะเบียน {car.plate} ใช่หรือไม่?</p>
          <div className="car-request-confirm-actions">
            <button type="button" className="car-request-cancel" onClick={() => setShowConfirmation(false)}>กลับไปแก้ไข</button>
            <button type="button" className="car-request-submit" onClick={confirmSubmit} disabled={isSubmitting}>ยืนยันคำขอ</button>
          </div>
        </section>
      </div>}
    </main>
  );
}
