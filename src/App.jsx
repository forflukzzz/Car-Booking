import { useEffect, useState } from "react";
import "./App.css";
import Sidebar from "./Components/Sidebar";
import DataCar from "./Pages/Datacar/datacar";
import DataCarDetail from "./Pages/Datacar/datacarDetail";
import Bowrro from "./Pages/Bowrro/bowrro";
import ReturnPage from "./Pages/Bowrro/return";
import Profile from "./Pages/Profile/profile";
import History from "./Pages/History/history";
import Setting from "./Pages/Admin/Setting";
import Dashboard from "./Pages/Admin/Dashboard";
import ManageCar from "./Pages/Admin/managecar";
import HistoryManageCar from "./Pages/Admin/Historymanagecar";
import Login from "./Pages/Login/Login";
import { readBorrowRecords, updateBorrowRecord } from "./Database/borrowStorage";
import { createCar, deleteCar as deleteCarFromDatabase, readCars, updateCar as updateCarInDatabase } from "./Database/carStorage";
import { createCarServiceRecord, readCarServiceRecords } from "./Database/carServiceStorage";
import { normalizeIssueReport } from "./Database/issueReports";
import { approvePasswordReset, clearStoredDirectoryUser, createDirectoryUser, deleteDirectoryUser, getStoredDirectoryUser, readDirectoryUsers, readPasswordResetRequests, readSignedInDirectoryUser, saveSignedInUser, updateDirectoryUser } from "./Database/userDirectory";
import { devMockLoginEnabled, supabase } from "./Database/supabase";
import { requestBrowserNotificationPermission, showBrowserNotification } from "./Database/browserNotifications";
import { notifyPushActivity, registerPushSubscription, removePushSubscriptions } from "./Database/pushNotifications";

const pagePaths = {
  login: "/login",
  vehicles: "/datacar",
  "vehicle-detail": "/car/detail",
  "vehicle-request": "/car/request",
  status: "/history",
  "vehicle-return": "/history/return",
  profile: "/profile",
  settings: "/settings",
  managecar: "/managecar",
  historymanagecar: "/managecar/history",
  dashboard: "/dashboard",
};

const legacyPagePaths = { "/": "vehicles" };
const getStoredMockUser = () => {
  if (!devMockLoginEnabled) return null;
  const user = getStoredDirectoryUser();
  return user?.id === 0 && typeof user.uid === "string" && ["user", "manager", "admin"].includes(user.role)
    ? user
    : null;
};
const getBorrowStatusForCar = (records, carId) => {
  const carRecords = records.filter((record) => record.carId === carId);
  const hasCurrentUse = carRecords.some((record) => record.status === "in-use");
  const hasFutureReservation = carRecords.some((record) => record.status === "reserved");
  return {
    status: hasCurrentUse ? "busy" : hasFutureReservation ? "reserved" : "available",
    requestDisabled: hasCurrentUse,
  };
};
const normalizePath = (pathname) => {
  const normalized = pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "");
  return normalized || "/";
};
const getPageFromPath = (pathname) => {
  const path = normalizePath(pathname);
  return legacyPagePaths[path]
    ?? Object.entries(pagePaths).find(([, pagePath]) => pagePath === path)?.[0]
    ?? null;
};

function App() {
  const [authReady, setAuthReady] = useState(devMockLoginEnabled);
  const [session, setSession] = useState(null);
  // Restore only the local test profile in mock mode; real profiles are loaded from Auth.
  const [currentUser, setCurrentUser] = useState(getStoredMockUser);
  const [pendingPasswordUser, setPendingPasswordUser] = useState(null);
  const [profileResolvedId, setProfileResolvedId] = useState(null);
  const [borrowRecords, setBorrowRecords] = useState([]);
  const [users, setUsers] = useState([]);
  const [passwordResetRequests, setPasswordResetRequests] = useState([]);
  const [cars, setCars] = useState([]);
  const [carServiceRecords, setCarServiceRecords] = useState([]);
  const [carLoadError, setCarLoadError] = useState("");
  const [storageError, setStorageError] = useState(null);
  const [activePage, setActivePage] = useState(
    () => getPageFromPath(window.location.pathname) ?? "vehicles",
  );
  const [selectedCar, setSelectedCar] = useState(null);
  const [requestBeforeReservation, setRequestBeforeReservation] = useState(false);
  const [selectedBorrowRecord, setSelectedBorrowRecord] = useState(null);
  const [notificationEnabled, setNotificationEnabled] = useState(() => window.localStorage.getItem("car-booking-notifications") !== "off");
  const [notificationToast, setNotificationToast] = useState(null);

  useEffect(() => {
    if (devMockLoginEnabled) return undefined;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setCurrentUser(null);
    }).finally(() => setAuthReady(true));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setCurrentUser(null);
        setProfileResolvedId(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (devMockLoginEnabled || !session?.user?.id) return;
    let active = true;
    readSignedInDirectoryUser(session.user.id)
      .then(async (profile) => {
        if (!active) return;
        if (!profile) {
          await supabase.auth.signOut();
          return;
        }
        setCurrentUser(profile);
      })
      .catch(async () => {
        if (active) {
          setCurrentUser(null);
          await supabase.auth.signOut();
        }
      })
      .finally(() => { if (active) setProfileResolvedId(session.user.id); });
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => {
    let active = true;
    let latestRequest = 0;
    const refreshBorrowRecords = () => {
      const requestId = ++latestRequest;
      readBorrowRecords()
        .then((records) => {
          if (!active || requestId !== latestRequest) return;
          setBorrowRecords(records);
          setStorageError(null);
        })
        .catch((error) => {
          if (active && requestId === latestRequest) {
            setStorageError(error instanceof Error ? error.message : "โหลดประวัติการใช้รถไม่สำเร็จ");
          }
        });
    };
    refreshBorrowRecords();
    const channel = supabase
      .channel("car-booking-borrow-record-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "borrow_records" }, refreshBorrowRecords)
      .on("postgres_changes", { event: "*", schema: "public", table: "vehicle_issue_reports" }, refreshBorrowRecords)
      .subscribe((status, error) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Borrow record realtime subscription failed", error);
        }
      });
    const interval = window.setInterval(refreshBorrowRecords, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!borrowRecords.length || !cars.length) return;
    const latestByCar = new Map();
    borrowRecords.forEach((record) => {
      if (record.carId != null && !latestByCar.has(record.carId)) latestByCar.set(record.carId, record.status);
    });
    const activeByCar = new Map([...latestByCar].filter(([, status]) => status === "reserved" || status === "in-use"));
    setCars((currentCars) => currentCars.map((car) => {
      const recordStatus = activeByCar.get(car.id);
      if (!recordStatus) return car;
      return { ...car, status: recordStatus === "reserved" ? "reserved" : "busy", requestDisabled: recordStatus === "in-use" };
    }));
  }, [borrowRecords, cars.length]);

  useEffect(() => {
    if (devMockLoginEnabled || !currentUser || !notificationEnabled) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    registerPushSubscription(currentUser.uid).catch((error) => console.warn("Push subscription failed", error));
    readDirectoryUsers().then(setUsers).catch(() => setUsers([]));
    if (currentUser.role === "admin") readPasswordResetRequests().then(setPasswordResetRequests).catch(() => setPasswordResetRequests([]));
  }, [currentUser?.id, currentUser?.role, notificationEnabled]);

  useEffect(() => {
    if (devMockLoginEnabled || !currentUser || !notificationEnabled) return undefined;
    const shouldSubscribeToLegacyActivityNotifications = true;
    if (!shouldSubscribeToLegacyActivityNotifications) return undefined;
    const channel = supabase
      .channel("car-booking-borrow-record-notifications")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "borrow_records" }, (payload) => {
        const record = payload.new;
        const body = `${String(record.requester || "ผู้ใช้งาน").replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim()} ขอใช้รถ ${record.model || ""} ทะเบียน ${record.plate || ""}`.trim();
        setNotificationToast({ title: "มีรายการยืมรถใหม่", body });
        window.setTimeout(() => setNotificationToast(null), 6000);
        showBrowserNotification("มีรายการยืมรถใหม่", body);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "borrow_records" }, (payload) => {
        const record = payload.new;
        if (record.status !== "returned") return;
        const body = `${String(record.requester || "ผู้ใช้งาน").replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim()} คืนรถทะเบียน ${record.plate || ""} เรียบร้อยแล้ว`;
        setNotificationToast({ title: "มีการคืนรถแล้ว", body });
        window.setTimeout(() => setNotificationToast(null), 6000);
        showBrowserNotification("มีการคืนรถแล้ว", body);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [currentUser?.id, currentUser?.role, currentUser?.uid, notificationEnabled]);

  useEffect(() => {
    let active = true;
    let latestRequest = 0;
    const refreshCars = () => {
      const requestId = ++latestRequest;
      readCars()
        .then((savedCars) => {
          if (!active || requestId !== latestRequest) return;
          setCars(savedCars);
          setCarLoadError("");
        })
        .catch((error) => {
          if (!active || requestId !== latestRequest) return;
          const detail = error && typeof error === "object" && "message" in error
            ? String(error.message)
            : String(error || "ไม่ทราบสาเหตุ");
          setCarLoadError(`โหลดข้อมูลรถไม่สำเร็จ: ${detail}`);
        });
    };
    refreshCars();
    const channel = supabase
      .channel("car-booking-cars-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "cars" }, refreshCars)
      .subscribe((status, error) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Car realtime subscription failed", error);
        }
      });
    const interval = window.setInterval(refreshCars, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  useEffect(() => {
    let active = true;
    let latestRequest = 0;
    const refreshCarServiceRecords = () => {
      const requestId = ++latestRequest;
      readCarServiceRecords()
        .then((records) => {
          if (active && requestId === latestRequest) setCarServiceRecords(records);
        })
        .catch((error) => console.error("Loading car service records failed", error));
    };
    refreshCarServiceRecords();
    const channel = supabase
      .channel("car-booking-service-records-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "car_service_records" }, refreshCarServiceRecords)
      .subscribe((status, error) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Car service realtime subscription failed", error);
        }
      });
    const interval = window.setInterval(refreshCarServiceRecords, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  useEffect(() => {
    const syncPageWithUrl = () => {
      const page = getPageFromPath(window.location.pathname);
      if (page) {
        setActivePage(page);
        if (window.location.pathname !== pagePaths[page]) {
          window.history.replaceState(null, "", pagePaths[page]);
        }
      } else {
        window.history.replaceState(null, "", pagePaths.vehicles);
        setActivePage("vehicles");
      }
    };

    window.addEventListener("popstate", syncPageWithUrl);
    const initialPage = getPageFromPath(window.location.pathname);
    if (!initialPage) {
      window.history.replaceState(null, "", pagePaths.vehicles);
      setActivePage("vehicles");
    } else if (window.location.pathname !== pagePaths[initialPage]) {
      window.history.replaceState(null, "", pagePaths[initialPage]);
    }
    return () => window.removeEventListener("popstate", syncPageWithUrl);
  }, []);

  const navigateToPage = (page) => {
    if (!Object.hasOwn(pagePaths, page)) return;
    setActivePage(page);
    if (window.location.pathname !== pagePaths[page]) {
      window.history.pushState(null, "", pagePaths[page]);
    }
  };

  useEffect(() => {
    if (currentUser && normalizePath(window.location.pathname) === pagePaths.login) {
      navigateToPage("vehicles");
    }
  }, [currentUser]);

  useEffect(() => {
    if (authReady && !session && !currentUser && normalizePath(window.location.pathname) !== pagePaths.login) {
      setActivePage("login");
      window.history.replaceState(null, "", pagePaths.login);
    }
  }, [authReady, currentUser, session]);

  const pageTitles = {
    vehicles: "ข้อมูลรถยนต์",
    status: "บันทึกการใช้รถ",
    profile: "โปรไฟล์",
  };

  const openCarDetail = (car) => {
    setSelectedCar(car);
    navigateToPage("vehicle-detail");
  };

  const openCarRequest = (car, beforeReservation = false) => {
    setSelectedCar(car);
    setRequestBeforeReservation(beforeReservation);
    navigateToPage("vehicle-request");
  };

  const openReturn = (record) => {
    const matchingCar = cars.find((car) => car.id === record.carId || car.plate === record.plate);
    setSelectedBorrowRecord({ ...record, image: matchingCar?.image });
    navigateToPage("vehicle-return");
  };

  const completeReturn = async (details) => {
    try {
      const issueReport = normalizeIssueReport(details.issueReport);
      const returnedRecord = borrowRecords.find((record) => record.id === details.id);
      const returnedCar = returnedRecord
        ? cars.find((car) => car.id === returnedRecord.carId || car.plate === returnedRecord.plate)
        : null;
      if (!returnedCar) throw new Error("ไม่พบรถที่ตรงกับรายการคืนรถ");

      const now = new Date();
      const returnTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const updated = await updateBorrowRecord(details.id, { endMileage: details.mileage, returnDate: `${details.returnDate} ${returnTime}`, distance: details.distance, status: "returned" });
      void notifyPushActivity({ type: "return", borrowRecordId: details.id }).catch((error) => console.warn("Return notification failed", error));
      if (issueReport) {
        const { error: issueError } = await supabase.from("vehicle_issue_reports").insert({
          borrow_record_id: details.id,
          car_id: returnedCar.id,
          plate: returnedRecord.plate,
          model: returnedRecord.model,
          requester: details.requester,
          issue_description: issueReport,
        });
        if (issueError) throw issueError;
        void notifyPushActivity({ type: "issue", borrowRecordId: details.id }).catch((error) => { console.error(error); setNotificationToast({ title: "ส่งแจ้งเตือน Manager ไม่สำเร็จ", body: error instanceof Error ? error.message : "กรุณาตรวจสอบการตั้งค่า Push Notification" }); window.setTimeout(() => setNotificationToast(null), 6000); });
      }
      const updatedRecords = borrowRecords.map((record) => record.id === updated.id ? { ...updated, issueReport: issueReport || undefined } : record);
      const nextCarState = getBorrowStatusForCar(updatedRecords, returnedCar.id);
      const carWithRequestState = {
        ...returnedCar,
        mileage: details.mileage,
        lastUsed: details.returnDate,
        status: nextCarState.status,
        requestDisabled: nextCarState.requestDisabled,
      };
      setBorrowRecords(updatedRecords);
      setCars((currentCars) => currentCars.map((car) => car.id === carWithRequestState.id ? carWithRequestState : car));
      setSelectedCar((currentCar) => currentCar?.id === carWithRequestState.id ? carWithRequestState : currentCar);
      setStorageError(null);
      navigateToPage("status");
      return true;
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "บันทึกการคืนรถไม่สำเร็จ");
      throw error;
    }
  };

  const cancelReservation = async (id) => {
    try {
      const reservation = borrowRecords.find((record) => record.id === id);
      const reservedCar = reservation ? cars.find((car) => car.id === reservation.carId || car.plate === reservation.plate) : null;
      const embeddedUid = reservation?.requester.match(/\(UID:\s*([^)]+)\)\s*$/i)?.[1];
      const reservationUid = reservation?.requesterUid || embeddedUid;
      if (!reservation || !currentUser?.uid || reservationUid !== currentUser.uid) {
        throw new Error("\u0e40\u0e09\u0e1e\u0e32\u0e30\u0e1c\u0e39\u0e49\u0e08\u0e2d\u0e07\u0e40\u0e17\u0e48\u0e32\u0e19\u0e31\u0e49\u0e19\u0e08\u0e36\u0e07\u0e22\u0e01\u0e40\u0e25\u0e34\u0e01\u0e44\u0e14\u0e49");
      }
      if (!reservation || !reservedCar) throw new Error("ไม่พบรถที่ตรงกับรายการจองนี้");
      const updated = await updateBorrowRecord(id, { status: "cancelled" });
      const updatedRecords = borrowRecords.map((record) => record.id === id ? updated : record);
      const nextCarState = getBorrowStatusForCar(updatedRecords, reservedCar.id);
      const savedCar = {
        ...reservedCar,
        status: nextCarState.status,
        requestDisabled: nextCarState.requestDisabled,
      };
      setBorrowRecords(updatedRecords);
      setCars((currentCars) => currentCars.map((car) => car.id === savedCar.id ? { ...savedCar, requestDisabled: nextCarState.requestDisabled } : car));
      setSelectedCar((currentCar) => currentCar?.id === savedCar.id ? savedCar : currentCar);
      setStorageError(null);
    } catch (error) { setStorageError(error instanceof Error ? error.message : "ยกเลิกการจองไม่สำเร็จ"); }
  };

  const addDirectoryUser = async (user) => {
    const createdUser = await createDirectoryUser(user);
    setUsers((currentUsers) => [...currentUsers, createdUser]);
  };

  const addCar = async (car, imageFile) => {
    const createdCar = await createCar(car, imageFile);
    setCars((currentCars) => [...currentCars, createdCar]);
    setCarLoadError("");
  };

  const updateCar = async (id, changes, imageFile) => {
    const savedCar = await updateCarInDatabase(id, changes, imageFile);
    setCars((currentCars) => currentCars.map((car) => car.id === id ? savedCar : car));
    setSelectedCar((currentCar) => currentCar?.id === id ? savedCar : currentCar);
    setCarLoadError("");
  };

  const addCarServiceRecord = async (record) => {
    const savedRecord = await createCarServiceRecord(record);
    setCarServiceRecords((currentRecords) => [savedRecord, ...currentRecords]);
    const currentCar = cars.find((car) => car.id === record.carId);
    const carChanges = currentCar && {
      ...currentCar,
      mileage: record.mileage || currentCar.mileage,
      ...(record.recordType === "prb" ? { prbExpiry: record.expiryDate } : {}),
      ...(record.recordType === "insurance" ? { insuranceExpiry: record.expiryDate } : {}),
      ...(record.recordType === "maintenance" ? { maintenanceDue: record.serviceDate } : {}),
      ...(record.recordType === "maintenance" && record.nextMaintenanceMileage
        ? { nextMaintenanceMileage: record.nextMaintenanceMileage }
        : {}),
      ...(["maintenance", "service-center"].includes(record.recordType)
        ? { lastServiceDate: record.serviceDate }
        : {}),
      ...(record.recordType === "service-center" ? { serviceCenter: record.serviceCenter } : {}),
    };
    const savedCar = carChanges
      ? await updateCarInDatabase(currentCar.id, carChanges)
      : null;
    if (savedCar) {
      setCars((currentCars) => currentCars.map((car) => car.id === savedCar.id ? savedCar : car));
      setSelectedCar((selected) => selected?.id === savedCar.id ? savedCar : selected);
    }
  };

  const deleteCar = async (id) => {
    await deleteCarFromDatabase(id);
    setCars((currentCars) => currentCars.filter((car) => car.id !== id));
    setCarLoadError("");
    if (selectedCar?.id === id) {
      setSelectedCar(null);
      navigateToPage("vehicles");
    }
  };

  const changeDirectoryUserRole = async (id, role) => {
    const updatedUser = await updateDirectoryUser(id, { role });
    setUsers((currentUsers) => currentUsers.map((user) => user.id === id ? updatedUser : user));
  };

  const editDirectoryUser = async (id, changes) => {
    const updatedUser = await updateDirectoryUser(id, changes);
    setUsers((currentUsers) => currentUsers.map((user) => user.id === id ? updatedUser : user));
  };

  const approveDirectoryPasswordReset = async (requestId, temporaryPassword) => {
    await approvePasswordReset(requestId, temporaryPassword);
    setPasswordResetRequests((requests) => requests.map((request) => request.id === requestId ? { ...request, status: "approved", temporaryPassword } : request));
  };

  const removeDirectoryUser = async (id) => {
    await deleteDirectoryUser(id);
    setUsers((currentUsers) => currentUsers.filter((user) => user.id !== id));
  };

  const handleSignedIn = (user) => {
    saveSignedInUser(user);
    setPendingPasswordUser(null);
    setCurrentUser(user);
    setActivePage("vehicles");
    window.history.replaceState(null, "", pagePaths.vehicles);
    setAuthReady(true);
  };

  const handleLogout = async () => {
    if (!devMockLoginEnabled && currentUser?.uid) await removePushSubscriptions(currentUser.uid);
    clearStoredDirectoryUser();
    setCurrentUser(null);
    setPendingPasswordUser(null);
    setSession(null);
    setProfileResolvedId(null);
    setSelectedCar(null);
    setSelectedBorrowRecord(null);
    setActivePage("login");
    window.history.replaceState(null, "", pagePaths.login);
    if (session) await supabase.auth.signOut();
  };

  const saveCarRequest = async (carId) => {
    const updatedRecords = await readBorrowRecords();
    setBorrowRecords(updatedRecords);
    const nextCarState = getBorrowStatusForCar(updatedRecords, carId);
    setCars((currentCars) => currentCars.map((item) => item.id === carId
      ? { ...item, ...nextCarState }
      : item));
    setStorageError(null);
    navigateToPage("status");
  };

  const renderPage = () => {
    const isAdmin = currentUser?.role === "admin";
    const canManage = Boolean(isAdmin || currentUser?.role === "manager");
    const canViewIssueReports = Boolean(currentUser);
    if (activePage === "settings" && !isAdmin) {
      return <DataCar cars={cars} records={borrowRecords} serviceRecords={carServiceRecords} carLoadError={carLoadError} onViewDetails={openCarDetail} onRequest={openCarRequest} userUid={currentUser?.uid} isAdmin={isAdmin} canViewIssueReports={canViewIssueReports} onReturn={openReturn} onCancelReservation={cancelReservation} />;
    }
    if ((activePage === "dashboard" || activePage === "managecar" || activePage === "historymanagecar") && !canManage) {
      return <DataCar cars={cars} records={borrowRecords} serviceRecords={carServiceRecords} carLoadError={carLoadError} onViewDetails={openCarDetail} onRequest={openCarRequest} userUid={currentUser?.uid} isAdmin={isAdmin} canViewIssueReports={canViewIssueReports} onReturn={openReturn} onCancelReservation={cancelReservation} />;
    }
    switch (activePage) {
      case "login":
      case "vehicles":
        return (
          <DataCar
            cars={cars}
            records={borrowRecords}
            serviceRecords={carServiceRecords}
            carLoadError={carLoadError}
            onViewDetails={openCarDetail}
            onRequest={openCarRequest}
            userUid={currentUser?.uid}
            isAdmin={isAdmin}
            canViewIssueReports={canViewIssueReports}
            onReturn={openReturn}
            onCancelReservation={cancelReservation}
          />
        );
      case "vehicle-detail":
        return selectedCar ? (
          <DataCarDetail
            car={selectedCar}
            records={borrowRecords}
            serviceRecords={carServiceRecords}
            onBack={() => navigateToPage("vehicles")}
          />
        ) : (
          <DataCar
            cars={cars}
            records={borrowRecords}
            serviceRecords={carServiceRecords}
            carLoadError={carLoadError}
            onViewDetails={openCarDetail}
            onRequest={openCarRequest}
            userUid={currentUser?.uid}
            isAdmin={isAdmin}
            canViewIssueReports={canViewIssueReports}
            onReturn={openReturn}
            onCancelReservation={cancelReservation}
          />
        );
      case "vehicle-request":
        return selectedCar ? (
          <Bowrro
            car={selectedCar}
            requesterName={currentUser?.name}
            requesterUid={currentUser?.uid}
            records={borrowRecords}
            borrowBeforeReservation={requestBeforeReservation}
            onCancel={() => navigateToPage("vehicles")}
            onSaved={saveCarRequest}
          />
        ) : (
          <DataCar
            cars={cars}
            records={borrowRecords}
            serviceRecords={carServiceRecords}
            carLoadError={carLoadError}
            onViewDetails={openCarDetail}
            onRequest={openCarRequest}
            userUid={currentUser?.uid}
            isAdmin={isAdmin}
            canViewIssueReports={canViewIssueReports}
            onReturn={openReturn}
            onCancelReservation={cancelReservation}
          />
        );
      case "status":
        return (
          <History
            onNewRequest={() => navigateToPage("vehicles")}
            onReturn={openReturn}
            onCancelReservation={cancelReservation}
            records={borrowRecords}
            storageError={storageError}
            userUid={currentUser?.uid}
            userName={currentUser?.name}
            isAdmin={isAdmin}
            canViewIssueReports={canViewIssueReports}
          />
        );
      case "vehicle-return":
        return selectedBorrowRecord ? (
          <ReturnPage
            record={selectedBorrowRecord}
            onCancel={() => navigateToPage("status")}
            onConfirm={completeReturn}
          />
        ) : (
          <History
            onNewRequest={() => navigateToPage("vehicles")}
            onReturn={openReturn}
            onCancelReservation={cancelReservation}
            records={borrowRecords}
            storageError={storageError}
            userUid={currentUser?.uid}
            userName={currentUser?.name}
            isAdmin={isAdmin}
            canViewIssueReports={canViewIssueReports}
          />
        );
      case "profile":
        return <Profile user={currentUser ?? { name: "Guest", uid: "guest" }} records={borrowRecords} onReturn={openReturn} onCancelReservation={cancelReservation} onRefresh={async () => { const latestRecords = await readBorrowRecords(); setBorrowRecords(latestRecords); }} notificationsEnabled={notificationEnabled} onToggleNotifications={toggleNotifications} />;
      case "settings":
        return <Setting users={users} cars={cars} carLoadError={carLoadError} passwordResetRequests={passwordResetRequests} onApprovePasswordReset={approveDirectoryPasswordReset} onAddCar={addCar} onUpdateCar={updateCar} onDeleteCar={deleteCar} onAddUser={addDirectoryUser} onUpdateUser={editDirectoryUser} onDeleteUser={removeDirectoryUser} />;
      case "managecar":
        return <ManageCar cars={cars} borrowRecords={borrowRecords} serviceRecords={carServiceRecords} carLoadError={carLoadError} performedBy={currentUser?.name ?? ""} onAddServiceRecord={addCarServiceRecord} />;
      case "historymanagecar":
        return <HistoryManageCar cars={cars} serviceRecords={carServiceRecords} borrowRecords={borrowRecords} carLoadError={carLoadError} />;
      case "dashboard":
        return <Dashboard cars={cars} historyRecords={borrowRecords} serviceRecords={carServiceRecords} />;
      default:
        return <h1>{pageTitles[activePage]}</h1>;
    }
  };

  if (!authReady || (session && profileResolvedId !== session.user.id)) return <main className="auth-loading">กำลังตรวจสอบบัญชี…</main>;
  if ((!session && !currentUser) || currentUser?.mustChangePassword || pendingPasswordUser) {
    return (
      <Login
        onSignedIn={handleSignedIn}
        onNeedsPasswordChange={setPendingPasswordUser}
        initialPendingUser={pendingPasswordUser}
      />
    );
  }
  const displayUser = currentUser;
  const toggleNotifications = async () => {
    if (devMockLoginEnabled) {
      const nextEnabled = !notificationEnabled;
      setNotificationEnabled(nextEnabled);
      window.localStorage.setItem("car-booking-notifications", nextEnabled ? "on" : "off");
      return;
    }
    if (notificationEnabled && typeof Notification !== "undefined" && Notification.permission !== "granted") {
      const granted = await requestBrowserNotificationPermission();
      if (granted) {
        await showBrowserNotification("เปิดการแจ้งเตือนแล้ว", "ระบบจะแจ้งเตือนเมื่อมีการยืมหรือคืนรถ");
        try {
          const registered = await registerPushSubscription(currentUser.uid);
          if (!registered) throw new Error("Push subscription was not created");
        } catch (error) {
          setNotificationToast({
            title: "สมัครอุปกรณ์รับแจ้งเตือนไม่สำเร็จ",
            body: error instanceof Error ? error.message : "ตรวจสอบ VITE_VAPID_PUBLIC_KEY และตาราง push_subscriptions",
          });
          window.setTimeout(() => setNotificationToast(null), 6000);
        }
      }
      return;
    }
    const nextEnabled = !notificationEnabled;
    setNotificationEnabled(nextEnabled);
    window.localStorage.setItem("car-booking-notifications", nextEnabled ? "on" : "off");
    if (nextEnabled) {
      const granted = await requestBrowserNotificationPermission();
      if (!granted) {
        setNotificationToast({ title: "ยังไม่ได้อนุญาตการแจ้งเตือน", body: "กรุณาเปิด Notifications ของเว็บไซต์นี้ใน Windows แล้วลองเปิดอีกครั้ง" });
        window.setTimeout(() => setNotificationToast(null), 6000);
        return;
      }
      const registered = await registerPushSubscription(currentUser.uid).catch(() => false);
      if (!registered) {
        setNotificationToast({ title: "ยังเปิด Push Notification ไม่ได้", body: "กรุณาตั้งค่า VITE_VAPID_PUBLIC_KEY และ Deploy notify-activity ก่อน" });
        window.setTimeout(() => setNotificationToast(null), 6000);
      } else {
        await showBrowserNotification("เปิดการแจ้งเตือนแล้ว", "ระบบจะแจ้งเตือนเมื่อมีการยืมหรือคืนรถ");
      }
    }
    else if (currentUser?.uid) await removePushSubscriptions(currentUser.uid);
  };

  return (
    <div className="app-layout">
      <Sidebar
        activeItem={
          activePage === "status" || activePage === "vehicle-return"
            ? "status"
            : activePage === "profile"
              ? "profile"
              : activePage === "settings"
                ? "settings"
                : activePage === "managecar"
                  ? "managecar"
                : activePage === "historymanagecar"
                  ? "historymanagecar"
                : activePage === "dashboard"
                  ? "dashboard"
              : "vehicles"
        }
        onNavigate={navigateToPage}
        role={displayUser.role}
        onLogout={handleLogout}
        notificationsEnabled={notificationEnabled}
        onToggleNotifications={toggleNotifications}
      />
      <main className="app-main">
        {renderPage()}
      </main>
      {notificationToast && <div className="app-notification-toast" role="status" aria-live="polite"><strong>{notificationToast.title}</strong><span>{notificationToast.body}</span></div>}
    </div>
  );
}

export default App;
