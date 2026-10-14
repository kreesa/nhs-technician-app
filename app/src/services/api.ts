import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import {
  AssignedJob,
  Material,
  MaterialRequest,
  MonthlySummary,
  TechAuthResponse,
  TechLoginPayload,
  Technician,
} from "../types";

/* ===========================================================
   CONFIG
=========================================================== */

export const BASE_URL = "https://nepalhomeservice.com";

/* ===========================================================
   TOKEN STORAGE
=========================================================== */

export async function saveToken(token: string) {
  await SecureStore.setItemAsync("auth_token", token);
}

export async function getToken() {
  return SecureStore.getItemAsync("auth_token");
}

export async function removeToken() {
  return SecureStore.deleteItemAsync("auth_token");
}

/* ===========================================================
   COMMON REQUEST
=========================================================== */

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getToken();

  const isFormData = options.body instanceof FormData;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(token
      ? {
          Authorization: `Bearer ${token}`,
        }
      : {}),
    ...(options.headers as Record<string, string>),
  };

  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || `HTTP ${response.status}`);
  }

  return data;
}

/* ===========================================================
   AUTH
=========================================================== */

export const techAuthApi = {
  login: async (payload: TechLoginPayload): Promise<TechAuthResponse> => {
    const data = await request<TechAuthResponse>("/api/technician/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    // Save token automatically
    if ((data as any).token) {
      await saveToken((data as any).token);
    }

    return data;
  },
};

export async function login(
  email: string,
  password: string,
  device_name: string,
) {
  const data = await request<any>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      device_name,
    }),
  });

  if (data.token) {
    await saveToken(data.token);
  }

  return data;
}

export async function logout() {
  try {
    await request("/api/auth/logout", {
      method: "POST",
    });
  } catch {}

  await removeToken();
}

export async function forgotPassword(email: string, device_name: string) {
  const data = await request<any>("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({
      email,
      device_name,
    }),
  });

  return data;
}

// technician_id
const getTechnicianId = async (): Promise<number | null> => {
  const tech = await AsyncStorage.getItem("tech_auth_user");
  if (!tech) return null;
  return JSON.parse(tech).id;
};

/* ===========================================================
   PROFILE
=========================================================== */

export const techProfileApi = {
  getProfile: (): Promise<Technician> => request("/api/auth/me"),

  updateProfile: (data: Partial<Technician>): Promise<Technician> =>
    request("/api/auth/me", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  setAvailability: (is_available: boolean): Promise<Technician> =>
    request("/api/technician/availability", {
      method: "PUT",
      body: JSON.stringify({
        is_available,
      }),
    }),

  updateGpsLocation: async (
    latitude: number,
    longitude: number,
    recorded_at: string,
  ): Promise<void> => {
    const technicianId = await getTechnicianId();
    return request(`/api/technicians/${technicianId}/location-pings`, {
      method: "POST",
      body: JSON.stringify({
        latitude,
        longitude,
        recorded_at
      }),
    });
  },
}
/* ===========================================================
   JOBS
=========================================================== */

export const techJobApi = {

  getAllJobs: async (): Promise<AssignedJob[]> => {
    const technicianId = await getTechnicianId();
    // console.log("Technician ID:", technicianId);
    const response = await request(`/api/technicians/${technicianId}/assigned-jobs?all=true`);
    return response.data;
  },

  getTodaysJobs: async (): Promise<AssignedJob[]> => {
    const technicianId = await getTechnicianId();
    // console.log("Technician ID:", technicianId);
    const response = await request(`/api/technicians/${technicianId}/assigned-jobs`);
    return response.data;
  },

  getBacklogJobs: async (): Promise<AssignedJob[]> => {
    const technicianId = await getTechnicianId();
    // console.log("Technician ID:", technicianId);
    const response = await request(`/api/technicians/${technicianId}/assigned-jobs?all=false&with_backlog=true`);
    return response.data;
  },

  getJobDetail: (jobId: number): Promise<AssignedJob> =>
    request(`/api/jobs/${jobId}`),

  transitionJob: (
    jobId: number,
    status: JobStatus
  ): Promise<AssignedJob> =>
    request(`/api/jobs/${jobId}/transition`, {
      method: "POST",
      body: JSON.stringify({ status }),
    }),

    uploadSignature: (
      jobId: number,
      signatureUrl: string,
    ): Promise<AssignedJob> => {
      const formData = new FormData();
      formData.append("digital_signature", {
        uri: signatureUrl,
        name: `signature_${jobId}.png`,
        type: "image/png",
      } as any);

      return request(`/api/jobs/${jobId}/digital-signature`, {
        method: "POST",
        body: formData,
      });
    },

    // Generates (or fetches, if already generated) the invoice for a completed job
    generateInvoice: async (jobId: number): Promise<InvoiceSummary> => {
      const res: any = await request(`/api/jobs/${jobId}/invoice`, {
        method: "GET",
      });
      return res?.data ?? res;
    },



};

export const categoryApi = {
  getCategories: () => request("/api/service-categories"),

  getSubCategories: (id: number) =>
    request(`/api/service-categories/${id}/sub-categories`),
};

/* ===========================================================
   OVERTIME
=========================================================== */
interface OvertimeEntry {
  start_time: string; // "10:00 AM"
  end_time: string;   // "12:00 PM"
}

export async function addOvertimeLog(
  jobId: string | number,
  dateKey: string,
  entries: OvertimeEntry[]
) {
  return request(`/api/jobs/${jobId}/logs`, {
    method: 'PUT',
    body: JSON.stringify({
      working_hours_log: {
        [dateKey]: entries,
      },
    }),
  });
  // ^ adjust this call to match your actual request() signature
  //   (e.g. if it takes (endpoint, method, body) as separate args instead)
}

// to list workinghours log
export type WorkingHoursLog = Record<string, OvertimeEntry[]>;

export async function getOvertimeLogs(jobId: string | number): Promise<WorkingHoursLog> {
  const res = await request(`/api/jobs/${jobId}/logs`, { method: 'GET' });
  // adjust to your response shape, e.g. res.data.working_hours_log
  return res?.working_hours_log ?? {};
}



/* ===========================================================
   MATERIALS
=========================================================== */

export const materialApi = {
  getAllMaterials: (): Promise<Material[]> => request("/api/materials"),

  requestMaterial: (data: MaterialRequest): Promise<{ message: string }> =>
    request("/api/material-requests", {
      method: "POST",
      body: JSON.stringify(data),
    }),
};

/* ===========================================================
   MONTHLY SUMMARY
=========================================================== */

export const summaryApi = {
    // getMonthlySummary: (): Promise<MonthlySummary> =>
    // request("api/technicians/3/monthly-summary"),

  // getMonthlySummary: async (): Promise<MonthlySummary[]> =>{
  //    const technicianId = await getTechnicianId();
  //   return request(`/api/technicians/${technicianId}/monthly-summary`);
  // },

  getMonthlySummary: async (): Promise<MonthlySummary> => {
    const technicianId = await getTechnicianId();

    const response = await request(
      `/api/technicians/${technicianId}/monthly-summary`
    );

    console.log('monthly summary', response);
    return response.data;
  },
};

/* ===========================================================
   NOTIFICATION
=========================================================== */
export interface NotificationItem {
  id: string;
  data: {
    event: string;
    title: string;
    message: string;
    data: {
      job_id: number;
      [key: string]: any;
    };
  };
  read_at: string | null;
  created_at: string;
}

export interface NotificationsResponse {
  data: NotificationItem[];
  meta: {
    current_page: number;
    last_page: number;
    total: number;
  };
  unread_count: number;
}

export async function getNotifications(page: number = 1) {
  const data = await request<NotificationsResponse>(
    `/api/notifications?page=${page}`,
    { method: "GET" },
  );
  return data;
}

export async function deleteNotification(notificationId: string) {
  const data = await request<any>(`/api/notifications/${notificationId}`, {
    method: "DELETE",
  });
  return data;
}

export async function markNotificationRead(notificationId: string) {
  const data = await request<any>(
    `/api/notifications/${notificationId}/read`,
    { method: "PATCH" },
  );
  return data;
}

/* ===========================================================
   ESEWA QR
=========================================================== */
export type EsewaQr = {
  invoiceId: number;
  paymentId: number;
  transactionUuid: string;
  amount: string;
  qrPayload: string;
  qrCodeDataUri: string;
  expiresAt: string;
};

export const paymentQrApi = {
  getEsewaIntentQr: async (jobId: number | string): Promise<EsewaQr> => {
    const res: any = await request(`/api/technician/jobs/${jobId}/invoice/esewa-intent-qr`, {
      method: "POST",
    });
    const payload = res?.data ?? res;
    if (!payload?.qrCodeDataUri) throw new Error("qrCodeDataUri missing in response");
    return payload;
  },
};