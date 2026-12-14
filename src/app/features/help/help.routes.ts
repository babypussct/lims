import type { Routes } from '@angular/router';

export const HELP_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/help-center.component').then((m) => m.HelpCenterComponent),
  },
  {
    path: 'danh-muc/:categorySlug',
    loadComponent: () =>
      import('./pages/help-category.component').then((m) => m.HelpCategoryComponent),
  },
  {
    path: 'bai-viet/:slug',
    loadComponent: () =>
      import('./pages/help-article.component').then((m) => m.HelpArticleComponent),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
