import { inject } from '@angular/core';
import { CanActivateFn, Route, Router, Routes, UrlTree } from '@angular/router';
import { STANDARDS_ACCOUNT_HOME, isStandardsAccountUrl } from '../auth/standards-account-routes';
import { AuthService } from '../services/auth.service';
import { permissionGuard } from './permission.guard';

/** Sends a standards-only account back to its home page from anywhere outside the allowlist. */
export const standardsAccountGuard: CanActivateFn = (_route, state): true | UrlTree =>
  inject(AuthService).isStandardsAccount() && !isStandardsAccountUrl(state.url)
    ? inject(Router).parseUrl(STANDARDS_ACCOUNT_HOME)
    : true;

/**
 * Covers every page, including those that ask for no permission. Routes that use
 * `permissionGuard` are skipped because that guard applies the same check itself.
 * Nested pages are covered from their parent, on every move between them.
 */
export function withStandardsAccountGuard(routes: Routes): Routes {
  return routes.map((route): Route => {
    if (route.redirectTo !== undefined) return route;
    const guards = route.canActivate ?? [];
    return {
      ...route,
      ...(guards.includes(permissionGuard) ? {} : { canActivate: [standardsAccountGuard, ...guards] }),
      ...(route.children ? { canActivateChild: [standardsAccountGuard, ...(route.canActivateChild ?? [])] } : {}),
    };
  });
}
