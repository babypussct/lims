import { AppDatePickerComponent } from '../../shared/components/ui/date-picker/date-picker.component';
import { SpikeHistoryComponent } from './spike-history.component';
import { Component, inject, signal } from '@angular/core';
import { Request } from '../../core/models/request.model';
import { RequestHistoryPageService } from '../../core/services/request-history-page.service';
import { SpikeReaderService } from './adapters/spike-reader.service';

@Component({
  standalone: true, imports: [SpikeHistoryComponent, AppDatePickerComponent],
  selector: 'app-spike-monitor',
  template: `
    <section class="mx-auto max-w-5xl space-y-4 p-5 text-slate-800 dark:text-slate-100">
      <h1 class="text-2xl font-semibold">Theo dõi QC Spike</h1>
      <p class="text-sm">Số liệu đã lưu trong Kết quả phân tích · Chỉ đọc</p>
      <div class="flex flex-wrap items-end gap-3">
        <label>Từ ngày<app-date-picker #start ariaLabel="Từ ngày" /></label>
        <label>Đến ngày<app-date-picker #end ariaLabel="Đến ngày" /></label>
        <button [disabled]="busy()" (click)="load(start.value(), end.value())">Tổng hợp lịch sử</button>
      </div>
      @if (runs().length) {
        <app-spike-history [runs]="runs()" [partial]="more()" [refresh]="refresh()" />
        <label>Xem riêng một mẻ
          <select #batch class="w-full" [disabled]="busy()" (change)="show(batch.value)">
            <option value="">Chọn mẻ để xem Spike</option>
            @for (run of runs(); track run.id) {
              <option [value]="run.id">{{ run.analysisDate || 'Chưa có ngày' }} · {{ run.sopName || run.sopId }} · {{ run.inputs?.['batchCode'] || run.id }}</option>
            }
          </select>
        </label>
      }
      @if (more()) {
        <button [disabled]="busy()" (click)="load(start.value(), end.value(), true)">Tải tiếp lịch sử</button>
      }
      <p role="status">{{ busy() ? 'Đang tải…' : message() }}</p>
      @if (result(); as data) {
        <h2 class="font-semibold">{{ data.status === 'completed' ? 'Đã hoàn thành' : 'Bản lưu · chưa xác nhận hoàn thành' }}</h2>
        @if (data.cells.length) {
          <div class="overflow-auto">
            <table class="w-full text-left text-sm">
              <caption class="text-left pb-3">Nồng độ theo đơn vị gốc của SOP · Chưa đánh giá giới hạn</caption>
              <thead><tr><th>Mã chỉ tiêu</th><th>Cột nguồn</th><th>Spike</th></tr></thead>
              <tbody>
                @for (cell of data.cells; track cell.id) {
                  <tr><th scope="row">{{ cell.id }}</th><td>{{ cell.sourceColumn }}</td>
                    <td class="font-mono">{{ cell.value ?? reasons[cell.reason || 'MISSING'] }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        } @else { <p>Chưa có dữ liệu QC_SPIKE cho biểu mẫu này.</p> }
      }
    </section>
  `,
  styles: [`
    label { display:block; min-width:0; font-size:.875rem }
    input,select,button { display:block; margin-top:.4rem; border:1px solid #94a3b8; border-radius:.5rem; padding:.6rem; background:transparent }
    option { color:#172554; background:white }
    button { background:#115e59; color:white; padding-inline:1rem }
    button:disabled { opacity:.6 }
    td,th { padding:.7rem; border-bottom:1px solid #94a3b855 }
  `],
})
export class SpikeMonitorComponent {
  private readonly history = inject(RequestHistoryPageService);
  private readonly reader = inject(SpikeReaderService);
  readonly runs = signal<Request[]>([]);
  readonly result = signal<Awaited<ReturnType<SpikeReaderService['read']>>>(null);
  readonly refresh = signal(0);
  readonly busy = signal(false);
  readonly more = signal(false);
  readonly message = signal('');
  readonly reasons = { MISSING: 'Chưa nhập', CENSORED: 'Dưới ngưỡng hoặc ND',
    NON_NUMERIC: 'Không phải số', CONFLICTING_LEGACY_VALUE: 'Dữ liệu cũ và mới khác nhau' };
  private range = '';

  async load(start: string, end: string, more = false) {
    const range = start + '/' + end;
    more = more && this.range === range;
    if (!more) {
      this.refresh.update(value => value + 1);
      this.runs.set([]);
      this.result.set(null);
      this.more.set(false);
    }
    if (start && end && start > end) {
      this.message.set('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      return;
    }
    this.busy.set(true);
    try {
      let page = await this.history.load(start, end, more, !more);
      // Each page reads at most 24 requests per date shape.
      for (let i = 1; !page.complete && i < 4; i++) {
        page = await this.history.load(start, end, true);
      }
      this.range = range;
      this.runs.set(page.items);
      this.more.set(!page.complete);
      this.message.set(page.items.length ? '' : 'Không tìm thấy mẻ trong khoảng ngày này.');
    } catch {
      this.message.set('Không tải được danh sách mẻ. Hãy thử lại.');
    } finally { this.busy.set(false); }
  }

  async show(id: string) {
    this.result.set(null);
    this.message.set('');
    const run = this.runs().find(item => item.id === id);
    if (!run) return;
    this.busy.set(true);
    try {
      const data = await this.reader.read(run);
      this.result.set(data);
      if (!data) this.message.set('Không đọc được kết quả đã lưu.');
    } catch (error) {
      this.message.set(error instanceof Error && error.message === 'UNSUPPORTED_SOP'
        ? 'Chưa nhận diện được cấu hình SOP của mẻ.' : 'Không thể đối chiếu kết quả với mẻ đã chọn.');
    } finally { this.busy.set(false); }
  }
}



