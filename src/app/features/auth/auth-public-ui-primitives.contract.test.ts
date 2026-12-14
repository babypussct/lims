import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

describe('auth/public shared UI primitive integration', () => {
  it('uses the shared button for the forbidden-page recovery action', () => {
    const source = read('./forbidden.component.ts');
    assert.match(source, /AppButtonComponent/);
    assert.match(source, /<app-button\b[^>]*\[fullWidth\]="true"/);
    assert.match(source, /title|Chưa có quyền truy cập/);
    assert.doesNotMatch(source, /fa-times/);
  });

  it('uses shared page headers and buttons for public policy pages', () => {
    for (const file of ['../public/privacy-policy.component.ts', '../public/terms-of-service.component.ts', '../public/changelog.component.ts']) {
      const source = read(file);
      assert.match(source, /AppButtonComponent/);
      assert.match(source, /AppPageHeaderComponent/);
      assert.match(source, /<app-page-header\b/);
      assert.match(source, /pageHeaderActions/);
      assert.match(source, /<app-button\b/);

      // Public two-layer shell and borderless page header contract
      assert.match(source, /p-4 md:p-6/);
      assert.match(source, /max-w-5xl/);
      assert.doesNotMatch(source, /<app-page-header[^>]*border/);
      assert.doesNotMatch(source, /<app-page-header[^>]*shadow/);
    }

    const appComponent = read('../../app.component.ts');
    assert.match(appComponent, /data-public-scroll-owner/);
  });

  it('keeps the mobile QR scanner dark-mode safe while using shared confirmation actions', () => {
    const source = read('./mobile-qr-login.component.ts');
    assert.match(source, /AppButtonComponent/);
    assert.match(source, /dark:bg-slate-950/);
    assert.match(source, /<app-button\b[^>]*\(click\)="approve\(\)"/);
    assert.match(source, /<app-button\b[^>]*\(click\)="cancel\(\)"/);
  });

  it('guards the QR scanner lifecycle against async destroy races and duplicate reader ids', () => {
    const source = read('../../shared/components/qr-scanner/qr-scanner.component.ts');

    assert.match(source, /\[id\]="readerId"/);
    assert.doesNotMatch(source, /id="reader"/);
    assert.match(source, /private destroyed = false/);
    assert.match(source, /this\.destroyed = true/);
    assert.match(source, /const qrLib = await ensureHtml5Qrcode\(\);\s*if \(this\.destroyed\) return;/s);
    assert.match(source, /await this\.html5QrCode\.start\([\s\S]*?this\.isScanning = true;\s*if \(this\.destroyed\)/);
    assert.match(source, /if \(this\.destroyed\) return;\s*console\.error\("Camera Error:/);
  });

  it('uses a single unified segmented control (radiogroup) for device mode in login', () => {
    const source = read('./login.component.ts');

    // Contract: Encapsulated into a single ng-template and rendered at one shared outlet after both login panels
    assert.match(source, /<ng-template\s+#deviceModeSwitch>/, 'Login must declare reusable <ng-template #deviceModeSwitch>');
    const outletMatches = source.match(/ngTemplateOutlet="deviceModeSwitch"/g);
    assert.equal(outletMatches?.length, 1, 'Google and password share one device selector');

    for (const action of ['loginGoogle()', 'login()']) {
      const button = source.indexOf('(click)="' + action + '"');
      assert.ok(button > 0 && button < source.indexOf('ngTemplateOutlet="deviceModeSwitch"'));
    }

    // Contract: Exactly one radiogroup instance and no boolean switch role
    const radiogroupMatches = source.match(/role="radiogroup"/g);
    assert.equal(radiogroupMatches?.length, 1, 'Login should contain exactly 1 radiogroup instance');
    assert.doesNotMatch(source, /role="switch"/, 'Device mode must not use switch role');

    // Contract: The thumb must have a real width and align to the track padding.
    assert.match(source, /device-mode-thumb/);
    assert.match(source, /width:\s*calc\(50%\s*-\s*0\.5rem\)/);
    assert.match(source, /translateX\(100%\)/);
    assert.doesNotMatch(source, /calc\(50%-/);
    assert.match(source, /device-mode-option-label/);
    assert.match(source, /@media\s*\(max-width:\s*360px\)/);
    assert.doesNotMatch(source, /<span class="truncate tracking-tight">/);

    // Contract: Distinct icons for shared vs personal
    assert.match(source, /fa-users\b/);
    assert.match(source, /fa-user-lock\b/);

    // Contract: Exactly 1 session-help id (no duplicate HTML ids)
    const helpIdMatches = source.match(/id="session-help"/g);
    assert.equal(helpIdMatches?.length, 1, 'Login must have at most 1 element with id="session-help"');

    // Contract: Uses authoritative selectDeviceMode API without legacy toggle duplication
    assert.match(source, /selectDeviceMode\(/);
    assert.doesNotMatch(source, /toggleSharedDevice\(/);
    assert.doesNotMatch(source, /toggleRememberSession\(/);
  });

  it('groups legal links, help, attribution and the unmodified release version in one footer', () => {
    const source = read('./login.component.ts');
    const footer = source.match(/<footer\b[\s\S]*?<\/footer>/g) ?? [];
    assert.equal(footer.length, 1);
    for (const item of ['/privacy-policy', '/terms-of-service', 'routerLink="/help"', 'Hướng dẫn sử dụng', 'Otada', 'Sử dụng nội bộ', 'state.systemVersion()']) {
      assert.ok(footer[0].includes(item), item);
    }
    assert.match(footer[0], /hidden sm:inline[^>]*aria-hidden="true"/);
    assert.doesNotMatch(source, /id="user-guide"/, 'Login footer should navigate directly to /help instead of rendering a temporary inline guide modal');
    assert.doesNotMatch(source, /@HostListener\('document:keydown\.escape'\)/, 'Modal Escape handling belongs to AppModalShell');
  });

  it('keeps the login Bento portal synced with Soft UI and constrained to the mobile viewport without horizontal clipping', () => {
    const source = read('./login.component.ts');

    assert.match(source, /bg-\[var\(--soft-ui-app-bg\)\]/);
    assert.match(source, /soft-ui-panel/);
    assert.match(source, /bg-gradient-soft/);
    assert.match(source, /w-\[calc\(100vw-2rem\)\]\s+sm:w-full\s+min-w-0\s+max-w-\[440px\]\s+lg:max-w-\[960px\]/);
    assert.match(source, /grid\s+grid-cols-1\s+lg:grid-cols-12/);
    assert.match(source, /w-full\s+min-w-0\s+max-w-full[^\n]*p-5\s+sm:p-8/);
    assert.match(source, /w-full\s+min-w-0\s+overflow-hidden[^\n]*shadow-inner[^\n]*h-10/);
    assert.match(source, /role="radiogroup"[\s\S]*?w-full\s+min-w-0\s+overflow-hidden/);

    const tabButtons = source.match(/class="flex-1 min-w-0 py-1\.5 text-center text-xs font-bold/g);
    assert.equal(tabButtons?.length, 2, 'Both login tabs must be allowed to shrink on narrow screens');
  });

  it('enforces refined login copy, accurate mobile/desktop session policy, unified QR states, and keyboard accessibility', () => {
    const source = read('./login.component.ts');

    // Consistent Vietnamese device terminology & accurate mobile/desktop idle policy
    assert.match(source, /Thiết bị đăng nhập/);
    assert.match(source, /Máy dùng chung/);
    assert.match(source, /Máy cá nhân/);
    assert.match(source, /30 phút không hoạt động/);
    assert.match(source, /Hãy đăng xuất sau khi sử dụng thiết bị dùng chung/);
    assert.match(source, /isMobileIdleExempt/);
    assert.doesNotMatch(source, /TỰ THOÁT|30P|ISO 17025|1 chạm/);

    // QR is a single on-demand card outside the two sign-in tabs.
    assert.doesNotMatch(source, /login-tab-qr|switchMode\('qr'\)/);
    assert.equal(source.split('<canvas #qrCanvas').length - 1, 1);
    assert.match(source, /lg:col-span-5[\s\S]*@if \(qrOpen\(\)\)[\s\S]*#qrCanvas[\s\S]*Hiển thị mã QR/);
    assert.equal(source.split('(click)="toggleQr()"').length - 1, 1);
    assert.match(source, /clearTimeout.*this.qrStartTimer/);
    assert.match(source, /type QrSessionStatus = 'creating' \| 'waiting' \| 'scanned' \| 'approved' \| 'expired' \| 'error'/);
    assert.match(source, /readonly qrViewState = computed/);

    // Accessible tablist/tab/tabpanel semantics and keyboard-accessible password toggle
    assert.match(source, /role="tablist"/);
    assert.match(source, /role="tab"/);
    assert.match(source, /role="tabpanel"/);
    assert.match(source, /handleModeKeyNav\(/);
    assert.doesNotMatch(source, /showPassword\.set\(!showPassword\(\)\)[^>]*tabindex="-1"/);

    // Exactly one PWA install prompt mounted in the login portal
    const pwaPromptMatches = source.match(/<app-pwa-install-prompt><\/app-pwa-install-prompt>/g);
    assert.equal(pwaPromptMatches?.length, 1, 'Login should mount a single <app-pwa-install-prompt> instance');
  });
});
