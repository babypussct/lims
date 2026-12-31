import '@angular/compiler';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Injector, runInInjectionContext } from '@angular/core';
import { Route, Router } from '@angular/router';
import { routes } from '../../app.routes';
import { isStandardsAccountUrl } from '../auth/standards-account-routes';
import { appBrandFor } from '../layout/app-brand';
import { NAVIGATION_GROUPS, canAccessNavigationTarget, canAccessRouteSegment, navigationGroupsFor } from '../layout/navigation.config';
import { AuthService } from '../services/auth.service';
import { permissionGuard } from './permission.guard';
import { standardsAccountGuard } from './standards-account.guard';

const OPEN = [
  'standards', 'standards/:id', 'standard-requests', 'standard-stocktake', 'standard-usage', 'settings', 'traceability', 'traceability/:id',
  'mobile-login', '403', 'privacy-policy', 'terms-of-service', 'changelog', 'help',
];

function visit(url: string, standardsAccount: boolean) {
  const injector = Injector.create({ providers: [
    { provide: AuthService, useValue: { isStandardsAccount: () => standardsAccount } },
    { provide: Router, useValue: { parseUrl: (target: string) => target } },
  ] });
  return runInInjectionContext(injector, () => standardsAccountGuard({} as never, { url } as never));
}

test('every page is guarded, so a page without its own permission is not a way in', () => {
  const pages = routes.filter((route: Route) => route.redirectTo === undefined);
  assert.ok(pages.length > 25);
  for (const route of pages) {
    const guards = route.canActivate ?? [];
    assert.ok(guards.includes(standardsAccountGuard) || guards.includes(permissionGuard), `/${route.path}`);
    if (route.children) assert.ok(route.canActivateChild?.includes(standardsAccountGuard), `/${route.path}/*`);
    for (const child of route.children ?? []) assert.ok(!child.children, `/${route.path}/${child.path} needs its own guard`);
  }
});

test('only the listed pages open; every other top-level page returns to the standards list', () => {
  for (const route of routes) {
    if (route.redirectTo !== undefined || !route.path) continue;
    const url = `/${route.path.replace(/:\w+/g, 'x')}`;
    // The settings shell itself holds nothing; its children are checked below.
    if (route.path === 'settings') continue;
    const open = OPEN.includes(route.path) || route.path.startsWith('help');
    assert.equal(visit(url, true), open ? true : '/standards', url);
    assert.equal(visit(url, false), true, url);
  }
  assert.equal(visit('/settings/account/profile?tab=1', true), true);
  for (const url of ['/settings/access/users', '/settings/data/backups', '/settings', '/', '/dashboard', '/standards-export']) {
    assert.equal(visit(url, true), '/standards', url);
  }
  assert.equal(isStandardsAccountUrl('/standards/abc#coa'), true);
});

test('menus hide what the account cannot open, including entries that ask for no permission', () => {
  const granted = ['standard_view', 'standard_request', 'standard_edit', 'standard_log_view'];
  const context = { isAdmin: false, isStandardAuditMode: false, isStandardsAccount: true, hasPermission: (permission: string) => granted.includes(permission) };
  const visible = NAVIGATION_GROUPS.flatMap(group => group.items)
    .filter(item => canAccessNavigationTarget(item.access, item.denyStandardAuditMode, context));
  assert.ok(visible.length >= 3);
  for (const item of visible) assert.ok(isStandardsAccountUrl(`/${item.path}`), item.path);
  for (const segment of ['dashboard', 'overview', 'duty-stats', 'documents', 'prep', 'inventory', 'a-page-added-later']) {
    assert.equal(canAccessRouteSegment(segment, context), false, segment);
  }
  assert.equal(canAccessRouteSegment('/dashboard', { ...context, isStandardsAccount: false }), true);
});

test('the standards menu is complete, opens only allowed pages and follows each permission', () => {
  const menu = (granted: string[]) => navigationGroupsFor(true).flatMap(group => group.items)
    .filter(item => canAccessNavigationTarget(item.access, item.denyStandardAuditMode,
      { isAdmin: false, isStandardAuditMode: false, isStandardsAccount: true, hasPermission: permission => granted.includes(permission) }))
    .map(item => item.path);
  assert.deepEqual(menu(['standard_view']), ['standards']);
  assert.deepEqual(menu(['standard_view', 'standard_request']), ['standards', 'standard-requests']);
  assert.deepEqual(menu(['standard_view', 'standard_edit', 'standard_log_view']), ['standards', 'standard-requests', 'standard-stocktake', 'standard-usage']);
  for (const item of navigationGroupsFor(true).flatMap(group => group.items)) assert.ok(isStandardsAccountUrl(`/${item.path}`));
  assert.ok(isStandardsAccountUrl(appBrandFor(true).home));
  assert.equal(navigationGroupsFor(false), NAVIGATION_GROUPS);
});
