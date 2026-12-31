
import { Injectable, inject, signal, computed, NgZone } from '@angular/core';
import { GoogleDriveService } from './google-drive.service';
import {
  getAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  linkWithPopup,
  linkWithRedirect,
  linkWithCredential,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  unlink,
  updatePassword,
  sendPasswordResetEmail,
  setPersistence,
  browserSessionPersistence,
  browserLocalPersistence,
  EmailAuthProvider,
  reauthenticateWithCredential,
  type AuthCredential,
  type User,
  type Auth
} from 'firebase/auth';
import { 
  doc, getDoc, setDoc, serverTimestamp, onSnapshot, updateDoc, arrayRemove,
  collection, writeBatch
} from 'firebase/firestore';
import { Router } from '@angular/router';
import { FirebaseService } from './firebase.service';

import { buildDeltaAuthScope, DeltaSyncService } from './delta-sync.service';
import { QcSpikeIndexedDb } from '../../features/quality-control/archive/qc-spike-indexeddb';
import { PERMISSIONS, PERMISSION_NAMES } from '../auth/permission-catalog';
import { isManagerProfile, isStandardsAccountProfile, isSuperAdminProfile, resolveEffectiveUserPermissions, type UserRole } from '../auth/access-control';
import {
  type DeviceMode,
  resolveDeviceMode,
  persistDeviceMode,
} from '../auth/device-mode';

export { PERMISSIONS, PERMISSION_NAMES } from '../auth/permission-catalog';
export { hasInvalidProtectedAdminState, isManagerProfile, isProtectedAdminProfile, isSuperAdminProfile, type UserRole } from '../auth/access-control';
export { type DeviceMode } from '../auth/device-mode';

const GOOGLE_REDIRECT_PENDING_KEY = '__lims_google_redirect_pending';
const GOOGLE_LINK_REDIRECT_PENDING_KEY = '__lims_google_link_redirect_pending';

export const DEFAULT_ROLES = {
  role_staff_default: {
    name: 'Nhân viên mặc định',
    description: 'Quyền cơ bản của nhân viên LIMS (Chỉ xem và mượn chuẩn)',
    permissions: [
      PERMISSIONS.INVENTORY_VIEW,
      PERMISSIONS.STANDARD_VIEW,
      PERMISSIONS.SOP_VIEW,
      PERMISSIONS.RECIPE_VIEW,
      PERMISSIONS.STANDARD_REQUEST
    ],
    isSystemRole: true
  },
  role_lab_technician: {
    name: 'Kiểm nghiệm viên',
    description: 'Kỹ thuật viên phòng thí nghiệm (Xem/Sửa kho, đăng ký mượn chuẩn)',
    permissions: [
      PERMISSIONS.INVENTORY_VIEW,
      PERMISSIONS.INVENTORY_EDIT,
      PERMISSIONS.STANDARD_VIEW,
      PERMISSIONS.RECIPE_VIEW,
      PERMISSIONS.SOP_VIEW,
      PERMISSIONS.BATCH_RUN,
      PERMISSIONS.STANDARD_REQUEST
    ],
    isSystemRole: true
  },
  role_qc_lead: {
    name: 'Trưởng nhóm QC',
    description: 'Trưởng nhóm QC (Phê duyệt chuẩn/SOP, Quản lý kho)',
    permissions: [
      PERMISSIONS.INVENTORY_VIEW,
      PERMISSIONS.INVENTORY_EDIT,
      PERMISSIONS.STANDARD_VIEW,
      PERMISSIONS.STANDARD_EDIT,
      PERMISSIONS.STANDARD_APPROVE,
      PERMISSIONS.STANDARD_LOG_VIEW,
      PERMISSIONS.STANDARD_LOG_DELETE,
      PERMISSIONS.RECIPE_VIEW,
      PERMISSIONS.RECIPE_EDIT,
      PERMISSIONS.SOP_VIEW,
      PERMISSIONS.SOP_EDIT,
      PERMISSIONS.SOP_APPROVE,
      PERMISSIONS.BATCH_RUN,
      PERMISSIONS.REPORT_VIEW
    ],
    isSystemRole: true
  }
};

export const ROLE_LABELS: Record<UserProfile['role'], string> = {
  manager: 'Quản trị viên',
  staff: 'Nhân viên',
  viewer: 'Chỉ xem',
  pending: 'Chờ phê duyệt',
  standards: 'Chỉ chất chuẩn',
};

export function getUserRoleLabel(role?: UserProfile['role'] | null): string {
  if (!role) return 'Chưa phân quyền';
  return ROLE_LABELS[role] ?? role;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  roleId?: string; // Khóa liên kết Dynamic RBAC
  permissions?: string[]; // Fallback hoặc Quyền cá nhân
  customPermissions?: string[]; // Quyền ghi đè cá nhân cho Staff
  /** Trusted-layer marker. Client UI may display it but must never assign/remove it. */
  protectedAdmin?: boolean;
  photoURL?: string;
  avatarStyle?: string;
  /** Cờ onboarding, không chứa và không thay thế mật khẩu Firebase. */
  localPasswordConfigured?: boolean;
  localPasswordConfiguredAt?: any;
  lastPasswordChangedAt?: any;
  createdAt?: any;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private fb = inject(FirebaseService);
  private router = inject(Router);
  private ngZone = inject(NgZone);
  private deltaSync = inject(DeltaSyncService);
  private googleDriveService = inject(GoogleDriveService);
  private auth: Auth;
  // CRED_KEY removed: password caching in localStorage was a security vulnerability.

  currentUser = signal<UserProfile | null>(null);
  /** Canonical Manager check used by client-side navigation and UI policy. */
  readonly isManager = computed(() => isManagerProfile(this.currentUser()));
  /** Superadmin is a protected Manager; the marker alone never grants this level. */
  readonly isSuperAdmin = computed(() => isSuperAdminProfile(this.currentUser()));
  /** Account limited to the reference-standards module. */
  readonly isStandardsAccount = computed(() => isStandardsAccountProfile(this.currentUser()));
  /** Stable auth identity used by app-wide effects; profile snapshots may change frequently. */
  readonly currentUserUid = computed(() => this.currentUser()?.uid ?? null);
  isAuthReady = signal<boolean>(false);
  /** true trong khi đang xử lý token trả về từ Google redirect — dùng để ẩn màn hình Login */
  isProcessingRedirect = signal<boolean>(false);
  /** Lỗi Google redirect gần nhất, hiển thị lại trên màn hình đăng nhập. */
  googleRedirectError = signal<string | null>(null);
  /** Email của tài khoản local cần xác thực để hoàn tất liên kết Google. */
  pendingGoogleLinkEmail = signal<string | null>(null);
  private pendingGoogleCredential: AuthCredential | null = null;
  private authProviderIds = signal<string[]>([]);
  readonly hasGoogleProvider = computed(() => this.authProviderIds().includes('google.com'));
  readonly hasPasswordProvider = computed(() => this.authProviderIds().includes('password'));
  readonly requiresCurrentPassword = computed(() => {
    const profile = this.currentUser();
    return this.hasPasswordProvider() && profile?.localPasswordConfigured === true;
  });
  /**
   * Google login must complete the LIMS-password onboarding before the app is usable.
   * The profile flag is intentionally checked in addition to providerData so accounts
   * created before this flow cannot silently skip the first setup screen.
   */
  readonly needsPasswordSetup = computed(() => {
    const profile = this.currentUser();
    if (!profile || !this.hasGoogleProvider()) return false;
    // AND: chỉ hiện modal khi CẢ Firebase Auth providerData lẫn Firestore flag
    // đều chưa ghi nhận mật khẩu. Nếu một trong hai đã "xanh" → đã tạo xong.
    return !this.hasPasswordProvider() && profile.localPasswordConfigured !== true;
  });
  /** Cho phép mở lại form từ Hồ sơ sau khi tài khoản đã có provider password. */
  private passwordSetupRequested = signal(false);
  /**
   * Guard chống race condition: khi đang trong quá trình ghi mật khẩu lên Firebase,
   * tạm thời ngăn `needsPasswordSetup()` đánh giá lại do Firestore snapshot stale.
   */
  private isSettingPassword = signal(false);
  readonly isPasswordSetupOpen = computed(() =>
    this.passwordSetupRequested() || (this.needsPasswordSetup() && !this.isSettingPassword())
  );

  /** Quản lý trạng thái mở Modal Quên mật khẩu toàn cục */
  forgotPasswordRequested = signal(false);

  /** Cho phép hủy liên kết khi tài khoản có ít nhất 2 phương thức hợp lệ (Google & Mật khẩu) để chống khóa ngoài */
  readonly canUnlink = computed(() => {
    return this.authProviderIds().length >= 2;
  });

  canUnlinkProvider(providerId: 'google.com' | 'password'): boolean {
    return this.canUnlink() && this.authProviderIds().includes(providerId);
  }

  private authGeneration = 0;
  private profileGeneration = 0;
  private userUnsub: any = null;
  private rolesUnsub: any = null;
  private rolesInitPromise: Promise<void> | null = null;
  private rolesBootstrapPromise: Promise<void> | null = null;
  private rolesListenerGeneration = 0;
  private rolesSessionActive = false;
  readonly rolesConfig = signal<Record<string, string[]>>({});
  readonly deviceMode = signal<DeviceMode>('shared');
  readonly isSharedDevice = computed(() => this.deviceMode() === 'shared');
  readonly rememberSession = computed(() => this.deviceMode() === 'personal');
  private persistencePromise: Promise<void> = Promise.resolve();

  constructor() {
    this.auth = getAuth(this.fb.app);
    this.googleDriveService.bindLimsToken(async () => {
      const uid = this.currentUserUid();
      if (!uid || uid !== this.auth.currentUser?.uid) return null;
      return this.getIdToken();
    });
    if (this.fb.emulatorConfig) {
      connectAuthEmulator(this.auth, this.fb.emulatorConfig.authUrl, { disableWarnings: true });
    }

    const storage = typeof localStorage !== 'undefined' ? localStorage : null;
    const resolvedMode = resolveDeviceMode(storage);
    this.deviceMode.set(resolvedMode);
    persistDeviceMode(storage, resolvedMode);

    this.persistencePromise = this.applyDeviceModePersistence(resolvedMode);

    const legacyRedirectError = sessionStorage.getItem('__google_redirect_error');
    if (legacyRedirectError) {
      sessionStorage.removeItem('__google_redirect_error');
      this.googleRedirectError.set(this.googleAuthErrorMessage(legacyRedirectError));
    }

    const hasPendingGoogleRedirect = sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === 'true';
    const hasPendingGoogleLink = sessionStorage.getItem(GOOGLE_LINK_REDIRECT_PENDING_KEY) === 'true';
    if (hasPendingGoogleRedirect || hasPendingGoogleLink) {
      this.isProcessingRedirect.set(true);
    }

    // Let Firebase own the redirect transaction and credential exchange. This
    // avoids exposing a Google ID token to the application URL or hand-rolling
    // state/nonce validation in index.html.
    void this.persistencePromise.then(() => this.processGoogleRedirectResult(hasPendingGoogleRedirect, hasPendingGoogleLink));

    // 2. Lắng nghe trạng thái đăng nhập
    onAuthStateChanged(this.auth, async (firebaseUser: User | null) => {
      const generation = ++this.authGeneration;
      this.profileGeneration++;
      if (firebaseUser && this.currentUserUid() && this.currentUserUid() !== firebaseUser.uid) {
        this.stopRolesConfigListener();
        this.userUnsub?.();
        this.currentUser.set(null);
        this.rolesConfig.set({});
        this.revokeLocalAccess();
      }
      if (firebaseUser) {
        // Reload từ server để providerData phản ánh đúng trạng thái provider
        // (đặc biệt sau khi link password provider ở phiên trước).
        try {
          await firebaseUser.reload();
        } catch (error: any) {
          if (['auth/user-disabled', 'auth/user-token-expired', 'auth/user-not-found'].includes(error?.code)) {
            if (generation === this.authGeneration) await signOut(this.auth);
            return;
          }
          // A transient network error can still use the current Firebase session.
        }
        if (generation !== this.authGeneration || this.auth.currentUser?.uid !== firebaseUser.uid) return;
        const freshUser = this.auth.currentUser;
        this.isProcessingRedirect.set(false); // Tắt overlay khi đã có user
        this.updateAuthProviderState(freshUser);
        this.syncUser(freshUser);

        // Restore intended route nếu guard đã lưu route ý định trước khi redirect về login.
        // Key này chỉ được guard set khi cần, nên chỉ có khi user bị forced redirect.
        const intendedRoute = sessionStorage.getItem('__lims_intended_route');
        if (intendedRoute) {
          sessionStorage.removeItem('__lims_intended_route');
          // Delay nhỏ để đảm bảo Firestore snapshot của syncUser đã set currentUser
          setTimeout(() => {
            if (generation !== this.authGeneration) return;
            this.ngZone.run(() => {
              this.router.navigateByUrl(intendedRoute.replace(/^#/, ''));
            });
          }, 500);
        }
      } else {
        if (this.userUnsub) { this.userUnsub(); this.userUnsub = null; }
        this.stopRolesConfigListener();
        // Bao phủ cả trường hợp token hết hạn / phiên bị thu hồi ngoài nút Logout.
        this.deltaSync.destroyAll(true);
        void QcSpikeIndexedDb.purgeAllSafe();
        this.fb.invalidateUsersCache();
        this.googleDriveService.invalidateAccess();
        this.googleDriveService.forgetClientToken();
        this.rolesConfig.set({});
        this.clearQrLoginCache();
        this.authProviderIds.set([]);
        this.passwordSetupRequested.set(false);
        this.currentUser.set(null);
        this.isAuthReady.set(true);
      }
    });
  }

  private processGoogleRedirectResult(hasPendingGoogleRedirect: boolean, hasPendingGoogleLink: boolean): void {

    void getRedirectResult(this.auth)
      .then(async (result) => {
        if (result?.user) {
          this.googleRedirectError.set(null);
          console.log('[Auth] Firebase Google redirect completed:', result.user.email);

          if (hasPendingGoogleLink) {
            await this.validateCompletedGoogleLink(result.user);
          }

          // Normally onAuthStateChanged handles this. Keep a guarded fallback
          // for browsers where the auth observer was initialized first.
          this.ngZone.run(() => {
            if (!this.currentUser() && this.auth.currentUser) {
              this.syncUser(this.auth.currentUser);
            }
          });
        } else if (hasPendingGoogleRedirect && !this.auth.currentUser) {
          this.googleRedirectError.set(this.googleRedirectNoResultMessage());
        } else if (hasPendingGoogleLink) {
          this.googleRedirectError.set('Không nhận được kết quả liên kết Google. Vui lòng thử lại.');
        }
      })
      .catch((error: any) => {
        console.error('[Auth] Firebase Google redirect failed:', error);
        if (hasPendingGoogleRedirect && this.capturePendingGoogleCredential(error)) {
          this.googleRedirectError.set(
            `Email ${this.pendingGoogleLinkEmail()} đã có tài khoản mật khẩu. Nhập mật khẩu hiện tại để liên kết Google.`
          );
        } else if (hasPendingGoogleLink) {
          this.googleRedirectError.set(this.googleLinkErrorMessage(error));
        } else {
          this.googleRedirectError.set(this.googleAuthErrorMessage(error));
        }
      })
      .finally(() => {
        if (hasPendingGoogleRedirect) {
          sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
        }
        if (hasPendingGoogleLink) {
          sessionStorage.removeItem(GOOGLE_LINK_REDIRECT_PENDING_KEY);
        }
        if (hasPendingGoogleRedirect || hasPendingGoogleLink) {
          this.isProcessingRedirect.set(false);
        }
      });
  }

  private googleAuthErrorMessage(error: any): string {
    const code = typeof error === 'string' ? error : error?.code;

    switch (code) {
      case 'auth/unauthorized-domain':
        return 'Tên miền hiện tại chưa được cấp phép đăng nhập Firebase. Vui lòng liên hệ quản trị viên.';
      case 'auth/operation-not-supported-in-this-environment':
        return 'Trình duyệt hiện tại không hỗ trợ đăng nhập chuyển hướng. Hãy mở ứng dụng bằng trình duyệt ngoài.';
      case 'auth/network-request-failed':
        return 'Không thể kết nối Google. Vui lòng kiểm tra mạng và thử lại.';
      case 'auth/account-exists-with-different-credential':
        return 'Email Google này đã có tài khoản. Hãy đăng nhập bằng mật khẩu hiện tại rồi liên kết Google trong Hồ sơ cá nhân.';
      case 'auth/no-auth-event':
        return 'Phiên đăng nhập Google đã bị hủy hoặc hết hạn. Vui lòng thử lại.';
      case 'auth/cancelled-popup-request':
      case 'auth/popup-closed-by-user':
        return 'Đã hủy đăng nhập Google.';
      default:
        return 'Không thể hoàn tất đăng nhập Google. Vui lòng thử lại hoặc mở bằng trình duyệt ngoài.';
    }
  }

  private googleRedirectNoResultMessage(): string {
    if (this.isLocalDevelopmentHost()) {
      return 'Firebase chưa cấp quyền cho localhost. Vào Firebase Console → Authentication → Settings → Authorized domains, thêm "localhost" (không thêm :4200), rồi tải lại ứng dụng.';
    }
    return 'Không nhận được kết quả đăng nhập Google. Vui lòng thử lại hoặc mở bằng trình duyệt ngoài.';
  }

  private isLocalDevelopmentHost(): boolean {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  }

  clearGoogleRedirectError(): void {
    this.googleRedirectError.set(null);
  }


  // --- AUTH METHODS ---

  private applyDeviceModePersistence(mode: DeviceMode): Promise<void> {
    return setPersistence(
      this.auth,
      mode === 'personal' ? browserLocalPersistence : browserSessionPersistence
    ).catch((err: any) => {
      console.warn('[Auth] Failed to set session persistence:', err);
    });
  }


  /** Thiết lập chế độ thiết bị ('shared' | 'personal') và cập nhật Firebase persistence */
  setDeviceMode(mode: DeviceMode): Promise<void> {
    this.deviceMode.set(mode);
    const storage = typeof localStorage !== 'undefined' ? localStorage : null;
    persistDeviceMode(storage, mode);

    // Serialize changes so rapid keyboard/click switching cannot let an older
    // setPersistence() finish after the user's final selection.
    this.persistencePromise = this.persistencePromise
      .catch(() => undefined)
      .then(() => this.applyDeviceModePersistence(mode));

    return this.persistencePromise;
  }

  /** Chờ quá trình cập nhật persistence hoàn tất để tránh race condition khi đăng nhập ngay */
  async ensurePersistenceReady(): Promise<void> {
    try {
      await this.persistencePromise;
    } catch (err) {
      console.warn('[Auth] Persistence synchronization warning:', err);
    }
  }

  /** Cập nhật persistence tương thích ngược với boolean flag */
  updatePersistence(rememberSession: boolean): Promise<void> {
    return this.setDeviceMode(rememberSession ? 'personal' : 'shared');
  }

  async login(email: string, pass: string) {
    await this.ensurePersistenceReady();

    await signInWithEmailAndPassword(this.auth, this.normalizeAuthEmail(email), pass);
    if (this.auth.currentUser) {
      this.updateAuthProviderState(this.auth.currentUser);
    }
    
    // Fallback: If they were already logged in, onAuthStateChanged might not fire.
    // Force a sync to break out of the stuck state.
    if (!this.currentUser() && this.auth.currentUser) {
        this.syncUser(this.auth.currentUser);
    }
  }


  async loginWithGoogle(): Promise<void> {
    this.googleRedirectError.set(null);
    this.clearPendingGoogleLink();

    await this.ensurePersistenceReady();

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    // Angular's dev server does not proxy Firebase's /__/auth and /__/firebase
    // helper endpoints. Use popup locally so localhost never lands on a 404
    // Firebase redirect handler; production keeps the redirect flow.
    if (this.isLocalDevelopmentHost()) {
      try {
        const result = await signInWithPopup(this.auth, provider);
        this.updateAuthProviderState(result.user);
        if (!this.currentUser()) {
          this.syncUser(result.user);
        }
      } catch (error: any) {
        if (this.capturePendingGoogleCredential(error)) {
          this.googleRedirectError.set(
            `Email ${this.pendingGoogleLinkEmail()} đã có tài khoản mật khẩu. Nhập mật khẩu hiện tại để liên kết Google.`
          );
        } else {
          this.googleRedirectError.set(this.googleAuthErrorMessage(error));
        }
        throw error;
      }
      return;
    }

    console.log('[Auth] loginWithGoogle: starting Firebase redirect');
    sessionStorage.removeItem(GOOGLE_LINK_REDIRECT_PENDING_KEY);
    sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, 'true');
    try {
      await signInWithRedirect(this.auth, provider);
    } catch (error) {
      sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
      this.googleRedirectError.set(this.googleAuthErrorMessage(error));
      throw error;
    }
  }

  /**
   * Tạo hoặc đổi mật khẩu LIMS trên tài khoản hiện tại.
   * Firebase giữ nguyên UID nên toàn bộ hồ sơ, quyền và dữ liệu LIMS không đổi.
   */
  async setLocalPassword(password: string, currentPassword?: string): Promise<void> {
    const firebaseUser = this.auth.currentUser;
    if (!firebaseUser?.email) {
      throw new Error('Không tìm thấy email tài khoản để tạo mật khẩu.');
    }

    this.updateAuthProviderState(firebaseUser);
    if (!this.hasGoogleProvider() && !this.hasPasswordProvider()) {
      throw new Error('Tài khoản chưa có phương thức đăng nhập hợp lệ.');
    }
    this.validateNewPassword(password);

    const isUpdatingPassword = this.hasPasswordProvider();
    const requireCurrentPassword = this.requiresCurrentPassword();

    if (requireCurrentPassword) {
      if (!currentPassword) {
        throw this.createAuthError('auth/missing-current-password', 'Vui lòng nhập mật khẩu LIMS hiện tại.');
      }
      const currentCredential = EmailAuthProvider.credential(
        this.normalizeAuthEmail(firebaseUser.email),
        currentPassword
      );
      await reauthenticateWithCredential(firebaseUser, currentCredential);
    }

    // Guard: Ngăn Firestore onSnapshot stale làm modal hiện lại trong khi đang lưu.
    this.isSettingPassword.set(true);
    try {
      if (isUpdatingPassword) {
        await updatePassword(firebaseUser, password);
      } else {
        const credential = EmailAuthProvider.credential(
          this.normalizeAuthEmail(firebaseUser.email),
          password
        );
        await linkWithCredential(firebaseUser, credential);
      }
    } catch (error: any) {
      // Race condition-safe: another tab may have linked the provider first.
      if (error?.code === 'auth/provider-already-linked') {
        if (requireCurrentPassword && !currentPassword) {
          throw this.createAuthError('auth/missing-current-password', 'Tài khoản đã có mật khẩu. Vui lòng xác thực bằng mật khẩu hiện tại.');
        }
        if (currentPassword) {
          const currentCredential = EmailAuthProvider.credential(
            this.normalizeAuthEmail(firebaseUser.email),
            currentPassword
          );
          await reauthenticateWithCredential(firebaseUser, currentCredential);
        }
        await updatePassword(firebaseUser, password);
      } else {
        // Giải phóng guard trước khi re-throw để tránh kẹt UI.
        this.isSettingPassword.set(false);
        throw error;
      }
    }

    await firebaseUser.reload();
    // Đọc lại user sau reload() để đảm bảo dùng đúng object có providerData mới nhất.
    // Không fallback về `firebaseUser` cũ vì có thể chưa phản ánh password provider vừa link.
    const refreshedUser = this.auth.currentUser;
    if (!refreshedUser) {
      this.isSettingPassword.set(false);
      throw new Error('Phiên đăng nhập không còn hợp lệ sau khi tạo mật khẩu. Vui lòng đăng nhập lại.');
    }
    this.updateAuthProviderState(refreshedUser);
    await this.markLocalPasswordConfigured(refreshedUser);
    await this.recordPasswordChangedAt(refreshedUser);

    this.passwordSetupRequested.set(false);
    // Giải phóng guard sau khi đã cập nhật state đầy đủ — modal sẽ đóng ở đây.
    this.isSettingPassword.set(false);
  }

  /** Mở form tạo/đổi mật khẩu LIMS từ khu vực Hồ sơ. */
  openPasswordSetup(): void {
    if (this.auth.currentUser && this.currentUser()) {
      this.passwordSetupRequested.set(true);
    }
  }

  /** Chỉ cho đóng form khi tài khoản đã có mật khẩu; Google-only vẫn bắt buộc thiết lập. */
  closePasswordSetup(): void {
    if (!this.needsPasswordSetup()) {
      this.passwordSetupRequested.set(false);
    }
  }

  /** Mở form Quên mật khẩu */
  openForgotPassword(): void {
    this.forgotPasswordRequested.set(true);
  }

  /** Đóng form Quên mật khẩu */
  closeForgotPassword(): void {
    this.forgotPasswordRequested.set(false);
  }

  /**
   * Hủy liên kết một phương thức (Google hoặc Mật khẩu) với cơ chế Safety Lock
   */
  async unlinkProvider(providerId: 'google.com' | 'password'): Promise<void> {
    const firebaseUser = this.auth.currentUser;
    if (!firebaseUser) throw new Error('Chưa đăng nhập.');
    this.updateAuthProviderState(firebaseUser);
    if (!this.authProviderIds().includes(providerId)) throw new Error('Phương thức đăng nhập này chưa được liên kết.');
    if (!this.canUnlinkProvider(providerId)) throw new Error('Không thể hủy liên kết phương thức cuối cùng. Vui lòng thiết lập phương thức khác trước.');

    await unlink(firebaseUser, providerId);
    await firebaseUser.reload();
    this.updateAuthProviderState(firebaseUser);

    if (providerId === 'password') {
      const profileRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/users/${firebaseUser.uid}`);
      await setDoc(profileRef, {
        localPasswordConfigured: false,
        localPasswordConfiguredAt: null
      }, { merge: true });
      const profile = this.currentUser();
      if (profile?.uid === firebaseUser.uid) {
        this.currentUser.set({ ...profile, localPasswordConfigured: false, localPasswordConfiguredAt: null });
      }
    }
  }

  /**
   * Hoàn tất trường hợp Google email đã có sẵn tài khoản email/password.
   * Credential Google chỉ sống trong memory của tab hiện tại, không ghi vào storage.
   */
  async linkPendingGoogleAccount(password: string): Promise<void> {
    const googleCredential = this.pendingGoogleCredential;
    const email = this.pendingGoogleLinkEmail();
    if (!googleCredential || !email) {
      throw new Error('Phiên liên kết Google đã hết hạn. Vui lòng đăng nhập Google lại.');
    }
    this.validateNewPassword(password, false);

    const result = await signInWithEmailAndPassword(this.auth, email, password);
    const localUser = result.user;
    if (this.normalizeAuthEmail(localUser.email || '') !== email) {
      await signOut(this.auth);
      throw this.createAuthError('auth/email-mismatch', 'Tài khoản email không khớp với Google.');
    }

    try {
      await linkWithCredential(localUser, googleCredential);
    } catch (error: any) {
      // Do not leave a partially authenticated local session when linking fails.
      await signOut(this.auth);
      if (error?.code === 'auth/credential-already-in-use') {
        this.clearPendingGoogleLink();
      }
      throw error;
    }
    await localUser.reload();
    const refreshedUser = this.auth.currentUser || localUser;
    this.updateAuthProviderState(refreshedUser);
    await this.markLocalPasswordConfigured(refreshedUser);
    this.clearPendingGoogleLink();
    this.googleRedirectError.set(null);
    this.syncUser(refreshedUser);
  }

  /** Bắt đầu liên kết Google từ tài khoản email/password đang đăng nhập. */
  async linkGoogleToCurrentUser(): Promise<void> {
    const firebaseUser = this.auth.currentUser;
    if (!firebaseUser) {
      throw new Error('Bạn cần đăng nhập trước khi liên kết Google.');
    }

    this.updateAuthProviderState(firebaseUser);
    if (this.hasGoogleProvider()) return;
    if (!this.hasPasswordProvider()) {
      throw new Error('Tài khoản chưa có phương thức mật khẩu để làm phương thức dự phòng.');
    }

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({
      prompt: 'select_account',
      ...(firebaseUser.email ? { login_hint: firebaseUser.email } : {})
    });

    this.googleRedirectError.set(null);

    if (this.isLocalDevelopmentHost()) {
      try {
        const result = await linkWithPopup(firebaseUser, provider);
        await firebaseUser.reload();
        const refreshedUser = this.auth.currentUser || result.user;
        await this.validateCompletedGoogleLink(refreshedUser);
        this.updateAuthProviderState(refreshedUser);
        this.syncUser(refreshedUser);
      } catch (error: any) {
        this.googleRedirectError.set(this.googleLinkErrorMessage(error));
        throw error;
      }
      return;
    }

    sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    sessionStorage.setItem(GOOGLE_LINK_REDIRECT_PENDING_KEY, 'true');
    this.isProcessingRedirect.set(true);
    try {
      await linkWithRedirect(firebaseUser, provider);
    } catch (error: any) {
      sessionStorage.removeItem(GOOGLE_LINK_REDIRECT_PENDING_KEY);
      this.isProcessingRedirect.set(false);
      this.googleRedirectError.set(this.googleLinkErrorMessage(error));
      throw error;
    }
  }

  /** Gửi email khôi phục mật khẩu cho login ID hiện tại. */
  async sendPasswordReset(email: string): Promise<void> {
    const normalizedEmail = this.normalizeAuthEmail(email);
    if (!normalizedEmail.includes('@')) {
      throw this.createAuthError('auth/invalid-email', 'Email không hợp lệ.');
    }
    await sendPasswordResetEmail(this.auth, normalizedEmail);
  }

  private normalizeAuthEmail(email: string | null | undefined): string {
    const normalized = (email || '').trim().toLowerCase();
    return normalized && !normalized.includes('@') ? `${normalized}@lims.com` : normalized;
  }

  private validateNewPassword(password: string, requireStrongLength = true): void {
    const minLength = requireStrongLength ? 8 : 1;
    if (!password || password.length < minLength) {
      throw this.createAuthError(
        'auth/weak-password',
        requireStrongLength ? 'Mật khẩu phải có ít nhất 8 ký tự.' : 'Vui lòng nhập mật khẩu.'
      );
    }
  }

  private createAuthError(code: string, message: string): Error & { code: string } {
    const error = new Error(message) as Error & { code: string };
    error.code = code;
    return error;
  }

  private updateAuthProviderState(firebaseUser: User): void {
    this.authProviderIds.set(
      (firebaseUser.providerData || [])
        .map(provider => provider.providerId)
        .filter((providerId): providerId is string => !!providerId)
    );
  }

  /** Chỉ lưu trạng thái onboarding; Firebase Auth vẫn là nguồn xác thực thật. */
  private async markLocalPasswordConfigured(firebaseUser: User): Promise<void> {
    const profileRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/users/${firebaseUser.uid}`);
    await setDoc(profileRef, {
      localPasswordConfigured: true,
      localPasswordConfiguredAt: serverTimestamp()
    }, { merge: true });

    const profile = this.currentUser();
    if (profile?.uid === firebaseUser.uid) {
      this.currentUser.set({ ...profile, localPasswordConfigured: true });
    }
  }

  private async recordPasswordChangedAt(firebaseUser: User): Promise<void> {
    const profileRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/users/${firebaseUser.uid}`);
    await setDoc(profileRef, { lastPasswordChangedAt: serverTimestamp() }, { merge: true });

    const profile = this.currentUser();
    if (profile?.uid === firebaseUser.uid) {
      this.currentUser.set({ ...profile, lastPasswordChangedAt: new Date() });
    }
  }

  private capturePendingGoogleCredential(error: any): boolean {
    const credential = (error?.credential ||
      (GoogleAuthProvider as any).credentialFromError?.(error) || null) as AuthCredential | null;
    const email = this.normalizeAuthEmail(error?.customData?.email || error?.email || '');
    if (!credential || !email.includes('@')) return false;

    this.pendingGoogleCredential = credential;
    this.pendingGoogleLinkEmail.set(email);
    return true;
  }

  private clearPendingGoogleLink(): void {
    this.pendingGoogleCredential = null;
    this.pendingGoogleLinkEmail.set(null);
  }

  private async validateCompletedGoogleLink(firebaseUser: User): Promise<void> {
    const googleProvider = firebaseUser.providerData.find(provider => provider.providerId === 'google.com');
    const googleEmail = this.normalizeAuthEmail(googleProvider?.email || '');
    const accountEmail = this.normalizeAuthEmail(firebaseUser.email || '');

    // The LIMS login ID remains the verified email. Do not silently attach a
    // different Google identity to an existing local account.
    if (!googleEmail || googleEmail !== accountEmail) {
      try {
        await unlink(firebaseUser, 'google.com');
      } catch (unlinkError) {
        console.error('[Auth] Could not roll back mismatched Google link:', unlinkError);
      }
      this.updateAuthProviderState(this.auth.currentUser || firebaseUser);
      throw this.createAuthError(
        'auth/google-email-mismatch',
        'Tài khoản Google phải dùng đúng email đăng nhập LIMS hiện tại.'
      );
    }

    this.updateAuthProviderState(firebaseUser);
    await this.markLocalPasswordConfigured(firebaseUser);
  }

  private googleLinkErrorMessage(error: any): string {
    const code = typeof error === 'string' ? error : error?.code;
    switch (code) {
      case 'auth/credential-already-in-use':
        return 'Tài khoản Google này đã liên kết với một tài khoản LIMS khác.';
      case 'auth/google-email-mismatch':
        return 'Email Google phải trùng với email đăng nhập đang dùng trong LIMS.';
      case 'auth/requires-recent-login':
        return 'Phiên đăng nhập đã cũ. Vui lòng đăng nhập lại rồi thử liên kết Google.';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Đã hủy liên kết Google.';
      default:
        return this.googleAuthErrorMessage(error);
    }
  }

  private revokeLocalAccess(): void {
    this.fb.invalidateUsersCache();
    this.googleDriveService.invalidateAccess();
    this.googleDriveService.forgetClientToken();
    this.deltaSync.destroyAll(true);
    void QcSpikeIndexedDb.purgeAllSafe();
  }

  async logout() {
    this.authGeneration++;
    this.profileGeneration++;
    this.fb.invalidateUsersCache();
    if (this.userUnsub) { this.userUnsub(); this.userUnsub = null; }
    this.stopRolesConfigListener();
    try {
        // Hủy listener và xóa mọi cache DeltaSync đã đăng ký trước khi đổi phiên.
        // Điều này ngăn dữ liệu của tài khoản trước xuất hiện trong phiên kế tiếp.
        this.deltaSync.destroyAll(true);
        void QcSpikeIndexedDb.purgeAllSafe();
    } catch (e) {
        console.warn('[Auth] Failed to destroy DeltaSync singletons:', e);
    }
    this.clearQrLoginCache(); // Security cleanup
    this.clearPendingGoogleLink();
    this.passwordSetupRequested.set(false);
    
    const isGoogle = this.isGoogleUser();
    const isSharedDevice = this.isSharedDevice();

    // Wait for Google OAuth logout / revocation before signOut or page navigation,
    // and defer any warning toast across full-page reloads on shared devices.
    try {
        await this.googleDriveService.clearSession({ deferToastOnReload: isSharedDevice });
    } catch (e) {
        console.warn('[Auth] Failed to clear Google Drive session on logout:', e);
    }

    // Xóa FCM token của thiết bị này để ngừng nhận thông báo đẩy
    const currentUser = this.currentUser();
    const currentToken = localStorage.getItem('lims_fcm_token');
    if (currentUser && currentToken) {
        try {
            const userRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/users/${currentUser.uid}`);
            await updateDoc(userRef, { fcmTokens: arrayRemove(currentToken) });
            localStorage.removeItem('lims_fcm_token');
        } catch(e) {
            console.warn('[Auth] Failed to remove FCM token on logout', e);
        }
    }

    await signOut(this.auth);

    if (isSharedDevice) {
        try {
            await this.fb.clearPersistentCacheForSharedDevice();
        } catch (e) {
            // Multi-tab browsers can briefly hold the IndexedDB lease. The
            // shared-mode bootstrap still uses memory cache, so the next LIMS
            // user cannot read stale documents through Firestore.
            console.warn('[Auth] Could not clear historical Firestore persistence:', e);
        }

        if (isGoogle) {
            // Đăng xuất hoàn toàn khỏi tài khoản Google trên trình duyệt.
            window.location.href = 'https://accounts.google.com/Logout';
        } else {
            window.location.replace('/');
        }
        return;
    }

    this.router.navigate(['/']);
  }

  private syncUser(firebaseUser: User) {
    if (this.auth.currentUser?.uid !== firebaseUser.uid) return;
    const generation = ++this.profileGeneration;
    const current = () => generation === this.profileGeneration && this.auth.currentUser?.uid === firebaseUser.uid;
    if (this.userUnsub) { this.userUnsub(); }
    this.rolesSessionActive = true;
    const userRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/users/${firebaseUser.uid}`);
    
    // Đồng bộ cấu hình nhóm quyền động
    this.syncRolesConfig().catch(err => {
        console.warn("[Auth] Failed to sync roles_config:", err);
    });
    
    this.userUnsub = onSnapshot(userRef, async (snap: any) => {
        if (!current()) return;
        try {
            if (snap.exists()) {
              const data = snap.data() as UserProfile & { accountAnonymizedAt?: unknown };
              if (data.accountAnonymizedAt != null) {
                this.revokeLocalAccess();
                await signOut(this.auth);
                return;
              }
              data.uid = firebaseUser.uid; // Ensure uid is present

              // Ensure we sync Google Avatar to Firestore so others can see it
              if (firebaseUser.photoURL && data.photoURL !== firebaseUser.photoURL) {
                  data.photoURL = firebaseUser.photoURL;
                  // Don't await here to avoid blocking UI sync, let it update in background
                  updateDoc(userRef, { photoURL: firebaseUser.photoURL }).catch((e: any) => console.error("Could not sync photoURL to Firestore", e));
              }

              // Race-condition guard: Firestore co the gui snapshot tu local cache truoc
              // khi server commit hoan tat (dac biet sau setLocalPassword). Neu truong
              // `localPasswordConfigured` dang duoc optimistic-set la true (boi
              // markLocalPasswordConfigured), khong cho phep snapshot cu ghi de ve false.
              const existingProfile = this.currentUser();
              if (
                existingProfile?.uid === firebaseUser.uid &&
                existingProfile.localPasswordConfigured === true &&
                data.localPasswordConfigured !== true
              ) {
                data.localPasswordConfigured = true;
              }

              const previous = this.getDeltaCacheScope();
              this.currentUser.set(data);
              if (existingProfile && previous !== this.getDeltaCacheScope()) this.revokeLocalAccess();
            } else {
              if (this.currentUserUid() === firebaseUser.uid) {
                this.revokeLocalAccess();
                await signOut(this.auth);
                return;
              }
              const newUser: UserProfile = {
                uid: firebaseUser.uid,
                email: firebaseUser.email || '',
                displayName: firebaseUser.displayName || 'User',
                role: 'pending',
                permissions: [],
                photoURL: firebaseUser.photoURL || '',
                localPasswordConfigured: !this.hasGoogleProvider() || this.hasPasswordProvider(),
                createdAt: serverTimestamp()
              };
              await setDoc(userRef, newUser);
              if (current()) this.currentUser.set(newUser);
            }
        } catch (e) {
            console.error("Error processing user sync:", e);
        } finally {
            if (current()) this.isAuthReady.set(true);
        }
    }, async (error: any) => {
        if (!current()) return;
        console.error("Error listening to user:", error);
        
        // Critical Fix: If we get a permission denied or listener is cancelled, 
        // we must completely log the user out of Firebase to prevent them from
        // getting stuck on the login page in a half-authenticated state.
        if (error.code === 'permission-denied') {
            console.warn("User access denied by Firestore Rules. Forcing logout.");
            localStorage.setItem('lims_logout_reason', 'permission-denied');
        }
        
        await this.logout(); // This will trigger onAuthStateChanged(null) and clean up state safely
    });
  }

  // --- QR LOGIN HANDSHAKE METHODS (Secure Redesign) ---
  // Luồng mới: Desktop tạo session qua /api/qr/create (Admin SDK),
  // Mobile gửi Firebase ID Token lên /api/qr/approve,
  // Desktop poll /api/qr/status và nhận customToken để đăng nhập.
  // Không có password nào được truyền giữa các thiết bị.

  // Desktop: lắng nghe kết quả từ polling API (không dùng Firestore client)
  // Placeholder - được xử lý hoàn toàn trong login.component.ts qua /api/qr/status

  // Desktop hủy session bằng capability chỉ có trong response create, không nằm trong QR.
  async deleteAuthSession(sessionId: string, pollToken: string): Promise<void> {
      const response = await fetch(`/api/qr/cancel?sessionId=${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          headers: { 'X-QR-Poll-Token': pollToken }
      });
      if (!response.ok && response.status !== 404) {
          throw new Error(`QR session cleanup failed with status ${response.status}`);
      }
  }

  // Placeholder - sẽ bị xoá sau khi mobile-qr-login.component.ts được cập nhật
  /** @deprecated Dùng /api/qr/approve thay thế. Sẽ xoá sau khi redesign hoàn tất. */
  async approveAuthSession(sessionId: string, _email: string, _encryptedPass: string, _deviceName: string) {
      console.warn('[Auth] approveAuthSession is deprecated. Use /api/qr/approve API endpoint.');
  }

  async verifyPassword(email: string, pass: string): Promise<boolean> {
      const authObj = getAuth(this.fb.app);
      if (authObj.currentUser) {
          const credential = EmailAuthProvider.credential(this.normalizeAuthEmail(email), pass);
          await reauthenticateWithCredential(authObj.currentUser, credential);
          return true;
      }
      return false;
  }

  /** Xoá bất kỳ dữ liệu QR login tạm nào còn sót trong localStorage. */
  clearQrLoginCache() {
      localStorage.removeItem('lims_qr_session');
  }

  isGoogleUser(): boolean {
      return this.hasGoogleProvider();
  }

  // --- Permission Checks ---

  // Quyền hạn thời gian thực được tính toán động (Dynamic RBAC)
  readonly userPermissions = computed(() =>
    resolveEffectiveUserPermissions(this.currentUser(), this.rolesConfig())
  );

  /** Phạm vi bảo mật dùng để tách cache DeltaSync theo đúng người dùng và quyền hiện tại. */
  getRequestScope(): string {
    return JSON.stringify([this.fb.APP_ID, this.authGeneration, this.getDeltaCacheScope()]);
  }

  getDeltaCacheScope(): string {
    return buildDeltaAuthScope(this.currentUser(), this.userPermissions());
  }
  
  hasPermission(perm: string): boolean {
    const perms = this.userPermissions();
    return perms.includes('*') || perms.includes(perm);
  }

  getPermissionName(permCode: string): string {
    return PERMISSION_NAMES[permCode] || permCode;
  }

  private syncRolesConfig(): Promise<void> {
    if (this.rolesUnsub) return Promise.resolve();
    if (this.rolesInitPromise) return this.rolesInitPromise;

    const generation = this.rolesListenerGeneration;
    const startPromise = (async () => {
      if (generation !== this.rolesListenerGeneration || !this.rolesSessionActive) return;

      const rolesRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/roles_config`);
      const unsubscribe = onSnapshot(rolesRef, (snap: any) => {
          if (generation !== this.rolesListenerGeneration || !this.rolesSessionActive) return;
          // The first server snapshot already tells us whether the collection is
          // empty. Reusing it avoids a separate getDocs(limit(1)) on every login.
          if (snap.empty && snap.metadata?.fromCache !== true) {
              this.initializeDefaultRolesFromEmptySnapshot();
          }
          const config: Record<string, string[]> = Object.create(null);
          snap.forEach((doc: any) => {
              const data = doc.data();
              config[doc.id] = Array.isArray(data['permissions']) ? data['permissions'].filter((value: unknown): value is string => typeof value === 'string') : [];
          });
          const previous = this.getDeltaCacheScope();
          this.rolesConfig.set(config);
          if (previous !== this.getDeltaCacheScope()) this.revokeLocalAccess();
      }, (err: any) => {
          if (generation !== this.rolesListenerGeneration || !this.rolesSessionActive) return;
          console.warn("[Auth] Failed to listen to roles_config:", err);
          if (err.code === 'permission-denied') void this.logout();
      });

      if (generation !== this.rolesListenerGeneration || !this.rolesSessionActive) {
          unsubscribe();
          return;
      }
      this.rolesUnsub = unsubscribe;
    })();

    const trackedPromise = startPromise.finally(() => {
      if (this.rolesInitPromise !== trackedPromise) return;
      this.rolesInitPromise = null;
      // A logout/login transition may have invalidated the in-flight start.
      if (this.rolesSessionActive && generation !== this.rolesListenerGeneration && !this.rolesUnsub) {
          void this.syncRolesConfig().catch(err => {
              console.warn("[Auth] Failed to resync roles_config:", err);
          });
      }
    });
    this.rolesInitPromise = trackedPromise;
    return trackedPromise;
  }

  private stopRolesConfigListener(): void {
    this.rolesSessionActive = false;
    this.rolesListenerGeneration++;
    if (this.rolesUnsub) {
        this.rolesUnsub();
        this.rolesUnsub = null;
    }
  }

  private initializeDefaultRolesFromEmptySnapshot(): void {
    if (this.rolesBootstrapPromise) return;
    const bootstrapPromise = (async () => {
      try {
            console.log("[Auth] roles_config is empty. Initializing default system roles...");
            const batch = writeBatch(this.fb.db);
            for (const [roleId, data] of Object.entries(DEFAULT_ROLES)) {
                const roleDocRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/roles_config/${roleId}`);
                batch.set(roleDocRef, data);
            }
            await batch.commit();
            console.log("[Auth] Successfully initialized default system roles.");
      } catch (e) {
        console.warn("[Auth] Failed to initialize default roles:", e);
      }
    })();
    this.rolesBootstrapPromise = bootstrapPromise;
    void bootstrapPromise.finally(() => {
      if (this.rolesBootstrapPromise === bootstrapPromise) this.rolesBootstrapPromise = null;
    });
  }

  canApprove(): boolean { return this.hasPermission(PERMISSIONS.SOP_APPROVE); }
  canApproveStandards(): boolean { return this.hasPermission(PERMISSIONS.STANDARD_APPROVE); }
  canViewStandardLogs(): boolean { return this.hasPermission(PERMISSIONS.STANDARD_LOG_VIEW); }
  canDeleteStandardLogs(): boolean {
    return !this.isStandardsAccount() && (this.hasPermission(PERMISSIONS.STANDARD_LOG_DELETE) || this.hasPermission(PERMISSIONS.STANDARD_EDIT));
  }

  /** Firebase ID token dùng cho các API server-side cần xác thực. */
  async getIdToken(forceRefresh = false): Promise<string | null> {
    return this.auth.currentUser?.getIdToken(forceRefresh) ?? null;
  }
  canEditInventory(): boolean { return this.hasPermission(PERMISSIONS.INVENTORY_EDIT); }
  canViewInventory(): boolean { return this.hasPermission(PERMISSIONS.INVENTORY_VIEW); }
  canEditSop(): boolean { return this.hasPermission(PERMISSIONS.SOP_EDIT); }
  canViewSop(): boolean { return this.hasPermission(PERMISSIONS.SOP_VIEW); }
  canEditRecipes(): boolean { return this.hasPermission(PERMISSIONS.RECIPE_EDIT); }
  canViewRecipes(): boolean { return this.hasPermission(PERMISSIONS.RECIPE_VIEW); }
  canEditStandards(): boolean { return this.hasPermission(PERMISSIONS.STANDARD_EDIT); }
  canAssignStandards(): boolean { return this.hasPermission(PERMISSIONS.STANDARD_EDIT) || this.hasPermission(PERMISSIONS.STANDARD_APPROVE); }
  /**
   * Approving and handing over are one step. Staff may do it with the edit or the
   * approve permission; a standards-only account needs the approve permission.
   */
  canHandOverStandards(): boolean {
    return this.isStandardsAccount() ? this.canApproveStandards() : this.canAssignStandards();
  }
  /** A standards-only account may not hand a standard over to itself. */
  canHandOverStandardTo(recipientUid: string | null | undefined): boolean {
    return this.canHandOverStandards() && !(this.isStandardsAccount() && recipientUid === this.currentUserUid());
  }
  canViewStandards(): boolean { return this.hasPermission(PERMISSIONS.STANDARD_VIEW); }
  canViewStandardAudit(): boolean { return this.hasPermission(PERMISSIONS.STANDARD_AUDIT_VIEW); }
  /**
   * UI-only mode marker for accounts explicitly assigned the Audit permission.
   * Managers keep the normal full module because `hasPermission` intentionally
   * treats the manager wildcard as all permissions.
   */
  isStandardAuditMode(): boolean {
    const user = this.currentUser();
    return !isManagerProfile(user) && this.canViewStandardAudit();
  }
  canViewReports(): boolean { return this.hasPermission(PERMISSIONS.REPORT_VIEW); }
  canManageDutySchedule(): boolean { return this.hasPermission(PERMISSIONS.DUTY_MANAGE); }
  canManageSystem(): boolean { return this.hasPermission(PERMISSIONS.USER_MANAGE); }
  /** Chạy Smart Batch (lập và vận hành mẻ tiêu hao kho thực tế) */
  canRunBatch(): boolean { return this.hasPermission(PERMISSIONS.BATCH_RUN); }
}
