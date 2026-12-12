import { vi } from 'vitest';

// Session revocations are checked on demand, after Team has loaded.
export function stubSessionRequests(
  sessionRequest: (url: string, init?: RequestInit) => Promise<Response>,
) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (
      url === '/api/company-context-assignments/administration' &&
      !init?.method
    )
      return Response.json({ members: [], companies: [], assignments: [] });
    return sessionRequest(url, init);
  });
}
