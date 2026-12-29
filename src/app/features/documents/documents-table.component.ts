import { ChangeDetectionStrategy, Component, effect, inject, input, output, untracked } from '@angular/core';
import { AgGridAngular } from 'ag-grid-angular';
import {
  AllCommunityModule,
  CellDoubleClickedEvent,
  CellKeyDownEvent,
  ColDef,
  FullWidthCellKeyDownEvent,
  GetRowIdParams,
  GridApi,
  GridReadyEvent,
  ICellRendererParams,
  ModuleRegistry,
  PostSortRowsParams,
  SortChangedEvent,
  themeBalham,
} from 'ag-grid-community';
import { StateService } from '../../core/services/state.service';
import { DriveItem, isDriveFolder } from './document-viewer.models';
import { documentIcon, formatDocumentDate, formatDocumentSize } from './document-viewer.utils';
import { DocumentsBrowserStore } from './documents-browser.store';

ModuleRegistry.registerModules([AllCommunityModule]);

const ACTION_BUTTON_CLASS = 'w-7 h-7 rounded-md text-slate-400 hover:bg-fuchsia-100 hover:text-fuchsia-600 dark:hover:bg-fuchsia-900/40 dark:hover:text-fuchsia-300 transition-colors flex items-center justify-center';
const LOCKED_COLUMN = { sortable: false, filter: false, resizable: false, suppressMovable: true } as const;

/** Desktop list. Loaded on demand because the grid library is large. */
@Component({
  selector: 'app-documents-table',
  standalone: true,
  imports: [AgGridAngular],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="h-full min-h-0" [attr.data-ag-theme-mode]="state.darkMode() ? 'dark' : 'light'">
      <ag-grid-angular
        class="w-full h-full block"
        [theme]="gridTheme"
        [rowData]="items()"
        [columnDefs]="columnDefs"
        [defaultColDef]="defaultColDef"
        [rowHeight]="rowHeight()"
        [headerHeight]="38"
        [loading]="store.showSkeleton()"
        [rowSelection]="rowSelection"
        [getRowId]="getRowId"
        [postSortRows]="postSortRows"
        [animateRows]="false"
        [suppressCellFocus]="false"
        [ensureDomOrder]="true"
        (gridReady)="onGridReady($event)"
        (sortChanged)="onSortChanged($event)"
        (cellDoubleClicked)="onCellDoubleClicked($event)"
        (cellKeyDown)="onCellKeyDown($event)"
        (bodyScroll)="onBodyScroll()"
        (rowDataUpdated)="restoreScroll()">
      </ag-grid-angular>
    </div>
  `,
  styles: [`
    :host { display: block; height: 100%; min-height: 0; }
    :host ::ng-deep .ag-root-wrapper {
      border: 0;
      border-radius: 0;
    }
    :host ::ng-deep .ag-header-cell-label {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    :host ::ng-deep .ag-cell {
      display: flex;
      align-items: center;
      border-right: 1px solid color-mix(in srgb, var(--ag-border-color) 65%, transparent);
    }
    :host ::ng-deep .ag-row {
      cursor: default;
    }
    :host ::ng-deep .ag-row:hover .documents-grid-name {
      color: #c026d3;
    }
    :host ::ng-deep .ag-row-selected::before {
      background-color: color-mix(in srgb, #c026d3 10%, transparent);
    }
    :host ::ng-deep .documents-grid-row-number {
      justify-content: center;
      color: #94a3b8;
      font-variant-numeric: tabular-nums;
    }
    :host ::ng-deep .documents-grid-type,
    :host ::ng-deep .documents-grid-actions {
      justify-content: center;
    }
    :host ::ng-deep .documents-grid-name {
      font-size: 13px;
      font-weight: 650;
    }
    :host ::ng-deep .documents-grid-meta {
      color: #64748b;
      font-variant-numeric: tabular-nums;
    }
    :host-context(.dark) ::ng-deep .documents-grid-meta {
      color: #94a3b8;
    }
  `],
})
export class DocumentsTableComponent {
  readonly store = inject(DocumentsBrowserStore);
  readonly state = inject(StateService);

  readonly items = input.required<DriveItem[]>();
  readonly opened = output<DriveItem>();
  readonly downloadRequested = output<DriveItem>();
  readonly searchRequested = output<void>();

  readonly gridTheme = themeBalham
    .withParams({
      accentColor: '#c026d3',
      backgroundColor: '#ffffff',
      foregroundColor: '#334155',
      borderColor: '#e2e8f0',
      headerBackgroundColor: '#f8fafc',
      headerTextColor: '#64748b',
      oddRowBackgroundColor: '#fafafa',
      fontFamily: 'inherit',
      fontSize: 12,
      spacing: 4,
    }, 'light')
    .withParams({
      accentColor: '#e879f9',
      backgroundColor: '#1e293b',
      foregroundColor: '#e2e8f0',
      borderColor: '#334155',
      headerBackgroundColor: '#0f172a',
      headerTextColor: '#94a3b8',
      oddRowBackgroundColor: '#1b2637',
      fontFamily: 'inherit',
      fontSize: 12,
      spacing: 4,
    }, 'dark');

  readonly defaultColDef: ColDef<DriveItem> = { sortable: true, filter: true, resizable: true, minWidth: 90 };
  readonly rowSelection = { mode: 'singleRow' as const, checkboxes: false, enableClickSelection: true };
  readonly getRowId = (params: GetRowIdParams<DriveItem>) => params.data.id;
  readonly postSortRows = (params: PostSortRowsParams<DriveItem>) => {
    params.nodes.sort((left, right) => Number(isDriveFolder(right.data)) - Number(isDriveFolder(left.data)));
  };

  readonly columnDefs: ColDef<DriveItem>[] = [
    {
      ...LOCKED_COLUMN,
      headerName: '#',
      colId: 'rowNumber',
      width: 54,
      minWidth: 54,
      maxWidth: 54,
      pinned: 'left',
      valueGetter: params => (params.node?.rowIndex ?? 0) + 1,
      cellClass: 'documents-grid-row-number',
    },
    {
      headerName: 'Loại',
      colId: 'fileType',
      width: 70,
      minWidth: 70,
      maxWidth: 85,
      pinned: 'left',
      sortable: false,
      filter: false,
      suppressMovable: true,
      cellRenderer: (params: ICellRendererParams<DriveItem>) => params.data ? createIcon(documentIcon(params.data)) : '',
      cellClass: 'documents-grid-type',
    },
    {
      headerName: 'Tên tài liệu',
      field: 'name',
      colId: 'name',
      flex: 1,
      minWidth: 260,
      tooltipField: 'name',
      cellClass: 'documents-grid-name',
    },
    {
      headerName: 'Kích thước',
      field: 'size',
      colId: 'size',
      width: 130,
      minWidth: 110,
      comparator: (left, right) => (parseInt(left || '0', 10) || 0) - (parseInt(right || '0', 10) || 0),
      valueFormatter: params => formatDocumentSize(params.value, isDriveFolder(params.data)),
      cellClass: 'documents-grid-meta',
    },
    {
      headerName: 'Ngày cập nhật',
      field: 'modifiedTime',
      colId: 'modifiedTime',
      width: 180,
      minWidth: 150,
      valueFormatter: params => formatDocumentDate(params.value),
      cellClass: 'documents-grid-meta',
    },
    {
      ...LOCKED_COLUMN,
      headerName: '',
      colId: 'actions',
      width: 64,
      minWidth: 64,
      maxWidth: 64,
      pinned: 'right',
      cellRenderer: (params: ICellRendererParams<DriveItem>) => this.createActionButton(params.data),
      cellClass: 'documents-grid-actions',
    },
  ];

  private gridApi?: GridApi<DriveItem>;
  private restoredTarget?: { top: number };

  constructor() {
    effect(() => {
      this.store.scrollTarget();
      untracked(() => this.restoreScroll());
    });
    effect(() => {
      this.rowHeight();
      setTimeout(() => this.gridApi?.resetRowHeights());
    });
  }

  rowHeight(): number {
    return this.store.density() === 'compact' ? 34 : 44;
  }

  onGridReady(event: GridReadyEvent<DriveItem>): void {
    this.gridApi = event.api;
    event.api.applyColumnState({
      state: [{ colId: this.store.sortCol(), sort: this.store.sortDir() }],
      defaultState: { sort: null },
    });
    this.restoreScroll();
  }

  onSortChanged(event: SortChangedEvent<DriveItem>): void {
    const sorted = event.api.getColumnState().find(column => !!column.sort);
    const column = sorted?.colId;
    if (column !== 'name' && column !== 'size' && column !== 'modifiedTime') return;
    this.store.setSort(column, sorted?.sort === 'asc' ? 'asc' : 'desc');
  }

  onCellDoubleClicked(event: CellDoubleClickedEvent<DriveItem>): void {
    if (event.data) this.opened.emit(event.data);
  }

  onCellKeyDown(event: CellKeyDownEvent<DriveItem> | FullWidthCellKeyDownEvent<DriveItem>): void {
    const key = event.event as KeyboardEvent;
    if (!event.data) return;
    if (key.key === 'Enter') {
      key.preventDefault();
      this.opened.emit(event.data);
    } else if ((key.ctrlKey || key.metaKey) && key.key.toLowerCase() === 'f') {
      key.preventDefault();
      this.searchRequested.emit();
    }
  }

  onBodyScroll(): void {
    if (this.gridApi && !this.store.showSkeleton()) this.store.rememberScroll(this.gridApi.getVerticalPixelRange().top);
  }

  /** Once per target: a background refresh must not move a list the user is scrolling. */
  restoreScroll(): void {
    const target = this.store.scrollTarget();
    const rowCount = this.gridApi?.getDisplayedRowCount() ?? 0;
    if (!rowCount || target === this.restoredTarget) return;
    this.restoredTarget = target;
    const row = Math.min(Math.floor(target.top / this.rowHeight()), rowCount - 1);
    setTimeout(() => {
      if (row < (this.gridApi?.getDisplayedRowCount() ?? 0)) this.gridApi?.ensureIndexVisible(row, 'top');
    });
  }

  private createActionButton(item?: DriveItem): HTMLElement | string {
    if (!item || (!isDriveFolder(item) && !item.webContentLink)) return '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = ACTION_BUTTON_CLASS;
    button.title = isDriveFolder(item) ? `Tải thư mục ${item.name} thành ZIP` : `Tải ${item.name}`;
    button.setAttribute('aria-label', button.title);
    button.appendChild(createIcon(isDriveFolder(item) ? 'fa-file-zipper text-xs' : 'fa-download text-xs'));
    button.addEventListener('click', event => {
      event.stopPropagation();
      this.downloadRequested.emit(item);
    });
    return button;
  }
}

function createIcon(classes: string): HTMLElement {
  const icon = document.createElement('i');
  icon.className = `fa-solid ${classes}`;
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}
