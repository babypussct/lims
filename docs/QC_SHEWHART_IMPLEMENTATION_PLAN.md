# Kế hoạch triển khai QC & Đánh giá xu hướng kết quả thử nghiệm — LIMS V1

> **Phạm vi hiện hành từ 17/12/2026 theo yêu cầu người dùng — chỉ theo dõi QC (Spike).**
> Chỉ lấy nồng độ đo của từng chỉ tiêu trên dòng QC_SPIKE của tất cả SOP trong module Nhập kết quả phân tích. QC Spike là module độc lập, chỉ đọc. Giữ lịch sử và đánh giá xu hướng Spike ở chế độ mô phỏng. Không lấy mẫu trắng, QC cuối, mẫu kiểm tra, mẫu khách hàng hoặc dòng Spike đánh số chưa xác minh. Không bổ sung dashboard, quản lý duyệt, ghi chú, chức năng khác hay điều kiện chặn Report.
> Các hạng mục và tỷ lệ của kế hoạch ban đầu bên dưới được lưu để truy xuất. Mọi nội dung vượt phạm vi Spike đã dừng và không thuộc tiêu chí nghiệm thu hiện hành.
>
> **Bổ sung bắt buộc — lịch sử QC Spike trên Spark:** [Kế hoạch triển khai toàn diện kho lịch sử QC Spike](QC_SPIKE_SPARK_ARCHIVE_IMPLEMENTATION_PLAN.md). Tài liệu này là đặc tả hiện hành cho truy vấn lịch sử, lưu trữ, đồng bộ, truy vết, quota, chuyển đổi và nghiệm thu. Thay thế luồng tải lại từng hồ sơ mô tả tại 13.11 khi kho mới được nghiệm thu. Giữ các giới hạn nghiệp vụ, engine mô phỏng và hợp đồng baseline tại 13.12–13.15.

| Thuộc tính | Giá trị |
|---|---|
| Mã kế hoạch | QC-SHEWHART-V1 |
| Phiên bản tài liệu | 1.2 (bổ sung kế hoạch kho lịch sử Spark) |
| Ngày lập | 17/12/2026 |
| Trạng thái | Đang triển khai P0–P1; có engine và adapter mô phỏng, chưa mở thí điểm |
| Phạm vi | Trả kết quả phân tích |
| Tài liệu nghiệp vụ | 05.1.11-ST — Đảm bảo giá trị sử dụng của kết quả, lần ban hành 04, hiệu lực 04/09/2024, mục IV.4 và V |
| Thủ tục liên quan | 05.1.13-ST — Công việc không phù hợp và trách nhiệm xử lý |
| SOP thí điểm đề xuất | SOP 9.14, xác nhận lại tại P0 |

> **Yêu cầu bất biến của V1: CHỈ HIỂN THỊ VÀ CẢNH BÁO MỀM.** Không bổ sung điều kiện chặn lưu, hoàn thành, thẩm tra, phê duyệt, xuất hoặc xuất lại Report. Không tự động chuyển sang V2. Giữ nguyên toàn bộ kiểm tra nghiệp vụ hiện hữu.

## 1. Cách sử dụng kế hoạch

- Đánh dấu checkbox chỉ khi có bằng chứng thực hiện và tiêu chí tương ứng đạt.
- Mỗi đầu việc có mã cố định để liên kết commit, test, lỗi và biên bản nghiệm thu.
- Trạng thái: Chưa làm / Đang làm / Đang kiểm thử / Bị vướng / Hoàn thành. Không tính việc đang kiểm thử là hoàn thành.
- Ghi cập nhật ở mục 13 sau mỗi đợt thực hiện. Các quyết định nghiệp vụ phải có người xác nhận và ngày xác nhận.
- Không mở rộng SOP hoặc bật tính năng sản xuất khi chưa hoàn thành cổng nghiệm thu tương ứng.
- Không sửa, hoàn nguyên hoặc ghi đè các thay đổi hiện có của người dùng trong working tree.

## 2. Mục tiêu và ranh giới

| Chức năng | V1.0 thí điểm | V1.1 | V1.2 | V2 tương lai |
|---|---|---|---|---|
| Chuẩn hóa dữ liệu QC | Một SOP | Mở rộng SOP | Duy trì | Duy trì |
| Baseline và biểu đồ Shewhart | Có | Có | Có | Có |
| Phát hiện 5 quy tắc | Có | Có | Có | Có |
| Cảnh báo trong màn hình kết quả | Có | Có | Có | Có |
| Dashboard tập trung | Chưa | Có | Có | Có |
| Ghi chú xử lý tự nguyện | Chưa | Chưa | Có | Xem xét |
| Xác nhận cảnh báo bắt buộc | Không | Không | Không | Chỉ khi duyệt riêng |
| Chặn phát hành Report | Không | Không | Không | Chỉ khi duyệt riêng |

Ngoài phạm vi V1: sửa biểu mẫu Report/PDF/GAS, tự động kết luận mẫu khách hàng đạt/không đạt từ biểu đồ QC, tự sửa kết quả nguồn, tự loại điểm bất thường, tự thay đổi giới hạn đã duyệt, thay đổi quyền phát hành hoặc yêu cầu nâng cấp Firebase trả phí.

Trách nhiệm xác định nguyên nhân, khắc phục và ngăn báo cáo sai theo 05.1.13-ST vẫn được thực hiện theo quy trình nghiệp vụ hiện hành. Cảnh báo mềm không thay thế trách nhiệm này.

## 3. Yêu cầu nghiệp vụ và thống kê

### 3.1. Tách chuỗi QC có khả năng so sánh

Khóa nhóm tối thiểu: SOP + mã chỉ tiêu ổn định + nền **mẫu QC** + loại QC + mức QC/mức thêm chuẩn + đơn vị + đại lượng theo dõi. Thiết bị, phiên bản SOP, lô vật liệu QC và người phân tích là metadata truy xuất; tách chuỗi khi thay đổi làm mất khả năng so sánh.

Nguồn dự kiến từ mã nguồn hiện có: AnalysisResultDraft.resultData.QC_SPIKE, SopTarget, Request.analysisDate và sopVersion. Phải đối chiếu từng SOP và fixture thực tế trước khi sử dụng.

- Biểu đồ chính theo mục V là **nồng độ chất phân tích theo thời gian phân tích**. % thu hồi là thông tin bổ trợ; nếu có biểu đồ thu hồi thì tạo chuỗi riêng.
- Không dùng mẫu khách hàng xây baseline. Không suy diễn nền QC từ nền mẫu khách hàng.
- Không tự chuyển null, ND, <LOD, <LOQ thành 0. Số 0 đo được hợp lệ vẫn được giữ; xác định chính sách dữ liệu kiểm duyệt theo SOP.
- QC_FINAL chỉ được tính thêm khi có bằng chứng là phép đo QC độc lập.
- Chỉ điểm đủ nguồn gốc và đạt điều kiện của cấu hình nghiệp vụ được dùng tính baseline. Điểm bị loại vẫn có dấu vết và lý do.
- Ngày phân tích là trục thời gian nghiệp vụ; thời điểm ghi dữ liệu là metadata. Cần quy ước sắp xếp ổn định cho các điểm cùng thời điểm.

### 3.2. Baseline và giới hạn

05.1.11-ST quy định tối thiểu 20 kết quả từ xác nhận giá trị sử dụng phương pháp hoặc phân tích mẫu kiểm soát từng đợt.

| Trạng thái baseline | Hành vi |
|---|---|
| COLLECTING | Dưới 20 điểm hợp lệ, hiển thị n/20; chưa đánh giá chính thức |
| PENDING_APPROVAL | Từ 20 điểm trở lên, cho xem tính toán dự kiến |
| ACTIVE | Đã xác nhận tập dữ liệu và công thức, dùng đánh giá |
| RETIRED | Giữ lịch sử, không dùng cho điểm mới theo chính sách hiệu lực |

Các công thức đọc từ mục V.1.2 trong lần khảo sát trước, cần đối chiếu lại ký hiệu và hình công thức gốc khi hiện thực:

- Trung bình X̄ = Σxᵢ/N.
- Độ lệch chuẩn mẫu S = √[Σ(xᵢ − X̄)²/(N−1)].
- Độ lệch chuẩn trung bình Sₜᵦ = ΣSᵢ/N, với định nghĩa nhóm và mẫu số phải được xác nhận.
- UCL = X̄ + t × Sₜᵦ; LCL = X̄ − t × Sₜᵦ, hệ số Student tại độ tin cậy 99,7%.
- Giới hạn vùng B/A tương ứng X̄ ± 1Sₜᵦ và X̄ ± 2Sₜᵦ theo cách đọc sơ bộ.

Không tự dùng ±3SD hay S/√N thay cho thủ tục. Không dùng baseline có Sₜᵦ = 0, dữ liệu không hữu hạn hoặc giới hạn không nhất quán để đưa ra kết luận chính thức. Baseline được duyệt phải bất biến, gắn phiên bản công thức, danh sách ID/revision nguồn, bậc tự do, hệ số Student, hiệu lực, người duyệt và audit. Tạo baseline mới song song; chỉ thay hiệu lực sau khi xác nhận. Không lấy điểm đang được đánh giá để tự điều chỉnh giới hạn áp dụng cho chính nó.

### 3.3. Quy tắc Shewhart

| Mã | Điều kiện theo mục V.2 | Cửa sổ |
|---|---|---|
| R1 | Một điểm vượt UCL hoặc LCL | 1 |
| R2 | Hai trong ba điểm liên tiếp cùng phía trung bình và vùng A | 3 |
| R3 | Bốn trong năm điểm liên tiếp cùng phía trung bình và vùng B | 5 |
| R4 | Bảy điểm liên tiếp cùng phía trung bình | 7 |
| R5 | Sáu điểm liên tục tăng hoặc giảm | 6 |

Đánh giá từng quy tắc độc lập tại điểm mới nhất, lưu tất cả vi phạm và ID điểm trong cửa sổ. Không gộp các chuỗi khác khóa hoặc trộn phiên bản baseline một cách âm thầm. Tính với độ chính xác đầy đủ, chỉ làm tròn khi trình bày. Mọi vi phạm chính thức là **MẤT KIỂM SOÁT**, được hiển thị đỏ nhưng không chặn nghiệp vụ.

### 3.4. Quyết định cần chốt trước khi đánh giá chính thức

| ID | Nội dung | Đề xuất thử nghiệm | Xác nhận |
|---|---|---|---|
| D01 | Cách tính Sᵢ/Sₜᵦ khi mỗi mẻ có một quan sát | Không tự thay bằng SD của chuỗi; rà lại tài liệu, quy trình thực tế | Chưa |
| D02 | Phân vị Student, bậc tự do, cỡ nhóm | Chốt với quản lý kỹ thuật và bộ dữ liệu đối chiếu | Chưa |
| D03 | R2/R3 tính vùng A/B theo nghĩa hẹp hay bao gồm vùng xa hơn | R3 thử theo nghĩa hẹp của văn bản | Chưa |
| D04 | Điểm đúng ranh giới vùng/giới hạn | R1 chỉ vượt nghiêm ngặt; quy tắc vùng cấu hình rõ | Chưa |
| D05 | Điểm bằng nhau/trung bình, điểm thiếu | R5 nghiêm ngặt; bằng trung bình ngắt R4; không nối qua điểm thiếu nếu chưa có quy ước | Chưa |
| D06 | Nguồn, đại lượng, nền QC, mức QC và đơn vị mỗi SOP | Mapping có fixture kiểm chứng | Chưa |
| D07 | Quyền duyệt baseline, hiệu lực hồi tố | Vai trò được phân công, lưu audit; không tự duyệt | Chưa |
| D08 | QC_FINAL, lặp, mẻ gộp và dữ liệu sửa | Khóa nguồn ổn định, revision rõ ràng | Chưa |
| D09 | Khoảng thời gian và số điểm biểu đồ | Giới hạn truy vấn, kiểm thử thực tế | Chưa |
| D10 | Điều kiện đưa điểm vào baseline, dữ liệu kiểm duyệt | Phê duyệt và ghi lý do loại | Chưa |

Việc phát triển engine, giao diện và kiểm thử mô phỏng có thể tiến hành trước khi tất cả quyết định được xác nhận. Không gắn nhãn đánh giá chính thức cho cấu hình thử nghiệm.

## 4. Kiến trúc và điểm tích hợp

Cấu trúc dưới đây là đề xuất; kiểm tra quy ước repo và API hiện hành tại P0.

```text
src/app/features/quality-control/
  models/qc.models.ts
  engine/shewhart-statistics.ts
  engine/shewhart-rules.ts
  engine/shewhart-statistics.test.ts
  engine/shewhart-rules.test.ts
  adapters/qc-adapter.registry.ts
  adapters/sop-914.adapter.ts
  adapters/sop-914.adapter.test.ts
  services/qc-query.service.ts
  services/qc-baseline.service.ts
  services/qc-evaluation.service.ts
  services/qc-sync.service.ts
  components/qc-status-badge/
  components/qc-run-summary/
  components/qc-analyte-table/
  components/qc-trend-panel/
  components/shewhart-chart/
  components/qc-baseline-drawer/
  components/qc-note-panel/              # V1.2
  pages/qc-dashboard/                    # V1.1
  qc-ui-primitives.contract.test.ts
```

Engine là hàm thuần TypeScript, độc lập Angular/Firebase. Adapter chỉ đọc và chuẩn hóa nguồn. Tận dụng `chart.js` (^4.4.1 đã có sẵn trong `package.json`) theo cơ chế dynamic lazy-import tương tự `dashboard.component.ts` và tái sử dụng trọn bộ UI primitives tại `src/app/shared/components/ui/` để vượt qua `npm run verify:ui-release`.

Các vị trí hiện có cần khảo sát: `result-entry.component.ts/html`, `components/result-entry-header.component.ts/html`, `results-view/batch-detail-view.component.ts`, `sops/shared/abstract-sop-entry.ts`, `config/sop-configs.ts`, `services/sop-draft-factory.service.ts`, `result-preflight.ts`, `services/result-write-guard.ts`, `services/result.service.ts`, `core/layout/navigation.config.ts`, `app.routes.ts`, `firestore.rules`, `firestore.indexes.json`. Các file guard/preflight/publish chỉ cần kiểm chứng hồi quy; **không thêm QC làm điều kiện bắt buộc**. Các hộp thoại/drawer QC phải đóng gói bên trong component riêng (không đặt thêm `<app-modal-shell>` trực tiếp trong `result-entry.component.html` để giữ nguyên hợp đồng `result-list-ui-primitives.contract.test.ts`).

```text
QC nguồn → Adapter → Series → Baseline + lịch sử → Engine → UI/audit
                 ↘ Đồng bộ riêng, có đối soát và thử lại

Luồng hiện hữu: Nhập → Lưu → Thẩm tra/hoàn thành → Xuất Report
```

Nháp được tính preview, không ghi làm lịch sử chính thức. Sau khi lưu nguồn thành công và đủ điều kiện, điểm được đồng bộ qua nhánh độc lập, có cơ chế đối soát khi mở lại hoặc chạy tác vụ có phạm vi. Không giả định trình duyệt tiếp tục chạy sau khi đóng trang. Không await yêu cầu QC trong đường xử lý bắt buộc của lưu/xuất; lỗi phải được cô lập tại lớp tích hợp. Công tắc tắt phải ngăn truy vấn/đồng bộ QC mới và giữ nguyên dữ liệu đã có.

## 5. Mô hình dữ liệu và các bất biến

| Collection đề xuất | Trường chính |
|---|---|
| qcSeries | id, sopId, analyteId, qcMatrixId, qcType, level, unit, metric, configVersion |
| qcPoints | id, seriesId, sourceRunId, requestId, sourceQcId, sourceRevision, analysisDate, value, recovery, provenance, validity |
| qcBaselines | id, seriesId, version, points/revisions, statistics, limits, configVersion, effectiveFrom, approvedBy, approvedAt, status |
| qcEvaluations | id, seriesId, pointId, sourceRevision, baselineVersion, ruleHits, windows, status, evaluatedAt |
| qcNotes (V1.2) | id, evaluationId, text, authorId, createdAt, revision |

Đây là mô hình logic; cấu trúc Firestore cuối cùng cần kiểm tra chi phí, indexes, quyền truy cập, giới hạn kích thước và transaction. Không đặt mảng lịch sử không giới hạn trong một document.

**Bất biến dữ liệu**

- ID điểm logic là hàm ổn định của nguồn mẻ thực + QC độc lập + chỉ tiêu + đại lượng/replicate cần thiết; không phụ thuộc lượt xuất Report.
- Cùng input/revision chạy nhiều lần không sinh điểm trùng. Khi nguồn thay đổi, lưu revision cũ, cập nhật trạng thái hiệu lực và đánh giá lại cửa sổ liên quan.
- Với dữ liệu gộp mẻ, dùng nguồn thực và không đếm lặp master/child. Nhập lùi ngày phải tái đánh giá theo thứ tự thời gian. Giữ dấu vết đánh giá trước khi sửa.
- Phân quyền đọc theo phạm vi nghiệp vụ hiện hành. Chỉ người/đường ghi được ủy quyền mới sửa dữ liệu chuẩn hoặc duyệt baseline; log audit không cho người xem tùy ý sửa.
- Ưu tiên truy vấn seriesId + thời gian, phân trang, giới hạn cửa sổ. Chỉ tải biểu đồ đã chọn. Không mở listener toàn bộ lịch sử.
- Không chèn dữ liệu backfill khi chưa dry-run và xác nhận phạm vi. Không yêu cầu nâng gói Firebase nếu chưa được duyệt.

## 6. Thiết kế giao diện

### 6.1. Nguyên tắc thiết kế và ràng buộc hệ thống giao diện LIMS

1. **Bất biến V1 — Chỉ hiển thị và cảnh báo mềm**:
   - Tuyệt đối không thay đổi trạng thái kích hoạt (`disabled`), nhãn, màu hay luồng xử lý của nút `Lưu nháp`, `Xuất PDF` / `printButtonLabel`, `Mở khóa sửa` và `Live Preflight Readiness Pill` (`Điều kiện xuất PDF`) trên `result-entry-header`.
   - Không mở modal chặn luồng (`blocking modal`), không hiển thị hộp thoại xác nhận bắt buộc và không thêm checkbox "Đã kiểm tra QC" trước khi lưu hoặc xuất Report.
   - Khi feature flag QC tắt (hoặc SOP chưa thuộc phạm vi bật): **không render** bất kỳ tab, nút, dải cảnh báo hay thành phần QC nào; **0 truy vấn Firestore QC**; DOM và bố cục giữ nguyên hoàn toàn so với hiện trạng.
2. **Đồng bộ Soft UI & vượt qua cổng kiểm tra giao diện (`npm run verify:ui-release`)**:
   - Dùng đúng bộ UI primitives tại `src/app/shared/components/ui/`:
     - `<app-page-header>`: dùng `variant="page"` thuần (không thêm `border*`, `shadow*`, `ring*`, `rounded*`, `bg-*`) cho trang Dashboard QC (V1.1); giữ nguyên `variant="workspace"` trên `result-entry-header` và `variant="detail"` trên `batch-detail-view`.
     - `<app-toolbar>`: dùng cho thanh tìm kiếm và bộ lọc trên Dashboard QC (V1.1).
     - `<app-modal-shell>`: bắt buộc dùng `placement="drawer"` hoặc `placement="center"` cho mọi drawer/modal QC (duyệt baseline, phóng to biểu đồ); **cấm** tạo overlay `fixed inset-0` thủ công (`auditFullscreenOverlays`). Đóng gói `<app-modal-shell>` trong component QC riêng, không thêm trực tiếp vào `result-entry.component.html` (bảo toàn assertion số lượng `<app-modal-shell>` của `result-list-ui-primitives.contract.test.ts`).
     - `<app-date-picker>` và `<app-date-range-filter>`: bắt buộc dùng cho mọi trường chọn ngày/khoảng ngày; **cấm** dùng `<input type="date">` (`auditNativeDateInputs`).
     - `<app-section-switcher>`: dùng khi nhãn chuyển mục dài trên màn hình hẹp; dùng `soft-ui-tab-strip` kết hợp `appHorizontalActiveScroll` hoặc `soft-ui-segmented` cho thanh tab chuẩn LIMS.
     - `<app-button>`, `<app-empty-state>`, `<app-ui-progress>` (tiến độ `n/20`), `<app-ui-timeline>` (lịch sử baseline & ghi chú V1.2), `<app-skeleton>` (giữ khung hình không nhảy layout).
   - **Icon**: dùng Font Awesome 6 (`@fortawesome/fontawesome-free`); **cấm** dùng `fa-times`, bắt buộc dùng `fa-xmark` (`auditFaTimes`).
   - **Bảng màu & kiểu chữ**: chỉ dùng palette/shade đã định nghĩa trong `tailwind.config.js` (`auditColorUtilities`); hỗ trợ đầy đủ **Light Mode** và **Dark Mode** (`.dark`); dùng `Open Sans` và `font-mono tabular-nums` cho mọi số liệu nồng độ, % thu hồi, giới hạn CL/UCL/LCL, `n/20`, mã mẻ và ngày phân tích.
   - **Chế độ chỉ xem / hoàn thành / in**: đặt thanh chuyển tab và panel QC **bên ngoài** khối `[class.pointer-events-none]="formIsReadOnly()"` của `result-entry.component.html` để người dùng vẫn xem biểu đồ, lọc chỉ tiêu và mở chi tiết baseline khi mẻ đã hoàn thành hoặc bị khóa bởi người khác. Gắn `print:hidden` cho các thanh điều khiển/drawer QC tương tác để không ảnh hưởng `state6_print`.

### 6.2. Điểm tích hợp theo từng phiên bản

| Phiên bản | Vị trí tích hợp | Thành phần chính | Phạm vi hiển thị & quyền |
|---|---|---|---|
| **V1.0** | `/results/:id` (`result-entry.component.html` & `result-entry-header.component.html`) | Thanh tab `Nhập kết quả` / `QC & Xu hướng`, nút pill `QC` trên header (desktop) & bottom bar (mobile), dải cảnh báo mềm 1 dòng khi có `OUT_OF_CONTROL`, `<app-qc-trend-panel>` | Chỉ bật khi feature flag QC bật cho SOP/phạm vi thí điểm; không đụng Preflight/Xuất PDF |
| **V1.0** | `/results-view/:id` (`batch-detail-view.component.ts`) | Tab chỉ đọc `QC & Xu hướng` cạnh `Bảng Kết Quả` (tái sử dụng `<app-qc-trend-panel [readOnly]="true">`) | Phục vụ thẩm tra, đối chiếu và quản lý kỹ thuật xem lịch sử QC mà không mở khóa chỉnh sửa |
| **V1.0** | Slide-over Drawer trong `QC & Xu hướng` | `<app-qc-baseline-drawer>` (dùng `<app-modal-shell placement="drawer" size="xl">`) | Mọi người có quyền xem SOP được xem chỉ đọc; chỉ vai trò được ủy quyền theo D07 thấy thao tác tạo/loại điểm có lý do/phê duyệt baseline |
| **V1.1** | Route mới `/quality-control` (`pages/qc-dashboard/`) + mục sidebar trong `navigation.config.ts` | Trang Dashboard QC tập trung (Master-Detail + KPI + lọc đa chiều + phân trang) | `ROUTE_TITLES['quality-control'] = 'Giám sát QC & Xu hướng'`, icon `fa-chart-line`; ẩn khỏi menu khi flag V1.1 tắt |
| **V1.2** | Panel chi tiết vi phạm & tab `Báo cáo nội bộ` trên `/quality-control` | `<app-qc-note-panel>` (ghi chú xử lý tự nguyện, revision timeline) & khối thống kê R1–R5 / tỷ lệ cảnh báo sai / sức khỏe đồng bộ | Không bắt buộc nhập ghi chú để lưu/xuất Report; đối soát đồng bộ dành cho quản trị/vận hành |

### 6.3. Hệ thống trạng thái, màu sắc và khả năng tiếp cận

Mọi trạng thái QC bắt buộc thể hiện đồng thời bằng **3 tín hiệu độc lập** (màu sắc Light/Dark + icon Font Awesome 6 + nhãn văn bản rõ nghĩa; riêng trên biểu đồ bổ sung hình dạng điểm khác nhau) để không phụ thuộc hoàn toàn vào màu sắc.

| Mã trạng thái | Nhãn hiển thị | Icon (FA6) | Token màu (Light / Dark) | Hình dạng điểm biểu đồ | Quy tắc hiển thị bắt buộc |
|---|---|---|---|---|---|
| `IN_CONTROL` | Trong kiểm soát | `fa-circle-check` | `emerald-50 / emerald-700 / emerald-200` · Dark `emerald-950/30 / emerald-300 / emerald-900/50` | Tròn đặc (`circle`, `r=4`) | **Chỉ** hiển thị khi có baseline `ACTIVE` hợp lệ và không vi phạm R1–R5. Nếu chuỗi sau mốc hiệu lực chưa đủ độ dài cửa sổ cho một số quy tắc, bắt buộc hiện chú thích phụ (vd: `Chưa đủ cửa sổ cho R4, R5`). |
| `OUT_OF_CONTROL` | Mất kiểm soát | `fa-circle-exclamation` | `red-50 / red-700 / red-200` · Dark `red-950/30 / red-300 / red-900/50` | Hình thoi/tam giác viền đậm (`rectRot`, `r=6.5`) | Liệt kê **tất cả** chip quy tắc vi phạm (`R1`–`R5`). Không chặn bất kỳ thao tác lưu/xuất nào. |
| `COLLECTING` | Đang thu thập `n/20` | `fa-hourglass-half` | `slate-100 / slate-700 / slate-200` · Dark `slate-800 / slate-300 / slate-700` | Tròn đặc xám xanh (`circle`, `r=4`) | Kèm `<app-ui-progress [value]="n" [max]="20">`; không vẽ UCL/LCL chính thức và không kết luận đạt. |
| `PENDING_APPROVAL` | Chờ duyệt baseline (`n/20`) | `fa-clipboard-check` | `amber-50 / amber-700 / amber-200` · Dark `amber-950/30 / amber-300 / amber-900/50` | Tròn rỗng viền vàng (`circle`, `r=4.5`) | Cho phép xem đường giới hạn dự kiến dạng nét đứt mờ có nhãn `Dự kiến — chưa duyệt`; chưa đánh giá chính thức. |
| `INVALID_DATA` | Dữ liệu chưa phù hợp | `fa-triangle-exclamation` | `amber-50 / amber-700 / amber-200` · Dark `amber-950/30 / amber-300 / amber-900/50` | Dấu chéo (`crossRot`, `r=5`) | Bắt buộc hiển thị lý do cụ thể từ adapter/engine (vd: `Thiếu nền mẫu QC`, `Thiếu đơn vị`, `Giá trị ND/<LOQ`, `Sₜᵦ = 0`). |
| `UNAVAILABLE` | Không thể đánh giá | `fa-circle-question` | `slate-100 / slate-600 / slate-200` · Dark `slate-800 / slate-400 / slate-700` | Không vẽ điểm | Kèm thông báo lỗi thân thiện + nút `Thử lại` (tùy chọn) + ghi chú `Lưu và xuất báo cáo không bị ảnh hưởng`. |
| `PREVIEW` *(nhãn phụ)* | Bản xem trước (Nháp) | `fa-flask` | `indigo-50 / indigo-700 / indigo-200` · Dark `indigo-950/30 / indigo-300 / indigo-900/50` | Vòng tròn rỗng nét đứt (`r=6.5`) | Gắn cùng trạng thái đánh giá khi mẻ đang ở bản nháp hoặc có số liệu sửa chưa đồng bộ; tuyệt đối không ghi đè hoặc gây nhầm với điểm lịch sử chính thức. |
| `EXPERIMENTAL_CONFIG` *(nhãn phụ)* | Cấu hình thử nghiệm | `fa-vial` | `fuchsia-50 / fuchsia-700 / fuchsia-200` · Dark `fuchsia-950/30 / fuchsia-300 / fuchsia-900/50` | Badge góc trên biểu đồ | Hiển thị xuyên suốt khi D01–D10 chưa chốt đầy đủ ở giai đoạn kiểm thử nội bộ; không gắn nhãn đánh giá chính thức. |

### 6.4. Thiết kế màn hình V1.0 — Tích hợp trong Trả kết quả (`/results/:id` & `/results-view/:id`)

#### 6.4.1. Điểm neo giao diện và chế độ xem đồng thời với form kết quả

- **Header (`result-entry-header.component.html`)**: đặt 1 nút pill gọn cạnh nút `Báo cáo & PDF` (desktop `md+`):
  - Biểu tượng `fa-chart-line` + nhãn `QC` + chip số cảnh báo (`2` đỏ nếu có `OUT_OF_CONTROL`, `n/20` xám nếu đang thu thập, chấm xanh nếu tất cả trong kiểm soát).
  - Bấm vào nút này chuyển ngay sang Tab `QC & Xu hướng` (hoặc cuộn mượt về vùng tab). **Không** hợp nhất vào `Live Preflight Readiness Pill`.
- **Workspace Mode Tab Strip (đặt ngay dưới `<app-result-run-metadata>`, bên ngoài khối `pointer-events-none`)**:
  - Dùng mẫu `soft-ui-tab-strip` với 2 tab ngang hàng:
    1. `Nhập kết quả` (mặc định — hiển thị toàn bộ `<app-result-prefix-tabs>`, `Tách phiếu in` và `<app-sop-entry-outlet>` như hiện hữu).
    2. `QC & Xu hướng` + badge trạng thái tổng hợp của mẻ (`2 mất kiểm soát` / `Chờ duyệt` / `38 đạt`).
  - Phía phải thanh tab hiển thị nhãn ngữ cảnh gọn: `Cảnh báo mềm · Không chặn xuất PDF` (kèm chip `Bản xem trước` khi dữ liệu đang là nháp).
- **Dải cảnh báo mềm không chặn (chỉ hiện khi đang ở Tab `Nhập kết quả` và mẻ có ít nhất 1 chỉ tiêu `OUT_OF_CONTROL`)**:
  - Thanh mảnh 1 dòng (`rounded-xl border border-red-200 bg-red-50/70 dark:border-red-900/40 dark:bg-red-950/20 px-3.5 py-2`), liệt kê tối đa 3 chỉ tiêu đầu (`Chlorpyrifos (R4), Diazinon (R1)...`) + nút `Xem biểu đồ QC` và nút thu gọn (`fa-xmark`) trong phiên xem hiện tại.
  - Khi không có vi phạm (`IN_CONTROL` / `COLLECTING`), không hiện dải banner này để giữ không gian nhập liệu sạch tối đa.

#### 6.4.2. Wireframe Desktop (`>= 1280px`, khi đóng khung PDF phải)

```text
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ [←] Nhập Dữ Liệu Phân Tích · SOP 9.14 · ME-2026-1217                                          │
│     [Đã lưu] [✓ Sẵn sàng PDF] [QC • 2 cảnh báo] [Báo cáo & PDF (1)] [Nhập Excel] [Xuất PDF]  │
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ ▸ Thông tin mẻ: ME-2026-1217 · GC-MS/MS 01 · 17/12/2026 · KTV Nguyễn A · [12 mẫu]         [▾] │
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ [ Nhập kết quả ]  [● QC & Xu hướng • 2 mất kiểm soát ]   (Bản xem trước · Không chặn xuất PDF)│
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ [Tất cả: 45] [● Mất kiểm soát: 2] [▲ Chờ duyệt/Lỗi: 3] [◷ Thu thập: 5] [✓ Kiểm soát: 35]     │
│ [🔍 Tìm chỉ tiêu...] [Loại QC: QC_SPIKE ▾] [Nền QC: Thủy sản ▾] [Mức: 5 ppb ▾]     [↻ Làm mới]│
├────────────────────────────────────────┬──────────────────────────────────────────────────────┤
│ DANH SÁCH CHỈ TIÊU QC (42%)            │ CHI TIẾT CHUỖI & BIỂU ĐỒ SHEWHART (58%)              │
│ (Ưu tiên Mất kiểm soát lên đầu)        │                                                      │
│ ┌────────────────────────────────────┐ │ Chlorpyrifos  [● Mất kiểm soát] [Bản xem trước]      │
│ │▎Chlorpyrifos     4,57  91,4%       │ │ SOP 9.14 · QC_SPIKE · Thủy sản · 5 ppb · µg/kg       │
│ │▎QC_SPIKE·5ppb  [● R4] [● R2]       │ │ Baseline v2 (N=25, từ 01/11/26) [Chi tiết/Duyệt ▸]   │
│ ├────────────────────────────────────┤ ├──────────────────────────────────────────────────────┤
│ │ Diazinon         5,89 117,8%       │ │ ! VI PHẠM QUY TẮC (bấm chip để tô sáng trên biểu đồ):│
│ │ QC_SPIKE·5ppb  [● R1]              │ │   [R4] 7 điểm liên tiếp dưới CL (03/12 → 17/12)      │
│ ├────────────────────────────────────┤ │   [R2] 2/3 điểm liên tiếp vùng A dưới (14/12 → 17/12)│
│ │ Carbaryl         4,92  98,4%       │ │   Lưu ý 05.1.13-ST: điều tra nguyên nhân; không chặn │
│ │ QC_SPIKE·5ppb  [▲ Chờ duyệt 20/20] │ │   lưu/xuất báo cáo.                                  │
│ ├────────────────────────────────────┤ ├──────────────────────────────────────────────────────┤
│ │ Fipronil         5,11 102,2%       │ │ [20 điểm][30 điểm][90 ngày][Ngày▾]  [☑ Vùng A/B] [⤢]│
│ │ QC_SPIKE·5ppb  [◷ 14/20 ██████░░]  │ │  µg/kg                                               │
│ ├────────────────────────────────────┤ │  5,5 ──UCL (5,42)──────────────────────────────────  │
│ │ Atrazine         4,76  95,2%       │ │  5,3 -- +2Sₜᵦ (Vùng A) ---------------------------   │
│ │ QC_SPIKE·5ppb  [✓ Trong kiểm soát] │ │  5,1 ·· +1Sₜᵦ (Vùng B) ···························   │
│ ├────────────────────────────────────┤ │  4,9 ══ CL (4,95) ══════════●══●═══════════════════  │
│ │ Imidacloprid     ND     —          │ │  4,7 ·· -1Sₜᵦ ·······●··●··························  │
│ │ QC_SPIKE·5ppb  [▲ Dữ liệu ND]      │ │  4,5 -- -2Sₜᵦ ---●--●----◆-------------------------  │
│ └────────────────────────────────────┘ │  4,4 ──LCL (4,48)──────────────────────────────────  │
│                                        │      03/12  06/12  09/12  12/12  15/12  17/12(Nháp)  │
│                                        │ ▸ Xem bảng số liệu điểm biểu đồ (A11y / copy)        │
│                                        ├──────────────────────────────────────────────────────┤
│                                        │ X̄: 4,95 | Sₜᵦ: 0,15 | t(df=24): 3,13 | UCL: 5,42     │
│                                        │ Cửa sổ vi phạm: [ME-1203 ↗] [ME-1209 ↗] [ME-1217 ●]  │
└────────────────────────────────────────┴──────────────────────────────────────────────────────┘
```

#### 6.4.3. Đặc tả tương tác từng khối trong Tab `QC & Xu hướng`

- **Thanh KPI lọc nhanh (`app-qc-run-summary`)**:
  - Hiển thị số lượng chuỗi theo từng nhóm (`Tất cả`, `Mất kiểm soát`, `Chờ duyệt / Dữ liệu chưa phù hợp`, `Đang thu thập`, `Trong kiểm soát`). Bấm vào từng chip để lọc nhanh bảng chỉ tiêu.
  - Dải metadata đồng bộ gọn phía trên/dưới bộ lọc: hiển thị rõ `Đánh giá trên bản nháp (chưa ghi lịch sử)` hoặc `Đã đồng bộ Rev #3 lúc 10:15 17/12/2026`. Nếu nhánh đồng bộ nền đang chờ đối soát hoặc gặp lỗi mạng, hiển thị pill trạng thái nhẹ kèm nút `Đối soát lại`.
- **Bảng chỉ tiêu QC (`app-qc-analyte-table`)**:
  - Sắp xếp mặc định theo thứ tự ưu tiên nghiệp vụ: `OUT_OF_CONTROL` → `INVALID_DATA` → `PENDING_APPROVAL` → `COLLECTING` → `IN_CONTROL` → `UNAVAILABLE`.
  - Mỗi dòng hiển thị đủ thông tin chống nhầm chuỗi: Tên chỉ tiêu, dòng phụ khóa chuỗi (`Loại QC · Mức QC · Nền mẫu QC · Đơn vị`), giá trị nồng độ (`font-mono tabular-nums`, phân biệt rõ `0` đo được với `ND` / `<LOQ` / trống), `% Thu hồi` (thông tin bổ trợ), tiến độ/phiên bản baseline (`v2` hoặc `14/20`) và tất cả huy hiệu trạng thái/quy tắc vi phạm.
  - **Tải dữ liệu theo nhu cầu (On-demand)**: danh sách trái chỉ dùng tóm tắt đánh giá của mẻ hiện tại; chỉ khi một chỉ tiêu được chọn (mặc định tự chọn chỉ tiêu `OUT_OF_CONTROL` đầu tiên, nếu không có thì chọn dòng đầu) mới gọi `QcQueryService` tải lịch sử giới hạn để vẽ biểu đồ.
  - Khi mở đồng thời khung `Báo cáo & PDF` ở bên phải (`isPdfPaneOpen()`): Tab `QC & Xu hướng` tự động xếp dọc (Bảng chỉ tiêu tối đa `max-h-[260px]` phía trên, Biểu đồ full chiều rộng phía dưới) để biểu đồ không bị bóp hẹp.
- **Panel Chi tiết Chuỗi (`app-qc-trend-panel`)**:
  - Header hiển thị khóa chuỗi đầy đủ, nút chuyển sang chuỗi `% Thu hồi` bổ trợ (chỉ hiện nếu SOP có cấu hình chuỗi thu hồi tách riêng; mặc định luôn là **Nồng độ chất phân tích** theo mục V), chip phiên bản baseline đang áp dụng và nút `Chi tiết / Duyệt baseline`.
  - Thẻ **Giải thích Vi phạm Quy tắc**: liệt kê mọi quy tắc vi phạm tại điểm mới nhất (`R1`–`R5`) với câu diễn giải rõ cho kiểm nghiệm viên (gồm hướng trên/dưới và khoảng ngày cửa sổ). Bấm hoặc hover vào chip từng quy tắc sẽ làm nổi bật đúng tập điểm thuộc cửa sổ đó trên biểu đồ và trong danh sách mẻ nguồn bên dưới.
  - **Chế độ Chỉ xem (`/results-view/:id`)**: ẩn nhãn nháp khi mẻ đã hoàn thành, giữ nguyên tương tác lọc/chọn chỉ tiêu/hover biểu đồ/mở mẻ nguồn và mở drawer baseline (chỉ đọc hoặc duyệt nếu đúng quyền D07).

### 6.5. Thiết kế Biểu đồ Shewhart (`app-shewhart-chart` — Chart.js 4)

- **Công nghệ và hiệu năng**:
  - Sử dụng `chart.js` (`^4.4.1`) được lazy-load theo nhu cầu khi mở Tab QC hoặc Dashboard, không tăng kích thước bundle khởi động của màn hình nhập kết quả.
  - Giữ nguyên instance Chart khi đổi Light/Dark Mode (cập nhật màu cấu hình và gọi `chart.update('none')` giống quy ước `dashboard.component.ts`), tránh giật khung hình.
  - Khung bao ngoài có chiều cao cố định tối thiểu (`h-[300px] sm:h-[340px]`) để đạt chuẩn `ui-zero-jump`.
- **Trục tọa độ và giới hạn kiểm soát**:
  - **Trục X**: `Ngày phân tích` (`dd/MM/yy`) theo thứ tự thời gian nghiệp vụ ổn định (không dùng thời điểm ghi log làm trục chính). Khi nhiều điểm trùng ngày, phân biệt bằng thứ tự ổn định trong khóa sắp xếp và hiển thị đầy đủ mã mẻ/giờ trong tooltip. Nếu cấu hình D05 quy định không nối qua điểm thiếu, cấu hình `spanGaps: false`.
  - **Trục Y**: `Nồng độ (<đơn vị>)` (hoặc `% Thu hồi` khi người dùng chủ động chuyển sang chuỗi phụ). Tự động tính biên `suggestedMin` / `suggestedMax` mở rộng thêm 10–15% ngoài `[min(LCL, dữ liệu), max(UCL, dữ liệu)]` để đường UCL/LCL và điểm vượt ngưỡng không bao giờ bị cắt.
  - **Các đường chuẩn và dải vùng (vẽ bằng Chart.js canvas plugin nhẹ)**:
    - `UCL` & `LCL` (`X̄ ± t × Sₜᵦ`): đường nét liền đỏ (`#dc2626` / Dark `#f87171`, `1.75px`), có nhãn số ghim gọn lề phải.
    - `±2 Sₜᵦ` (ranh giới Vùng A/B): đường nét đứt hổ phách (`#d97706` / Dark `#fbbf24`, `dash: [6, 4]`), có thể bật/tắt cùng lớp vùng.
    - `±1 Sₜᵦ` (ranh giới Vùng B/C): đường nét chấm xám xanh (`#64748b` / Dark `#94a3b8`, `dash: [3, 3]`).
    - `CL` (`X̄`): đường nét liền xanh ngọc/chàm (`#059669` / Dark `#34d399`, `1.75px`).
    - **Dải màu vùng A/B/C** (mặc định bật, có công tắc tắt): lớp phủ siêu nhẹ (opacity 5–8%) giúp phân biệt tức thì Vùng C (giữa), Vùng B (vàng nhạt), Vùng A (cam nhạt) và Ngoài kiểm soát (đỏ nhạt).
  - **Phân đoạn theo phiên bản Baseline**: nếu khoảng thời gian hiển thị đi qua nhiều phiên bản baseline (ví dụ `v1` chuyển sang `v2`), vẽ đường dọc nét đứt ghi nhãn `Baseline v2` tại mốc `effectiveFrom` và vẽ giới hạn dạng bậc (`stepped`) đúng theo từng giai đoạn — **không** lấy giới hạn `v2` phủ ngược lên giai đoạn lịch sử của `v1`.
  - **Trạng thái chưa có baseline chính thức**:
    - `COLLECTING` (`n < 20`): chỉ vẽ chuỗi điểm đo nối tuyến theo thời gian (không vẽ UCL/LCL), kèm thanh thông báo `Cần thêm (20 - n) điểm hợp lệ để lập baseline`.
    - `PENDING_APPROVAL` (`n >= 20`, chưa duyệt): vẽ đường CL/UCL/LCL dự kiến dạng nét đứt mờ kèm nhãn góc trên `Giới hạn dự kiến — Chưa phê duyệt`.
- **Mã hóa điểm dữ liệu & cửa sổ vi phạm**:
  - Điểm bình thường: tròn đặc (`r=4`).
  - Điểm vi phạm (`OUT_OF_CONTROL`): hình thoi đỏ (`rectRot`, `r=6.5`), viền trắng/tối tạo độ tương phản cao.
  - Điểm thuộc cửa sổ của quy tắc đang chọn (ví dụ 7 điểm của `R4`): hiển thị vòng hào quang/viền đỏ nổi bật bao quanh toàn bộ cửa sổ để kiểm nghiệm viên nhìn rõ xu hướng chuỗi điểm.
  - Điểm bản nháp (`PREVIEW`): vòng tròn rỗng nét đứt màu indigo (`r=6.5`) kèm nhãn `Nháp` ở cuối chuỗi.
  - Điểm bị loại khỏi baseline (khi bật công tắc `Hiện điểm đã loại`): dấu `×` màu xám (`crossRot`), không nối vào chuỗi chính.
- **Tooltip tương tác & Bảng dữ liệu truy cập (A11y)**:
  - Hover (desktop) hoặc chạm vào điểm (mobile) hiển thị tooltip giàu ngữ cảnh: `Ngày phân tích`, `Mã mẻ`, `Mã QC`, `Nồng độ + đơn vị`, `% Thu hồi` (nếu có), `Thiết bị / Phiên bản SOP / Lô QC / KTV` (nếu có), `Baseline áp dụng + vùng (C/B/A/Ngoài UCL)`, `Quy tắc vi phạm & lý do` và nhãn `(Bản xem trước)` nếu là nháp.
  - Bấm vào 1 điểm mở thẻ hành động nhanh ngay dưới biểu đồ (hoặc popover) chứa link `Mở mẻ nguồn (/results-view/:id) ↗` mở tab mới để không làm gián đoạn công việc nhập liệu hiện tại.
  - Thanh công cụ biểu đồ gồm: chọn phạm vi (`20 điểm`, `30 điểm`, `50 điểm`, `90 ngày`, `Tùy chọn` với `<app-date-range-filter>` — luôn giới hạn theo D09), công tắc `Vùng A/B`, công tắc `Điểm đã loại`, nút `Phóng to` (mở `<app-modal-shell size="2xl" variant="viewer">`), và nút `Tải ảnh PNG` (phục vụ đính kèm hồ sơ xử lý 05.1.13-ST).
  - Khối `<details>` `Xem bảng số liệu điểm biểu đồ` ngay dưới canvas cung cấp bảng văn bản đầy đủ cho bàn phím, trình đọc màn hình và đối chiếu nhanh.

### 6.6. Drawer Quản lý và Phê duyệt Baseline (`app-qc-baseline-drawer`)

Sử dụng `<app-modal-shell placement="drawer" size="xl">` mở trượt từ cạnh phải (đóng gói trong component riêng). Người không có quyền phê duyệt theo D07 vẫn mở được ở chế độ **Chỉ xem** để tra cứu công thức, danh sách điểm nguồn và audit.

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Quản lý & Phê duyệt Baseline                                     [✕] │
│ Chlorpyrifos · SOP 9.14 · QC_SPIKE · Thủy sản · 5 ppb · µg/kg        │
├──────────────────────────────────────────────────────────────────────┤
│ Trạng thái: [▲ Chờ phê duyệt baseline (22/20 điểm hợp lệ)]           │
│ Phiên bản công thức: 05.1.11-ST-v1 (Cấu hình đã xác nhận D01–D05)    │
├──────────────────────────────────────────────────────────────────────┤
│ 1. SO SÁNH THỐNG KÊ (Hiện hành: Chưa có  →  Dự kiến: v1)             │
│  ┌──────────────┬───────────┬──────────┬───────────┬──────────────┐  │
│  │ N hợp lệ: 22 │ X̄: 4,95   │ Sₜᵦ: 0,15│ df: 21    │ t(99,7%):3,38│  │
│  │ UCL: 5,46    │ +2S: 5,25 │ +1S: 5,10│ -1S: 4,80 │ LCL: 4,44    │  │
│  └──────────────┴───────────┴──────────┴───────────┴──────────────┘  │
├──────────────────────────────────────────────────────────────────────┤
│ 2. DANH SÁCH ĐIỂM NGUỒN (22 hợp lệ · 1 bị loại có lý do)             │
│  Ngày      Mã mẻ        Mã QC     Giá trị  Rev  Trạng thái  Thao tác │
│  15/11/26  ME-1115 ↗    QC_SPIKE   4,98    #1   [Đưa vào]   [Loại]   │
│  18/11/26  ME-1118 ↗    QC_SPIKE   2,10    #1   [Đã loại]   [Khôi]   │
│    └─ Lý do loại (D10): Nhiễm chéo ống chiết, đã ghi KPH-2026-08     │
│  ... (phân trang / cuộn độc lập trong khung)                         │
├──────────────────────────────────────────────────────────────────────┤
│ 3. HIỆU LỰC & PHÊ DUYỆT (chỉ hiển thị với vai trò được ủy quyền D07) │
│  Ngày hiệu lực: [ <app-date-picker> 17/12/2026 ] (Áp dụng điểm mới)  │
│  Ghi chú phê duyệt: [ Xác nhận khớp bảng tính kiểm chứng...        ] │
│  ℹ Baseline đã duyệt là bất biến; thay đổi sau này sẽ tạo bản v2.    │
├──────────────────────────────────────────────────────────────────────┤
│ 4. LỊCH SỬ PHIÊN BẢN BASELINE (<app-ui-timeline>)                    │
│  ● v1 (Dự kiến) — 22 điểm hợp lệ · Đang chờ quản lý kỹ thuật duyệt   │
├──────────────────────────────────────────────────────────────────────┤
│                                [Đóng]  [Phê duyệt & kích hoạt v1]    │
└──────────────────────────────────────────────────────────────────────┘
```

**Quy tắc tương tác bắt buộc trong Drawer Baseline**:
- **Loại điểm có dấu vết (D10)**: bấm `Loại` mở ô nhập **bắt buộc lý do loại** ngay tại dòng (không xóa điểm khỏi hệ thống); khi loại/khôi phục điểm, bảng thống kê dự kiến tự tính lại tức thời và kiểm tra lại ngưỡng `N >= 20`.
- **Chặn phê duyệt dữ liệu không hợp lệ**: tự động vô hiệu hóa nút `Phê duyệt & kích hoạt` kèm cảnh báo rõ khi `N < 20`, `Sₜᵦ = 0`, dữ liệu không hữu hạn, `LCL >= UCL`, cấu hình công thức đang ở trạng thái thử nghiệm chưa duyệt, hoặc người dùng không có quyền/vi phạm quy tắc không tự duyệt (D07).
- **Tạo baseline mới song song**: khi chuỗi đã có `v1 (ACTIVE)`, nút `Tạo dự thảo baseline mới (v2)` tạo bản nháp song song hiển thị bảng so sánh `v1` vs `v2` trước khi xác nhận; `v1` chỉ chuyển sang `RETIRED` và giữ nguyên bất biến cho lịch sử sau khi `v2` được duyệt chính thức.
- **Xác nhận cuối cùng**: bấm `Phê duyệt & kích hoạt` gọi `ConfirmationService` tóm tắt `N`, `X̄`, `UCL`, `LCL`, ngày hiệu lực để tránh bấm nhầm.

### 6.7. Thiết kế màn hình V1.1 — Dashboard QC tập trung (`/quality-control`)

Áp dụng đúng cấu trúc Master-Detail chuẩn LIMS (tương đồng `result-explorer-page.component.html`):

```text
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ [📈] Giám sát QC & Xu hướng                  [ Tất cả chuỗi | Cảnh báo | Chờ duyệt | TK* ]  │
│      Theo dõi biểu đồ Shewhart, tiến độ baseline và cảnh báo theo 05.1.11-ST                │
├──────────────────┬──────────────────┬──────────────────┬────────────────────────────────────┤
│ ● Mất kiểm soát  │ ▲ Chờ duyệt BL   │ ◷ Đang thu thập  │ ✓ Trong kiểm soát                  │
│        4         │        7         │       19         │        112                         │
├──────────────────┴──────────────────┴──────────────────┴────────────────────────────────────┤
│ <app-toolbar>: [🔍 Tìm chỉ tiêu / mã mẻ] [SOP ▾] [Loại QC ▾] [Nền QC ▾] [Mức ▾] [Ngày ▾]    │
├────────────────────────────────────────┬────────────────────────────────────────────────────┤
│ DANH SÁCH CHUỖI QC (Phân trang 25/tr)  │ CHI TIẾT CHUỖI ĐANG CHỌN                           │
│ ┌────────────────────────────────────┐ │ Header chuỗi + Nút [Quản lý / Duyệt baseline ▸]    │
│ │▎Chlorpyrifos · SOP 9.14            │ │ ─────────────────────────────────────────────────  │
│ │▎QC_SPIKE · Thủy sản · 5 ppb        │ │ Biểu đồ Shewhart đầy đủ (<app-shewhart-chart>)     │
│ │▎[● R4, R2] · 17/12/2026 · v2       │ │                                                    │
│ ├────────────────────────────────────┤ │ ─────────────────────────────────────────────────  │
│ │ Carbaryl · SOP 9.14                │ │ [Điểm lịch sử] [Lịch sử Baseline] [Ghi chú V1.2]   │
│ │ QC_SPIKE · Thủy sản · 5 ppb        │ │  • Bảng điểm lịch sử có phân trang + link mẻ nguồn │
│ │ [▲ Chờ duyệt 20/20] · 16/12/2026   │ │  • Timeline phiên bản baseline (<app-ui-timeline>) │
│ └────────────────────────────────────┘ │                                                    │
│  Hiển thị 1–25 / 142   [‹ Trước][Sau ›]│                                                    │
└────────────────────────────────────────┴────────────────────────────────────────────────────┘
* Tab "TK" (Thống kê nội bộ) chỉ bật ở V1.2.
```

- **Kiểm soát chi phí đọc Firestore**:
  - Danh sách bên trái đọc từ collection tóm tắt `qcSeries` có phân trang (`pageSize = 25`, cursor-based), không mở real-time listener cho toàn bộ `qcPoints`.
  - Chi tiết lịch sử điểm và biểu đồ bên phải chỉ truy vấn khi người dùng chọn 1 chuỗi cụ thể và luôn giới hạn theo khoảng thời gian/số điểm D09.
- **Điều hướng**:
  - Đăng ký route `/quality-control` (và `/quality-control/:seriesId` để chia sẻ deep-link trực tiếp tới 1 chuỗi QC cụ thể), bảo vệ bởi `permissionGuard` với quyền đọc phù hợp và cờ bật V1.1.
  - Bấm vào thẻ KPI phía trên tự động áp bộ lọc trạng thái tương ứng.

### 6.8. Thiết kế mở rộng V1.2 — Ghi chú xử lý tự nguyện và Thống kê giám sát

- **Khối Ghi chú xử lý tự nguyện (`app-qc-note-panel`)**:
  - Đặt trong chi tiết điểm vi phạm của Tab `QC & Xu hướng` (trên mẻ đã lưu) và trang `/quality-control`.
  - Luôn gắn nhãn phụ rõ ràng: `Tự nguyện — không bắt buộc để lưu hoặc xuất báo cáo`.
  - Trường nhập liệu:
    - Phân loại nhanh (tùy chọn): `Đang điều tra`, `Đã khắc phục kỹ thuật`, `Cảnh báo sai đã xác nhận`, `Ghi chú khác`.
    - Mã hồ sơ công việc không phù hợp theo `05.1.13-ST` (tùy chọn, vd: `KPH-2026-12`).
    - Nội dung ghi chú ngắn (tối đa 1000 ký tự).
  - Lưu sửa ghi chú dưới dạng lịch sử revision hiển thị bằng `<app-ui-timeline>` (tác giả, thời điểm, nội dung, trạng thái đã sửa); không cho xóa cứng log.
- **Tab Thống kê giám sát nội bộ (V1.2, trên `/quality-control`)**:
  - Thẻ tổng quan theo kỳ chọn bằng `<app-date-range-filter>`: Tổng lượt cảnh báo, phân bố theo quy tắc `R1`–`R5` (biểu đồ cột ngang Chart.js), tỷ lệ cảnh báo sai đã xác nhận, tỷ lệ chuỗi đã có baseline chính thức theo từng SOP.
  - Khối **Sức khỏe đồng bộ QC**: hiển thị số mẻ đã đồng bộ / chờ đối soát / lỗi đồng bộ gần nhất theo phạm vi SOP và nút `Đối soát lại theo phạm vi` (dành cho vai trò vận hành/quản trị).

### 6.9. Responsive, bàn phím, khả năng tiếp cận và ma trận trạng thái biên

#### 6.9.1. Hành vi theo kích thước màn hình

| Breakpoint | Tab `QC & Xu hướng` trong `/results/:id` | Dashboard `/quality-control` (V1.1) | Drawer Baseline |
|---|---|---|---|
| **Desktop rộng (`>= 1280px`)** | 2 cột Master-Detail (`42%` danh sách / `58%` biểu đồ). Nếu mở song song khung PDF phải (`isPdfPaneOpen`) → tự xếp dọc để giữ độ rộng biểu đồ. | 2 cột `lg:grid-cols-[minmax(360px,430px)_minmax(0,1fr)]`, KPI 4 cột. | Slide-over drawer rộng `sm:max-w-[680px]` bên phải. |
| **Tablet (`768px – 1279px`)** | Xếp dọc 1 cột: bảng chỉ tiêu `max-h-[280px]` cuộn độc lập phía trên, biểu đồ toàn chiều rộng phía dưới. | KPI 2×2; danh sách chuỗi phía trên hoặc thu gọn khi mở chi tiết. | Drawer trượt toàn chiều cao, cuộn độc lập phần thân. |
| **Mobile (`< 768px`)** | Danh sách chỉ tiêu dạng thẻ (`min-h-[44px]`), chọn chỉ tiêu chuyển sang màn chi tiết biểu đồ kèm nút `← Danh sách chỉ tiêu`. Bottom bar giữ nguyên `Lưu nháp` & `Xuất PDF`, chỉ thêm 1 nút pill `QC` cạnh `PDF`. | Giao diện 1 cột có nút `← Danh sách chuỗi` giống `result-explorer`; bộ lọc gọn theo hàng dọc, dùng `<app-section-switcher>` cho tab dài. | Drawer chiếm `100vw` (`rounded-none`) với nút đóng `44×44px` (`fa-xmark`) và footer an toàn `env(safe-area-inset-bottom)`. |

#### 6.9.2. Bàn phím và Accessibility (A11y)

- Thanh tab dùng `role="tablist"`, `role="tab"`, `aria-selected`; chuyển tab bằng phím mũi tên trái/phải.
- Bảng chỉ tiêu hỗ trợ điều hướng `↑ / ↓` để đổi chuỗi đang xem, `Enter` để mở chi tiết trên mobile.
- Thông báo cập nhật số lượng cảnh báo dùng `aria-live="polite"` (không dùng `assertive` gây gián đoạn khi nhập liệu).
- Biểu đồ `<canvas>` gắn `role="img"` + `aria-label` động tóm tắt trạng thái/CL/UCL/LCL + đi kèm bảng dữ liệu văn bản mở rộng được (`<details>`) cho trình đọc màn hình và người dùng chỉ dùng bàn phím.
- Mọi drawer/modal dùng `<app-modal-shell>` (tự động có focus trap, `aria-labelledby`, đóng bằng `Escape`).
- Tất cả nút bấm tương tác trên mobile đạt kích thước tối thiểu `44×44px` (`min-h-[44px]`).

#### 6.9.3. Ma trận trạng thái biên bắt buộc xử lý

| Trạng thái biên | Hành vi giao diện mong đợi |
|---|---|
| Feature flag tắt / SOP chưa nằm trong phạm vi bật | Không render tab, nút pill, banner hay route QC; 0 lời gọi đọc/ghi QC. |
| Đang tải lần đầu (`Loading`) | Hiển thị `<app-skeleton>` khớp chiều cao của KPI strip, bảng chỉ tiêu và khung biểu đồ (`h-[340px]`) để không nhảy layout. |
| Mẻ mới chưa có dữ liệu QC | Hiển thị `<app-empty-state icon="fa-flask-vial">` hướng dẫn nhập `QC_SPIKE` / `QC_BLANK` ở tab `Nhập kết quả` để xem bản xem trước. |
| Người dùng đang gõ/dán số liệu ở bản nháp | Tính lại preview QC sau debounce `300–500ms`; không làm giật con trỏ nhập liệu; gắn rõ nhãn `Bản xem trước (Nháp)`. |
| Lỗi mạng / timeout / mất quyền đọc QC (`UNAVAILABLE`) | Hiển thị thẻ trạng thái trung tính kèm nút `Thử lại` và thông báo `Luồng lưu và xuất báo cáo vẫn hoạt động bình thường`; không hiện toast lỗi lặp lại làm phiền. |
| Mẻ bị khóa bởi người khác / Chỉ xem / Đã hoàn thành | Tab `QC & Xu hướng` và Drawer Baseline (chỉ đọc) **vẫn tương tác đầy đủ** (không bị chặn bởi `pointer-events-none` của form nhập liệu). |
| SOP đa hoạt chất (40–100+ chỉ tiêu) | Danh sách chỉ tiêu hỗ trợ tìm nhanh không dấu (`normalizeVietnameseSearchText`), lọc trạng thái, cuộn độc lập và chỉ tải lịch sử biểu đồ cho đúng 1 chuỗi đang chọn. |
| Chế độ In (`@media print`) | Ẩn thanh tab/nút lọc/drawer QC bằng `print:hidden` để không ảnh hưởng đầu ra in ấn hiện hữu. |

### 6.10. Hợp đồng kiểm thử giao diện và Guardrails bắt buộc

Khi triển khai P3 (V1.0), P5 (V1.1) và P6 (V1.2), phần giao diện chỉ đạt cổng khi đồng thời thỏa mãn:

1. **UI Guardrails (`npm run test:ui-guardrails`)**: 0 lỗi màu Tailwind không định nghĩa, 0 `fa-times`, 0 `<input type="date">`, 0 overlay `fixed inset-0` ngoài `<app-modal-shell>`, 0 vi phạm thuần khiết `<app-page-header>`.
2. **UI Primitives Contract (`qc-ui-primitives.contract.test.ts` & hồi quy `result-list-ui-primitives.contract.test.ts`)**: xác nhận sử dụng đúng primitives dùng chung và giữ nguyên toàn bộ contract của `result-entry.component.html`, `result-entry-header.component.html`, `batch-detail-view.component.ts`.
3. **Zero-Jump & Multi-State Audit (`npm run test:ui-zero-jump`)**: không vỡ bố cục, không nhảy CLS trên Light/Dark Mode, sidebar mở rộng/thu gọn, mobile và print.
4. **Hồi quy không chặn Report**: kiểm thử tích hợp xác nhận nút `Lưu nháp`, `Xuất PDF` và `Live Preflight Readiness Pill` giữ nguyên 100% hành vi khi có cảnh báo đỏ R1–R5, thiếu baseline, `INVALID_DATA` hoặc `UNAVAILABLE`.

## 7. Kế hoạch thực hiện và checklist

### P0 — Khảo sát, chốt phạm vi (1–2 ngày công)

- [x] P0-01 Ghi nhận git status, branch, các thay đổi sẵn có; xác định cách làm việc không đụng thay đổi đó.
- [ ] P0-02 Đọc lại mục IV.4, V.1–V.3 và hình công thức bản Word; lập bảng truy xuất yêu cầu.
- [ ] P0-03 Kiểm kê SOP, cấu trúc dữ liệu QC, mapping mã chỉ tiêu, mẫu nền, mức QC, đơn vị và ngày.
- [ ] P0-04 Xác minh cách lưu draft/final, merge run, revision, publish và re-publish; lập sơ đồ luồng.
- [ ] P0-05 Chọn SOP thí điểm, tạo fixture ẩn danh có QC hợp lệ và lỗi thực tế.
- [ ] P0-06 Rà rules/indexes/quyền/chi phí Firebase, thư viện chart và script build/test.
- [x] P0-07 Ghi lại D01–D10; phân loại quyết định nào chặn đánh giá chính thức.
- [ ] P0-08 Đo baseline thời gian và thao tác Firestore của luồng lưu/xuất hiện hữu.

**Cổng G0:** bảng mapping, fixture, sơ đồ tích hợp, hồ sơ quyết định và phép đo ban đầu có sẵn. Không yêu cầu đủ dữ liệu sản xuất mới được xây engine.

### P1 — Engine thống kê và rules (2–3 ngày công)

- [x] P1-01 Tạo model và hợp đồng cấu hình có phiên bản; quy định validation (hợp đồng mô phỏng).
- [x] P1-02 Hiện thực thống kê, Student, giới hạn và vùng theo cấu hình đã xác nhận hoặc mô phỏng có nhãn.
- [x] P1-03 Hiện thực R1–R5 thuần, nhận diện mọi rule hit cùng cửa sổ điểm.
- [x] P1-04 Xử lý N<20, null/NaN/Infinity, SD=0, giới hạn sai, điểm bằng nhau và ranh giới.
- [x] P1-05 Unit test hai phía và các trường hợp biên, không vi phạm, vi phạm đồng thời.
- [ ] P1-06 Đối chiếu với bộ tính độc lập do quản lý kỹ thuật xác nhận; lưu fixture và expected values.
- [x] P1-07 Kiểm tra không tự thay đổi baseline khi thêm điểm.

**G1:** engine test đạt; quyết định chưa chốt có nhãn thử nghiệm; không sử dụng thống kê chưa duyệt để kết luận chính thức.

### P2 — Adapter, lưu trữ, baseline (3–5 ngày công)

- [ ] P2-01 Adapter SOP 9.14 (hoặc SOP đã chọn tại G0), registry và kiểm thử mapping.
- [ ] P2-02 Xác định ID series và ID điểm logic; test chống trùng khi lưu/xuất lại/gộp mẻ.
- [ ] P2-03 Mô hình baseline, preview, phê duyệt, phiên bản, hiệu lực và audit.
- [ ] P2-04 Truy vấn lịch sử có giới hạn, pagination, xác định thứ tự ổn định.
- [ ] P2-05 Đồng bộ ngoài đường xử lý chính; cơ chế retry/đối soát; phân biệt draft với lịch sử.
- [ ] P2-06 Xử lý revision, nguồn bị xóa/hủy, nhập lùi ngày, tính lại cửa sổ bị ảnh hưởng.
- [ ] P2-07 Rules/indexes; test truy cập trái quyền, sửa baseline và giả mạo điểm.
- [ ] P2-08 Test timeout, lỗi lưu QC, mất mạng, đóng/mở trang, khôi phục không trùng.
- [ ] P2-09 Tài liệu mapping và hướng dẫn điều tra dữ liệu thiếu.

**G2:** chuỗi QC đúng nguồn, tái lập được đánh giá, không trùng, không ghi trái quyền; lỗi QC không ảnh hưởng kết quả nguồn.

### P3 — Giao diện V1.0 (3–4 ngày công)

- [ ] P3-01 Feature flag mặc định tắt (`feature-rollout`), bật theo SOP/phạm vi được duyệt; khi tắt không render bất kỳ thành phần QC nào.
- [ ] P3-02 Thanh tab `Nhập kết quả` / `QC & Xu hướng` (đặt ngoài khối `pointer-events-none`), pill header/mobile, dải cảnh báo mềm 1 dòng, hỗ trợ cả `/results/:id` và `/results-view/:id` (chỉ đọc) cùng trạng thái tải/thiếu/lỗi.
- [ ] P3-03 Biểu đồ Shewhart (`chart.js` lazy-load, thích ứng Light/Dark Mode), phân đoạn phiên bản baseline, mã hóa hình dạng điểm, tooltip truy xuất mẻ, phóng to (`app-modal-shell`) và bảng số liệu A11y.
- [ ] P3-04 Bảng chỉ tiêu QC sắp xếp ưu tiên, chip KPI lọc nhanh, bộ lọc đa chiều (tìm không dấu, loại QC, nền QC, mức QC, `<app-date-range-filter>`), hiển thị nhiều rule hit và tô sáng cửa sổ vi phạm.
- [ ] P3-05 Drawer quản lý và duyệt baseline (`app-qc-baseline-drawer` dùng `<app-modal-shell placement="drawer">`, `<app-date-picker>`, `<app-ui-timeline>`) có phân quyền D07, loại điểm kèm lý do D10 và xác nhận bất biến.
- [ ] P3-06 Preview nháp có debounce và nhãn rõ; không đụng `Live Preflight Readiness Pill`, không thêm modal/checkbox bắt buộc.
- [ ] P3-07 Responsive (`xl`/`md`/`mobile`), bàn phím, A11y, giới hạn truy vấn/biểu đồ, `qc-ui-primitives.contract.test.ts`, vượt qua `npm run verify:ui-release`.
- [ ] P3-08 Test integration chứng minh QC không thay đổi điều kiện hoặc trạng thái nút lưu/xuất và giữ nguyên `result-list-ui-primitives.contract.test.ts`.
- [ ] P3-09 Kiểm tra flag tắt không thực hiện truy vấn/ghi QC mới.

**G3:** V1.0 sẵn sàng kiểm thử nội bộ, chỉ cảnh báo mềm.

### P4 — Thí điểm và nghiệm thu (2–3 ngày công phát triển/kiểm thử)

- [ ] P4-01 Chốt D01–D10 liên quan đến SOP thí điểm; xác nhận baseline chính thức nếu đủ điểm.
- [ ] P4-02 Đối chiếu từng điểm và 5 quy tắc với dữ liệu chuẩn; ghi sai số và kết quả.
- [ ] P4-03 Chạy bộ hồi quy Report, lưu nháp, hoàn thành, thẩm tra, phê duyệt, xuất và xuất lại.
- [ ] P4-04 Kiểm tra chế độ flag tắt/bật, mất mạng, lỗi quyền QC, dữ liệu hỏng, mất kiểm soát.
- [ ] P4-05 Đo hiệu năng và số thao tác Firestore so với P0; chốt ngưỡng chấp nhận theo số đo.
- [ ] P4-06 Build, lint, test theo script thực tế; kiểm tra phần thay đổi trong git diff.
- [ ] P4-07 Xác nhận không thay đổi PDF/GAS/Report và không phát sinh blocker mới.
- [ ] P4-08 Nghiệm thu G4, bật giới hạn thí điểm khi được phép; theo dõi thực tế tối thiểu bốn tuần nếu đủ dữ liệu đại diện.

**G4:** có hồ sơ kiểm thử, đối chiếu, người nghiệm thu và kế hoạch quay lui. Nếu chưa đủ dữ liệu thì tiếp tục chế độ thu thập, không kết luận trong kiểm soát.

### P5 — V1.1 mở rộng (3–6 ngày công)

- [ ] P5-01 Rà dữ liệu lịch sử, dry-run backfill, thống kê hợp lệ/thiếu/trùng/không so sánh được.
- [ ] P5-02 Xác nhận phạm vi rồi đồng bộ lịch sử có idempotency; đối soát trước/sau.
- [ ] P5-03 Thêm adapter theo thứ tự SOP ưu tiên, mỗi SOP có mapping/test riêng.
- [ ] P5-04 Dashboard tập trung, phân trang và quyền đọc.
- [ ] P5-05 Kiểm tra SOP đa hoạt chất, số truy vấn, tải theo nhu cầu.
- [ ] P5-06 Nghiệm thu từng SOP; không bật hàng loạt khi chưa đạt.

### P6 — V1.2 hoàn thiện giám sát (2–3 ngày công)

- [ ] P6-01 Ghi chú tự nguyện theo cảnh báo, lịch sử chỉnh sửa.
- [ ] P6-02 Thống kê số cảnh báo, rule hit, tình trạng đồng bộ, tỷ lệ cảnh báo sai đã xác nhận.
- [ ] P6-03 Hướng dẫn kiểm nghiệm viên, quản lý kỹ thuật và người vận hành.
- [ ] P6-04 Đánh giá tính hữu ích, tồn đọng và đề xuất cải tiến; không bật khóa xuất Report.

Tổng ước lượng V1.0: 11–17 ngày công; V1.0–V1.2: 16–26 ngày công, chưa tính thời gian chờ đủ dữ liệu, duyệt nghiệp vụ hoặc vận hành thí điểm. Đây là ước lượng lập kế hoạch, không phải lịch cam kết.

## 8. Ma trận kiểm thử tối thiểu

| ID | Trường hợp | Kết quả mong đợi |
|---|---|---|
| T01 | N=19, N=20 | 19 chưa đủ; 20 có thể lập baseline dự kiến |
| T02 | Dữ liệu đều, Sₜᵦ=0, NaN, Infinity | Không kết luận chính thức; lý do rõ |
| T03 | X̄, S, Sₜᵦ, Student, limits | Khớp bộ tính độc lập trong sai số đã duyệt |
| T04 | R1 trên/dưới và đúng UCL/LCL | Vượt nghiêm ngặt theo cấu hình |
| T05 | R2 2/3 cùng phía và khác phía | Đúng quy tắc vùng đã duyệt |
| T06 | R3 4/5, điểm vùng A/B | Đúng D03 và D04 |
| T07 | R4 7 điểm trên/dưới, có điểm bằng CL | Đúng cấu hình; không vi phạm sai |
| T08 | R5 tăng/giảm 6 điểm, có điểm bằng | Đúng D05 |
| T09 | Nhiều rule hit cùng điểm | Hiện tất cả, lưu cửa sổ nguồn |
| T10 | Thiếu lịch sử, điểm thiếu, cùng timestamp | Không tạo chuỗi giả; thứ tự tái lập |
| T11 | Hai đơn vị/nền/mức khác nhau | Không trộn chuỗi |
| T12 | ND, <LOQ, số 0 hợp lệ, QC_FINAL lặp | Phân biệt đúng; không đếm trùng |
| T13 | Lưu lại, xuất lại, merge master/child | Một điểm logic trên một nguồn/revision |
| T14 | Revision, hủy điểm, nhập lùi ngày | Audit, đánh giá lại cửa sổ liên quan |
| T15 | Baseline v1/v2 | Hiệu lực đúng, v1 lịch sử bất biến |
| T16 | QC lỗi quyền/mạng/timeout | Màn hình báo không thể đánh giá; lưu/xuất vẫn hoạt động |
| T17 | R1–R5 đỏ, baseline thiếu hoặc pending | Không khóa nút/luồng Report |
| T18 | Flag tắt | Không truy vấn/ghi QC mới; luồng cũ bình thường |
| T19 | Người xem thử sửa baseline/point | Bị từ chối theo phân quyền |
| T20 | SOP nhiều hoạt chất, màn hình hẹp | Tải có giới hạn, UI dùng được |
| T21 | Report trước/sau với cùng fixture | Nội dung và kết quả nghiệp vụ không đổi |
| T22 | Backfill dry-run và chạy lại | Thống kê đúng, idempotent, giữ nguồn |
| T23 | Đóng trang trước khi QC đồng bộ xong | Đối soát khi mở lại/tác vụ phù hợp; không mất kết quả nguồn |
| T24 | Tắt riêng QC sau khi đã có dữ liệu | Không xóa lịch sử; không ảnh hưởng Report |
| T25 | UI guardrails, Dark Mode, zero-jump, A11y và chế độ chỉ xem `/results-view/:id` | Đạt `npm run verify:ui-release`; biểu đồ & drawer baseline đọc được khi mẻ đã khóa/hoàn thành; bảng số liệu dùng được bằng bàn phím |

Tất cả test ban đầu ở trạng thái **chưa chạy**. Ghi bằng chứng, commit và ngày chạy vào mục 13 hoặc liên kết file test/biên bản tương ứng.

## 9. Tiêu chí nghiệm thu V1.0 bắt buộc

- [ ] AC01 100% test R1–R5 đã xác nhận đạt; có đối chiếu độc lập thống kê.
- [ ] AC02 Baseline chính thức đủ tối thiểu 20 điểm hợp lệ, có version và audit.
- [ ] AC03 Không báo “Trong kiểm soát” khi thiếu baseline, thiếu điều kiện hoặc lỗi đánh giá.
- [ ] AC04 Không trùng điểm, không lẫn chuỗi, truy ngược được dữ liệu nguồn.
- [ ] AC05 Không thêm bất kỳ blocker, modal bắt buộc hoặc xác nhận bắt buộc nào cho Report.
- [ ] AC06 Luồng lưu/hoàn thành/thẩm tra/phê duyệt/xuất/xuất lại đạt hồi quy cả khi QC lỗi hoặc có cảnh báo.
- [ ] AC07 Không sửa nội dung PDF/GAS tạo Report trong phạm vi này.
- [ ] AC08 Kiểm tra quyền và audit đạt; số truy vấn/hiệu năng trong ngưỡng đã duyệt.
- [ ] AC09 Feature flag tắt được độc lập; có hướng dẫn quay lui và đối soát.
- [ ] AC10 Quản lý kỹ thuật xác nhận cấu hình, SOP thí điểm và kết quả nghiệm thu.

## 10. Phát hành và quay lui

1. Khảo sát branch/worktree và các thay đổi của người dùng; khi bắt đầu hiện thực, tách nhánh phù hợp, không ghi đè.
2. Chia commit theo engine, adapter/storage, UI, test và tài liệu. Chạy script thực tế của repo trước khi hợp nhất.
3. Phát hành với flag tắt; bật thí điểm theo phạm vi đã duyệt. Không tự bật toàn hệ thống.
4. Theo dõi trạng thái đồng bộ, số điểm hợp lệ, baseline chưa đủ, số rule hit, cảnh báo sai xác nhận và hiệu năng.
5. Khi sự cố, tắt flag QC; không xóa điểm hoặc baseline sản xuất để quay lui. Kiểm tra luồng Report độc lập, ghi nhận sự cố và khắc phục.
6. Khi đổi schema hoặc cấu hình, giữ khả năng đọc lịch sử và audit. Backfill luôn có dry-run trước.

## 11. Rủi ro và biện pháp

| Rủi ro | Giảm thiểu |
|---|---|
| Công thức Sₜᵦ/Student hoặc cách hiểu vùng chưa rõ | Chốt D01–D05 với quản lý kỹ thuật, dùng fixture độc lập |
| Dữ liệu QC thiếu nền/mức/đơn vị | INVALID_DATA, mapping theo SOP, không suy đoán |
| Mất dữ liệu khi đóng trang | Đồng bộ độc lập có đối soát lại; giữ nguồn đã lưu |
| Đếm trùng do merge/re-export | ID nguồn ổn định, revision, idempotency |
| Lỗi QC làm treo trả kết quả | Nhánh độc lập, flag tắt, kiểm thử lỗi và hồi quy |
| Chi phí Firestore vượt hạn mức | Phân trang, truy vấn giới hạn, đo trước/sau |
| Giới hạn tự trôi theo dữ liệu xấu | Baseline bất biến và duyệt phiên bản |
| Cảnh báo mềm bị hiểu là cho phép bỏ qua QC | Nhãn rõ và hướng dẫn theo 05.1.13-ST |
| Thay đổi đồng thời trên working tree | Cô lập thay đổi, kiểm tra diff, không hoàn nguyên của người dùng |

## 12. Điều kiện xem xét V2

V2 là yêu cầu độc lập, chỉ bắt đầu sau khi quản lý kỹ thuật duyệt công thức, V1 có hồ sơ vận hành ổn định, dữ liệu đủ đại diện, phạm vi mẻ bị ảnh hưởng rõ và quy trình xử lý phù hợp 05.1.13-ST được thống nhất. Cần thiết kế quyền xử lý ngoại lệ, audit, phân định trách nhiệm và test riêng trước khi có hành động chặn Report. Không tự động bật V2 do đạt số điểm, ngày hoặc số mẻ.

## 13. Theo dõi tiến độ và nhật ký

### 13.1. Bảng tổng hợp

| Giai đoạn | Tổng đầu việc | Hoàn thành | Trạng thái | Người phụ trách | Bằng chứng/cập nhật |
|---|---:|---:|---|---|---|
| P0 | 8 | 2 | Đang làm | Chưa phân công | Khảo sát repo và quyết định; thiếu thủ tục gốc, fixture thực tế và số đo |
| P1 | 7 | 6 | Đang kiểm thử | Chưa phân công | Engine mô phỏng, 9 unit test; P1-06 chờ xác nhận độc lập |
| P2 | 9 | 0 | Đang làm | Chưa phân công | Adapter compact SOP 9.14 mô phỏng, 3 test adapter và 2 test lịch sử; chưa đủ G0 |
| P3 | 9 | 0 | Chưa làm | Chưa phân công | — |
| P4 | 8 | 0 | Chưa làm | Chưa phân công | — |
| P5 | 6 | 0 | Chưa làm | Chưa phân công | — |
| P6 | 4 | 0 | Chưa làm | Chưa phân công | — |
| **Tổng** | **51** | **8** | **15,7% đầu việc** | — | Chưa nghiệm thu G0–G4 |

Các khảo sát trước trong hội thoại là thông tin đầu vào; chưa có đủ hồ sơ nghiệm thu nên không đánh dấu P0 hoàn thành.

### 13.2. Nhật ký thực hiện

| Ngày | ID công việc | Trạng thái | Kết quả/commit/test | Vướng mắc/việc tiếp theo |
|---|---|---|---|---|
| 17/12/2026 | PLAN-01 | Hoàn thành | Tạo kế hoạch V1, chưa sửa code | Bắt đầu P0 |
| 17/12/2026 | UI-SPEC-01 | Hoàn thành | Xây dựng đặc tả UI chi tiết (mục 6) đồng bộ Soft UI, guardrails LIMS, Chart.js 4, Drawer Baseline, Dashboard V1.1 & Ghi chú V1.2; chỉ cập nhật file MD, chưa triển khai mã nguồn | Bắt đầu P0 |
| 17/12/2026 | P0-01, P0-07 | Hoàn thành | Nhánh `codex/qc-shewhart-v1`; kiểm kê thay đổi sẵn có và D01–D10 | Xem mục 13.7 |
| 17/12/2026 | P0-02–06, P0-08 | Đang làm | Đọc model, nguồn SOP 9.14 compact, lưu/merge, quyền và index; chưa tìm được thủ tục Word trong repo | Cần tài liệu gốc, fixture thực, quyền/chi phí và phép đo |
| 17/12/2026 | P1-01–05, P1-07 | Hoàn thành (mô phỏng) | `src/app/features/quality-control/engine/`; test engine 8/8, typecheck đạt | Không có đường kích hoạt ACTIVE hay nhãn chính thức |
| 17/12/2026 | P1-06 | Bị vướng | Student đã có kiểm tra số tham chiếu 95% và công thức Cauchy tại 99,7%; chưa đối chiếu bộ tính nghiệp vụ do quản lý kỹ thuật xác nhận | D01–D05 chưa duyệt |
| 17/12/2026 | P2-01–02 | Đang làm (mô phỏng) | Adapter compact, fixture tổng hợp 3/3 test; ID tuple ổn định, chưa có sync/registry | Không ghi Firestore; full form, mẻ gộp, metadata, revision cần xác nhận |

### 13.3. Nhật ký quyết định

| Ngày | ID | Quyết định | Người xác nhận | Căn cứ/ảnh hưởng |
|---|---|---|---|---|
| 17/12/2026 | SCOPE-01 | V1 chỉ hiển thị và cảnh báo mềm; không chặn Report | Yêu cầu người dùng | Áp dụng mọi giai đoạn V1 |

### 13.4. Theo dõi mapping SOP

| SOP | Nguồn QC | Nền/mức/đơn vị | Fixture | Adapter | Nghiệm thu |
|---|---|---|---|---|---|
| 9.14 (đề xuất) | Compact: QC_BLANK, QC_SPIKE; QC_FINAL/QC_SPIKE_n/QC_CHECK_SAMPLE chưa đủ căn cứ | Spike 5 µg/kg theo shortFormRecoveryEntries; nền QC phải cung cấp riêng; full form chưa mapping | Fixture tổng hợp | Mô phỏng compact 6 chỉ tiêu | Chưa |

### 13.5. Theo dõi lỗi và kiểm thử

| ID lỗi/test | Mô tả | Mức độ | Trạng thái | Bằng chứng | Cách xử lý |
|---|---|---|---|---|---|
| T01–T12 (phần mô phỏng) | Unit test engine và adapter | — | 11/11 đạt | `npm run test:qc-shewhart` | Dữ liệu tổng hợp, không thay thế đối chiếu thực |
| T21 (hồi quy mã nguồn) | Test results, GAS và hợp đồng UI results hiện hành | — | 117/117; 90/90; 38/38 đạt | `npm run test:results`, `npm run test:gas`, `npm run test:ui-results` | Chưa chạy đối chiếu Report thực tế đầu cuối |
| TEST-REACHABILITY | Test mới thuộc npm test | — | Đạt | `npm run test:reachability-audit` (199 file test) | Đã đăng ký script |
| TEST-TYPES | TypeScript app và typecheck riêng engine/adapter | — | Đạt | `npx tsc -p tsconfig.app.json --noEmit`; tsc strict ES2022 cho module QC | Chưa chạy build/lint toàn bộ |

### 13.6. Nghiệm thu

| Cổng | Kết quả | Ngày | Người xác nhận | Liên kết bằng chứng |
|---|---|---|---|---|
| G0 | Chưa | — | — | — |
| G1 | Chưa | — | — | — |
| G2 | Chưa | — | — | — |
| G3 | Chưa | — | — | — |
| G4 | Chưa | — | — | — |

### 13.7. Hồ sơ khảo sát và triển khai mô phỏng ngày 17/12/2026

**Working tree.** Bắt đầu từ `main` với 9 file đã sửa (GAS Type3B, test GAS, cấu hình SOP, hai file PDF helper, draft factory, abstract SOP entry, hai file SOP lân hữu cơ) và kế hoạch QC chưa được track. Đã chuyển sang nhánh `codex/qc-shewhart-v1` giữ nguyên các thay đổi đó. Phạm vi code mới chỉ là `src/app/features/quality-control/` và đăng ký test trong `package.json`. Không sửa hay triển khai Report, Firestore, API hoặc giao diện.

**Nguồn dữ liệu đã kiểm tra từ mã nguồn:**

| Nguồn | Bằng chứng | Quyết định tạm thời |
|---|---|---|
| `AnalysisResultDraft.resultData` | `core/models/analysis-result.model.ts` | Không dùng row mẫu khách hàng |
| `QC_BLANK` | SOP 9.14 compact tự tạo số lọ 1.7 và mặc định ND | ND là dữ liệu kiểm duyệt hoặc mặc định UI; không coi là 0 hoặc điểm đo hợp lệ |
| `QC_SPIKE` | Số lọ 1.8; `shortFormRecoveryEntries()` dùng addedConc=5, unit=µg/kg | Mô phỏng theo nồng độ đo, không tính thu hồi hay suy ra nền QC |
| `QC_FINAL`, `QC_SPIKE_n` | `getDisplayRowsForSpreadsheet()` tái sử dụng số lọ spike; QC_FINAL mặc định 1.8 | Loại khỏi mapping thử nghiệm tới khi xác định được tính độc lập |
| `QC_CHECK_SAMPLE` | `hasCheckSample` và `checkSampleName` | Chưa rõ vật liệu, đơn vị và mức; chưa map |
| Mã chỉ tiêu compact | `migrateLegacyShortFormColumns()` ánh xạ kqFip, kqFipDesl, kqFipSulf, kqFipSulf2, kqClp, kqClpMe | Map thử nghiệm 6 ID ổn định; kqClpMeDes chưa map vì SOP-9.14-result-entry-review.md còn yêu cầu xác nhận |
| `Request.analysisDate`, `sopVersion`, `parentMasterId` | `core/models/request.model.ts` | Ngày phân tích ISO; version là metadata; tạm loại cả master và child khi chưa chốt chủ sở hữu nguồn |

**Luồng nguồn khảo sát.** `ResultService.saveDraft()` đọc metadata/detail, merge resultData, ghi `artifacts/{appId}/results_details/{requestId}` và summary trên requests. Mẻ tổng hợp đồng bộ các row mẫu khách hàng xuống child và gắn parentMasterId. `publishReport()` dùng guard, revision và publication history hiện hữu. Adapter QC mới chỉ nhận input đã được cấp rõ provenance; chưa nối vào save/publish/read nên không phát sinh thêm thao tác Firestore.

**Quyền/index.** `firestore.rules` hiện bảo vệ results_details bằng canUseSopWorkspace khi đọc và batch_run cùng validResultDetailWrite khi ghi. `firestore.indexes.json` có các index requests và miễn index trường resultData. Chưa có đường ghi QC được thiết kế hay cấp quyền; không suy diễn từ quyền ghi results_details. Chart.js 4.4.1 đã có trong package.json. Chưa đo lượt đọc/ghi, chi phí, hiệu năng hoặc kiểm tra emulator cho schema QC.

**D01–D10.** D01–D05 chặn đánh giá thống kê chính thức; D06, D08 và D10 chặn nhận điểm vào lịch sử/baseline; D07 chặn phê duyệt, hiệu lực và audit chính thức; D09 chặn chốt phạm vi truy vấn và nghiệm thu hiệu năng. Chưa có người xác nhận. Tìm theo tên thủ tục trong repo chưa tìm thấy bản Word 05.1.11-ST hoặc 05.1.13-ST. Chưa dùng dữ liệu thật; fixture test là dữ liệu tổng hợp. Các giả định mô phỏng hiện tại gồm Student hai phía với confidence và bậc tự do nhập tường minh, trung bình các subgroup SD được cấp trực tiếp, vùng A/B loại trừ hoặc bao gồm vùng xa hơn tùy cấu hình, R1 vượt nghiêm ngặt, ranh giới 1σ/2σ lần lượt thuộc vùng gần hơn, R4 bị ngắt tại CL và R5 tăng/giảm nghiêm ngặt. Cửa sổ không nối qua điểm thiếu hoặc khác baseline. Engine trả `SIMULATION` và không có cơ chế phê duyệt.

**Điều kiện tiếp tục.** Hoàn thiện G0 bằng tài liệu gốc, mapping và fixture thực đã ẩn danh, quyết định SOP thí điểm, số đo hiện trạng. Sau đó đối chiếu P1-06, hoàn thiện adapter/registry, lifecycle revision và baseline, rules/indexes, sync riêng và UI. Không bật thí điểm hoặc ghi dữ liệu sản xuất trong đợt này.

### 13.8. Đợt 2 ngày 17/12/2026 — kiểm thử lịch sử mô phỏng

**P0-04, P0-08** — Sơ đồ từ results/services/result.service.ts. Đây là kiểm kê tĩnh, chưa đo độ trễ hoặc số lượt tính phí.

- saveDraft (419–744) → đọc request và detail → kiểm tra quyền/trạng thái và merge → cập nhật metadata, detail và xử lý daily entry → batch.commit khi không kèm publicationHistory. Với master, đọc metadata từng child và detail khi đủ điều kiện, đồng bộ hàng mẫu. Không lấy child làm nguồn QC.
- publishReport (984–1375) → đọc server, đối chiếu publicationRevision → transaction kiểm tra lại revision và xử lý job → GAS → saveDraft kèm publicationHistory → transaction đọc lại nguồn, kiểm tra history ID và job, xử lý legacy nếu cần, ghi kết quả và lịch sử. Khi xuất lại, không dùng ID phiên bản Report làm ID phép đo. Cần đo riêng lưu thường, master, xuất lần đầu và xuất lại trên môi trường thử.

**P1-06** — Fixture tổng hợp trong shewhart-statistics.test.ts dùng x từ 0 đến 19, SD nhóm lặp 1, 2, 3. Đối chiếu độc lập bằng đổi biến x = √19 tan θ, tích phân I₀(θ) = θ và Iₙ = (sin θ cosⁿ⁻¹ θ + (n−1)Iₙ₋₂)/n. Chia đôi tìm I₁₈(θ)/I₁₈(π/2) = 0,997 cho t = 3,400657786284374. CL = 9,5, sigma = 1,95, LCL = 2,86871731674547 và UCL = 16,13128268325453. Chưa có bộ tính được quản lý kỹ thuật xác nhận.

**P2-01/02/06/09** — adapters/qc-trial.ts đăng ký hai khóa cấu hình compact 9.14 từ sop-configs.ts, chỉ chạy trong bộ nhớ. Khi thiếu điểm, kiểm tra lần lượt khóa SOP, rejected (nguồn hoặc mẻ gộp), trạng thái sự kiện, point.reason và seriesId của baseline. evaluation null khi chưa ghép được baseline đúng chuỗi. Fixture cấp sequence riêng cho từng request, bỏ qua DRAFT, lấy sự kiện cuối còn lại, bỏ mẻ hủy/xóa và tính lại toàn bộ theo ngày rồi ID. Xung đột ở sequence mới nhất báo lỗi. Đây là giả định mô phỏng, chưa quyết định D06/D08 về nguồn thực. Chưa có lưu trữ, audit, duyệt hay đồng bộ.

**Kiểm chứng** — npm run test:qc-shewhart đạt 14/14, tsc strict ES2022 cho toàn module đạt, npm run test:reachability-audit đạt 200 file. Chưa có thêm checkbox đủ điều kiện đóng. G0 vẫn chờ tài liệu gốc, fixture thực ẩn danh, quyết định và phép đo.

### 13.9. Ngày 17/12/2026 — thu gọn theo yêu cầu người dùng

Chỉ theo dõi QC_SPIKE. Thiếu dòng trả MISSING_QC_SPIKE, không tạo điểm thay thế. Nếu có dòng nhưng thiếu chỉ tiêu thì giữ dấu vết MISSING. Giá trị đo bằng 0 vẫn hợp lệ. Đã đọc được một phần văn bản 05.1.11-ST BH4 do người dùng cung cấp, có ví dụ biểu đồ nồng độ mẫu thu hồi AMOZ. Chưa xác minh hình công thức. Không dùng thông số AMOZ cho SOP 9.14.

Kiểm chứng sau thay đổi — 15/15 test QC và TypeScript strict ES2022 module QC đạt. Chưa tích hợp dữ liệu thật.

### 13.10. Mở rộng Spike cho tất cả SOP — 17/12/2026

Theo yêu cầu người dùng, bỏ giới hạn thí điểm 9.14. Module riêng /qc-spike trong Vận hành, chỉ có ở bản ngoài production và dùng quyền SOP_VIEW. RequestHistoryPageService tải danh sách mẻ theo trang. Khi chọn mẻ, SpikeReaderService gọi ResultService.getDraft, lấy đúng QC_SPIKE. Không gọi subscribeToDraft hoặc ghi lại kết quả. Đổi mẻ hoặc chọn lại để đọc bản lưu mới.

Dùng danh mục ANGULAR_SOP_CONFIG và SOP_ID_MAP từ Nhập kết quả phân tích, lấy compounds hoặc cột kq theo biểu mẫu, kể cả 9.14 đầy đủ và rút gọn. Phần xem dùng resolveConfigKey cho tên SOP cũ. Không gán chung mức 5 µg/kg. Màn hình hiển thị số liệu gốc từng mẻ, chưa ghép chuỗi thống kê thực. Phần mô phỏng yêu cầu nền, mức và đơn vị rõ ràng.

### 13.11. Tổng hợp lịch sử và biểu đồ Spike — 17/12/2026

Tại /qc-spike, chọn khoảng ngày rồi Tổng hợp lịch sử. Mỗi lần tải tối đa bốn trang từ RequestHistoryPageService. Đọc chi tiết qua ResultService.getDraft với tối đa bốn mẻ cùng lúc. Tải tiếp giữ dữ liệu đã đọc, tổng hợp lại làm mới. Chỉ dùng mẻ hoàn thành có ngày phân tích hợp lệ, bỏ mẻ gộp, child và nguồn đã xóa. Không ghi Firestore. Không có đồng bộ nền.

Tách theo SOP, phiên bản, cấu hình biểu mẫu, tên Spike, biến thể Chloroform, thông tin nền/mức/đơn vị khi có và chỉ tiêu. Hiển thị chuỗi thô theo ngày rồi ID mẻ. Điểm không có số tạo khoảng trống, dòng QC_SPIKE không tồn tại không tạo điểm. Khi đã tải đủ và không lỗi đọc, tính trung bình tham khảo 20 kết quả dạng số đầu tiên. Không sử dụng các mẻ sau để điều chỉnh đường này.

Giới hạn chỉ mô phỏng. Người xem kiểm tra tính tương đồng và cung cấp S trung bình nhóm cùng bậc tự do. Student hai phía 99,7%, vùng độc lập, đánh giá R1–R5 trên các mẻ sau 20 điểm cơ sở. Không lưu tham số hoặc phê duyệt. Đổi phạm vi có thể thay đổi tập cơ sở. Dữ liệu sản xuất chưa được đối chiếu.

Kiểm thử tổng hợp 23 mẻ cho 12 cấu hình biểu mẫu, gồm ND, mẻ trùng, đảo thứ tự, tách chuỗi và kiểm tra giới hạn. Bộ QC 43/43, audit 202 file. Build development đạt. Chưa thử đăng nhập và đối chiếu giao diện với Firebase thật.

### 13.12. Tự tính và điều chỉnh bộ 20 điểm — 17/12/2026

Thay thế bước nhập bắt buộc Sₜᵦ và df ở 13.11. Đã đọc mục V và workbook Excel nhúng trong tài liệu 05.1.11-ST BH4 người dùng cung cấp. Sheet “solieu AMOZ” dùng G3 = COUNT(C14:C101), G4 = G3−2, J5 = TINV(2×(1−0,997),G4), G6 = AVERAGE(C14:C24), G9 = STDEV(C14:C24), G7/G8 = G6 ± J5×G9. Mục V nêu tối thiểu 20 kết quả, công thức (9) mô tả trung bình các Sᵢ. Phụ lục là ví dụ chuỗi đơn, có 85 điểm đếm nhưng 11 điểm tính S. Không suy rộng thành quy tắc chính thức cho mọi SOP.

Theo yêu cầu tự động khi đủ 20 điểm, mô phỏng chuỗi đơn dùng cùng 20 số hợp lệ đầu tiên trong khoảng đã tải đủ cho trung bình, S mẫu và N. Sₜᵦ mặc định bằng S như G9. df = 18, t = 3,113457958242207. Hàm studentFactor nhận xác suất trung tâm 0,994 để tương đương TINV(0,006; df). Điểm sau 20 không điều chỉnh giới hạn. Không đánh giá nếu thiếu phiên bản nguồn, S bằng 0 hoặc giới hạn không hợp lệ. Chỉ dùng tham khảo khi thông tin nền/mức/đơn vị chưa được xác minh.

Cho phép chỉnh từng giá trị cơ sở, Sₜᵦ và df hoặc trở về tự động. Chỉ lưu các điều chỉnh trong localStorage theo ứng dụng, UID, chuỗi và ID/ngày/revision của 20 mẻ. Thay phiên bản hoặc tập cơ sở không áp lại chỉnh sửa cũ. Không sửa nguồn hoặc đồng bộ giữa các thiết bị.

Đối chiếu J5 với df = 83 cho t = 2,8202777555304945, G7 = 0,11322336783448375 và G8 = 0,0965948139836981. Bộ kiểm thử QC 46/46 đạt, gồm chỉnh tay, cách ly tài khoản và revision, 19/20 điểm, SD bằng 0 và kiểm tra hồi quy mọi cấu hình SOP.

### 13.13. Đồng bộ cơ sở Spike bằng Firestore — 17/12/2026

Khi mở chỉ tiêu có đủ 20 kết quả, tải xong lịch sử và không lỗi, module theo dõi một tài liệu artifacts/{appId}/qc_spike_baselines/{sha256}. Chuỗi nguồn cố định gồm phiên bản công thức, ID chuỗi và 20 bộ ID mẻ, ngày, revision, giá trị. ID không chứa UID. Đổi phiên bản nguồn hoặc tập 20 mẻ tạo khóa mới. Giới hạn được tính lại từ nguồn đã đối chiếu và dữ liệu chỉnh sửa. Không thay đổi results_details. Không quét ghi hàng loạt.

Phân quyền theo canUseSopWorkspace cho get, thêm batch_run cho tạo và cập nhật. Không list hoặc xóa. Tạo tự động nếu chưa có bản chung. Lưu chỉnh sửa hoặc đặt lại bằng giao dịch so sánh phiên bản. Tài liệu giữ phiên bản mới nhất, UID và thời gian máy chủ, chưa lưu nhật ký mọi lần chỉnh. Chỉnh sửa localStorage cũ phải mở xem và lưu rõ ràng. Mất kết nối tạm ngừng ghi bản chung.

Kiểm thử có chọn lọc shared Spike trong smart-batch-firestore-rules.emulator.test.ts đạt. Hai tài khoản batch nhận cập nhật trực tiếp, một nhân viên chỉ có sop_view đọc được, ghi sai quyền, sai phiên bản, giả UID, thay nguồn và xóa bị từ chối. Unit QC 46/46 đạt. Chưa triển khai rules/indexes lên cloud. Firebase CLI không có quyền liệt kê database staging (HTTP 403). Development mặc định trỏ production nên giữ localStorage trên dự án đó. Đồng bộ được thử với Emulator, sẵn sàng kiểm thử staging sau khi có quyền.

### 13.14. Phát hành staging — 17/12/2026

Đã xử lý HTTP 403 quản trị bằng tùy chọn --account của Firebase CLI, giữ nguyên tài khoản mặc định. Dự án lims-activity-stg-260825, database (default). Dùng nội dung rules đang chạy trên staging và chỉ bổ sung match qc_spike_baselines. Ruleset trước 5c3cc140-b929-4b6f-8e11-bb3c3c9bfa77, sau 11c64c03-60b3-45ba-b21d-42fa001b12e0. Xác minh rules đang chạy và ngoại lệ chỉ mục cho collection mới. Không thay các rules và index còn lại bằng bản production.

Giao diện https://lims-activity-stg-260825.web.app/qc-spike trả 200, đã xác minh module và project ID của bản phục vụ. Cấu hình firebase.qc-staging.json chỉ cho Firebase Hosting staging. Build bằng ng build --configuration staging --output-path .angular/qc-staging. Không phát hành source map, __/firebase/ hoặc service worker thông báo trỏ production.

Hai kết nối quản trị cùng tài khoản đã thử tạo, đọc, cập nhật phiên bản 2, đọc lại S = 1,23 rồi xóa bộ thử tách riêng. Truy cập ẩn danh get/list đều bị chặn 403 như dự kiến. Các phép thử quản trị không xác minh tài khoản ứng dụng. Tại thời điểm phát hành, Firebase Authentication staging chưa có người dùng và chưa bật email/password. Không sao chép tài khoản hoặc dữ liệu production.

### 13.15. Phát hành trực tiếp trên main — 17/12/2026

Theo yêu cầu người dùng, mở route /qc-spike và menu trên production, sử dụng Firebase hiện có. Bỏ giới hạn chỉ lưu cục bộ. Các giá trị cũ trên máy chỉ đưa lên bản chung khi người dùng mở kiểm tra và lưu. Biểu đồ vẫn dùng cho tham khảo. Không bật đăng nhập hoặc tạo tài khoản thử trên staging.

## 14. Kiểm chứng tiếp

Đối chiếu bản lưu thực của các SOP, trạng thái mẻ, mức, nền và đơn vị trước khi dùng cho thống kê. Không mở thêm loại QC khác.

### 14.1. Chuyển sang kho lịch sử tăng dần

Thực hiện các đầu việc SPK-01 đến SPK-32 và cổng nghiệm thu SG0–SG5 trong [QC_SPIKE_SPARK_ARCHIVE_IMPLEMENTATION_PLAN.md](QC_SPIKE_SPARK_ARCHIVE_IMPLEMENTATION_PLAN.md). Ưu tiên đọc IndexedDB, Google Drive lưu lịch sử dùng chung, Firestore giữ dữ liệu nghiệp vụ, outbox, checkpoint và baseline. Dữ liệu nguồn chỉ được đọc khi backfill, kiểm kê có ngân sách hoặc truy xuất hồ sơ gốc. Không tự động fallback quét toàn bộ Firestore.

Trạng thái ngày 17/12/2026 — đã lập đặc tả, chưa thực hiện thay đổi mã nguồn, rules, Drive, dữ liệu hoặc triển khai. Tiến độ lịch sử của mục 13 được bảo toàn, không dùng các tỷ lệ cũ để đánh giá kế hoạch Spark mới.
