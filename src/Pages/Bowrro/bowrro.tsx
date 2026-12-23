import { useEffect, useRef, useState, type FormEvent, type RefObject, type UIEvent } from "react";
import { createPortal } from "react-dom";
import carlogo from "../../assets/img/carlogo.png";
import CalendarDatePicker from "../../Components/CalendarDatePicker";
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
  borrowBeforeReservation?: boolean;
  onCancel: () => void;
  onSaved: (carId: number) => Promise<void>;
};

const isValidTimeInput = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const getCurrentDateTime = () => {
  const now = new Date();
  return {
    date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
    time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
  };
};

const hourOptions = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const minuteOptions = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0"));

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
  const scrollResetTimersRef = useRef<{ hour: number | null; minute: number | null }>({ hour: null, minute: null });

  useEffect(() => {
    if (!isOpen) return undefined;
    const [hour, minute] = initialTimeRef.current.split(":").map(Number);
    const frame = window.requestAnimationFrame(() => {
      if (hourWheelRef.current) hourWheelRef.current.scrollTop = (hourOptions.length * 2 + hour) * 44;
      if (minuteWheelRef.current) minuteWheelRef.current.scrollTop = (minuteOptions.length * 2 + minute) * 44;
      dialogRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => () => {
    Object.values(scrollResetTimersRef.current).forEach((timer) => {
      if (timer !== null) window.clearTimeout(timer);
    });
  }, []);

  const openPicker = () => {
    const initialTime = value || "09:00";
    initialTimeRef.current = initialTime;
    setDraftTime(initialTime);
    setIsOpen(true);
  };

  const closePicker = () => {
    (["hour", "minute"] as const).forEach((kind) => {
      const timer = scrollResetTimersRef.current[kind];
      if (timer !== null) window.clearTimeout(timer);
      scrollResetTimersRef.current[kind] = null;
    });
    setIsOpen(false);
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
    const wheel = event.currentTarget;
    const timer = scrollResetTimersRef.current[kind];
    if (timer !== null) window.clearTimeout(timer);
    scrollResetTimersRef.current[kind] = window.setTimeout(() => {
      const settledPosition = Math.round(wheel.scrollTop / 44);
      if (settledPosition < options.length || settledPosition >= options.length * 4) {
        const settledIndex = ((settledPosition % options.length) + options.length) % options.length;
        wheel.scrollTop = (options.length * 2 + settledIndex) * 44;
      }
      scrollResetTimersRef.current[kind] = null;
    }, 180);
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
      {isOpen && createPortal(
        <div className="picker-dialog-backdrop" onClick={closePicker}>
          <section ref={dialogRef} className="picker-dialog" role="dialog" aria-modal="true" aria-labelledby="car-request-time-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
            <div className="picker-dialog-heading">
              <div><h2 id="car-request-time-title">เวลาเริ่มใช้</h2></div>
              <button type="button" aria-label="ปิดตัวเลือกเวลา" onClick={closePicker}>×</button>
            </div>
            <div className="car-request-time-preview" aria-live="polite">{draftTime}</div>
            <div className="car-request-time-wheels">
              {renderWheel("hour", hourOptions, selectedHour, hourWheelRef)}
              <span className="car-request-time-separator" aria-hidden="true">:</span>
              {renderWheel("minute", minuteOptions, selectedMinute, minuteWheelRef)}
            </div>
            <div className="picker-dialog-actions">
              <button type="button" className="picker-dialog-cancel" onClick={closePicker}>ยกเลิก</button>
              <button type="button" className="picker-dialog-confirm" onClick={() => { onChange(draftTime); closePicker(); }}>เลือกเวลานี้</button>
            </div>
          </section>
        </div>,
        document.body,
      )}
    </>
  );
};

export default function Bowrro({ car, requesterName, requesterUid, records = [], borrowBeforeReservation = false, onCancel, onSaved }: CarRequestProps) {
  const [requester, setRequester] = useState(requesterName || "");
  const [startDateTime, setStartDateTime] = useState(getCurrentDateTime);
  const { date: startDate, time: startTime } = startDateTime;
  const [purpose, setPurpose] = useState("");
  const [submitMessage, setSubmitMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);

  const nextReservation = records
    .filter((record) => (record.carId === car.id || (!record.carId && record.plate === car.plate)) && record.status === "reserved" && record.startTime)
    .filter((record) => new Date(`${record.date}T${record.startTime}:00`).getTime() > Date.now())
    .sort((first, second) => `${first.date}T${first.startTime}`.localeCompare(`${second.date}T${second.startTime}`))[0];
  const automaticEndTime = nextReservation?.startTime ? subtractMinutes(nextReservation.startTime, 15) : "";
  const reservationStart = nextReservation ? new Date(`${nextReservation.date}T${nextReservation.startTime}:00`) : null;
  const reservationCutoff = reservationStart && !Number.isNaN(reservationStart.getTime())
    ? new Date(reservationStart.getTime() - 15 * 60 * 1000)
    : null;
  const cutoffDate = reservationCutoff
    ? `${reservationCutoff.getFullYear()}-${String(reservationCutoff.getMonth() + 1).padStart(2, "0")}-${String(reservationCutoff.getDate()).padStart(2, "0")}`
    : "";
  const cutoffTime = reservationCutoff
    ? `${String(reservationCutoff.getHours()).padStart(2, "0")}:${String(reservationCutoff.getMinutes()).padStart(2, "0")}`
    : "";
  const canBorrowBeforeReservation = Boolean(reservationCutoff && reservationCutoff.getTime() > Date.now());
  const lockedStartDateTime = startDateTime;

  const statusText = {
    busy: "กำลังใช้งาน",
    available: "ว่าง",
    reserved: "จองไว้ก่อน",
  }[car.status];

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanRequester = requester.trim();
    const cleanPurpose = purpose.trim();
    if (!cleanRequester || !cleanPurpose || isSubmitting || (!borrowBeforeReservation && (!startDate || !isValidTimeInput(startTime)))) {
      setSubmitMessage("กรุณากรอกวันที่และเวลาให้ครบ เช่น 13:30");
      return;
    }
    if (borrowBeforeReservation && (!nextReservation || !canBorrowBeforeReservation)) {
      setSubmitMessage("ไม่สามารถขอใช้ก่อนการจองนี้ได้ เนื่องจากเหลือเวลาไม่พอสำหรับคืนรถก่อนเวลาจอง");
      return;
    }
    if (nextReservation && !borrowBeforeReservation) {
      setSubmitMessage(`รถคันนี้ถูกจองแล้วโดย ${nextReservation.requester.replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim()} วันที่ ${formatDisplayDate(nextReservation.date)} เวลา ${nextReservation.startTime} น. ไม่สามารถขอใช้รถซ้อนได้`);
      return;
    }
    setSubmitMessage("");
    setShowConfirmation(true);
  };

  const confirmSubmit = async () => {
    const cleanRequester = requester.trim();
    const cleanPurpose = purpose.trim();
    if (!cleanRequester || !cleanPurpose || isSubmitting || (!borrowBeforeReservation && (!startDate || !isValidTimeInput(startTime)))) return;
    if (borrowBeforeReservation && (!nextReservation || !reservationCutoff || reservationCutoff.getTime() <= Date.now())) {
      setSubmitMessage("ไม่สามารถขอใช้ก่อนการจองนี้ได้ เนื่องจากเหลือเวลาไม่พอสำหรับคืนรถก่อนเวลาจอง");
      setShowConfirmation(false);
      return;
    }
    const requestStart = borrowBeforeReservation ? lockedStartDateTime : { date: startDate, time: startTime };
    const isoStartDate = requestStart.date;
    const requestStartTime = requestStart.time;
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const startsInFuture = !borrowBeforeReservation && (isoStartDate > todayIso || (isoStartDate === todayIso && requestStartTime > currentTime));
    const requestStatus = startsInFuture ? "reserved" : "in-use";
    setIsSubmitting(true);
    setSubmitMessage("");
    setShowConfirmation(false);
    try {
      const { data: savedBorrowRecord, error: borrowError } = await supabase.from("borrow_records").insert({
        date: isoStartDate,
        start_time: requestStartTime,
        end_time: borrowBeforeReservation ? null : automaticEndTime || null,
        plate: car.plate,
        model: car.model,
        car_id: car.id,
        vehicle_id: car.id,
        requester: requesterUid ? `${cleanRequester} (UID: ${requesterUid})` : cleanRequester,
        requester_uid: requesterUid || null,
        purpose: cleanPurpose,
        mileage: car.mileage,
        start_mileage: car.mileage,
        end_mileage: "-",
        return_date: "-",
        distance: "-",
        status: requestStatus,
      }).select("id").single();
      if (borrowError) throw new Error([borrowError.message, borrowError.details, borrowError.code ? `code: ${borrowError.code}` : ""].filter(Boolean).join(" | "));
      await onSaved(car.id);
      void notifyPushActivity({ type: "borrow", borrowRecordId: Number(savedBorrowRecord.id) }).catch((error) => console.warn("Borrow notification failed", error));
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
          <div className="car-request-form-heading"><h2 id="car-request-title">{borrowBeforeReservation ? "ขอใช้รถก่อนการจอง" : "กรอกข้อมูลขอใช้รถ"}</h2><p>{borrowBeforeReservation ? "กรอกข้อมูลผู้ขอและวัตถุประสงค์ ระบบเริ่มใช้รถทันที" : "ระบุผู้ขอ วันใช้งาน และวัตถุประสงค์"}</p></div>
          <form onSubmit={handleSubmit}>
            <label className="car-request-field car-request-field--requester">ชื่อผู้ขอใช้รถ
              <input id="borrow-requester" name="requester" type="text" value={requester} onChange={(event) => setRequester(event.target.value)} placeholder="พิมพ์ชื่อผู้ขอใช้รถ" autoComplete="off" required />
            </label>
            {borrowBeforeReservation ? (
              <>
                <div className="car-request-field"><span>เริ่มใช้ทันที</span><strong>{formatDisplayDate(lockedStartDateTime.date)} เวลา {lockedStartDateTime.time} น.</strong></div>
                {nextReservation && canBorrowBeforeReservation && <p className="car-request-queue-notice"><strong>คำขอใช้รถก่อนการจอง:</strong> ผู้ขอใช้ต้องคืนรถก่อนเวลาเริ่มใช้ของผู้จองอย่างน้อย 15 นาที ผู้จอง <strong>{nextReservation.requester.replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim()}</strong> เริ่มใช้วันที่ <strong>{formatDisplayDate(nextReservation.date)}</strong> เวลา <strong>{nextReservation.startTime} น.</strong> กรุณาคืนรถภายในวันที่ <strong>{formatDisplayDate(cutoffDate)}</strong> เวลา <strong>{cutoffTime} น.</strong></p>}
                {(!nextReservation || !canBorrowBeforeReservation) && <p className="car-request-message" role="status">ไม่สามารถขอใช้ก่อนการจองนี้ได้ เนื่องจากเหลือเวลาไม่พอสำหรับคืนรถก่อนเวลาจอง</p>}
              </>
            ) : (
              <>
                <div className="car-request-date-fields">
                  <CalendarDatePicker id="borrow-start-date" name="startDate" label="วันที่เริ่มใช้" fieldClassName="car-request-field car-request-date-field" value={startDate} onChange={(date) => setStartDateTime((current) => ({ ...current, date }))} />
                  <label className="car-request-field">เวลาเริ่มใช้
                    <RequestTimeField value={startTime} onChange={(time) => setStartDateTime((current) => ({ ...current, time }))} />
                  </label>
                </div>
                {nextReservation && automaticEndTime && <p className="car-request-queue-notice">รถมีการจอง จะใช้วันที่ <strong>{formatDisplayDate(nextReservation.date)}</strong> เวลา <strong>{nextReservation.startTime} น.</strong> ถ้าคุณจะใช้รถ กรุณาคืนก่อน วันที่ <strong>{formatDisplayDate(nextReservation.date)}</strong> เวลา <strong>{automaticEndTime} น.</strong> (ก่อน 15 นาที)</p>}
              </>
            )}
            <label className="car-request-field car-request-field--purpose">วัตถุประสงค์ในการใช้รถ
              <textarea id="borrow-purpose" name="purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} rows={3} placeholder="ระบุรายละเอียดการเดินทางหรือภารกิจ" required />
            </label>
            <div className="car-request-actions"><button className="car-request-cancel" type="button" onClick={onCancel}>ยกเลิก</button><button className="car-request-submit" type="submit" disabled={isSubmitting || (borrowBeforeReservation && !canBorrowBeforeReservation)}>{isSubmitting ? "กำลังบันทึก..." : borrowBeforeReservation ? "ยืนยันขอใช้ก่อน" : "ยืนยันคำขอ"}</button></div>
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
