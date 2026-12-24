import { inject, Injectable, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ToastService } from './toast.service';
import { SharedRequests } from '../utils/shared-requests';

// Declare global Google Identity Services type
declare const google: any;

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const PENDING_REVOKE_WARNING_KEY = '__gd_pending_revoke_warning';
const LOGOUT_REQUEST_TIMEOUT_MS = 4000;
const UNCONFIRMED_REVOKE_WARNING =
  'Đã xóa cookie phiên Google Drive tại máy chủ và dữ liệu cục bộ, nhưng chưa xác nhận được việc thu hồi token tại Google. Hãy kiểm tra và thu hồi thủ công trong tài khoản Google nếu cần.';
const UNCONFIRMED_LOGOUT_WARNING =
  'Đã xóa dữ liệu Google Drive cục bộ trên trình duyệt, nhưng không thể xác nhận với máy chủ việc xóa cookie phiên và thu hồi quyền Google. Hãy đăng xuất lại khi có kết nối ổn định hoặc thu hồi thủ công trong tài khoản Google.';

export interface GoogleDriveLogoutResult {
  revoked: boolean;
  failedCount: number;
  serverCookiesClearedConfirmed: boolean;
}

export interface ClearGoogleDriveSessionOptions {
  deferToastOnReload?: boolean;
  timeoutMs?: number;
}

function resolveOptionalToastService(): ToastService | null {
  try {
    return inject(ToastService, { optional: true });
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class GoogleDriveService {
  private tokenClient: any = null;
  private accessToken = '';
  private tokenExpiry = 0;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private scriptLoaded = false;
  
  // Dynamic callback routing
  private currentCallback: ((response: any) => void) | null = null;
  private currentErrorCallback: ((error: any) => void) | null = null;

  isReady = signal(false);
  isAuthenticated = signal(false); // true once an access token is obtained

  // Thêm bộ nhớ đệm (caching) cho thư mục
  private limsToken?: () => Promise<string | null>;
  readonly accessGeneration = signal(0);
  private readonly inFlight = new SharedRequests();
  private sharedReads: () => boolean = () => false;

  bindSharedReads(enabled: () => boolean): void {
    this.sharedReads = enabled;
  }

  /** Join an identical request of the same session, never one of another account. */
  private shareRead<T>(key: string, signal: AbortSignal | undefined, read: (signal?: AbortSignal) => Promise<T>): Promise<T> {
    if (!this.sharedReads()) return read(signal);
    return this.inFlight.run(`${this.accessGeneration()}|${key}`, signal, read);
  }

  bindLimsToken(provider: () => Promise<string | null>): void {
    this.limsToken = provider;
  }

  private async limsHeaders(): Promise<Record<string, string>> {
    const generation = this.accessGeneration();
    const token = await this.limsToken?.();
    if (!token || generation !== this.accessGeneration()) throw new Error('LIMS_AUTH_REQUIRED');
    return { Authorization: 'Bearer ' + token };
  }

  forgetClientToken(): void {
    this.accessToken = '';
    this.tokenExpiry = 0;
    this.isAuthenticated.set(false);
    if (typeof sessionStorage !== 'undefined') {
      for (const key of ['__gd_token', '__gd_expiry', '__gd_pending_document_preview', '__documents_navigation_state', '__documents_scroll_positions']) {
        sessionStorage.removeItem(key);
      }
    }
  }

  invalidateAccess(): void {
    this.accessGeneration.update(n => n + 1);
    this.clearCache();
  }

  private folderCache = new Map<string, { items: any[], timestamp: number }>();
  private readonly CACHE_TTL = 3 * 60 * 1000; // Cache trong 3 phút (3 * 60 * 1000 ms)

  getCachedFolder(folderId: string): any[] | null {
    const cached = this.folderCache.get(folderId);
    if (cached && (Date.now() - cached.timestamp < this.CACHE_TTL)) {
      return cached.items;
    }
    return null;
  }

  setCachedFolder(folderId: string, items: any[]): void {
    this.folderCache.set(folderId, { items, timestamp: Date.now() });
  }

  clearCache(folderId?: string): void {
    if (folderId) {
      this.folderCache.delete(folderId);
      this.inFlight.forget(`${this.accessGeneration()}|folder|${folderId}`);
    } else {
      this.folderCache.clear();
      this.inFlight.forget();
    }
  }

  private readonly toast = resolveOptionalToastService();

  constructor() {
      const hasSessionStorage = typeof sessionStorage !== 'undefined';
      if (hasSessionStorage) {
          const pendingWarning = sessionStorage.getItem(PENDING_REVOKE_WARNING_KEY);
          if (pendingWarning) {
              sessionStorage.removeItem(PENDING_REVOKE_WARNING_KEY);
              this.toast?.showEvent({
                  message: pendingWarning,
                  type: 'warning',
                  persistent: true,
                  dedupeKey: 'google-oauth-revoke-unconfirmed',
              });
          }
      }

      // Restore token from session storage (potentially saved by redirect auth)
      const savedToken = hasSessionStorage ? sessionStorage.getItem('__gd_token') : null;
      const savedExpiry = hasSessionStorage ? sessionStorage.getItem('__gd_expiry') : null;
      if (savedToken && savedExpiry) {
          const expiry = parseInt(savedExpiry);
          if (Date.now() < expiry) {
              this.accessToken = savedToken;
              this.tokenExpiry = expiry;
              this.isAuthenticated.set(true);
              console.log('[GoogleDrive] Token restored from session storage.');
          } else {
              sessionStorage.removeItem('__gd_token');
              sessionStorage.removeItem('__gd_expiry');
          }
      }
  }

  setAccessToken(token: string, expiresInSeconds = 3600): void {
      this.accessToken = token;
      this.tokenExpiry = Date.now() + (expiresInSeconds - 300) * 1000;
      this.isAuthenticated.set(true);
      sessionStorage.setItem('__gd_token', token);
      sessionStorage.setItem('__gd_expiry', this.tokenExpiry.toString());
      console.log('[GoogleDrive] Access token saved from external source.');
  }

  async clearSession(options: ClearGoogleDriveSessionOptions = {}): Promise<GoogleDriveLogoutResult> {
      const hasSessionStorage = typeof sessionStorage !== 'undefined';
      this.invalidateAccess();
      const storedToken = hasSessionStorage ? (sessionStorage.getItem('__gd_token') || '').trim() : '';
      const memoryToken = (this.accessToken || '').trim();
      const clientTokens = [...new Set([memoryToken, storedToken].filter(Boolean))];

      this.accessToken = '';
      this.tokenExpiry = 0;
      this.isAuthenticated.set(false);
      if (hasSessionStorage) {
          sessionStorage.removeItem('__gd_token');
          sessionStorage.removeItem('__gd_expiry');
          sessionStorage.removeItem(PENDING_REVOKE_WARNING_KEY);
      }
      console.log('[GoogleDrive] Session cleared.');

      const warnUnconfirmed = (message: string) => {
          if (options.deferToastOnReload && hasSessionStorage) {
              sessionStorage.setItem(PENDING_REVOKE_WARNING_KEY, message);
          }
          this.toast?.showEvent({
              message,
              type: 'warning',
              persistent: true,
              dedupeKey: 'google-oauth-revoke-unconfirmed',
          });
      };

      const fallbackFailures = Math.max(1, clientTokens.length);
      const timeoutMs = options.timeoutMs ?? LOGOUT_REQUEST_TIMEOUT_MS;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller && timeoutMs > 0
          ? setTimeout(() => controller.abort(), timeoutMs)
          : null;

      try {
          const response = await fetch('/api/oauth/google/logout', {
              method: 'POST',
              credentials: 'same-origin',
              keepalive: true,
              ...(controller ? { signal: controller.signal } : {}),
              ...(clientTokens.length
                  ? {
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ clientTokens }),
                  }
                  : {}),
          });
          if (!response.ok || response.status === 204) {
              console.warn(`[GoogleDrive] OAuth logout returned HTTP ${response.status}; revocation and server cookie clearing unconfirmed.`);
              warnUnconfirmed(UNCONFIRMED_LOGOUT_WARNING);
              return { revoked: false, failedCount: fallbackFailures, serverCookiesClearedConfirmed: false };
          }

          const payload = await response.json().catch(() => null) as {
              revoked?: unknown;
              failedCount?: unknown;
          } | null;
          if (!payload || typeof payload !== 'object') {
              console.warn('[GoogleDrive] OAuth logout returned an invalid JSON payload.');
              warnUnconfirmed(UNCONFIRMED_LOGOUT_WARNING);
              return { revoked: false, failedCount: fallbackFailures, serverCookiesClearedConfirmed: false };
          }

          const failedCount = typeof payload.failedCount === 'number' && Number.isFinite(payload.failedCount)
              ? payload.failedCount
              : (payload.revoked === false ? fallbackFailures : 0);
          const revoked = payload.revoked === true && failedCount === 0;
          if (!revoked) {
              console.warn(`[GoogleDrive] OAuth token revocation incomplete (failedCount: ${failedCount}).`);
              warnUnconfirmed(UNCONFIRMED_REVOKE_WARNING);
          }
          return { revoked, failedCount, serverCookiesClearedConfirmed: true };
      } catch (error) {
          const errorName = error instanceof Error ? error.name : 'UnknownError';
          console.warn(`[GoogleDrive] OAuth logout request failed: ${errorName}`);
          warnUnconfirmed(UNCONFIRMED_LOGOUT_WARNING);
          return { revoked: false, failedCount: fallbackFailures, serverCookiesClearedConfirmed: false };
      } finally {
          if (timeoutId !== null) clearTimeout(timeoutId);
      }
  }

  /** Whether tokenClient is ready to accept a synchronous requestAccessToken call */
  get canAuthSync(): boolean {
      return this.initialized && !!this.tokenClient;
  }

  /** True if we currently have a valid cached access token */
  get hasValidToken(): boolean {
      return !!this.accessToken && Date.now() < this.tokenExpiry;
  }

  /**
   * Initialize Google Identity Services (GIS).
   * Safe to call multiple times — only runs once.
   */
  async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this._initialize();
    try {
      await this.initPromise;
    } catch (e) {
      // Reset so user can retry
      this.initPromise = null;
      throw e;
    }
  }

  private async _initialize(): Promise<void> {
    await this.loadGisScript();

    const config = (environment as any).googleDrive;
    if (!config?.clientId) {
      throw new Error('Chưa thiết lập kết nối Google Drive cho tài khoản này.');
    }

    // Primary: popup mode
    this.tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: config.clientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (response: any) => {
          if (this.currentCallback) this.currentCallback(response);
      },
      error_callback: (error: any) => {
          if (this.currentErrorCallback) this.currentErrorCallback(error);
      }
    });

    this.initialized = true;
    this.isReady.set(true);
    console.log('[GoogleDrive] Initialized successfully.');
  }

  /**
   * Dynamically load the Google Identity Services script.
   * Uses onload/onerror for reliable detection instead of polling.
   */
  private loadGisScript(): Promise<void> {
    return new Promise((resolve, reject) => {
      // Already loaded?
      if (this.scriptLoaded && typeof google !== 'undefined' && google?.accounts?.oauth2) {
        resolve();
        return;
      }

      // Check if script tag already exists (e.g., from index.html)
      const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing) {
        // Script tag exists but may not have finished loading
        this.waitForGoogleGlobal(resolve, reject);
        return;
      }

      // Dynamically inject the script
      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;

      script.onload = () => {
        console.log('[GoogleDrive] GIS script loaded.');
        this.waitForGoogleGlobal(resolve, reject);
      };

      script.onerror = () => {
        reject(new Error(
          'Không thể tải Google Identity Services.\n' +
          '→ Kiểm tra kết nối Internet.\n' +
          '→ Tắt AdBlock/AdGuard nếu đang bật.\n' +
          '→ Thử mở trực tiếp: ' + GIS_SCRIPT_URL
        ));
      };

      document.head.appendChild(script);
    });
  }

  /**
   * Wait for the `google.accounts.oauth2` global to become available
   * after the script has loaded.
   */
  private waitForGoogleGlobal(
    resolve: () => void,
    reject: (err: Error) => void
  ): void {
    // Immediate check
    if (typeof google !== 'undefined' && google?.accounts?.oauth2) {
      this.scriptLoaded = true;
      resolve();
      return;
    }

    // Poll with timeout (script loaded but global not ready yet)
    let attempts = 0;
    const maxAttempts = 150; // 30 seconds max
    const interval = setInterval(() => {
      attempts++;
      if (typeof google !== 'undefined' && google?.accounts?.oauth2) {
        clearInterval(interval);
        this.scriptLoaded = true;
        resolve();
        return;
      }
      if (attempts >= maxAttempts) {
        clearInterval(interval);
        reject(new Error(
          'Google Identity Services tải xong nhưng không khởi tạo được (timeout 30s).\n' +
          '→ Thử refresh trang (Ctrl+Shift+R).\n' +
          '→ Kiểm tra Console (F12) có lỗi nào không.'
        ));
      }
    }, 200);
  }

  /**
   * Request an OAuth access token from Google.
   * Shows consent/login popup if needed.
   */
  private requestAccessToken(): Promise<string> {
    // Reuse valid cached token
    if (this.accessToken && Date.now() < this.tokenExpiry) {
      return Promise.resolve(this.accessToken);
    }

    return new Promise((resolve, reject) => {
      // Set up timeout for the entire auth flow
      const timeout = setTimeout(() => {
        reject(new Error('Đăng nhập Google quá thời gian (60s). Hãy thử lại.'));
      }, 60000);

      const generation = this.accessGeneration();
      this.currentCallback = (response: any) => {
        clearTimeout(timeout);
        this.currentCallback = null;
        this.currentErrorCallback = null;
        if (generation !== this.accessGeneration()) return reject(new Error('DRIVE_SCOPE_CHANGED'));
        if (response.error) {
          if (response.error === 'access_denied') {
            reject(new Error('Bạn đã từ chối quyền truy cập Google Drive. Hãy thử lại và chọn "Cho phép".'));
          } else {
            reject(new Error(`Google Auth lỗi: ${response.error_description || response.error}`));
          }
          return;
        }
        this.accessToken = response.access_token;
        this.tokenExpiry = Date.now() + ((response.expires_in || 3600) - 300) * 1000;
        console.log('[GoogleDrive] Access token obtained.');
        this.isAuthenticated.set(true);
        resolve(response.access_token);
      };

      this.currentErrorCallback = (error: any) => {
        clearTimeout(timeout);
        this.currentCallback = null;
        this.currentErrorCallback = null;
        if (error?.type === 'popup_closed') {
          reject(new Error('Cửa sổ đăng nhập Google đã bị đóng. Hãy thử lại.'));
        } else if (error?.type === 'popup_failed_to_open') {
          reject(new Error(
            'Không thể mở popup đăng nhập Google.\n' +
            '→ Kiểm tra trình duyệt có chặn popup không.\n' +
            '→ Cho phép popup từ trang này.'
          ));
        } else {
          reject(new Error(`Đăng nhập Google lỗi: ${error?.type || error?.message || 'Không xác định'}`));
        }
      };

      this.tokenClient.requestAccessToken();
    });
  }

  /**
   * Explicitly request authentication to bypass browser popup blockers
   */
  async ensureAuthenticated(): Promise<string> {
      await this.ensureInitialized();
      return this.requestAccessToken();
  }

  /**
   * Try to get token silently without any popup or UI.
   * Works if user has previously granted the scopes and is still logged into Google.
   * Use this FIRST before opening any popup.
   * Throws if silent auth fails (user needs to interact).
   */
  tryAuthSilent(): Promise<string> {
      if (this.hasValidToken) return Promise.resolve(this.accessToken);
      if (!this.tokenClient) return Promise.reject(new Error('GIS not initialized'));

      return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
              this.currentCallback = null;
              this.currentErrorCallback = null;
              reject(new Error('silent_timeout'));
          }, 3000); // prompt:'none' fails fast — 3s is plenty

          const generation = this.accessGeneration();
            this.currentCallback = (response: any) => {
              clearTimeout(timeout);
              this.currentCallback = null;
              this.currentErrorCallback = null;
              if (generation !== this.accessGeneration()) return reject(new Error('DRIVE_SCOPE_CHANGED'));
              if (response.error) {
                  reject(new Error(response.error));
                  return;
              }
              this.accessToken = response.access_token;
              this.tokenExpiry = Date.now() + ((response.expires_in || 3600) - 300) * 1000;
              this.isAuthenticated.set(true);
              sessionStorage.setItem('__gd_token', this.accessToken);
              sessionStorage.setItem('__gd_expiry', this.tokenExpiry.toString());
              console.log('[GoogleDrive] Silent auth successful.');
              resolve(this.accessToken);
          };

          this.currentErrorCallback = (error: any) => {
              clearTimeout(timeout);
              this.currentCallback = null;
              this.currentErrorCallback = null;
              reject(new Error(error?.type || 'silent_auth_failed'));
          };

          // prompt: 'none' = strictly no UI ever (no popup, no redirect).
          // If session is missing or scopes not granted → error_callback fires immediately.
          this.tokenClient.requestAccessToken({ prompt: 'none' });
      });
  }

  /**
   * Auth trigger — call directly from a (click) handler.
   *
   * Uses the official GIS popup directly inside the click handler. Pre-opening
   * a blank window or monkey-patching window.open breaks popup attribution in
   * Chrome, Edge, Firefox and Safari. A top-level client OAuth redirect remains
   * available when the browser forbids popups entirely.
   */
  authenticateSync(
      onSuccess: (token: string) => void,
      onError: (message: string) => void,
      allowRedirect = true
  ): void {
      // Already have a valid cached token — skip entirely
      if (this.accessToken && Date.now() < this.tokenExpiry) {
          onSuccess(this.accessToken);
          return;
      }

      if (!this.tokenClient) {
          if (allowRedirect) {
              this.beginClientRedirectAuth();
          } else {
              onError('Google Drive SDK chưa sẵn sàng. Hãy thử lại sau vài giây.');
          }
          return;
      }

      this.requestNativePopup(onSuccess, onError, allowRedirect);
  }

  /** Whether the server-side OAuth session cookie is currently usable. */
  async hasServerOAuthSession(): Promise<boolean> {
      try {
          const response = await fetch('/api/oauth/google/status', {
              headers: await this.limsHeaders(),
              credentials: 'same-origin',
              cache: 'no-store'
          });
          if (!response.ok) return false;
          const data = await response.json();
          return data?.authenticated === true;
      } catch {
          return false;
      }
  }

  /** Start the official server-side authorization-code redirect flow. */
  async beginRedirectAuth(): Promise<void> {
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const generation = this.accessGeneration();
      try {
        const response = await fetch('/api/oauth/google/start?mode=drive', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { ...await this.limsHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ returnTo })
        });
        if (!response.ok) throw new Error('DRIVE_START_FAILED');
        const { authUrl } = await response.json();
        if (generation === this.accessGeneration() && new URL(authUrl).origin === 'https://accounts.google.com') {
          window.location.assign(authUrl);
        }
      } catch {
        this.toast?.showEvent({ message: 'Không thể kết nối Drive. Hãy kiểm tra phiên đăng nhập.', type: 'warning' });
      }
  }

  /**
   * Top-level OAuth fallback for client-side Drive uploads. Unlike the server
   * code flow above, this returns an access token that index.html stores in
   * sessionStorage for this service to restore after navigation.
   */
  beginClientRedirectAuth(): void {
      const config = environment.googleDrive;
      if (!config?.clientId) {
          throw new Error('Chưa thiết lập kết nối Google Drive cho tài khoản này.');
      }

      sessionStorage.setItem('__gd_route', window.location.hash || '#/');

      const params = new URLSearchParams({
          client_id: config.clientId,
          redirect_uri: window.location.origin,
          response_type: 'token',
          scope: 'https://www.googleapis.com/auth/drive.file',
          include_granted_scopes: 'true',
          prompt: 'select_account'
      });

      window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  /** Starts the official GIS popup without opening or hijacking a placeholder. */
  private requestNativePopup(
      onSuccess: (token: string) => void,
      onError: (message: string) => void,
      allowRedirect: boolean
  ): void {
      const timeout = setTimeout(() => {
          cleanup();
          onError('Đăng nhập Google quá thời gian (60s). Hãy thử lại.');
      }, 60000);
      const cleanup = () => {
          clearTimeout(timeout);
          this.currentCallback = null;
          this.currentErrorCallback = null;
      };

      const generation = this.accessGeneration();
        this.currentCallback = (response: any) => {
          cleanup();
          if (generation !== this.accessGeneration()) return onError('DRIVE_SCOPE_CHANGED');
          if (response.error) {
              onError(response.error_description || response.error);
              return;
          }
          this.accessToken = response.access_token;
          this.tokenExpiry = Date.now() + ((response.expires_in || 3600) - 300) * 1000;
          this.isAuthenticated.set(true);
          sessionStorage.setItem('__gd_token', this.accessToken);
          sessionStorage.setItem('__gd_expiry', this.tokenExpiry.toString());
          onSuccess(this.accessToken);
      };

      this.currentErrorCallback = (error: any) => {
          cleanup();
          if (generation !== this.accessGeneration()) return onError('DRIVE_SCOPE_CHANGED');
          if (error?.type === 'popup_closed') {
              onError('Cửa sổ đăng nhập Google đã bị đóng. Hãy thử lại.');
          } else if (error?.type === 'popup_failed_to_open') {
              // Some managed browsers and embedded webviews block GIS popups
              // regardless of the site's popup permission. Redirect OAuth is
              // the supported fallback because it does not create a window.
              if (allowRedirect) {
                  console.warn('[GoogleDrive] GIS popup blocked by browser policy; using top-level client OAuth.');
                  this.beginClientRedirectAuth();
              } else {
                  onError('Google không thể mở cửa sổ đăng nhập. Hãy kiểm tra trình duyệt không chạy trong iframe bị hạn chế.');
              }
          } else {
              onError(error?.type || error?.message || 'Lỗi đăng nhập không xác định');
          }
      };

      try {
          this.tokenClient.requestAccessToken({ prompt: '' });
      } catch (error) {
          cleanup();
          console.error('[GoogleDrive] Native GIS popup could not start:', error);
          if (allowRedirect) {
              this.beginClientRedirectAuth();
          } else {
              onError('Không thể khởi tạo cửa sổ đăng nhập Google. Hãy thử lại.');
          }
      }
  }

  /**
   * Upload a file to Google Drive, set sharing, return preview URL.
   *
   * @param file - The File object to upload
   * @param fileName - Desired filename on Drive (e.g., "CoA_Sulfadiazine_BCBW123.pdf")
   * @returns Preview URL: https://drive.google.com/file/d/{id}/preview
   */
  async uploadFile(file: File, fileName: string, options?: { sharePublicly?: boolean }): Promise<string> {
    await this.ensureInitialized();
    const token = await this.requestAccessToken();

    const fileId = await this.uploadToDrive(file, fileName, token);
    // The destination folder changed, so its cached listing is no longer current.
    this.clearCache((environment as any).googleDrive?.folderId);

    // Set permission (non-fatal if fails; allowFileDiscovery stays false)
    if (options?.sharePublicly ?? ((environment as any).googleDrive?.shareUploadedFilesPublicly !== false)) { await this.setPublicPermission(fileId, token); }

    return `https://drive.google.com/file/d/${fileId}/preview`;
  }

  /**
   * Upload file to Google Drive via multipart upload.
   * Handles token expiry with one retry.
   */
  private async uploadToDrive(file: File, fileName: string, token: string): Promise<string> {
    const config = (environment as any).googleDrive;
    const metadata = {
      name: fileName,
      parents: [config.folderId]
    };

    const doUpload = async (authToken: string): Promise<string> => {
      const form = new FormData();
      form.append(
        'metadata',
        new Blob([JSON.stringify(metadata)], { type: 'application/json' })
      );
      form.append('file', file);

      const res = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
          body: form
        }
      );

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const errMsg = errBody?.error?.message || `HTTP ${res.status}`;

        if (res.status === 401) {
          throw { code: 401, message: errMsg };
        }
        if (res.status === 403) {
          throw new Error(
            `Bạn không có quyền tải tệp lên thư mục Google Drive.\n` +
            `→ Kiểm tra thư mục LIMS_CoA_Files đã share "Editor" cho email bạn chưa.\n` +
            `→ Chi tiết: ${errMsg}`
          );
        }
        throw new Error(`Không thể tải tệp lên Google Drive: ${errMsg}`);
      }

      const data = await res.json();
      return data.id;
    };

    try {
      return await doUpload(token);
    } catch (e: any) {
      // Token expired? Re-authenticate and retry ONCE
      if (e?.code === 401) {
        console.warn('[GoogleDrive] Token expired, re-authenticating...');
        this.accessToken = '';
        this.tokenExpiry = 0;
        const newToken = await this.requestAccessToken();
        return await doUpload(newToken);
      }
      throw e;
    }
  }

  /**
   * Set file permission to "anyone with the link can view".
   */
  private async setPublicPermission(fileId: string, token: string): Promise<void> {
    try {
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${fileId}/permissions`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ role: 'reader', type: 'anyone', allowFileDiscovery: false })
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        console.warn('[GoogleDrive] Set permission warning:', err?.error?.message || res.status);
      }
    } catch (e) {
      // Non-fatal: file uploaded but may not be publicly viewable via link
      console.warn('[GoogleDrive] Could not set public permission:', e);
    }
  }

  /**
   * Download a file from Google Drive as a Blob.
   * Uses OAuth token for authorized download to bypass CORS restrictions.
   */
  downloadFile(fileId: string, signal?: AbortSignal): Promise<Blob> {
    return this.shareRead(`file|${fileId}`, signal, shared => this.fetchFile(fileId, shared));
  }

  private async fetchFile(fileId: string, signal?: AbortSignal): Promise<Blob> {
      const generation = this.accessGeneration();
      const res = await fetch(`/api/google/drive/download?fileId=${encodeURIComponent(fileId)}`, {
          headers: await this.limsHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
          signal,
      });
      
      if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          const error = new Error(errBody?.error || `HTTP ${res.status}`) as Error & { code?: string };
          if (res.status === 401) error.code = 'oauth_required';
          throw error;
      }
      const blob = await res.blob();
    if (generation !== this.accessGeneration()) throw new Error('DRIVE_SCOPE_CHANGED');
    return blob;
  }

  /**
   * Export a Google Workspace file through the same-origin Drive proxy.
   * The proxy prefers the signed-in user's OAuth session and falls back to the
   * configured API key for public files, avoiding third-party iframe CSP rules.
   */
  exportFile(fileId: string, mimeType: string, signal?: AbortSignal): Promise<Blob> {
    return this.shareRead(`export|${mimeType}|${fileId}`, signal, shared => this.fetchExport(fileId, mimeType, shared));
  }

  private async fetchExport(fileId: string, mimeType: string, signal?: AbortSignal): Promise<Blob> {
    const params = new URLSearchParams({ fileId, exportMimeType: mimeType });
    const generation = this.accessGeneration();
    const res = await fetch(`/api/google/drive/download?${params.toString()}`, {
      headers: await this.limsHeaders(),
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const error = new Error(errBody?.error || `HTTP ${res.status}`) as Error & { code?: string };
      if (res.status === 401) error.code = 'oauth_required';
      throw error;
    }
    const blob = await res.blob();
    if (generation !== this.accessGeneration()) throw new Error('DRIVE_SCOPE_CHANGED');
    return blob;
  }

  /**
   * Tải file public dưới dạng Blob trực tiếp từ Google Drive bằng API Key (Không cần OAuth)
   */
  async downloadPublicFile(fileId: string, signal?: AbortSignal): Promise<Blob> {
    const config = (environment as any).googleDrive;
    if (!config?.apiKey) {
      throw new Error('Chưa thiết lập kết nối Google Drive để tải tệp công khai.');
    }

    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(config.apiKey)}`;
    const res = await fetch(url, { signal });
    
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`Không thể tải tệp: ${err?.error?.message || res.status}`);
    }
    return await res.blob();
  }

  /**
   * Export a public Google Workspace file without OAuth.
   * Used by the document viewer to render public Google Sheets as XLSX.
   */
  async exportPublicFile(fileId: string, mimeType: string, signal?: AbortSignal): Promise<Blob> {
    const config = (environment as any).googleDrive;
    if (!config?.apiKey) {
      throw new Error('Chưa thiết lập kết nối Google Drive để tải tệp công khai.');
    }

    const params = new URLSearchParams({
      mimeType,
      key: config.apiKey,
    });
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?${params.toString()}`;
    const res = await fetch(url, { signal });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`Không thể xuất tài liệu Google Drive: ${err?.error?.message || res.status}`);
    }
    return await res.blob();
  }

  /**
   * Generate a clean, auto-named filename for CoA files.
   * Pattern: CoA_{StandardName}_{LotNumber}.{ext}
   * Handles Vietnamese characters by transliterating diacritics.
   */
  static generateFileName(standardName: string, lotNumber: string, originalFileName: string): string {
    const safeName = (standardName || 'Unknown')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')  // Remove diacritics (á→a, ô→o, etc.)
      .replace(/đ/gi, 'd')              // Vietnamese đ → d
      .replace(/[^a-zA-Z0-9\s]/g, '')   // Remove special chars
      .trim()
      .replace(/\s+/g, '_')             // Spaces → underscores
      .substring(0, 50);                // Truncate

    const safeLot = (lotNumber || 'NoLot')
      .replace(/[^a-zA-Z0-9\-]/g, '')
      .substring(0, 30);

    const ext = originalFileName.split('.').pop()?.toLowerCase() || 'pdf';

    return `CoA_${safeName}_${safeLot}.${ext}`;
  }

  /**
   * Fetch contents of a specific public folder using API Key
   */
  getFolderContents(folderId: string, signal?: AbortSignal): Promise<any[]> {
    return this.shareRead(`folder|${folderId}`, signal, shared => this.fetchFolder(folderId, shared));
  }

  private async fetchFolder(folderId: string, signal?: AbortSignal): Promise<any[]> {
    const config = (environment as any).googleDrive;
    if (!config?.apiKey) {
      throw new Error('Chưa thiết lập kết nối Google Drive để đọc thư mục công khai.');
    }

    const query = `'${folderId}' in parents and trashed=false`;
    const fields = 'nextPageToken,files(id, name, mimeType, webViewLink, webContentLink, iconLink, modifiedTime, size, thumbnailLink)';
    const orderBy = 'folder,name';
    const items: any[] = [];
    const seenPageTokens = new Set<string>();
    let pageToken = '';

    do {
      const params = new URLSearchParams({
        q: query,
        fields,
        orderBy,
        pageSize: '1000',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
        key: config.apiKey
      });
      if (pageToken) params.set('pageToken', pageToken);

      const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, { signal });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(`Không thể lấy danh sách thư mục: ${err?.error?.message || res.status}`);
      }

      const data = await res.json();
      if (Array.isArray(data.files)) items.push(...data.files);

      const nextPageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : '';
      if (nextPageToken && seenPageTokens.has(nextPageToken)) {
        throw new Error('Google Drive trả về mã phân trang lặp lại. Vui lòng thử làm mới.');
      }
      if (nextPageToken) seenPageTokens.add(nextPageToken);
      pageToken = nextPageToken;
    } while (pageToken);

    return items;
  }

  /**
   * Fetch metadata of a specific file/folder using API Key
   */
  async getFileMetadata(fileId: string): Promise<any> {
    const config = (environment as any).googleDrive;
    if (!config?.apiKey) {
      throw new Error('Chưa thiết lập kết nối Google Drive để đọc thông tin tệp.');
    }

    const fields = 'id,name,mimeType,parents';
    const url = `https://www.googleapis.com/drive/v3/files/${fileId}?fields=${encodeURIComponent(fields)}&key=${config.apiKey}`;

    const res = await fetch(url);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`Không thể lấy thông tin tệp/thư mục: ${err?.error?.message || res.status}`);
    }
    return await res.json();
  }

}
