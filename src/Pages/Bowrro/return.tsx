import { useState, type FormEvent } from "react";
import carlogo from "../../assets/img/carlogo.png";
import CalendarDatePicker from "../../Components/CalendarDatePicker";
import { normalizeIssueReport } from "../../Database/issueReports";
import type { BorrowRecord } from "../History/history";
import "./return.css";

export type ReturnDetails = {
  id: number;
  requester: string;
  startDate: string;
  purpose: string;
  mileage: string;
  returnDate: string;
  distance: string;
  issueReport: string;
};

type ReturnPageProps = {
  record: BorrowRecord;
  onCancel: () => void;
  onConfirm: (details: ReturnDetails) => Promise<boolean | void>;
};

const formatDate = (date: string) => {
  if (!date) return "";
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${Number(year) + 543}`;
};

const toDateInputValue = (date: string) => {
  let isoDate = date;
  const slashDate = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (slashDate) {
    const [, day, month, inputYear] = slashDate;
    const rawYear = Number(inputYear);
    const year = inputYear.length === 2 ? rawYear + 1957 : rawYear >= 2400 ? rawYear - 543 : rawYear;
    isoDate = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  const isoMatch = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!isoMatch) return "";
  const year = Number(isoMatch[1]);
  const month = Number(isoMatch[2]) - 1;
  const day = Number(isoMatch[3]);
  const parsedDate = new Date(year, month, day);
  return parsedDate.getFullYear() === year && parsedDate.getMonth() === month && parsedDate.getDate() === day ? isoDate : "";
};

const getRequesterName = (requester: string) => requester.replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim();
const getRequesterUidTag = (requester: string) => requester.match(/\(UID:\s*[^)]+\)\s*$/i)?.[0].trim() ?? "";

export default function ReturnPage({
  record,
  onCancel,
  onConfirm,
}: ReturnPageProps) {
  const requesterUidTag = getRequesterUidTag(record.requester);
  const [requester, setRequester] = useState(getRequesterName(record.requester));
  const startDate = toDateInputValue(record.date);
  const [returnDate, setReturnDate] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  });
  const [purpose, setPurpose] = useState(record.purpose);
  const [mileage, setMileage] = useState("");
  const [issueReport, setIssueReport] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isSavingReturn, setIsSavingReturn] = useState(false);
  const [pendingReturn, setPendingReturn] = useState<ReturnDetails | null>(null);
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (startDate && returnDate < startDate) {
      setErrorMessage("วันที่คืนต้องไม่ก่อนวันที่ยืม");
      return;
    }

    const latestMileage = Number(mileage.replace(/,/g, ""));
    const startingMileage = Number(record.mileage.replace(/,/g, ""));
    if (!Number.isFinite(latestMileage) || latestMileage < startingMileage) {
      setErrorMessage("เลขไมล์หลังใช้งานต้องไม่น้อยกว่าเลขไมล์ล่าสุด");
      return;
    }

    setPendingReturn({
      id: record.id,
      requester: [requester.trim(), requesterUidTag].filter(Boolean).join(" "),
      startDate,
      purpose,
      mileage: latestMileage.toLocaleString("en-US"),
      returnDate: formatDate(returnDate),
      distance: `${(latestMileage - startingMileage).toLocaleString("en-US")} กม.`,
      issueReport: normalizeIssueReport(issueReport),
    });
  };

  const confirmReturn = async () => {
    if (!pendingReturn || isSavingReturn) return;
    setIsSavingReturn(true);
    setSaveError("");
    try {
      await onConfirm(pendingReturn);
      setPendingReturn(null);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "บันทึกการคืนรถไม่สำเร็จ กรุณาลองอีกครั้ง");
    } finally {
      setIsSavingReturn(false);
    }
  };

  return (
    <main className="return-page">

      <section className="return-card" aria-label="แบบฟอร์มคืนรถยนต์">
        <div className="return-vehicle">
          <div className="return-image">
            <img src={record.image || carlogo} alt={`รถทะเบียน ${record.plate}`} onError={(event) => { event.currentTarget.src = carlogo; }} />
          </div>

          <dl className="return-info">
            <div>
              <dt>ทะเบียนรถ</dt>
              <dd className="return-plate">{record.plate}</dd>
            </div>
            <div>
              <dt>เลขไมล์ล่าสุด</dt>
              <dd>{record.mileage}</dd>
            </div>
            <div>
              <dt>ใช้งานล่าสุด</dt>
              <dd>{formatDate(record.date)}</dd>
            </div>
          </dl>
        </div>

        <section className="return-form-panel" aria-labelledby="return-form-title">
          <h2 id="return-form-title">กรอกข้อมูลคืนรถยนต์</h2>
          <form onSubmit={handleSubmit}>
            <label className="return-field return-field--requester return-field--readonly">
              ชื่อผู้ขอ
              <input
                type="text"
                value={requester}
                readOnly
                aria-readonly="true"
                required
              />
            </label>

            <div className="return-date-fields">
              <label className="return-field return-field--readonly">
                วันที่ยืม
                <input
                  type="text"
                  value={formatDate(startDate)}
                  readOnly
                  aria-readonly="true"
                />
              </label>
              <CalendarDatePicker
                id="return-date"
                name="returnDate"
                label="วันที่คืน"
                fieldClassName="return-field return-field--required-date return-field--fixed-date"
                value={returnDate}
                min={startDate || undefined}
                onChange={(date) => { setReturnDate(date); setErrorMessage(""); }}
              />
            </div>

            <label className="return-field return-field--readonly">
              วัตถุประสงค์ในการใช้รถยนต์
              <textarea
                value={purpose}
                  readOnly
                  aria-readonly="true"
                rows={3}
                required
              />
            </label>

            <div className="return-mileage-issue-fields">
              <label className="return-field return-field--mileage">
                เลขไมล์ล่าสุด
                <input
                  type="number"
                  min={Number(record.mileage.replace(/,/g, ""))}
                  step="1"
                  value={mileage}
                  onChange={(event) => {
                    setMileage(event.target.value);
                    setErrorMessage("");
                  }}
                  required
                />
              </label>

              <label className="return-field return-field--issue-report">
                <textarea
                  value={issueReport}
                  onChange={(event) => setIssueReport(event.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder="ระบุปัญหาที่พบ (ถ้ามี)"
                />
              </label>
            </div>

            {errorMessage && (
              <p className="return-error" role="alert">{errorMessage}</p>
            )}

            <div className="return-actions">
              <button
                className="return-cancel"
                type="button"
                onClick={onCancel}
              >
                ยกเลิก
              </button>
              <button className="return-confirm" type="submit">
                ยืนยัน
              </button>
            </div>
          </form>
        </section>
      </section>
      {pendingReturn && <div className="return-confirm-backdrop" role="presentation">
        <section className="return-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="return-confirm-title">
          <span className="return-confirm-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48" focusable="false">
              <path d="M9 27.5 12.5 18a3 3 0 0 1 2.8-2h17.4a3 3 0 0 1 2.8 2l3.5 9.5V37H9v-9.5Z" />
              <path d="M10 27h29M14 33h.01M34 33h.01M27 11l3 3 7-7" />
            </svg>
          </span>
          <h2 id="return-confirm-title">ยืนยันการคืนรถ</h2>
          <p>ตรวจสอบข้อมูลก่อนยืนยันคืนรถทะเบียน {record.plate}</p>
          <dl className="return-confirm-summary">
            <div><dt>วันที่คืน</dt><dd>{pendingReturn.returnDate}</dd></div>
            <div><dt>เลขไมล์ล่าสุด</dt><dd>{pendingReturn.mileage} กม.</dd></div>
            <div><dt>ระยะทางที่ใช้</dt><dd>{pendingReturn.distance}</dd></div>
            {pendingReturn.issueReport && <div className="return-confirm-issue"><dt>รายงานปัญหา</dt><dd>{pendingReturn.issueReport}</dd></div>}
          </dl>
          {saveError && <p className="return-error" role="alert">{saveError}</p>}
          <div className="return-confirm-actions">
            <button className="return-cancel" type="button" onClick={() => setPendingReturn(null)}>กลับไปแก้ไข</button>
            <button className="return-confirm" type="button" onClick={confirmReturn} disabled={isSavingReturn}>{isSavingReturn ? "กำลังบันทึก…" : "ยืนยันคืนรถ"}</button>
          </div>
        </section>
      </div>}
    </main>
  );
}
