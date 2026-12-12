export type StatusKind = 'success' | 'redirect' | 'client-error' | 'server-error' | 'other';

export function getStatusKind(status: number): StatusKind {
  if (status >= 200 && status < 300) {
    return 'success';
  }
  if (status >= 300 && status < 400) {
    return 'redirect';
  }
  if (status >= 400 && status < 500) {
    return 'client-error';
  }
  if (status >= 500 && status < 600) {
    return 'server-error';
  }
  return 'other';
}
