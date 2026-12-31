import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ToastService } from './toast.service';
import { AuthService } from './auth.service';
import { StateService } from './state.service';
import { parseGs1Data } from '../../shared/utils/gs1-parser';
import { readStandardQrId } from '../../shared/utils/standard-qr';
import { getTraceabilitySearchCandidate } from '../../shared/utils/traceability-lookup';

interface QrCaptureSession {
  id: number;
  onResult: (rawValue: string) => void;
  onCancel?: () => void;
}

@Injectable({ providedIn: 'root' })
export class QrGlobalService {
  private router: Router = inject(Router);
  private toast = inject(ToastService);
  private state = inject(StateService);
  private auth = inject(AuthService);

  // State visibility of the scanner overlay
  isScanning = signal<boolean>(false);

  // State for GS1 scanned data to show in modal
  scannedGs1Data = signal<any>(null);

  // One-shot capture callback for Guided Launchers / Wizards.
  private activeCaptureSession: QrCaptureSession | null = null;
  private nextCaptureSessionId = 1;

  startScan() {
    this.clearCaptureSession(false);
    this.isScanning.set(true);
  }

  /**
   * Opens the global scanner in one-shot capture mode for a caller/wizard.
   * Returns a cleanup function that cancels this session safely on destroy
   * without affecting subsequent scans.
   */
  startScanForCapture(
    onResult: (rawValue: string) => void,
    onCancel?: () => void
  ): () => void {
    this.clearCaptureSession(true);
    const id = this.nextCaptureSessionId++;
    this.activeCaptureSession = { id, onResult, onCancel };
    this.isScanning.set(true);

    return () => {
      if (this.activeCaptureSession?.id === id) {
        this.activeCaptureSession = null;
        this.isScanning.set(false);
      }
    };
  }

  stopScan() {
    this.isScanning.set(false);
    this.clearCaptureSession(true);
  }

  private clearCaptureSession(notifyCancel: boolean) {
    const session = this.activeCaptureSession;
    this.activeCaptureSession = null;
    if (notifyCancel && session?.onCancel) {
      session.onCancel();
    }
  }

  /**
   * Central Logic to handle scanned codes
   */
  handleResult(rawValue: string) {
    if (!rawValue) return;

    const captureSession = this.activeCaptureSession;
    if (captureSession) {
      this.activeCaptureSession = null;
      this.isScanning.set(false);
      captureSession.onResult(rawValue);
      return;
    }

    // 1. Close scanner immediately
    this.stopScan();

    // 2. Clean & Parse
    let code = rawValue.trim();

    // Handle URL format (e.g. from printed QR containing full URL)
    if (code.includes('http') || code.includes('://')) {
        try {
            // Support: domain/#/traceability/ID
            if (code.includes('#/traceability/')) {
                code = code.split('#/traceability/')[1].split('?')[0].split('/')[0];
            }
            // Support: ?id=ID
            else if (code.includes('id=')) {
                code = new URL(code).searchParams.get('id') || code;
            }
        } catch (e) { console.warn("URL Parse Error", e); }
    }

    const cleanCode = code.toUpperCase();

    // 2.5. Check for auth QR TRƯỚC GS1 và toast (không hiển thị toast cho QR login)
    // CASE A2: QR Login mới — format: LIMS_QR|sessionId|nonce (case-sensitive!)
    if (rawValue.trimStart().startsWith('LIMS_QR|')) {
        this.router.navigate(['/mobile-login'], { queryParams: { qr: rawValue.trim() } });
        return;
    }
    // CASE A: Auth Handshake (Mobile Login) — format cũ
    if (cleanCode.startsWith('SESS_')) {
        this.router.navigate(['/mobile-login'], { queryParams: { qr: code } });
        return;
    }

    // Printed traceability URLs select their module explicitly, including 20-character worksheet IDs.
    if (/(?:#\/|\/)traceability\//i.test(rawValue)) {
        const candidate = getTraceabilitySearchCandidate(rawValue);
        if (candidate) {
            this.router.navigate(['/traceability', candidate.code]);
            return;
        }
    }

    // QR on a printed standard label: open that exact vial.
    const standardId = readStandardQrId(rawValue);
    if (standardId) {
        this.router.navigate(['/standards', standardId]);
        return;
    }

    // 2.6. Check for GS1 Data Matrix (Merck, etc.)
    const gs1Data = parseGs1Data(cleanCode);
    if (gs1Data.isGs1 && this.auth.isStandardsAccount()) {
        // The GS1 window works on the chemical store; here the lot number finds the standard.
        if (gs1Data.lotNumber) {
            this.router.navigate(['/standards'], { queryParams: { search: gs1Data.lotNumber } });
        } else {
            this.toast.show('Mã vạch này không có số lô để tìm chất chuẩn.', 'warning');
        }
        return;
    }
    if (gs1Data.isGs1) {
        if (gs1Data.error) {
            this.toast.show(`Lỗi GS1: ${gs1Data.error}`, 'error');
        } else {
            this.toast.show(`Nhận diện GS1: GTIN ${gs1Data.gtin}, Lô ${gs1Data.lotNumber || 'N/A'}`, 'success');
        }
        console.log('Parsed GS1 Data:', gs1Data);
        this.scannedGs1Data.set(gs1Data);
        return;
    }

    this.toast.show(`Đang xử lý: ${cleanCode}`, 'info');

    // 3. Smart Routing Strategy
    if (this.auth.isStandardsAccount()) {
        this.routeStandardsAccountCode(cleanCode, code);
        return;
    }

    // CASE B: Traceability (Requests, Logs, Print Jobs)
    if (cleanCode.startsWith('TRC-') || cleanCode.startsWith('REQ-') || cleanCode.startsWith('LOG-') || cleanCode.toLowerCase().startsWith('log_')) {
        this.router.navigate(['/traceability', code]); // Keep original case for ID
        return;
    }

    // CASE C: Inventory Item
    if (cleanCode.startsWith('INV-') || cleanCode.startsWith('CH-')) {
        this.router.navigate(['/inventory'], { queryParams: { search: code } });
        return;
    }

    // CASE D: Reference Standard
    if (cleanCode.startsWith('STD-')) {
        this.router.navigate(['/standards'], { queryParams: { search: code } });
        return;
    }

    // CASE E: SOP / Procedure
    if (cleanCode.startsWith('SOP-')) {
        // Option 1: Open Calculator with this SOP selected (if ID matches)
        // Option 2: Search in Library
        // We'll search in library for flexibility
        this.router.navigate(['/calculator'], { queryParams: { search: code } });
        return;
    }

    // CASE F: Recipe
    if (cleanCode.startsWith('RCP-')) {
        this.router.navigate(['/settings/recipes'], { queryParams: { search: code } });
        return;
    }

    // CASE G: User Config
    if (cleanCode.startsWith('USR-')) {
        this.router.navigate(['/settings/account/profile']);
        return;
    }

    // CASE H: Firestore ID (Mã mẻ / Batch ID tự động của Firestore)
    // Nhận diện chuỗi chính xác 20 ký tự alphanumeric
    const firestoreIdRegex = /^[a-zA-Z0-9]{20}$/;
    if (firestoreIdRegex.test(code)) {
        this.router.navigate(['/results-view', code]);
        return;
    }

    // CASE I: Fallback (Default Search in Inventory)
    // If it looks like a number or generic string, try inventory
    this.router.navigate(['/inventory'], { queryParams: { search: code } });
  }

  /** A standards-only account has no laboratory pages, so any other code is looked up as a standard. */
  private routeStandardsAccountCode(cleanCode: string, code: string) {
    if (/^(?:TRC-|REQ-|LOG-|LOG_)/.test(cleanCode) || /^[A-Z0-9]{20}$/.test(cleanCode)) {
        this.router.navigate(['/traceability', code]);
    } else if (/^(?:INV-|CH-|SOP-|RCP-)/.test(cleanCode)) {
        this.toast.show('Mã này không phải mã chất chuẩn.', 'warning');
    } else {
        this.router.navigate(['/standards'], { queryParams: { search: code } });
    }
  }
}
