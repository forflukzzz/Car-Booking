import carlogo from "../../assets/img/carlogo.png";
import type { Car, CarStatus } from "../../Database/carStorage";
import type { CarServiceRecord } from "../../Database/carServiceStorage";
import type { BorrowRecord } from "../History/history";
import { useEffect, useState } from "react";
import "./datacar.css";

const STATUS_TEXT: Record<CarStatus, string> = { busy: "กำลังใช้งาน", available: "ว่าง", reserved: "จองไว้ก่อน" };
const PRE_RESERVATION_BUFFER_MS = 15 * 60 * 1000;
type DataCarProps = { cars: Car[]; records: BorrowRecord[]; serviceRecords?: CarServiceRecord[]; carLoadError?: string; userUid?: string; isAdmin?: boolean; canViewIssueReports?: boolean; onViewDetails: (car: Car) => void; onRequest: (car: Car, beforeReservation?: boolean) => void; onReturn: (record: BorrowRecord) => void; onCancelReservation: (id: number) => void };

const getCurrentUse = (car: Car, records: BorrowRecord[]) => records.find((record) =>
  (record.carId != null ? record.carId === car.id : record.plate === car.plate && record.model === car.model)
  && record.status === "in-use",
);

const getNextReservation = (car: Car, records: BorrowRecord[], currentTime: number) => records
  .filter((record) => (record.carId === car.id || (!record.carId && record.plate === car.plate)) && record.status === "reserved" && record.startTime)
  .filter((record) => new Date(`${record.date}T${record.startTime}:00`).getTime() > currentTime)
  .sort((first, second) => `${first.date}T${first.startTime}`.localeCompare(`${second.date}T${second.startTime}`))[0];

const canBorrowBeforeReservation = (reservation: BorrowRecord, currentTime: number) =>
  new Date(`${reservation.date}T${reservation.startTime}:00`).getTime() - currentTime > PRE_RESERVATION_BUFFER_MS;

const getDisplayedCarStatus = (car: Car, records: BorrowRecord[], currentTime: number): CarStatus => {
  if (getCurrentUse(car, records)) return "busy";
  if (getNextReservation(car, records, currentTime)) return "reserved";
  return car.status;
};

const displayRequesterName = (value: string) => value.replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim();

const formatReservationDateTime = (record: BorrowRecord) => {
  const date = record.date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const displayDate = date
    ? `${date[3].padStart(2, "0")}/${date[2].padStart(2, "0")}/${Number(date[1]) + 543}`
    : record.date;
  return `${displayDate}${record.startTime ? ` ${record.startTime} น.` : ""}`;
};

const getLatestIssueRecord = (car: Car, records: BorrowRecord[]) => records.filter((record) => (record.carId != null ? record.carId === car.id : record.plate === car.plate && record.model === car.model) && Boolean(record.issueReport?.trim())).sort((first, second) => second.id - first.id)[0];

const daysUntilExpiry = (value?: string) => {
  if (!value) return null;
  const isoDate = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const localDate = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const year = Number(isoDate?.[1] ?? localDate?.[3]);
  const month = Number(isoDate?.[2] ?? localDate?.[2]);
  const day = Number(isoDate?.[3] ?? localDate?.[1]);
  if (!year || !month || !day) return null;
  const expiry = new Date(Date.UTC(year, month - 1, day));
  if (expiry.getUTCFullYear() !== year || expiry.getUTCMonth() !== month - 1 || expiry.getUTCDate() !== day) return null;
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((expiry.getTime() - todayUtc) / 86400000);
};

const getCarAlert = (car: Car) => {
  const alerts: string[] = [];
  const documents = [
    ["พ.ร.บ.", car.prbExpiry],
    ["ประกัน", car.insuranceExpiry],
  ] as const;
  documents.forEach(([name, date]) => {
    const days = daysUntilExpiry(date);
    if (days !== null && days <= 30) alerts.push(`${name} ${days < 0 ? "หมดอายุ" : "ใกล้หมดอายุ"}`);
  });
  const currentMileage = Number(String(car.mileage || "").replace(/,/g, ""));
  const nextMileage = Number(String(car.nextMaintenanceMileage || "").replace(/,/g, ""));
  if (Number.isFinite(currentMileage) && Number.isFinite(nextMileage) && nextMileage > 0 && nextMileage - currentMileage <= 50) {
    alerts.push("ใกล้กำหนดเช็คระยะ");
  }
  return alerts.join(" / ");
};

const CarIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 11 1.7-4.2A2 2 0 0 1 8.56 5.5h6.88a2 2 0 0 1 1.86 1.3L19 11" /><path d="M3 11h18v6H3zM6 17v2M18 17v2M6 14h.01M18 14h.01" /></svg>;

const DataCar = ({ cars, records, serviceRecords = [], carLoadError, userUid, isAdmin = false, canViewIssueReports = false, onViewDetails, onRequest, onReturn, onCancelReservation }: DataCarProps) => {
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [reservationToCancel, setReservationToCancel] = useState<BorrowRecord | null>(null);
  const [selectedIssueReport, setSelectedIssueReport] = useState<BorrowRecord | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!selectedIssueReport) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedIssueReport(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedIssueReport]);
  const availableCount = cars.filter((car) => getDisplayedCarStatus(car, records, currentTime) === "available").length;
  const busyCount = cars.filter((car) => getDisplayedCarStatus(car, records, currentTime) === "busy").length;
  const reservedCount = cars.filter((car) => getDisplayedCarStatus(car, records, currentTime) === "reserved").length;
  return <main className="datacar-page">
  <div className="datacar-container">
    <div className="datacar-mobile-stats" aria-label="สรุปสถานะรถยนต์">
      <div className="datacar-mobile-stat datacar-mobile-stat--available"><strong>{availableCount}</strong><span>ว่าง</span></div>
      <div className="datacar-mobile-stat datacar-mobile-stat--busy"><strong>{busyCount}</strong><span>กำลังใช้งาน</span></div>
      <div className="datacar-mobile-stat datacar-mobile-stat--reserved"><strong>{reservedCount}</strong><span>จอง</span></div>
    </div>
    <div className="datacar-overview"><div className="datacar-overview-icon"><CarIcon /></div><div><strong>{cars.length}</strong><span> คัน</span><p>รถยนต์ทั้งหมดในระบบ</p></div><div className="datacar-legend"><span><i className="is-available" />{STATUS_TEXT.available}</span><span><i className="is-busy" />กำลังใช้งาน</span><span><i className="is-reserved" />จองแล้ว</span></div></div>
    {carLoadError && <p className="datacar-load-error" role="alert">โหลดข้อมูลรถไม่สำเร็จ: {carLoadError}</p>}
    <section className="datacar-grid" aria-label="รายการรถยนต์">
      {cars.map((car) => {
        const currentUse = getCurrentUse(car, records);
        const nextReservation = getNextReservation(car, records, currentTime);
        const displayedStatus = getDisplayedCarStatus(car, records, currentTime);
        const borrowBeforeReservationAllowed = nextReservation ? canBorrowBeforeReservation(nextReservation, currentTime) : false;
        const displayedStatusText = displayedStatus === "reserved" && nextReservation && !borrowBeforeReservationAllowed
          ? "จองแล้ว"
          : STATUS_TEXT[displayedStatus];
        const reservationOwner = Boolean(nextReservation && userUid && (nextReservation.requesterUid === userUid || nextReservation.requester.includes(`UID: ${userUid}`)));
        const currentUserIsOwner = Boolean(currentUse && userUid && (currentUse.requesterUid === userUid || currentUse.requester.includes(`UID: ${userUid}`)));
        const latestIssueRecord = getLatestIssueRecord(car, records);
        const usageIssueResolved = Boolean(latestIssueRecord && serviceRecords.some((record) => record.recordType === "service-center" && record.relatedBorrowRecordId === latestIssueRecord.id));
        const hasOpenIssueReport = Boolean(latestIssueRecord?.issueReport?.trim() && !usageIssueResolved);
        const carAlert = getCarAlert(car);
        return (
          <article key={car.id} className={`car-card car-card--${displayedStatus}`}>
            <div className="car-card__image">
              <img src={car.image ?? carlogo} alt={`${car.model} ${car.plate}`} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = carlogo; }} />
              <span className={`car-card__badge car-card__badge--${displayedStatus}`}><i />{displayedStatusText}</span>
              {carAlert && <span className="car-card__alert" role="img" aria-label={carAlert} title={carAlert} />}
              {canViewIssueReports && hasOpenIssueReport && latestIssueRecord && <button className="car-card__issue-report-button" type="button" onClick={() => setSelectedIssueReport(latestIssueRecord)}>ดูรายงานปัญหา</button>}
            </div>
            <div className="car-card__content">
              <div className="car-card__heading"><div><p>รถยนต์คันที่ {car.id}</p><h2>{car.model}</h2><span className="car-card__plate">{car.plate}</span></div></div>
              <dl className={`car-card__info${currentUse || nextReservation ? " car-card__info--active" : ""}`}>
                <div className="car-card__row"><dt>ทะเบียน</dt><dd>{car.plate}</dd></div>
                <div className="car-card__row"><dt>ยี่ห้อ/รุ่น</dt><dd>{car.model}</dd></div>
                {currentUse && <><div className="car-card__row"><dt>ผู้ใช้รถยนต์</dt><dd>{displayRequesterName(currentUse.requester)}</dd></div><div className="car-card__row"><dt>วัตถุประสงค์</dt><dd>{currentUse.purpose}</dd></div></>}
                {nextReservation && <><div className="car-card__row"><dt>ผู้จอง</dt><dd>{displayRequesterName(nextReservation.requester)}</dd></div><div className="car-card__row"><dt>วัตถุประสงค์</dt><dd>{nextReservation.purpose}</dd></div><div className="car-card__row"><dt>เวลาเริ่มใช้</dt><dd>{formatReservationDateTime(nextReservation)}</dd></div></>}
              </dl>
              {displayedStatus === "available" && carAlert && <div className="car-card__usage-alert" aria-label="ข้อความแจ้งเตือน"><strong>แจ้งเตือน</strong><span title={carAlert}>{carAlert}</span></div>}
              <div className="car-card__actions">
                <button type="button" className="car-card__btn car-card__btn--details" onClick={() => onViewDetails(car)}>ดูรายละเอียด</button>
                {currentUse
                  ? currentUserIsOwner || isAdmin
                    ? <button type="button" className="car-card__btn car-card__btn--return" onClick={() => onReturn(currentUse)}>คืนรถ</button>
                    : <button type="button" className="car-card__btn car-card__btn--unavailable" disabled>กำลังใช้งาน</button>
                  : nextReservation
                    ? reservationOwner
                      ? <button type="button" className="car-card__btn car-card__btn--return" onClick={() => setReservationToCancel(nextReservation)}>ยกเลิกการจอง</button>
                      : borrowBeforeReservationAllowed
                        ? <button type="button" className="car-card__btn car-card__btn--borrow-before" disabled={car.requestDisabled} onClick={() => onRequest(car, true)}>ขอใช้ก่อน</button>
                        : <button type="button" className="car-card__btn car-card__btn--unavailable" disabled>จองแล้ว</button>
                    : displayedStatus === "available"
                      ? <button type="button" className="car-card__btn" disabled={car.requestDisabled} onClick={() => onRequest(car)}>ขอใช้รถ</button>
                      : <button type="button" className="car-card__btn car-card__btn--unavailable" disabled>{displayedStatus === "reserved" ? "จองไว้ก่อน" : "กำลังใช้งาน"}</button>}
              </div>
            </div>
          </article>
        );
      })}
      {cars.length === 0 && !carLoadError && <p className="datacar-empty">ยังไม่มีข้อมูลรถในฐานข้อมูล</p>}
    </section>
  </div>
  {selectedIssueReport && canViewIssueReports && <div className="car-issue-report-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedIssueReport(null); }}>
    <section className="car-issue-report-modal" role="dialog" aria-modal="true" aria-labelledby="car-issue-report-title">
      <button className="car-issue-report-close" type="button" aria-label="ปิดรายงาน" onClick={() => setSelectedIssueReport(null)}>×</button>
      <p className="car-issue-report-eyebrow">รายงานปัญหา</p>
      <h2 id="car-issue-report-title">{selectedIssueReport.model} <span>{selectedIssueReport.plate}</span></h2>
      <div className="car-issue-report-summary">
        <p><strong>ใช้งานวันที่</strong> {selectedIssueReport.date}{selectedIssueReport.startTime && ` ${selectedIssueReport.startTime} น.`}</p>
        <p><strong>วัตถุประสงค์</strong> {selectedIssueReport.purpose || "-"}</p>
        <p className="car-issue-report-problem"><strong>ระหว่างใช้งานพบปัญหา :</strong> {selectedIssueReport.issueReport?.trim() || "-"}</p>
        <p><strong>ผู้แจ้ง</strong> {displayRequesterName(selectedIssueReport.requester) || "-"}</p>
      </div>
      <section className="car-issue-report-trip" aria-label="รายละเอียดการเดินทาง">
        <h3>รายละเอียดการเดินทาง</h3>
        <div><span>เลขไมค์ก่อน</span><strong>{selectedIssueReport.startMileage || selectedIssueReport.mileage || "-"}</strong></div>
        <div><span>วันที่คืน</span><strong>{selectedIssueReport.returnDate || "-"}</strong></div>
        <div><span>เลขไมค์หลัง</span><strong>{selectedIssueReport.status === "returned" ? selectedIssueReport.endMileage || "-" : "-"}</strong></div>
        <div><span>ระยะทาง</span><strong>{selectedIssueReport.distance || "-"}</strong></div>
      </section>
    </section>
  </div>}
  {reservationToCancel && <div className="cancel-modal__backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setReservationToCancel(null); }}><section className="cancel-modal" role="alertdialog" aria-modal="true" aria-labelledby="cancel-modal-title"><button className="cancel-modal__close" type="button" aria-label="ปิด" onClick={() => setReservationToCancel(null)}>×</button><div className="cancel-modal__icon" aria-hidden="true">!</div><p className="cancel-modal__eyebrow">ยืนยันการยกเลิก</p><h2 id="cancel-modal-title">ยกเลิกการจองรถ?</h2><p>ต้องการยกเลิกการจองรถทะเบียน <strong>{reservationToCancel.plate}</strong> ใช่หรือไม่</p><div className="cancel-modal__actions"><button type="button" className="cancel-modal__keep" onClick={() => setReservationToCancel(null)}>เก็บการจองไว้</button><button type="button" className="cancel-modal__confirm" onClick={() => { onCancelReservation(reservationToCancel.id); setReservationToCancel(null); }}>ยืนยันยกเลิก</button></div></section></div>}
</main>;
};

export default DataCar;








