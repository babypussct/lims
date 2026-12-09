export interface LoopbackFirebaseEmulatorConfig {
  projectId: string;
  firestoreHost: string;
  firestorePort: number;
  authUrl: string;
}

export interface FirebaseBackendRuntimeInfo {
  projectId: string;
  emulator: boolean;
  firestoreHost: string | null;
  authUrl: string | null;
}

export const PRODUCTION_FIREBASE_PROJECT_ID = 'lims-cloud-by-otada';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

function isLoopbackHost(host: unknown): host is string {
  return typeof host === 'string' && LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

function parseValidPort(port: unknown): number | null {
  const num = Number(port);
  if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
  return num;
}

function parseLoopbackHttpUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:') return null;
    if (!isLoopbackHost(parsed.hostname)) return null;
    const port = parseValidPort(parsed.port);
    if (!port) return null;
    return `http://${parsed.hostname.toLowerCase()}:${port}`;
  } catch {
    return null;
  }
}

/**
 * Resolves an injected Firebase Emulator configuration strictly on local HTTP
 * loopback origins (`http://127.0.0.1` or `http://localhost`).
 *
 * Production HTTPS origins can never activate this path, and the production
 * Firebase project ID is rejected even on localhost.
 */
export function resolveLoopbackEmulatorConfig(
  win: (Pick<Window, 'location'> & { __LIMS_FIREBASE_EMULATOR__?: unknown }) | undefined =
    typeof window !== 'undefined' ? (window as Window & { __LIMS_FIREBASE_EMULATOR__?: unknown }) : undefined
): LoopbackFirebaseEmulatorConfig | null {
  if (!win?.location) return null;
  if (win.location.protocol !== 'http:' || !isLoopbackHost(win.location.hostname)) {
    return null;
  }

  const raw = win.__LIMS_FIREBASE_EMULATOR__;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;

  const projectId = typeof candidate['projectId'] === 'string' ? candidate['projectId'].trim() : '';
  if (!projectId || projectId === PRODUCTION_FIREBASE_PROJECT_ID) return null;

  const firestoreHost = isLoopbackHost(candidate['firestoreHost'])
    ? candidate['firestoreHost'].trim().toLowerCase()
    : null;
  const firestorePort = parseValidPort(candidate['firestorePort']);
  const authUrl = parseLoopbackHttpUrl(candidate['authUrl']);

  if (!firestoreHost || !firestorePort || !authUrl) return null;

  return {
    projectId,
    firestoreHost,
    firestorePort,
    authUrl
  };
}
