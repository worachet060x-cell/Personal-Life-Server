// ตัวเรียก API กลาง: แนบ CSRF token และแปลง error ให้อยู่รูปแบบเดียวกัน
let csrfToken = '';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || 'ติดต่อ server ไม่ได้');
    this.status = status;
    this.code = body?.error?.code;
    this.fields = body?.error?.fields || {};
  }
}

export async function api(method, path, data, retried = false) {
  const headers = {};
  const isFile = data instanceof Blob; // รูปภาพส่งเป็นไฟล์ดิบ ไม่แปลงเป็น JSON
  if (data !== undefined) headers['Content-Type'] = isFile ? data.type : 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: data === undefined || isFile ? data : JSON.stringify(data),
    });
  } catch {
    throw new ApiError(0);
  }

  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (body?.csrfToken) csrfToken = body.csrfToken;

  if (!response.ok) {
    const error = new ApiError(response.status, body);
    // token หมดอายุ (เช่น เปิดหน้าค้างไว้นาน) ขอใหม่แล้วลองอีกครั้งเดียว
    if (error.code === 'CSRF' && !retried) {
      await api('GET', '/auth/csrf');
      return api(method, path, data, true);
    }
    // session หมดอายุระหว่างใช้งาน ให้กลับไปหน้า login
    if (response.status === 401 && path !== '/auth/me' && path !== '/auth/login') {
      window.location.replace('/');
    }
    throw error;
  }
  return body;
}
