import { baselineStore, sharedSource, SharedBaseline } from './spike-baseline.store';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import { AuthService } from '../../core/services/auth.service';
import { FirebaseService } from '../../core/services/firebase.service';
import { FirestoreReadMonitor } from '../../core/services/firestore-read-monitor.service';
import { Component, computed, effect, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SpikeReaderService } from './adapters/spike-reader.service';
import { baselineKey, BaselineEdits, emptyEdits, referencePoints, validEdits, BatchSpike, chartHistory, eligibleRun, groupHistory, HistoryRun } from './engine/spike-history';

@Component({
  standalone: true, selector: 'app-spike-history', imports: [FormsModule],
  template: `
  <section class="space-y-4 rounded-xl border border-slate-300 p-4">
    <h2 class="text-lg font-semibold">Lịch sử Spike theo ngày phân tích</h2>
    <p role="status" class="text-sm">{{ progress() }}</p>
    @if (partial()) { <p>Lịch sử chưa đầy đủ. Chọn “Tải tiếp lịch sử” bên dưới để lấy các mẻ cũ hơn.</p> }
    @if (methods().length) {
      <div class="grid gap-3 md:grid-cols-2">
        <label>SOP và nhóm Spike
          <select [ngModel]="method()" (ngModelChange)="selectMethod($event)">
            @for (m of methods(); track m.id) { <option [value]="m.id">{{ m.label }}</option> }
          </select>
        </label>
        <label>Chỉ tiêu
          <select [ngModel]="selected()?.id" (ngModelChange)="selectSeries($event)">
            @for (s of choices(); track s.id) { <option [value]="s.id">{{ s.analyte }} ({{ s.points.length }})</option> }
          </select>
        </label>
      </div>
      @if (chart(); as c) {
        <p>{{ c.count }} kết quả dạng số / {{ c.rows.length }} mẻ · {{ selected()?.analyte }}</p>
        <p class="text-sm">Nồng độ theo đơn vị gốc. Dữ liệu có thể thiếu thông tin nền, mức thêm chuẩn hoặc đơn vị. Điểm trống không được quy về 0.</p>
        @if (partial() || failures()) {
          <p>Đang xem một phần lịch sử. Tải đủ mẻ và xử lý lỗi đọc trước khi tính giới hạn.</p>
        } @else if (c.count < 20) {
          <p>Đang thu thập {{ c.count }}/20 kết quả dạng số để lập đường cơ sở.</p>
        } @else {
          <fieldset class="space-y-2 rounded-lg border p-3">
            <legend class="font-semibold">Shewhart · 05.1.11-ST · Tham khảo</legend>
            <p>{{ saved() ? 'Đã điều chỉnh trên bản dùng chung' : 'Tự động từ 20 kết quả đầu tiên' }}</p>
            <p>S = {{ c.sampleSd?.toPrecision(6) }} · Sₜᵦ = {{ c.sigma.toPrecision(6) }} · df = {{ c.df }} · t = {{ c.t?.toPrecision(6) ?? '—' }}</p>
            <p class="text-sm">Theo ví dụ AMOZ, dùng S mẫu cho chuỗi đơn, df = N − 2 và TINV(0,006; df). Chọn N = 20 trong khoảng ngày đang xem. Chỉ đánh giá các mẻ sau đó. Kiểm tra cùng nền QC, mức và đơn vị trước khi sử dụng.</p>
            <p role="status">{{ sync() }}</p>
            @if (remote(); as r) { <p class="text-sm">Phiên bản {{ r.version }} · UID cập nhật {{ r.updatedBy }}</p> }
            @if (writable() && online() && remote() && !saving()) {
            @if (!editing()) {
              @if (legacy()) { <button type="button" (click)="beginEdit(true)">Xem lại chỉnh sửa cũ trên máy</button> }
              <button type="button" (click)="beginEdit()">Điều chỉnh dữ liệu cơ sở</button>
              @if (saved()) { <button type="button" (click)="store(null)">Đặt lại bản chung về tự động</button> }
            } @else {
              <form (ngSubmit)="store(draft)" class="space-y-3">
                <p>Để trống để dùng giá trị tự động. Lưu chung cho mọi tài khoản có quyền truy cập cùng bộ 20 mẻ. Không sửa kết quả phân tích.</p>
                <div class="max-h-60 overflow-auto">
                  @for (p of references(); track p.id; let i = $index) {
                    <label class="grid grid-cols-2 gap-2 items-center">{{ p.analysisDate }} · {{ p.batch }} · Gốc {{ p.value }}
                      <input type="number" step="any" [name]="'x'+i" [(ngModel)]="draft.values[i]" [placeholder]="''+p.value">
                    </label>
                  }
                </div>
                <div class="grid gap-3 md:grid-cols-2">
                  <label>Sₜᵦ thay thế<input type="number" step="any" min="0" name="sigma" [(ngModel)]="draft.sigma" placeholder="Tự tính từ 20 điểm"></label>
                  <label>Bậc tự do thay thế<input type="number" min="1" max="100000" step="1" name="df" [(ngModel)]="draft.df" placeholder="18"></label>
                </div>
                <button type="submit">Lưu lên Firebase</button>
                <button type="button" (click)="editing.set(false)">Hủy</button>
              </form>
            }
            }
            <p role="status">{{ notice() }}</p>
            @if (c.limits; as l) {
              <p>LCL {{ l.lcl.toPrecision(6) }} · CL {{ l.cl.toPrecision(6) }} · UCL {{ l.ucl.toPrecision(6) }}</p>
            } @else {
              @if (c.reason === 'INVALID_OR_DUPLICATE_SOURCE') {
                <p>Thiếu thông tin phiên bản nguồn hoặc mẻ trùng. Không tính giới hạn.</p>
              }
              <p class="text-sm">Chưa có giới hạn. Kiểm tra tính tương đồng, Sₜᵦ dương, bậc tự do nguyên dương và độ phân tán của 20 điểm.</p>
            }
          </fieldset>
        }
        <div class="relative h-80"><canvas #plot role="img" aria-label="Nồng độ Spike theo mẻ, số liệu chi tiết ở bảng bên dưới"></canvas></div>
        @if (plotError()) { <p role="alert">Không tải được biểu đồ. Xem số liệu trong bảng.</p> }
        <div class="max-h-72 overflow-auto">
          <table class="w-full text-left text-sm">
            <thead><tr><th>Ngày phân tích</th><th>Mẻ</th><th>Spike</th><th>Đánh giá mô phỏng</th></tr></thead>
            <tbody>
              @for (r of c.rows; track r.point.id) {
                <tr><td>{{ r.point.analysisDate }}</td><td [title]="r.point.id">{{ r.point.batch }}</td>
                  <td>@if (r.plotted !== r.point.value) { <strong>{{ r.plotted }}</strong> · Gốc } {{ r.point.value ?? (r.point.reason === 'CENSORED' ? 'ND / dưới ngưỡng' : 'Thiếu hoặc lỗi') }}</td>
                  <td>
                    @if (c.limits && r.reference) { Cơ sở }
                    @for (h of r.hits; track h.rule) { <strong class="text-orange-600">{{ h.rule }} </strong> }
                    @if (!r.hits.length && !(c.limits && r.reference)) { — }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  </section>`,
  styles: [`
    button {border:1px solid #0d9488;padding:.45rem .75rem;border-radius:.5rem;margin-right:.5rem}
    label {display:block; min-width:0; font-size:.875rem}
    select,input[type=number] {display:block; width:100%; padding:.55rem; border:1px solid #94a3b8; border-radius:.5rem; background:transparent}
    option {background:white;color:#172554}
    td,th {padding:.55rem;border-bottom:1px solid #94a3b855}
  `],
})
export class SpikeHistoryComponent {
  readonly runs = input.required<readonly HistoryRun[]>();
  readonly partial = input.required<boolean>();
  readonly refresh = input.required<number>();
  /** Optional pre-computed groups supplied by cache-first archive mode (0 Firestore history reads). */
  readonly archiveGroups = input<ReturnType<typeof groupHistory> | null>(null);
  readonly archiveBaselineReady = input<boolean | null>(null);
  readonly archiveSummary = input<string>('');
  private generation = -1;
  private readonly reader = inject(SpikeReaderService);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('plot');
  private readonly cache = new Map<string, BatchSpike>();
  readonly groups = signal<ReturnType<typeof groupHistory>>([]);
  readonly methods = computed(() => [...new Map(this.groups().map(s => [s.method, { id: s.method, label: s.label }])).values()]);
  readonly method = signal('');
  readonly choices = computed(() => this.groups().filter(s => s.method === this.method()));
  readonly series = signal('');
  readonly selected = computed(() => this.choices().find(s => s.id === this.series()) ?? this.choices().at(0));
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FirebaseService);
  private readonly readMonitor = inject(FirestoreReadMonitor);
  readonly remote = signal<SharedBaseline | null>(null);
  readonly saved = computed(() => this.remote()?.edits ?? null);
  readonly writable = computed(() => this.auth.hasPermission(PERMISSIONS.BATCH_RUN));
  readonly sync = signal('');
  readonly online = signal(false);
  readonly saving = signal(false);
  private storeRef?: ReturnType<typeof baselineStore>;
  private editVersion = 0;
  readonly editing = signal(false);
  readonly notice = signal('');
  draft = emptyEdits();
  readonly references = computed(() => referencePoints(this.selected()?.points ?? []));
  private readonly key = computed(() => {
    const series = this.selected();
    const uid = this.auth.currentUserUid();
    return series && uid && this.fb.APP_ID ? baselineKey(this.fb.APP_ID, uid, series) : '';
  });
  readonly legacy = computed(() => {


    const key = this.key();
    if (!key) return null;
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null') as BaselineEdits;
      return validEdits(value) ? value : null;
    } catch { return null; }
  });

  beginEdit(importLocal = false) {
    this.editVersion = this.remote()?.version ?? 0;
    this.notice.set('');
    const saved = importLocal ? this.legacy() : this.saved();
    this.draft = saved ? { ...saved, values: [...saved.values] } : emptyEdits();
    this.editing.set(true);
  }

  async store(edit: BaselineEdits | null) {
    const ref = this.storeRef;
    const uid = this.auth.currentUserUid();
    const series = this.selected();
    const version = edit ? this.editVersion : this.remote()?.version;
    if (!uid || !series || this.saving() || !this.writable() || this.partial() || this.failures()) return;
    if (edit && (!validEdits(edit) || !chartHistory(series.points, edit).limits)) {
      this.notice.set('Kiểm tra 20 giá trị, độ lệch chuẩn dương và bậc tự do nguyên từ 1 đến 100000.');
      return;
    }
    const changes = edit && (edit.values.some(v => v !== null) || edit.df !== null || edit.sigma !== null)
      ? { ...edit, values: [...edit.values] } : null;
    if (!ref || !version || !this.online()) return;
    this.saving.set(true);
    this.notice.set('Đang lưu lên Firebase…');
    try {
      await ref.save(uid, version, changes);
      if (this.storeRef !== ref) return;
      this.editing.set(false);
      this.notice.set('Đã lưu bản dùng chung.');
    } catch (e) {
      if (this.storeRef !== ref) return;
      this.notice.set(e instanceof Error && e.message === 'VERSION_CONFLICT'
        ? 'Bản chung đã thay đổi. Hủy bản đang nhập và mở lại để đối chiếu trước khi lưu.'
        : 'Chưa lưu được lên Firebase. Kiểm tra kết nối và quyền ghi.');
    } finally { if (this.storeRef === ref) this.saving.set(false); }
  }

  readonly failures = signal(0);
  readonly progress = signal('');
  readonly plotError = signal(false);
  readonly chart = computed(() => {
    const series = this.selected();
    const enabled = !this.partial() && !this.failures();
    return series && chartHistory(series.points, this.saved() ?? emptyEdits(), enabled);
  });

  selectMethod(id: string) {
    this.method.set(id);
    this.selectSeries('');
  }

  selectSeries(id: string) {
    this.series.set(id);
    this.editing.set(false);
    this.notice.set('');
  }

  constructor() {
    effect(cleanup => {
      const series = this.selected();
      const uid = this.auth.currentUserUid();
      const write = this.writable();
      this.remote.set(null);
      this.storeRef = undefined;
      this.editing.set(false);
      this.saving.set(false);
      this.online.set(false);
      this.sync.set('');
      if (!series || !uid || this.partial() || this.failures() || referencePoints(series.points).length < 20) return;
      let active = true;
      let creating = false;
      let stop: (() => void) | undefined;
      cleanup(() => { active = false; stop?.(); });
      const error = () => {
        if (!active) return;
        this.online.set(false);
        this.sync.set('Chưa xác minh được bản chung trên Firebase. Tổng hợp lại để thử lại.');
      };
      this.sync.set('Đang kiểm tra bản chung…');
      void sharedSource(series).then(key => {
        if (!active) return;
        const ref = baselineStore(this.fb.db, this.fb.APP_ID, series, key, (operation, documents, fromCache) =>
          this.readMonitor.record(operation, `artifacts/${this.fb.APP_ID}/qc_spike_baselines`, documents,
            { phase: 'qc-baseline', fromCache }));
        this.storeRef = ref;
        stop = ref.listen((value, cached) => {
          if (!active) return;
          this.remote.set(value);
          this.online.set(!cached && !!value);
          if (cached) this.sync.set('Đang chờ Firebase xác nhận dữ liệu.');
          else if (value) this.sync.set('Đã đồng bộ Firebase.');
          else if (!write) this.sync.set('Chưa có bản chung. Tài khoản chỉ được xem.');
          else if (!creating) {
            creating = true;
            this.sync.set('Đang lưu bộ 20 điểm…');
            void ref.save(uid, 0, null).catch(error);
          }
        }, error);
      }).catch(error);
    });
    effect(cleanup => {
      const precomputed = this.archiveGroups();
      if (precomputed !== null) {
        const baselineReady = this.archiveBaselineReady();
        const prevMethod = this.method();
        const prevSeries = this.series();
        this.failures.set(baselineReady === false ? 1 : 0);
        this.groups.set(precomputed);
        const keepMethod = prevMethod && precomputed.some(g => g.method === prevMethod);
        if (!keepMethod) {
          this.selectMethod(precomputed[0]?.method ?? '');
        } else if (prevSeries && !precomputed.some(g => g.method === prevMethod && g.id === prevSeries)) {
          this.selectSeries('');
        }
        this.progress.set(this.archiveSummary() || `${precomputed.length} chuỗi Spike từ kho lịch sử cục bộ (0 lượt đọc Firestore lịch sử).`);
        return;
      }
      const runs = this.runs();
      let cancelled = false;
      cleanup(() => { cancelled = true; });
      this.groups.set([]);
      this.selectMethod('');
      const eligible = runs.filter(eligibleRun);
      if (this.generation !== this.refresh()) {
        this.generation = this.refresh();
        this.cache.clear();
      }
      const pending = eligible.filter(r => !this.cache.has(r.id));
      let index = 0;
      let done = 0;
      let failed = 0;
      this.progress.set('Đang tổng hợp các mẻ đã hoàn thành…');
      const worker = async () => {
        while (!cancelled && index < pending.length) {
          const run = pending[index++];
          try {
            const data = await this.reader.read(run, 'qc-history');
            if (cancelled) return;
            if (data?.status === 'completed') this.cache.set(run.id, data);
            else failed++;
          } catch { failed++; }
          if (!cancelled) this.progress.set('Đã đọc ' + (++done) + '/' + pending.length + ' mẻ mới');
        }
      };
      void Promise.all(Array.from({ length: 4 }, worker)).then(() => {
        if (cancelled) return;
        const groups = groupHistory(eligible, this.cache);
        this.failures.set(failed);
        this.groups.set(groups);
        this.selectMethod(groups[0]?.method ?? '');
        const used = eligible.filter(r => this.cache.get(r.id)?.cells.length).length;
        this.progress.set(used + '/' + runs.length + ' mẻ có dữ liệu Spike. ' + (runs.length - eligible.length)
          + ' mẻ ngoài phạm vi (chưa hoàn thành, mẻ gộp hoặc thiếu ngày). ' + failed + ' lỗi đọc hoặc đối chiếu.');
      });
    });

    effect(cleanup => {
      const canvas = this.canvas()?.nativeElement;
      const data = this.chart();
      const complete = !this.partial() && !this.failures();
      if (!canvas || !data) return;
      let stale = false;
      let instance: { destroy(): void } | undefined;
      cleanup(() => { stale = true; instance?.destroy(); });
      this.plotError.set(false);
      void import('chart.js/auto').then(({ default: Chart }) => {
        if (stale) return;
        const l = data.limits;
        const lines: [string, number, string][] = l ? [
          ['UCL', l.ucl, '#dc2626'], ['+2S', l.cl + 2*l.sigma, '#d97706'], ['+1S', l.cl + l.sigma, '#94a3b8'],
          ['CL', l.cl, '#059669'], ['−1S', l.cl - l.sigma, '#94a3b8'], ['−2S', l.cl - 2*l.sigma, '#d97706'],
          ['LCL', l.lcl, '#dc2626'],
        ] : complete && data.referenceMean !== undefined ? [['TB 20 điểm đầu', data.referenceMean, '#059669']] : [];
        instance = new Chart(canvas, {
          type: 'line',
          data: {
            labels: data.rows.map(r => r.point.analysisDate),
            datasets: [{
              label: 'Spike', data: data.rows.map(r => r.plotted), borderColor: '#0284c7',
              pointBackgroundColor: data.rows.map(r => r.hits.length ? '#dc2626' : '#0284c7'),
              pointStyle: data.rows.map(r => r.hits.length ? 'triangle' as const : 'circle' as const),
              pointRadius: data.rows.map(r => r.hits.length ? 6 : 3), borderWidth: 2, spanGaps: false,
            }, ...lines.map(([label, value, color]) => ({
              label, data: data.rows.map(() => value), borderColor: color, pointRadius: 0,
              borderDash: label === 'CL' ? [] : [5, 4], borderWidth: 1.5,
            }))],
          },
          options: { responsive: true, maintainAspectRatio: false, animation: false,
            interaction: { mode: 'index', intersect: false },
            scales: { x: { ticks: { maxTicksLimit: 8 } } },
            plugins: { tooltip: { callbacks: { title: items => {
              const r = data.rows[items[0].dataIndex];
              return [r.point.analysisDate, r.point.batch, r.hits.map(h => h.rule).join(', ')];
            } } } },
          },
        });
      }).catch(() => { if (!stale) this.plotError.set(true); });
    });
  }
}




