import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AppButtonComponent,
  AppEmptyStateComponent,
  AppPageHeaderComponent,
} from '../../shared/components/ui';
import { ResultExplorerFacade } from './result-explorer.facade';
import { ExplorerToolbarComponent } from './components/explorer-toolbar.component';
import { ExplorerListPaneComponent } from './components/explorer-list-pane.component';
import { ExplorerDetailPaneComponent } from './components/explorer-detail-pane.component';

@Component({
  selector: 'app-result-explorer-page',
  standalone: true,
  imports: [
    CommonModule,
    AppPageHeaderComponent,
    AppButtonComponent,
    AppEmptyStateComponent,
    ExplorerToolbarComponent,
    ExplorerListPaneComponent,
    ExplorerDetailPaneComponent,
  ],
  providers: [ResultExplorerFacade],
  templateUrl: './result-explorer-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:offline)': 'facade.setOffline(true)',
    '(window:online)': 'facade.setOffline(false)',
  },
})
export class ResultExplorerPageComponent {
  readonly facade = inject(ResultExplorerFacade, { optional: true }) ?? new ResultExplorerFacade();
}
