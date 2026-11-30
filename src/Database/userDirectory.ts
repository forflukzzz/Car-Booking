import { supabase } from "./supabase";

export type DirectoryRole = "user" | "manager" | "admin";
export type DirectoryUser = { id: number; name: string; uid: string; role: DirectoryRole; mustChangePassword?: boolean };
export type PasswordResetRequest = { id: number; userId: number; name: string; uid: string; status: "pending" | "approved" | "rejected"; temporaryPassword?: string; createdAt: string; approvedAt?: string };
const localUserKey = "car_booking_user";

export const getStoredDirectoryUser = (): DirectoryUser | null => {
  try { return JSON.parse(localStorage.getItem(localUserKey) || "null") as DirectoryUser | null; }
  catch { return null; }
};
export const clearStoredDirectoryUser = () => localStorage.removeItem(localUserKey);
export const saveSignedInUser = (user: DirectoryUser) => localStorage.setItem(localUserKey, JSON.stringify(user));

const toDirectoryUser = (value: { id: number; name: string; uid: string; role: string; must_change_password?: boolean }): DirectoryUser => ({
  id: value.id, name: value.name, uid: value.uid,
  mustChangePassword: value.must_change_password === true,
  role: ["admin", "administrator", "administater"].includes(value.role.toLowerCase())
    ? "admin"
    : value.role.toLowerCase() === "manager" ? "manager" : "user",
});

export const readSignedInDirectoryUser = async (authUserId: string): Promise<DirectoryUser | null> => {
  const { data, error } = await supabase.from("user_directory").select("id, name, uid, role, must_change_password").eq("auth_user_id", authUserId).maybeSingle();
  if (error) throw error;
  return data ? toDirectoryUser(data) : null;
};

export const validateUid = (uid: string) => {
  const normalizedUid = uid.trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,64}$/.test(normalizedUid)) throw new Error("Invalid UID format");
  return normalizedUid;
};

export const signInWithUid = async (uid: string, password: string) => {
  const normalizedUid = validateUid(uid);
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: `u-${normalizedUid}@login.carbooking.invalid`,
    password,
  });
  if (authError || !authData.user) throw new Error(authError?.message || "Invalid UID or password");
  const user = await readSignedInDirectoryUser(authData.user.id);
  if (!user) {
    await supabase.auth.signOut();
    throw new Error("ไม่พบบัญชีผู้ใช้ในระบบ");
  }
  saveSignedInUser(user);
  return user;
};

export const readDirectoryUsers = async (): Promise<DirectoryUser[]> => {
  const { data, error } = await supabase.from("user_directory").select("id, name, uid, role").order("created_at");
  if (error) throw error;
  return (data ?? []).map(toDirectoryUser);
};

export const createDirectoryUser = async (user: { name: string; uid: string; password: string; role: DirectoryRole }) => {
  const normalizedUid = validateUid(user.uid);
  if (user.password.length < 6) throw new Error("Password must contain at least 6 characters");
  const { data, error } = await supabase.functions.invoke("create-user", {
    body: { name: user.name.trim(), uid: normalizedUid, password: user.password, role: user.role },
  });
  if (error) throw new Error(error.message);
  return toDirectoryUser({ ...data, must_change_password: true });
};

export const updateDirectoryUser = async (id: number, changes: Partial<Pick<DirectoryUser, "name" | "uid" | "role">> & { password?: string }) => {
  if (changes.password) {
    const { error: passwordError } = await supabase.functions.invoke("manage-user", { body: { action: "update-password", userId: id, password: changes.password } });
    if (passwordError) throw new Error(passwordError.message);
  }
  const { password: _password, ...profileChanges } = changes;
  const update = profileChanges;
  if (!Object.keys(update).length) {
    const { data, error } = await supabase.from("user_directory").select("id, name, uid, role, must_change_password").eq("id", id).single();
    if (error) throw error;
    return toDirectoryUser(data);
  }
  const { data, error } = await supabase.from("user_directory").update(update).eq("id", id).select("id, name, uid, role, must_change_password").single();
  if (error) throw error;
  return toDirectoryUser(data);
};

export const changeDirectoryPassword = async (uid: string, currentPassword: string, newPassword: string) => {
  const normalizedUid = validateUid(uid);
  if (newPassword.length < 6) throw new Error("รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร");
  if (newPassword === currentPassword) throw new Error("รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม");
  const { error } = await supabase.functions.invoke("manage-user", { body: { action: "change-password", uid: normalizedUid, password: newPassword } });
  if (error) throw new Error(error.message);
};

export const requestPasswordReset = async (uid: string) => {
  const normalizedUid = validateUid(uid);
  const { error } = await supabase.functions.invoke("password-reset", { body: { uid: normalizedUid } });
  if (error) throw new Error(error.message);
};

export const readPasswordResetRequests = async (): Promise<PasswordResetRequest[]> => {
  const { data, error } = await supabase.from("password_reset_requests").select("id, user_id, uid, user_name, status, temporary_password, created_at, approved_at").order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((request) => ({ id: request.id, userId: request.user_id, name: request.user_name, uid: request.uid, status: request.status, temporaryPassword: request.temporary_password || undefined, createdAt: request.created_at, approvedAt: request.approved_at || undefined }));
};

export const approvePasswordReset = async (requestId: number, temporaryPassword: string) => {
  if (temporaryPassword.trim().length < 6) throw new Error("Password must contain at least 6 characters");
  const { error } = await supabase.functions.invoke("manage-user", { body: { action: "approve-reset", requestId, password: temporaryPassword.trim() } });
  if (error) throw new Error(error.message);
};

export const deleteDirectoryUser = async (id: number) => {
  const { error } = await supabase.from("user_directory").delete().eq("id", id);
  if (error) throw error;
};
