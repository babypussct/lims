/**
 * Pages a standards-only account may open. This is an allowlist on purpose: a
 * page added later stays closed to these accounts until it is listed here.
 */
export const STANDARDS_ACCOUNT_HOME = '/standards';

const STANDARDS_ACCOUNT_PAGES: readonly string[] = [
  'standards', 'standard-requests', 'standard-stocktake', 'standard-usage',
  // Public pages and the account's own sign-in tools.
  'traceability', 'mobile-login', '403', 'privacy-policy', 'terms-of-service', 'changelog', 'help',
];

export function isStandardsAccountUrl(url: string): boolean {
  const [page, section] = url.split(/[?#]/)[0].split('/').filter(Boolean);
  if (page === 'settings') return section === 'account';
  return !!page && STANDARDS_ACCOUNT_PAGES.includes(page);
}
