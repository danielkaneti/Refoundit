export class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/**
 * Thin fetch wrapper for the Cloudflare Functions under /api.
 * `responseType: 'bytes'` returns a Uint8Array (for PDFs).
 */
export async function apiRequest(
  path,
  { method = 'GET', json, formData, headers = {}, responseType = 'json' } = {}
) {
  const init = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (formData) {
    init.body = formData;
  }

  const response = await fetch(`/api/${path}`, init);
  if (!response.ok) {
    let message = 'אירעה שגיאה, נסו שוב';
    let details = null;
    try {
      const body = await response.json();
      message = body.error || message;
      details = body.details ?? null;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(message, response.status, details);
  }

  if (responseType === 'bytes') return new Uint8Array(await response.arrayBuffer());
  if (responseType === 'blob') return response.blob();
  return response.json();
}

export function openPdfInNewTab(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
