# Tra cứu kết quả — Review kiến trúc và kế hoạch triển khai

- Ngày lập: 02/12/2026.
- Baseline khảo sát: LIMS `26.12.02-b01`, working tree local (có thay đổi đang thực hiện).
- Trạng thái cập nhật 03/12/2026: đang triển khai local; đã có phần nền API, danh sách mẻ và PDF/lịch sử chỉ đọc. Chưa nghiệm thu MVP; xem checkpoint cuối tài liệu.
- Phạm vi: module Tra cứu kết quả thuộc Tổng quan; MVP chỉ đọc kết quả mẻ hoàn thành và báo cáo đã phát hành, mở rộng tra cứu chéo ở các giai đoạn sau.
- Nguồn: đề xuất module Tra Cứu Kết Quả do người dùng cung cấp và mã nguồn local. Chưa đối chiếu dữ liệu Firestore vận hành, quyền tài khoản thật, PDF thật hoặc benchmark.
- Quy ước: **P0** bắt buộc trước pilot; **P1** bắt buộc trước nghiệm thu MVP; **P2** mở rộng. Những quyết định nghiệp vụ chưa xác nhận được đánh dấu [CẦN XÁC NHẬN].

## 1. Kết luận review

Đề xuất module độc lập là phù hợp. Tuy nhiên cần chỉnh các điểm về phạm vi kết quả, phân quyền dữ liệu và phân trang trước khi lập trình. Nguy cơ lớn nhất là hiển thị dữ liệu lưới hiện hành dưới tên kết quả đã phát hành, hoặc mở quyền đọc bản nháp thông qua Firestore.

| Mức | Nội dung review | Quyết định triển khai |
|---|---|---|
| P0 | `approved` là duyệt mẻ để thực hiện. `completed` phản ánh hoàn thành theo bao phủ báo cáo, chưa chứng minh có bước duyệt chuyên môn riêng. | Mặc định `completed` và chưa xóa mềm. Dùng nhãn “Hoàn thành”; xác nhận định nghĩa nghiệp vụ trước pilot. |
| P0 | `/results-view/:id` thuộc luồng vận hành; `subscribeToDraft()` có thể gọi `autoHealVirtualMaster()` gây ghi. | Tạo luồng đọc độc lập. Chỉ chia sẻ hàm/thành phần thuần hiển thị sau khi kiểm tra phụ thuộc. |
| P0 | Grid trong `results_details` hoặc `analysisResult` hiện hành có thể lệch báo cáo lịch sử. | Chỉ cung cấp giá trị gắn được với snapshot và phiên bản PDF tương ứng. Khi thiếu bằng chứng, hiển thị PDF và cảnh báo. |
| P0 | Firestore đọc document ở mức nguyên document; `sop_view` và `report_view` có phạm vi khác. | Quyền riêng `result_view`; API đọc qua server xác minh quyền và trả DTO giới hạn trường. Giữ quyền raw collection hiện có. |
| P0 | Mẻ tổng hợp và mẻ con có thể cùng tham chiếu một phiếu; cùng mã mẫu ở mẻ khác vẫn có thể là lần thử độc lập. | Xác định owner của publication, series, version, mẫu, chỉ tiêu; lọc phạm vi con; dedup theo provenance. |
| P0 | Có phiếu ALL, phiếu theo nhóm, phiên bản stale và lịch sử nhiều series. | Dựa vào coverage và series/version; không gộp phiếu xung đột hoặc coi version lớn nhất toàn mẻ là hiện hành. |
| P1 | Recent feed giới hạn 100; các trường ngày có fallback. | Query độc lập, phân trang ổn định trên ngày hiệu lực, có dấu hiệu partial và cursor. |
| P1 | SOP có cấu trúc và định dạng dữ liệu khác nhau. | Adapter theo form/SOP, fixture và mapping rõ trường; bảo toàn kết quả gốc, QC và trạng thái thiếu dữ liệu. |
| P2 | Tra cứu xuyên mẻ theo chỉ tiêu có thể tốn lượt đọc nếu tải raw detail hàng loạt. | MVP tìm metadata; giai đoạn 4 tra cứu giá trị xuyên mẻ có đo tải, chỉ thêm projection khi cần. |

### 1.1 Phân định chức năng

| Nghiệp vụ | Kết quả phân tích hiện tại | Tra cứu kết quả |
|---|---|---|
| Mục tiêu | Vận hành mẻ và lập kết quả | Tìm, xem, đối chiếu kết quả đã hoàn thành |
| Mẻ chờ nhập, nháp, mở lại | Theo quyền vận hành | Loại khỏi phạm vi mặc định |
| Nhập, sửa, khóa, mở khóa, phát hành, khôi phục | Theo quyền vận hành | Không cung cấp action/API ghi |
| Mẻ đã hoàn thành | Có | Phạm vi chính |
| Báo cáo PDF, lịch sử | Có | Chỉ đọc, phân biệt phiên bản |
| Tìm theo mẫu/SOP/chỉ tiêu | Theo màn hình nghiệp vụ | Metadata trong MVP; giá trị xuyên mẻ ở giai đoạn 4 |
| Tổng hợp/so sánh | Theo chức năng hiện có | Giai đoạn 5 nếu có yêu cầu |

### 1.2 Các vị trí mã nguồn cần bám theo

| Đường dẫn tương đối từ root | Nội dung cần tái sử dụng hoặc kiểm tra |
|---|---|
| `src/app/app.routes.ts` | Route và guard của kết quả hiện hành (khoảng dòng 132–151). |
| `src/app/core/layout/navigation.config.ts` | Nhóm Tổng quan, menu, active match và quyền. |
| `src/app/core/auth/permission-catalog.ts`, `access-control.ts` | Catalog, permission resolution, role mặc định, quyền custom/direct. |
| `src/app/core/services/state.service.ts` | Recent feed, `loadApprovedRequestsForDateRange()` (khoảng dòng 775), precedence ngày. |
| `src/app/features/results/result-list.component.ts` | Trạng thái, filter ngày và UI hiện hành. |
| `src/app/features/results-view/batch-detail-view.component.ts` | Grid, QC, PDF, lịch sử và action vận hành. |
| `src/app/features/results/services/result.service.ts` | `autoHealVirtualMaster()` (201), `subscribeToDraft()` (256), `getDraft()` (363), `getHistory()` (859), lưu/đọc snapshot. |
| `src/app/features/results/services/result-reports-projection.ts` | `buildBatchReportsProjection()`, quy tắc nhóm mẫu và PDF. |
| `src/app/features/results/report-completion.utils.ts` | Logic coverage hoàn thành. |
| `src/app/features/results/config/sop-configs.ts`, `shared/compound-id-resolver.ts` | Cấu hình form, chỉ tiêu, ID/alias. |
| `src/app/core/models/request.model.ts`, `analysis-result.model.ts` | Request, target scope, dữ liệu lưới, metadata. |
| `src/app/features/results/services/report-request-id.ts` | Revision/signature của publication; truy vết phiên bản. |
| `src/app/shared/utils/report-url.ts` | Chuẩn hóa và xác thực URL báo cáo. |
| `firestore.rules` | Requests/history và results_details (khoảng 2516–2552, 2688 trở đi). |
| `firestore.indexes.json`, `docs/firestore-index-exemptions.md` | Index và trường miễn index. |
| `api/_lib/firebase-admin.ts`, `backup-auth.ts`, `activity-notification-dispatch.ts` | Khởi tạo Admin SDK, tham chiếu xác minh quyền server và fallback role; không tái sử dụng luồng ghi audit/notification. |
| `UI_CONVENTIONS.md`, `DESIGN.md` | UI primitives, dark mode, responsive, keyboard. |
| `FIREBASE_SPARK_COMPATIBILITY_REVIEW.md`, `docs/reporting-complete-remediation-plan.md` | Giới hạn hạ tầng, logic hoàn thành báo cáo. |

Các số dòng là vị trí tham chiếu tại lúc khảo sát. Kiểm tra lại tên field, export và callers trước khi sửa mã nguồn.

## 2. Phạm vi nghiệp vụ và tiêu chí dữ liệu

### 2.1 Eligibility bắt buộc

- [ ] Định nghĩa hàm thuần dùng thống nhất ở list, batch, history, publication và tra cứu xuyên mẻ.
- [ ] Cho phép request có `status === 'completed'`, `_isDeleted !== true` với legacy thiếu field được tính là chưa xóa. Xác minh kiểu dữ liệu thực tế; dữ liệu bất thường xử lý fail-closed hoặc cảnh báo theo schema.
- [ ] Loại approved, draft, pending, rejected, mở lại và xóa mềm; URL trực tiếp hoặc cursor cũ không vượt được điều kiện này.
- [ ] Completed nhưng coverage không nhất quán, thiếu snapshot, báo cáo stale hoặc thiếu PDF vẫn có thể hiển thị metadata với cảnh báo. Không xác nhận giá trị đã phát hành khi không đủ chứng cứ.
- [ ] Revalidate eligibility và revision sau khi đọc detail/history, trước khi trả DTO; nếu mẻ bị mở lại/xóa trong quá trình đọc, trả trạng thái không còn khả dụng. Dùng consistent read hoặc kiểm tra revision/đọc lại giới hạn; retry có giới hạn nếu dữ liệu thay đổi.
- [ ] [CẦN XÁC NHẬN] Có bước duyệt chuyên môn độc lập hay không? Nếu có, định nghĩa nguồn field và điều kiện bổ sung. Phạm vi lịch sử của mẻ đã mở lại là yêu cầu riêng, không nằm MVP.

### 2.2 Kết quả phát hành và lịch sử

Phân biệt ba khái niệm: trạng thái mẻ, độ bao phủ của phiếu, khả năng xác minh giá trị của phiên bản phiếu. Không suy ra một khái niệm từ khái niệm còn lại.

| Tình huống | Hành vi |
|---|---|
| Snapshot phù hợp owner/series/version và tập mẫu | Render giá trị đã phát hành với provenance, PDF tương ứng. |
| History có `page1DataBackup`/`resultDataBackup` | Chỉ dùng dữ liệu đã xác minh là snapshot thuộc đúng phiếu, đúng scope và schema. |
| Legacy `publishedBackup` | Chỉ dùng khi có bằng chứng khớp phiên bản; nếu chưa chứng minh thì PDF-only. |
| Grid hiện tại khác snapshot phát hành | Hiển thị snapshot; không cập nhật lại giá trị bằng grid hiện tại. |
| Thiếu snapshot đáng tin cậy | Hiển thị phiếu có URL hợp lệ và cảnh báo “Chưa có dữ liệu số xác minh theo phiên bản này”; không đưa raw grid vào DTO. |
| Phiếu stale/thiếu coverage | Đánh dấu rõ, tách khỏi phiếu hiệu lực và coverage hợp lệ; lịch sử nếu parent còn eligible. |
| Nhiều series (ALL/nhóm) | Xác định phiên bản hiện hành từng series bằng metadata hiện có; không dùng max version toàn mẻ. |
| Nhiều phiếu bao phủ cùng mẫu/chỉ tiêu, khác giá trị | Giữ các nguồn độc lập, chỉ báo xung đột; không tự chọn giá trị mới nhất giữa series. |
| Chỉ có URL Docs/edit hoặc URL không hợp lệ | Không tự chuyển thành PDF nếu không theo helper được kiểm chứng; hiển thị trạng thái thiếu liên kết. |

Quy tắc đọc:

1. Đọc metadata request và liên hệ master/child.
2. Dựng danh sách publication bằng quy tắc hiện có của `buildBatchReportsProjection()` và `getPublishedReportPdfUrl()`. Kiểm tra coverage canonical bằng logic completion; coverage hiển thị có fallback legacy chưa chắc là scope đã xác minh.
3. Xác định chính xác owner, series, version, history ID, revision/signature nếu tồn tại, tập mẫu; đánh dấu nguồn inferred nếu fallback.
4. Đọc đúng snapshot cần thiết theo yêu cầu (kể cả lịch sử cũ hơn trang đầu); adapter xác nhận scope và field trước khi trả giá trị.
5. Trả DTO allowlist, cảnh báo và provenance; không trả object backup, toàn bộ grid hay metadata nội bộ.
6. Nếu thiếu timestamp ngày phát hành, hiển thị “Chưa ghi nhận”, không dùng thời gian truy cập hoặc ngày phân tích thay thế.

Phiếu ALL legacy thiếu includedSamples: chỉ suy ra phạm vi từ nguồn legacy có bằng chứng và gắn nhãn; nếu không chắc chắn, PDF-only. Phiếu nhóm dùng tập mẫu ghi nhận; fallback prefix chỉ là suy luận có dấu nguồn, không tự mở rộng tập mẫu. Giữ Drive ACL hiện hành; link PDF được mở an toàn, không cấp public sharing hoặc link chỉnh sửa.

### 2.3 Mẻ tổng hợp/master và mẻ con

- [ ] Lập đồ thị quan hệ từ field chính thức trong request; kiểm tra master tồn tại, child thuộc master, scope phù hợp, không vòng lặp. Giới hạn fanout và độ sâu; nếu vượt ngân sách thì partial.
- [ ] Resolve quan hệ thuần đọc trong bộ nhớ; không gọi auto-heal, ghi sửa master, đánh dấu merge hay đổi trạng thái.
- [ ] Xác minh cả child và owner của phiếu đang eligible trước khi phục vụ. Nếu quan hệ dangling/cycle hoặc owner không eligible, trả cảnh báo thiếu bằng chứng, không lộ dữ liệu owner.
- [ ] Khi mở child, chỉ trả giao của scope child và scope publication đã xác minh; không trả raw master grid hoặc PDF của owner nếu tài liệu đó bao phủ mẫu ngoài quyền/phạm vi child mà người dùng không được phép xem. [CẦN XÁC NHẬN] Quyền xem PDF multi-sample theo chính sách đơn vị.
- [ ] Khóa định danh giá trị đề xuất: `ownerRequestId + publicationSeriesId + publicationVersion/historyId + sampleIdentity + analyteIdentity`, bổ sung row/replicate identity khi SOP có nhiều lần đo. Chỉ dedup khi cùng định danh và provenance; nếu mâu thuẫn thì giữ cảnh báo.
- [ ] Hai mẻ phân tích độc lập có cùng mã mẫu/chỉ tiêu vẫn là hai kết quả. Không dedup toàn cục theo sampleCode.
- [ ] Không cộng tổng số mẫu của master và child khi chưa khử trùng theo định danh hợp lệ; số liệu chưa đầy đủ phải được gắn nhãn.

### 2.4 SOP, phạm vi chỉ tiêu và biểu diễn kết quả

Giai đoạn 0 phải lập inventory cụ thể từ config và fixture đã ẩn danh; chưa chốt tên trường lấy giá trị trước bước này.

| Form/nhóm | Cần khảo sát và kiểm thử |
|---|---|
| Type 2 | Header, sample rows, chỉ tiêu, đơn vị, field kết quả cuối, phân biệt QC. |
| Type 3a | Mapping dòng/cột/compound, replicate và final result, qualifier. |
| Type 3b | Scope theo mẫu, chỉ tiêu, định lượng/định tính, field report. |
| Config SOP chuyên biệt | Các override và layout riêng, field tính toán trung gian so với field công bố. |
| Legacy/không nhận diện | Phiếu và metadata; adapter unsupported, không đoán giá trị hoặc đơn vị. |

- [ ] Dùng `TargetScopeSnapshot` lịch sử khi có. Với legacy-derived/current-config phải ghi rõ nguồn, không biến cấu hình hiện tại thành bằng chứng đã giao chỉ tiêu trong quá khứ.
- [ ] Resolve `sampleTargetMap`, ID/alias chỉ tiêu lịch sử; nếu ambiguous/unassigned thì không ghép theo tên gần đúng. Không áp dụng danh sách chỉ tiêu hiện tại cho mọi mẫu.
- [ ] Giá trị hiển thị giữ nguyên precision, đơn vị, dấu và định dạng có ý nghĩa của nguồn; 0 là 0; blank là thiếu; ND/KPH, <LOQ, <LOD, định tính, N/A, không được giao là trạng thái riêng.
- [ ] `numericValue` nullable, chỉ có khi số định lượng được xác minh. Không biến ND hay giới hạn thành 0 hoặc giá trị LOQ/2; không tính lại kết quả từ peak area, hệ số pha loãng hoặc dữ liệu thô.
- [ ] QC có tab riêng, role QC rõ theo cấu hình, không đưa vào kết quả mẫu thật hoặc thống kê mẫu. QC thiếu phải ghi trạng thái.
- [ ] Hiển thị provenance theo hàng/phiếu, có khả năng mở phiếu liên quan. Với unsupported adapter, ghi lý do ở mức nghiệp vụ, không trả raw snapshot.

## 3. Kiến trúc kỹ thuật

### 3.1 Luồng đề xuất

```mermaid
flowchart LR
  U["Angular: Tra cứu kết quả"] --> A["GET API + Firebase ID token"]
  A --> B["Xác minh user, namespace, quyền"]
  B --> C["Repository chỉ đọc + eligibility"]
  C --> D["Requests / details / history"]
  C --> E["Coverage + scope + snapshot + SOP adapters"]
  E --> F["DTO allowlist + provenance + completeness"]
  F --> U
  U --> P["PDF đã phát hành, ACL hiện có"]
```

Chọn Vercel API và Firebase Admin SDK hiện có cho MVP vì cần quyền tra cứu độc lập mà raw document chứa dữ liệu vượt phạm vi. SDK Admin bỏ qua Rules nên API là ranh giới bảo mật và phải kiểm tra đầy đủ. Chưa cần thêm collection projection hoặc dịch vụ trả phí. So với cấp trực tiếp result_view vào Rules, cách này hỗ trợ DTO field-level và kiểm tra trạng thái ở server.

### 3.2 Cấu trúc file đề xuất

```text
api/
  result-explorer.ts
  _lib/result-explorer/
    authorization.ts
    repository.ts
    query.ts
    eligibility.ts
    publication.ts
    scope.ts
    adapters/
    dto.ts
    *.test.ts
src/app/features/result-explorer/
  result-explorer-page.component.ts
  result-explorer-detail.component.ts
  components/
    explorer-filters.component.ts
    explorer-batch-list.component.ts
    explorer-result-table.component.ts
    explorer-qc.component.ts
    explorer-publications.component.ts
    explorer-history.component.ts
  services/
    result-explorer-api.service.ts
    result-explorer-state.service.ts
  utils/
    explorer-filter.ts
    explorer-route-state.ts
  *.test.ts
```

Đây là sơ đồ trách nhiệm, có thể gộp file nhỏ để giảm indirection. Kiểm tra tsconfig và bundler trước khi chọn vị trí shared contracts/utils; module dùng ở server và browser phải thuần TypeScript, không import Angular, Firebase client, DOM, state service. Tái sử dụng helper coverage, URL, scope có sẵn nếu thuần; nếu phải tách, giữ API cũ và test regression. Chỉ chỉnh route/nav/catalog/test registry và index thực sự cần.

### 3.3 DTO contract dự kiến

```ts
type Completeness = 'complete' | 'partial';
type SourceKind = 'published-snapshot' | 'verified-legacy-snapshot'
  | 'pdf-only' | 'unverified-current' | 'missing' | 'conflict';
type ValueKind = 'numeric' | 'censored' | 'nd' | 'qualitative'
  | 'missing' | 'not-assigned' | 'na' | 'unsupported';

interface ExplorerPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  completeness: Completeness;
  warnings: ExplorerWarning[];
}
interface ResultProvenance {
  ownerRequestId: string;
  publicationSeriesId: string | null;
  publicationVersion: string | null;
  historyId: string | null;
  sourceKind: SourceKind;
  scopeSource: 'snapshot' | 'legacy-derived' | 'current-config' | 'unknown';
}
interface ExplorerResultValue {
  sampleCode: string;
  analyteId: string | null;
  analyteLabel: string;
  unit: string | null;
  displayValue: string | null;
  numericValue: number | null;
  qualifier: string | null;
  valueKind: ValueKind;
  provenance: ResultProvenance;
}
```

`ExplorerWarning` cần code ổn định và message nghiệp vụ, không chứa exception/raw data. Các type còn lại:

| DTO | Trường được phép theo mục đích |
|---|---|
| BatchListItem | requestId, mã mẻ, SOP ID/tên hiển thị, effectiveDate/dateSource, phân tích viên được phép, sampleCount, trạng thái coverage, tóm tắt số phiếu và cảnh báo. |
| BatchDetail | metadata allowlist, sample scopes được phép, result values, QC hiển thị, publication cards, completeness, revision để revalidate. |
| PublicationCard | owner/series/version/historyId, tập mẫu trong phạm vi, trạng thái hiệu lực/coverage, ngày phát hành nullable, safePdfUrl nullable, sourceKind. |
| HistoryItem | series/version, thời điểm ghi nhận/phát hành có thật, người phát hành nếu chính sách cho phép, scope, safePdfUrl và trạng thái. |
| CrossBatchResult | Batch identity + ExplorerResultValue + SOP/matrix/basis/unit metadata có bằng chứng; completeness. |

`unverified-current` dùng như phân loại nội bộ hoặc thông báo không xác minh được; MVP result_view-only không trả giá trị hiện hành chưa xác minh. Chốt DTO sau inventory; trường optional không đồng nghĩa có thể trả toàn bộ source. Dùng schema validation/serialization allowlist, tránh spread object raw. Các DTO lồng nhau cũng phải kiểm tra whitelist.

### 3.4 API

Đề xuất một route serverless `GET /api/result-explorer` với op whitelist; chốt conventions theo API repo. Filter truyền theo dạng validate rõ ràng, không dùng path tùy ý hoặc Firestore query do client gửi.

| op | Input tối thiểu | Output |
|---|---|---|
| batches | from/to, limit, cursor; batch/sample/SOP/analyte metadata, analyst tùy chọn | ExplorerPage<BatchListItem> |
| batch | requestId | BatchDetail, cảnh báo/version |
| history | requestId, cursor, limit, series tùy chọn | ExplorerPage<HistoryItem> |
| publication | requestId, publication identity đã xác minh | Snapshot DTO đúng scope và phiên bản |
| samples / analytes (giai đoạn 4) | filter, cursor, identity | ExplorerPage<CrossBatchResult> |

- [ ] GET-only, method khác trả 405; không export/write vào hệ thống qua API này.
- [ ] Validate kiểu, chiều dài, ngày, range, limit, filter, identifier, enum. Cursor opaque, ký hoặc xác minh chống sửa, bind namespace/user/filter/sort/expiry; không đưa payload chứa dữ liệu nhạy cảm ra client.
- [ ] Trả 400 invalid input/cursor; 401 token thiếu/hết hạn; 403 thiếu quyền; 404 mẻ không tồn tại hoặc không đủ điều kiện (không tiết lộ trạng thái của mẻ bị cấm); 429 vượt rate/budget; 503 upstream unavailable. Phân biệt partial có kết quả/cursor với lỗi không có kết quả.
- [ ] `Cache-Control: private, no-store`; loại API khỏi cache PWA/service worker; không log token, mã mẫu, giá trị, URL Drive hoặc raw documents.
- [ ] Không khởi tạo job, audit counter, notification, auto-heal hoặc write trong luồng tra cứu. Chỉ telemetry tổng hợp không chứa nội dung kết quả qua cơ chế vận hành phù hợp.
- [ ] Chốt contract UI/API đồng thời. Nếu API chưa hỗ trợ op hoặc permission, UI không fallback sang raw Firestore.

## 4. Phân quyền và bảo mật (P0)

### 4.1 Quyền nghiệp vụ

Thêm `PERMISSIONS.RESULT_VIEW = 'result_view'` vào nhóm báo cáo/tra cứu, tên hiển thị “Tra cứu kết quả đã hoàn thành”. Áp dụng catalog, role editor, route guard, menu và API. Không alias với sop_view, report_view, batch_run.

| Tài khoản | Menu/API mới | Raw draft/detail/history |
|---|---|---|
| Chỉ result_view, active | Cho phép phạm vi completed đã lọc | Không cấp thêm quyền trực tiếp |
| Chỉ sop_view/report_view/batch_run | Không tự cấp module | Theo quyền hiện tại |
| Có result_view và quyền vận hành | Có | Theo quyền hiện tại, vẫn dùng DTO giới hạn trong module mới |
| Inactive / token không hợp lệ | Từ chối | Theo Rules hiện tại |
| Admin/manager/superadmin | Theo effective permission policy hiện hành, xác minh bằng test | Theo policy hiện hành |
| Khác namespace | Từ chối | Theo Rules hiện tại |

[CẦN XÁC NHẬN] Mặc định đề xuất phạm vi toàn namespace với tài khoản được cấp result_view; nếu đơn vị yêu cầu giới hạn theo tổ, SOP, phân tích viên hoặc đối tượng khách hàng, phải có scope policy ở API trước khi phát hành. Không tự mở quyền trên production.

### 4.2 Server authorization

- [ ] Xác minh Firebase ID token bằng Admin SDK và chính sách revocation hiện hành; lấy UID từ token đã xác minh. Namespace lấy từ cấu hình trusted server, không tin appId/role/permissions do client gửi.
- [ ] Đọc profile active và role config/direct/custom permissions đúng namespace. Đồng bộ logic effective permissions với `access-control.ts`, kiểm tra fallbackRolePermissions và superadmin; dùng helper thuần chung nếu khả thi.
- [ ] Kiểm tra quyền trên từng request, kể cả lịch sử, publication và cursor. Cache auth nếu có phải bảo đảm cơ chế revoke; MVP ưu tiên kiểm tra lại mỗi request.
- [ ] Tách logic quyền đọc khỏi `backup-auth.ts` nếu helper đó gắn audit ghi. Không gọi endpoint backup/restore hay dispatch notification.
- [ ] Xác minh ID và liên hệ master/child ở server; không cung cấp đường dẫn document tùy ý. Khi lọc theo phạm vi, áp dụng trước khi dựng DTO.
- [ ] Giữ nguyên Rules ghi và quyền raw hiện hữu. Không mở `results_details` hoặc history cho result_view-only. Nếu cần thay Rules vì cấu hình permission catalog, review chính xác diff và chạy emulator.
- [ ] Test UID khác tenant, user disabled, direct deny/allow, custom role, permission revoked, token expired, cursor tampered, IDOR, lộ raw fields lồng nhau. Đối chiếu UI guard và API.
- [ ] Không lưu kết quả nhạy cảm ở localStorage/IndexedDB/service worker; cache bộ nhớ theo UID+namespace+filter/revision, TTL ngắn đề xuất 30–60s; xóa khi logout, đổi user, revoke, đổi namespace; revalidate khi mở lại detail.

## 5. Truy vấn lịch sử, phân trang và hiệu năng

### 5.1 Ngày hiệu lực

Tận dụng quy tắc hiện hành của StateService: analysisDate trước, sau đó approvedAt, cuối cùng timestamp. Cần xác nhận format của từng trường trong fixture (date-only, timestamp, kiểu legacy). Hiển thị dateSource nếu fallback; missing date cảnh báo và có chính sách truy xuất riêng, không tự tạo ngày.

- [ ] Date filter theo ngày lịch Việt Nam (Asia/Ho_Chi_Minh); from/to hiển thị inclusive, timestamp query dùng [startOfDay, nextDayStart). Date-only giữ ngày calendar, không parse UTC rồi lệch ngày.
- [ ] Mẻ analysisDate ngoài khoảng nhưng approvedAt trong khoảng phải loại. Mẻ có analysisDate hợp lệ trong khoảng chỉ xuất hiện một lần. Field invalid/missing phải xử lý theo precedence đã xác nhận.
- [ ] Default đề xuất 30 ngày gần nhất; giới hạn range và cơ chế chọn range lớn ở giai đoạn 0 dựa trên thực tế. Không xem recent feed 100 là lịch sử đầy đủ.

### 5.2 Thuật toán truy vấn

1. Xác thực range/filter/cursor, chuẩn hóa filter.
2. Truy vấn metadata theo status completed và từng trường ngày có thể query được. Không thêm equality _isDeleted=false vì document legacy thiếu field bị loại khỏi query. Lọc soft delete trong repository.
3. Sắp xếp theo field ngày của stream rồi document ID, dùng startAfter đầy đủ khóa; thiết kế composite indexes sau khi kiểm tra query thực tế và index exemption.
4. Xử lý từng bucket ngày theo thứ tự giảm dần, lần lượt stream `analysisDate`, `approvedAt`, `timestamp`. Chỉ emit request khi field của stream chính là nguồn effectiveDate theo precedence. Trong stream `analysisDate` sắp ID giảm dần; hai stream timestamp sắp thời điểm giảm dần rồi ID giảm dần. Cách này khử trùng theo precedence và phân trang ngay cả khi một ngày có nhiều hơn ngân sách đọc. Stream hết trang không làm kết thúc hai stream còn lại.
5. Nếu hết ngân sách trước khi đủ trang, trả partial kèm cursor chứa ngày, stream, ID cuối đã quét và timestamp đủ độ chính xác nếu có. Không nhảy bucket khi chưa xử lý xong. Cursor cũ trước thay đổi thuật toán cần tải lại.
6. Giữ cursor scan của các stream và vị trí emit riêng; cursor hết hạn trả 400 và UI tải lại. Gắn cursor với normalized filter, UID, namespace, sort và expiry. Không đưa toàn bộ ID list lớn vào URL.
7. Fetch lại eligibility/revision khi mở detail; kết quả list có thể thay đổi do publish/reopen giữa các page. Chốt consistency contract: phân trang ổn định trên dữ liệu không đổi; khi mutation phát hiện được, refresh và thông báo, không cam kết snapshot xuyên request nếu backend chưa hỗ trợ.
8. Nếu filter cần đọc detail (giai đoạn 4), scan có giới hạn và report partial. Không tải tất cả details để tìm một mã mẫu trong MVP.

Metadata search: chuẩn hóa trim/case theo conventions; không bỏ số 0 đầu, dấu gạch hoặc ký tự phân biệt mã mẫu. Quy tắc exact/prefix/substring phải được công bố; lọc trên page đơn thuần không được trình bày như tìm toàn khoảng. Search analyte metadata chỉ dùng scope đã có; nếu thiếu metadata, hiển thị giới hạn hoặc unsupported.

### 5.3 Ngân sách và tiêu chí benchmark đề xuất

| Thông số | Mục tiêu ban đầu (chưa đo) |
|---|---|
| Batch page | 25, max 50 |
| History page | 20, max 50 |
| Khoảng ngày mặc định | 30 ngày |
| Budget đọc | 300 documents/operation, tính cả query/quan hệ/revalidation/auth, điều chỉnh sau benchmark |
| p95 list/detail | <= 2 giây trên staging với dataset đại diện; ghi riêng cold start và warm |
| Fetch detail | Chỉ khi chọn mẻ/phiếu; không N+1 theo từng hàng list |
| Listener | Không gắn listener mỗi mẻ; query theo thao tác, hủy response cũ |
| Tổng số | Chỉ hiển thị count đã tải, trừ khi chứng minh toàn bộ kết quả |
| Partial | Có cảnh báo, lý do và thao tác tiếp tục/thu hẹp. Không kết luận “Không tìm thấy” khi scan chưa hết. |

- [ ] Đo cardinality theo ngày/SOP, docs đọc, kích thước snapshot, tỷ lệ legacy/master, số history/mẻ, latency p50/p95, error/partial rate, concurrency, Vercel runtime và Spark quota. Dùng fixture/emulator/staging được phép; không chạy scan production khi chưa phê duyệt.
- [ ] Hạn chế fanout khi resolve master và snapshot; timeout/cancel và retry bounded. Không chạy đồng thời hàng loạt unbounded queries.
- [ ] Ghi metrics theo op và outcome tổng hợp; không ghi mã mẫu, result, token hoặc PDF URL.
- [ ] Kiểm tra index readiness tại staging trước khi bật feature. Query thiếu index phải báo lỗi và cho retry sau khi index sẵn sàng, không fallback quét không giới hạn.

### 5.4 Projection cho giai đoạn 4 (chỉ khi benchmark chứng minh cần)

Nếu tra cứu xuyên mẻ không đạt SLA trong budget, thiết kế collection projection chứa chỉ giá trị đã phát hành được phép, stable key owner/series/version/sample/analyte/replicate, revision, status/scope, effectiveDate và metadata tối thiểu. Server vẫn kiểm tra parent/owner eligibility và revision trước khi trả. Không index grid draft.

- [ ] Đánh giá chi phí đọc/ghi/index storage trên Spark/Vercel; chọn phương án không phụ thuộc Cloud Functions trả phí nếu hạ tầng chưa hỗ trợ.
- [ ] Xác định lifecycle publish, invalidation, reopen, delete, merge và thay đổi scope; xử lý concurrency, retry idempotent, fail-closed khi projection lệch revision.
- [ ] Backfill riêng có dry-run, batch limit, resume cursor, kiểm tra tổng hợp và checksum; không tự chạy production. Không overwrite dữ liệu nghiệp vụ nguồn.
- [ ] Tắt feature/projection path khi có lỗi; đối chiếu và rebuild trước khi bật lại. Có kế hoạch dọn projection được phê duyệt riêng.

## 6. Thiết kế giao diện

### 6.1 Navigation và route

- [ ] Nhóm Tổng quan, tên menu “Tra cứu kết quả”; icon theo hệ thống hiện có, menu chỉ hiện khi effective permission cho phép.
- [ ] `/result-explorer` và `/result-explorer/:id` lazy route/guard theo conventions; title, breadcrumb nếu có, activeMatch cho detail. Direct URL vẫn cần API auth.
- [ ] Desktop master-detail; mobile danh sách -> detail độc lập, back giữ filter, vị trí cuộn và mục đã chọn nếu còn hợp lệ.
- [ ] Dùng app-page-header, app-toolbar, app-button, app-empty-state, app-modal-shell, date-range-filter, skeleton có sẵn. Không thêm global CSS hoặc action chỉnh sửa. Tuân thủ slate/indigo, dark variants, safe-area, spacing, focus và UI guardrails.

### 6.2 Danh sách và filter

Bố cục: tiêu đề + phạm vi ngày, filter panel gọn, chips filter đang áp dụng, số mẻ đã tải, cảnh báo completeness, danh sách. Bộ lọc gồm ngày, mã mẻ, mã mẫu, SOP, phân tích viên, chỉ tiêu metadata. Debounce đề xuất 300ms cho text, reset cursor khi filter đổi, nút xóa filter, tải thêm. Chỉ hiển thị filters thật sự được server hỗ trợ ở phase hiện hành.

Danh sách mỗi mẻ hiển thị mã mẻ, SOP, ngày hiệu lực/dateSource khi fallback, phân tích viên, số mẫu, trạng thái coverage, số phiếu/cảnh báo nếu biết. Không fetch detail theo từng card. Không lưu query mã mẫu nhạy cảm vào URL nếu policy yêu cầu; ưu tiên state bộ nhớ cho filter nhạy cảm [CẦN XÁC NHẬN].

### 6.3 Chi tiết

| Tab | Nội dung | Trạng thái đặc biệt |
|---|---|---|
| Kết quả | Bảng mẫu/chỉ tiêu, filter nội bộ, đơn vị, giá trị và nguồn phiếu; chọn phiên bản nếu có. | Missing snapshot, unsupported SOP, scope ambiguity, conflict; giữ PDF-only. |
| QC | Các hàng QC với thông tin loại, đơn vị, giá trị đã xác minh. | Không có QC hoặc chưa xác minh; không gộp mẫu thật. |
| PDF | Card phiếu theo series, phiên bản, tập mẫu, ngày, hiệu lực, link an toàn. | Stale, thiếu PDF, Drive ACL denied. |
| Lịch sử | Timeline theo publication, cursor, chọn phiên bản cụ thể và xem đúng snapshot/phiếu. | Legacy, thiếu thời điểm, >100 phiên bản, partial. |

Trên màn hình hẹp, cho phép scroll ngang trong vùng bảng, sticky header/cột định danh nếu phù hợp, không gây scroll ngang toàn trang. Keyboard focus rõ, accessible labels, aria-live trạng thái tải/lỗi, không dùng màu làm tín hiệu duy nhất, kiểm tra dark mode và text dài. Chọn mẻ mới hủy request cũ hoặc dùng request sequence để response cũ không ghi đè UI.

### 6.4 Trạng thái UI bắt buộc

| Trạng thái | Hành vi |
|---|---|
| Initial/loading more | Skeleton và spinner đúng vùng, giữ layout ổn định. |
| Empty complete | “Không tìm thấy mẻ trong phạm vi đã chọn”, sửa filter. |
| Partial/budget | Số đã tải, thông báo chưa quét hết, tiếp tục hoặc thu hẹp. |
| 401 / 403 | Đăng nhập lại hoặc thông báo thiếu quyền, xóa cache nhạy cảm. |
| 404 / ineligible | Mẻ không còn khả dụng, quay lại list, refresh. |
| Network / offline | Retry; không hiển thị cached result nhạy cảm như hiện hành. |
| Version thay đổi | Banner dữ liệu thay đổi, refresh; không trộn phiên bản. |
| Missing snapshot / unsupported | Giải thích ngắn, phiếu có thể mở nếu hợp lệ. |
| Scope/merge conflict | Cảnh báo tại mẻ/phiếu/hàng, không gộp sai. |
| URL invalid / ACL denied | Không dùng link không an toàn; hướng dẫn theo quyền hiện hành. |

## 7. Kế hoạch triển khai chi tiết

Các phase có dependency rõ. Mỗi checklist là công việc tương lai. Dừng tại cổng nghiệm thu nếu còn lỗi P0/P1 thuộc phạm vi phase.

### Phase 0 — Khóa nghiệp vụ, mapping và baseline (P0)

- [ ] 0.1 Chốt định nghĩa completed/duyệt chuyên môn, reopened, soft delete, phạm vi role và PDF đa mẫu với người phụ trách.
- [ ] 0.2 Inventory các SOP/form đang hoạt động, config đặc biệt, legacy, target scope, sampleTargetMap, alias ID và QC. Tạo bảng source path -> field -> kiểu -> nguồn publication -> unit/qualifier -> fallback -> fixture.
- [ ] 0.3 Lập fixture tổng hợp đã ẩn danh cho phiếu ALL, nhóm, stale, history, master/child, overlap và grid khác snapshot. Mỗi fixture có expected DTO và expected PDF/scope.
- [ ] 0.4 Xác minh cấu trúc snapshot/version/revision, report coverage, history owner và fallback; chốt tiêu chí evidence đủ để render giá trị.
- [ ] 0.5 Đo baseline staging/synthetic theo mục 5.3, kiểm tra index, Vercel/Spark giới hạn và format ngày.
- [ ] 0.6 Chốt contract DTO/error/cursor, UI states, danh sách test và vị trí test runner. Xác định cần/không cần index bổ sung.
- [ ] 0.7 Review kỹ thuật và nghiệp vụ; ghi quyết định các mục [CẦN XÁC NHẬN].

**Gate 0:** mapping và fixture được duyệt, policy completed và role scope rõ, nguồn snapshot chứng minh được hoặc PDF-only, số liệu benchmark baseline ghi nhận. Không triển khai adapter bằng phỏng đoán.

### Phase 1 — Quyền và API chỉ đọc (P0)

- [ ] 1.1 Thêm permission catalog, label, role config integration; test effective permission và fallback role. Chưa cấp rộng.
- [ ] 1.2 Tạo authorization server, xác minh token/profile/namespace, reuse helper thuần, không có dependency write.
- [ ] 1.3 Tạo repository GET-only và eligibility. Thử đọc requests, results_details, history, master relation trên fixture; giới hạn read budget.
- [ ] 1.4 Tách helper coverage/scope/URL thuần nếu cần, giữ callers cũ. Triển khai resolver owner và snapshot selection, provenance, dedup, conflict.
- [ ] 1.5 Triển khai DTO serializer allowlist, warning code, auth/error handling, no-store, cursor validation và method guard.
- [ ] 1.6 Viết adapter interface, ít nhất một adapter đã mapping đầy đủ và fallback unsupported; mở rộng form còn lại ở phase 3.
- [ ] 1.7 Test auth/IDOR/legacy/merge/zero writes/DTO leakage. Spy SDK và xác nhận không có set/update/delete/batch commit/transaction ghi/notification.
- [ ] 1.8 Kiểm tra Rules emulator result_view-only không đọc trực tiếp raw draft/detail/history. Regression permission hiện hành.
- [ ] 1.9 Kiểm tra API runtime/bundle/server env ở staging.

**Gate 1:** API deny mặc định, read-only, không raw leakage, result_view độc lập, source provenance chính xác cho fixture; API typecheck và security tests pass.

### Phase 2 — Danh sách mẻ, lịch sử theo ngày và navigation (P1)

- [ ] 2.1 Triển khai query streams/date precedence, chuẩn hóa ngày timezone, index nếu cần. Test ngày biên và 100+ records.
- [ ] 2.2 Triển khai cursor/filter/read budget/partial, test ties và không bỏ sót khi stream kết thúc khác nhau. Đo chi phí query.
- [ ] 2.3 Triển khai API client/state service, cancel stale responses, auth cleanup và cache bộ nhớ.
- [ ] 2.4 Tạo route, guard, menu Tổng quan, page layout; dùng UI primitives.
- [ ] 2.5 Filters, list/card, loading more, empty vs partial, keyboard, responsive; không gọi getDraft theo từng mẻ.
- [ ] 2.6 Master-detail selection, back restore, error/retry, route direct link, filter state.
- [ ] 2.7 Test UI contracts/guardrails, permission visibility, pagination/search, offline và request race.
- [ ] 2.8 Benchmark list staging, xem xét range/budget/limits.

**Gate 2:** danh sách completed đúng phạm vi, tìm kiếm metadata trong toàn range với completeness chính xác, >100 không bị cắt, p95/read budget đạt hoặc có quyết định điều chỉnh được duyệt.

### Phase 3 — Chi tiết, QC, PDF, lịch sử và nghiệm thu MVP (P0/P1)

Mục 13.5 quy định thứ tự khắc phục cảnh báo và điều kiện mở hiển thị số liệu cho từng SOP và phiên bản mẫu phiếu trong ngân sách Spark.

- [ ] 3.1 Hoàn thiện adapter theo mapping SOP đã duyệt; preserve value/unit/qualifier/precision, scope lịch sử; unsupported -> PDF-only.
- [ ] 3.2 Batch detail và publication API revalidate owner/parent/revision; history pagination, series/version, provenance, legacy fallback.
- [ ] 3.3 Tab Kết quả + QC + PDF + Lịch sử; version switching, lọc mẫu, PDF safety, warning và no-edit UI.
- [ ] 3.4 Kiểm thử master/child, overlap, missing snapshot, stale, PDF theo nhóm, publish/reopen race, duplicate mẫu độc lập.
- [ ] 3.5 UAT với phiếu thực được phép, đối chiếu từng giá trị/đơn vị/qualifier và sample coverage, kể cả phiếu cũ. Ghi kết quả và sai lệch vào biên bản, không lưu dữ liệu nhạy cảm vào repo.
- [ ] 3.6 Test regression vận hành /results, /results-view, publish/restore/lock và quyền hiện có; xác minh không có writes khi browse module mới.
- [ ] 3.7 Benchmark detail/history, kiểm tra responsive 320/390/768/1280px, light/dark, accessibility, PWA/offline.
- [ ] 3.8 Chạy toàn bộ quality gate, hoàn thiện tài liệu thao tác, pilot theo mục 9, ghi known limitations.

**Gate 3 / MVP:** toàn bộ P0 và P1 pass, được người phụ trách nghiệm thu; permission độc lập, snapshot/PDF chính xác, zero writes, list/history đủ phạm vi hoặc báo partial. Không bật production trước gate.

### Phase 4 — Tra cứu chéo theo mẫu và chỉ tiêu (P2)

- [ ] 4.1 Chốt mẫu/chỉ tiêu canonical ID và alias lịch sử; matrix/basis/đơn vị. Thống nhất search exact/prefix và xử lý duplicate.
- [ ] 4.2 Thêm API samples/analytes, dùng published DTO, cursor, read budget và eligibility giống MVP.
- [ ] 4.3 Thêm chế độ Theo mẫu và Theo chỉ tiêu; lọc theo thời gian/SOP/đơn vị, link về mẻ/phiếu và provenance; QC tách riêng.
- [ ] 4.4 Benchmark scan bounded trên staging, đo p95/read/partial. Nếu không đạt và được duyệt, thực hiện projection mục 5.4 theo thay đổi riêng.
- [ ] 4.5 Kiểm thử rerun, cross-series conflicts, aliases, mixed units, unsupported SOP, revoked/ineligible parent, projection stale nếu có.

**Gate 4:** truy vấn xuyên mẻ giữ nguyên ý nghĩa kết quả, đo tải đạt SLA hoặc scope giới hạn được công bố, không bỏ qua completeness.

### Phase 5 — Đối chiếu và tổng hợp (P2, tùy yêu cầu)

- [ ] 5.1 Định nghĩa compatibility theo analyte ID, SOP/phương pháp, matrix, basis và đơn vị có bằng chứng. Không so sánh định lượng giữa kết quả không tương thích.
- [ ] 5.2 Chọn các hàng đủ điều kiện và hiển thị bảng/đồ thị; giữ ND/censored/qualitative riêng, không đưa vào numeric aggregation khi chưa có phương pháp thống kê được duyệt.
- [ ] 5.3 Nếu có yêu cầu export, dùng canonical DTO đã lọc kèm provenance, version, filter, completeness; escape spreadsheet formula injection, không đưa raw grid/backup ra file.
- [ ] 5.4 Test đơn vị, basis, censored, missing, duplicate, version conflict, quyền export và partial.

**Gate 5:** nghiệp vụ thống kê được xác nhận, kết quả tái lập, nguồn rõ, export không vượt quyền.

### 7.1 Ước lượng công sức tham khảo

| Phase | Ngày công dự kiến | Phụ thuộc |
|---|---:|---|
| 0 | 1–2 | Fixture và người xác nhận nghiệp vụ |
| 1 | 3–5 | Gate 0 |
| 2 | 3–4 | Query/Auth contract |
| 3 | 4–7 | Gate 1–2, fixture/UAT |
| MVP | 11–18 | Chưa tính chờ index/UAT hoặc phát hiện legacy phức tạp |
| 4 | 4–8 | Gate 3, benchmark; projection có thể tăng công |
| 5 | 3–5 | Gate 4 và yêu cầu thống kê/export |

Đây là ước lượng ngày công kỹ thuật sơ bộ, chưa đo velocity, không phải cam kết lịch giao. Ưu tiên tuần tự theo gate; có thể song song fixture và UI contract khi không phụ thuộc dữ liệu chưa chốt.

## 8. Test matrix

Mọi fixture dùng dữ liệu tổng hợp/ẩn danh. Test unit cho logic thuần, API integration với repository mock/emulator, Rules emulator, UI contract/browser, UAT đối chiếu phiếu có quyền. Mỗi case phải có input, expected, actual và bằng chứng khi triển khai.

| ID | Case | Kết quả mong đợi | Level |
|---|---|---|---|
| E01 | completed, chưa xóa | Có trong list và detail | API |
| E02 | approved có PDF cũ | Không có, direct URL 404 | API |
| E03 | draft/pending/rejected | Không xuất hiện | API |
| E04 | completed xóa mềm | Không xuất hiện, history bị từ chối | API |
| E05 | legacy thiếu _isDeleted | Được xem nếu completed và đủ điều kiện | Unit/API |
| E06 | reopened giữa list và detail | Detail 404, UI refresh | API/UI |
| E07 | completed coverage không nhất quán | Metadata + warning, không xác nhận giá trị thiếu chứng cứ | API |
| E08 | request thiếu results_details | Fallback legacy có chứng cứ hoặc PDF-only | Unit |
| P01 | snapshot và current grid khác nhau | Giá trị theo snapshot, đúng phiếu | Unit/UAT |
| P02 | thiếu snapshot đúng version | PDF-only, không có raw grid | API |
| P03 | legacy publishedBackup khớp phiên bản | DTO verified-legacy-snapshot | Unit |
| P04 | legacy backup không chứng minh version | PDF-only | Unit |
| P05 | phiếu ALL thiếu includedSamples | Phạm vi fallback có nguồn hoặc cảnh báo | Unit |
| P06 | hai phiếu nhóm A/B | Mỗi phiếu đúng tập mẫu | Unit/UAT |
| P07 | phiếu stale | Cảnh báo, không dùng làm coverage hợp lệ | Unit |
| P08 | series A v3, series B v1 | Chọn hiện hành từng series | Unit |
| P09 | cùng mẫu/chỉ tiêu, khác giá trị giữa series | Hai nguồn, conflict | Unit/UI |
| P10 | thiếu ngày phát hành | Hiển thị chưa ghi nhận | Unit/UI |
| P11 | URL Docs-only/URL nguy hiểm | Không mở URL không hợp lệ | Unit/UI |
| P12 | Drive từ chối ACL | Không đổi ACL; người dùng thấy lỗi quyền | UAT |
| P13 | publish đồng thời detail | Không trộn revision, retry/refresh bounded | API |
| M01 | master/child cùng publication | Dedup đúng identity trong tổng hợp | Unit |
| M02 | child chỉ chứa subset | Chỉ thấy giá trị thuộc subset, PDF theo policy | API |
| M03 | master thiếu scope | Warning, không auto-heal | API |
| M04 | quan hệ dangling/cycle | Fail-closed và warning, không loop | Unit |
| M05 | owner deleted/reopened | Không lộ dữ liệu owner | API |
| M06 | hai mẻ độc lập cùng mã mẫu | Hai lần phân tích riêng biệt | Unit |
| M07 | master fanout vượt limit | Partial/bounded, không unbounded read | API |
| V01 | QC và mẫu cùng grid | QC riêng | Unit/UI |
| V02 | 0, blank, ND, KPH, <LOQ, <LOD, N/A | Giữ trạng thái/qualifier, không quy đổi | Unit/UAT |
| V03 | chỉ tiêu không được giao | Không coi là missing/ND | Unit |
| V04 | alias chỉ tiêu đổi tên | Resolve ID lịch sử khi có chứng cứ | Unit |
| V05 | alias ambiguous | Không tự ghép | Unit |
| V06 | SOP không hỗ trợ | PDF-only và cảnh báo | Unit/UI |
| V07 | replicate nhiều dòng | Giữ đúng replicate identity/giá trị công bố | Unit/UAT |
| V08 | định tính/đơn vị khác | Bảo toàn display, không ép numeric | Unit |
| Q01 | hơn 100 mẻ trong range | Tra cứu đầy đủ qua pages hoặc partial rõ ràng | API |
| Q02 | analysisDate ngoài, approvedAt trong | Loại theo precedence | Unit |
| Q03 | thiếu analysisDate, approvedAt hợp lệ | Ngày fallback đúng | Unit |
| Q04 | thiếu ngày cả ba field | Cảnh báo theo policy | Unit |
| Q05 | timestamp đúng đầu/ngày kế tiếp | Half-open range timezone VN | Unit |
| Q06 | nhiều record cùng ngày/giờ | Cursor tie-break ID, không skip/duplicate trên dữ liệu ổn định | API |
| Q07 | một stream hết sớm | Hai stream còn lại vẫn đọc | API |
| Q08 | một stream lỗi hoặc budget hết | Partial/error rõ, không kết luận empty | API/UI |
| Q09 | metadata filter hiếm sau nhiều page | Scan budget/cursor, không chỉ filter page hiện tại | API |
| Q10 | lịch sử >100 hoặc nhiều series | Cursor history, truy xuất version cũ | API |
| Q11 | cursor đổi filter/namespace/UID hoặc hết hạn | Từ chối, không replay ngoài scope | API |
| A01 | active result_view-only | API DTO có quyền, raw collection vẫn denied | API/Rules |
| A02 | sop_view/report_view/batch_run-only | Không cấp menu/API mới tự động | API/UI |
| A03 | inactive/revoked/token expired | Từ chối và xóa cache | API/UI |
| A04 | cross-namespace/tampered ID | 404/403 phù hợp, không lộ existence | API |
| A05 | admin/manager/superadmin/custom roles | Khớp effective policy được duyệt | Unit/API |
| A06 | lồng object raw backup/locks/inputs | Không field nào lọt DTO | API |
| A07 | POST/PUT/PATCH/DELETE | 405, zero write | API |
| A08 | browse list/detail/PDF/history | SDK write spy = 0; không auto-heal/notification | API |
| A09 | logout/account switch/offline | Không xem lại dữ liệu cache tài khoản trước | UI |
| U01 | filter nhanh, response cũ đến muộn | Không overwrite filter mới | UI |
| U02 | 320/390/768/1280px light/dark | Bố cục không vỡ, table scroll riêng | Browser |
| U03 | keyboard/focus/screen reader | Điều hướng được, focus visible, thông báo trạng thái | Browser |
| U04 | mobile back từ detail | Giữ filter/scroll/selection phù hợp | Browser |
| U05 | missing snapshot/partial/error | Thông báo và action đúng từng state | UI |
| R01 | /results và /results-view hiện tại | Không regression nhập/sửa/xem/lock/publish | Regression |
| R02 | mở history phiên bản cũ/restore luồng vận hành | Không đổi semantics cũ | Regression |
| X01 | phase 4 sample across mẻ/SOP | Đúng provenance, không trộn QC | API/UAT |
| X02 | phase 4 projection stale | Loại hoặc warning, kiểm tra parent/revision | API |
| X03 | phase 5 mixed analyte/unit/basis | Không aggregate không tương thích | Unit |
| X04 | phase 5 export ô bắt đầu =/+/-/@ | Escape công thức, giữ đúng giá trị hiển thị | Unit |

### 8.1 Quality gates kỹ thuật

Chạy trong repo đúng Node 22 và npm theo package.json, dùng script hiện có. Kiểm tra lại tên lệnh tại thời điểm triển khai. Thêm test mới vào runner và audit reachability, không chỉ tạo file test không được chạy.

```powershell
npm run verify:runtime
npm run test:core-utils
npm run test:results
npm run test:ui-results
npm run test:ui-contracts
npm run test:ui-guardrails
npm run test:ui-zero-jump
npm run test:firestore-rules
npx tsc -p tsconfig.app.json --noEmit
npm run typecheck:api
npm run lint
npm test
npm run build
```

Nếu script Rules có tên khác, chọn script emulator thực tế từ package.json. Đăng ký bộ test result-explorer vào runner phù hợp và chạy `npm run test:reachability-audit`. Trước release được ủy quyền, chạy `npm run release:verify` và release discipline theo repo. Không coi build xanh là bằng chứng accuracy của snapshot hoặc permission; UAT và API/Rules tests bắt buộc.

### 8.2 UAT nghiệp vụ

- [ ] Chọn tập mẻ đại diện các SOP/form, old/new, master/child, nhóm/ALL, nhiều phiên bản; người dùng có quyền xác nhận tập đối chiếu.
- [ ] Với từng phiếu, ghi version/series, số mẫu, scope, đơn vị, giá trị, ND/KPH/<LOQ/định tính, QC, dấu hiệu stale; đối chiếu UI và tài liệu.
- [ ] Kiểm tra một tài khoản chỉ tra cứu, một tài khoản vận hành và một tài khoản thiếu quyền; direct URL và ACL PDF.
- [ ] Xác nhận ngữ nghĩa nhãn Hoàn thành, giới hạn legacy, partial, cách tìm mẫu/chỉ tiêu, thông tin phân tích viên và metadata được hiển thị.
- [ ] Ghi danh sách lỗi P0/P1/P2, evidence, người xác nhận và ngày. Không lưu dữ liệu mẫu thật hoặc PDF nội bộ vào Git.

## 9. Rollout, quan sát và rollback

1. Local/emulator: chạy fixture, regression, DTO/auth/zero-write, UI contracts.
2. Staging: chuẩn bị indexes cần thiết, API env/permission, deploy preview theo workflow repo khi được phép; xác minh CORS/auth/cache/PWA.
3. Pilot: cấp result_view tường minh cho nhóm nhỏ được duyệt, bật feature theo cơ chế rollout hiện có nếu phù hợp. Kiểm tra UAT và theo dõi p95, read budget, partial/errors, tỷ lệ thiếu snapshot, deny rate; telemetry tổng hợp.
4. Mở rộng: hoàn tất Gate 3, xác nhận chủ nghiệp vụ và kỹ thuật, đánh giá quota. Chỉ deploy production qua workflow Vercel/Git của repo khi có yêu cầu/ủy quyền riêng.
5. Rollback: tắt feature flag hoặc thu quyền pilot, vô hiệu hóa endpoint/rollback release theo quy trình. Không migration dữ liệu nghiệp vụ ở MVP. Nếu phase 4 có projection, tắt đường đọc projection, reconcile/rebuild có kế hoạch. Không xóa collection hoặc backfill production tự động.

Điều kiện dừng rollout: lộ raw/sai quyền, dữ liệu phiên bản hoặc scope sai, đọc phát sinh ghi, quota/budget vượt mức an toàn, lỗi P0/P1 chưa xử lý. Chuyển về trạng thái an toàn và xác minh lại bằng fixture/UAT trước khi mở.

## 10. Definition of Done cho MVP

- [ ] Route/menu độc lập, chỉ tài khoản effective result_view theo policy được xem.
- [ ] List/detail/history/publication đều enforce completed + chưa xóa mềm, kể cả link trực tiếp và race reopened.
- [ ] Kết quả và QC gắn đúng snapshot, owner, series, version, mẫu/chỉ tiêu; trường hợp thiếu bằng chứng có PDF-only/cảnh báo.
- [ ] Coverage nhóm, ALL, legacy, stale, master/child và conflict được kiểm thử; không lộ scope hoặc đếm trùng.
- [ ] Query lịch sử không bị giới hạn recent feed 100; ngày và phân trang đúng, partial công bố rõ.
- [ ] Không phát sinh thao tác ghi Firestore qua module, không mở raw permissions cho result_view-only.
- [ ] DTO allowlist, auth/cursor/IDOR tests pass; PDF link an toàn, ACL hiện có.
- [ ] UI responsive/light/dark/accessibility, loading/error/empty/partial, back/selection và PWA cache đúng.
- [ ] Adapter matrix cho SOP hỗ trợ có fixture và UAT; unsupported hiển thị an toàn.
- [ ] Benchmark staging ghi p95, reads, payload, quota và hạn mức; thông số được duyệt.
- [ ] Typecheck app/API, lint, tests, UI gates, build, regression pass; biên bản UAT và rollout/rollback được xác nhận.

## 11. Quyết định cần xác nhận và giới hạn hiện tại

| ID | Cần xác nhận | Mặc định trong kế hoạch |
|---|---|---|
| D01 | Completed có phải tiêu chí nghiệp vụ đủ? Có duyệt chuyên môn riêng? | Completed theo hệ thống + chưa xóa; cảnh báo coverage. |
| D02 | Ai được cấp result_view, phạm vi tổ/SOP/namespace? | Cấp tường minh, toàn namespace là giả định, kiểm tra trước pilot. |
| D03 | PDF multi-sample/master có được mở từ child? | Chỉ link nếu đúng phạm vi và chính sách truy cập cho phép. |
| D04 | Legacy thiếu snapshot có được xem grid hiện tại? | PDF-only cho quyền tra cứu độc lập; yêu cầu khác phải có policy riêng. |
| D05 | Range, budget, SLA, mức lịch sử cần hỗ trợ? | 30 ngày, 25/page, budget 300, p95 <=2s là mục tiêu ban đầu. |
| D06 | Quy tắc tìm mã mẫu/chỉ tiêu, thông tin phân tích viên? | Search metadata theo quy tắc ID, không suy diễn alias; xác nhận field allowlist. |
| D07 | Phạm vi so sánh/export? | Sau MVP, theo compatibility và yêu cầu riêng. |

Review này dựa trên đề xuất và code local, chưa kiểm tra Firestore production, ACL/PDF thực tế, UI chạy hoặc chi phí thực. Kế hoạch lựa chọn API server-side và các giới hạn mặc định là đề xuất kỹ thuật cần được kiểm chứng ở Phase 0. Chưa sửa mã chức năng, chưa chạy test/build, chưa triển khai hay thay đổi dữ liệu. Working tree đã có thay đổi từ trước ở angular.json, firestore.rules và src/app/app.component.ts; giữ nguyên các thay đổi này khi lập kế hoạch.

## 12. Checkpoint triển khai local — 03/12/2026

| Phạm vi | Trạng thái |
|---|---|
| Phase 0 | Fixture tổng hợp và khảo sát cấu trúc history đã có; inventory mapping ứng viên theo code ở mục 12.1. Mapping SOP/đơn vị/QC và chính sách nghiệp vụ vẫn cần xác nhận. |
| Phase 1 | Đã có quyền `result_view`, API GET-only, DTO allowlist, kiểm tra eligibility/scope, no-store và cấu hình bật API theo môi trường. Chưa nghiệm thu authorization end-to-end với token/tài khoản staging. |
| Phase 2 | Đã có route/menu, bộ lọc metadata, phân trang cursor, xử lý offline và master-detail. Cursor theo ngày/stream có thể tiếp tục ngày dày dữ liệu và tìm từ khóa hiếm. UI ràng buộc dữ liệu với UID phiên hiện tại, hủy request cũ khi đổi tài khoản/bộ lọc/offline; kiểm thử runtime đã pass. Chưa benchmark staging hoặc nghiệm thu UI browser. |
| Phase 3 | Đã có PDF/lịch sử, chọn lại chính xác phiên bản bằng `op=publication` theo owner và historyId, kiểm tra scope và revalidate document trước khi trả DTO. Kết quả số và QC vẫn PDF-only khi chưa có mapping được duyệt. |

### Evidence local

- `npm run test:results`: 107/107 pass.
- `npm run test:firestore-rules`: 77/77 pass sau sửa lỗi Firestore không hỗ trợ quét document ID đơn lẻ theo chiều giảm dần. Fixture gồm 310 mẻ cùng ngày, nguồn ngày fallback, trùng timestamp, tìm từ khóa sau ngân sách đọc, 105 phiên bản và hai history legacy thiếu/sai kiểu version, truy xuất v1 và từ chối owner/scope ngoài phạm vi.
- `npm run test:ui-results`: 16/16 pass, gồm bốn test runtime mới về đổi UID, response muộn, bộ lọc, offline/reconnect, 403/thu hồi quyền, GET/no-store và bypass service worker.
- `npm run typecheck:api`, `npx tsc -p tsconfig.app.json --noEmit`, `npm run test:reachability-audit` (186 file test), `npm run lint` và `npm run build`: pass local. Build frontend và app typecheck đã pass sau thay đổi UI; bản sửa cursor server tiếp theo được kiểm tra bằng API typecheck và Firestore Emulator.

### Việc còn mở trước Gate 3

- Đối chiếu mapping với SOP, snapshot và PDF thực đã ẩn danh; kiểm tra đơn vị, qualifier, replicate, QC và phạm vi target lịch sử.
- Xác minh indexes, runtime/API auth và ngân sách đọc trên staging; chưa đo p95/quota thực tế.
- Hoàn thiện test browser thực tế, PWA, thiết bị di động và UAT; chạy full release gate khi đủ điều kiện. Test runtime không thay thế nghiệm thu end-to-end.
- History gồm stream version giảm dần và stream legacy theo document ID tăng dần, phân trang qua cursor `history-v3` (cursor cũ cần tải lại). Legacy không có version hợp lệ được gắn cảnh báo, vẫn phải qua kiểm tra scope. Cần inventory tỷ lệ legacy và chi phí đọc trước pilot.
- Giữ feature chưa bật production. Không thực hiện deploy, cấp quyền thật hoặc thay đổi dữ liệu vận hành trong checkpoint này.

### 12.1 Inventory mapping ứng viên theo code local (Phase 0)

Nguồn: `src/app/features/results/config/sop-configs.ts`, `src/app/features/results/result-pdf-helper.ts`, `src/app/features/results/result-entry.component.ts` (luồng chuẩn bị chunk PDF), `src/app/features/results/services/result.service.ts` (ghi history) và `gas/SOP_Configs.gs`. Các trường dưới đây là ứng viên để đối chiếu fixture, chưa phải mapping lịch sử được duyệt.

| SOP / form | Trường ứng viên trong resultDataBackup theo mẫu | Đơn vị / điều kiện kiểm chứng |
|---|---|---|
| Trifluralin, Type 2 | `kqTrifluralin` | Header GAS µg/kg; đối chiếu quy tắc mẫu chính, nhóm/prefix, kết quả cuối và N/A. |
| Fipronil–chlorpyrifos và 9.14 rút gọn, Type 2 | `kqFip`, `kqFipDesl`, `kqFipSulf`, `kqFipSulf2`, `kqClp`, `kqClpMe`, `kqClpMeDes` | Chưa xác minh đơn vị lịch sử; cần fixture riêng theo form và phiên bản. |
| Dichlorvos, Type 3a | `kqDichlorvos` | Header GAS ng/g; đối chiếu cách tổng hợp replicate, QC và qualifier. |
| Chloroform, Type 3a | `kqChloroform` | Header GAS ppb; đối chiếu cách tổng hợp replicate, QC và qualifier. |
| Chlor hữu cơ, lân hữu cơ, nhóm cúc, nhóm I, 9.14 đầy đủ, 9.16 nước, Type 3b | Khóa compound theo config, hậu tố `_nd`, `_qc1`, `_qc2`, `_qc3` | Kiểm chứng canonical key/alias, chỉ tiêu giao theo mẫu, blank/spike, ND/N/A, quy tắc tổng hợp. Metadata từ `masterTargets` hiện hành và fallback ppb không chứng minh đơn vị lịch sử. |

History writer lưu `version`, `reportId`, định danh PDF, `includedSamples`, `page1DataBackup`, `resultDataBackup`, `status` và metadata phát hành. Trong đường ghi đã khảo sát chưa có bằng chứng đóng băng đầy đủ target metadata, template version hoặc SOP version. Luồng tạo PDF dùng `chunkDraft` giới hạn mẫu của chunk, còn `draftForSave` giữ selected gốc; do đó không được coi tất cả mẫu trong backup là phạm vi đã phát hành. Phạm vi phải được xác minh theo `includedSamples` và owner/child hiện hành.

Gate 0 vẫn mở: cần fixture PDF + snapshot thật đã ẩn danh cho từng form/SOP và biến thể nhóm/ALL/legacy, xác nhận kiểu dữ liệu, đơn vị, độ chính xác, qualifier, target scope, QC, SOP/template version và quy tắc fallback. Giữ kết quả số/QC ở trạng thái PDF-only cho đến khi mapping tương ứng được xác nhận.

### 12.2 Tiếp tục Phase 3 — xác minh phiếu hiện tại và phiên bản lịch sử (03/12/2026)

- `op=publication` hỗ trợ `owner`, `currentSeries`, `currentVersion` để kiểm tra phiếu hiện tại. Server xác minh lại phạm vi và metadata hiện tại, đọc đúng history ID `v{version}_{series}`, so khớp owner, series, version, URL PDF chuẩn hóa, tập mẫu, trạng thái stale và thời điểm phát hành nếu cả hai nguồn có ghi nhận. History ID trực tiếp vẫn được hỗ trợ cho phiên bản cũ.
- Phiếu đã đổi phiên bản trả 409; thiếu history hoặc history không khớp trả 422. Không dò sang phiên bản khác hoặc grid hiện hành. Đọc trong transaction read-only và revalidate cả document history. Hai đường truy xuất phiên bản vẫn trả `results: []`, `qc: []` khi chưa có mapping được duyệt.
- UI có nút kiểm tra phiên bản ngay trong tab PDF, hiển thị cảnh báo của phiên bản được chọn, hủy request khi đổi tab, tài khoản, mẻ hoặc ngoại tuyến. Phiếu legacy thiếu series/version giữ PDF-only.
- Fixture tổng hợp SOP-03/Trifluralin trong `result-pdf-helper.test.ts` kiểm tra payload của renderer hiện hành: 0 giữ nguyên, ND và `<0.50` giữ nguyên, N/A và chuỗi trống cùng thành ô trống, mẫu bỏ chọn và mẫu ngoài nhóm không xuất hiện, FINAL theo nhóm ưu tiên hơn FINAL chung. Header GAS ghi µg/kg. Đây là chứng cứ code hiện hành; cần xác nhận PDF thực và snapshot đúng phiên bản trước khi dùng mapping cho kết quả đã phát hành.
- Kiểm thử local sau thay đổi: `test:results` 109/109, `test:ui-results` 17/17, `test:firestore-rules` 77/77, `typecheck:api`, app typecheck, `test:reachability-audit` (186 file), `build` đều pass. Emulator có kiểm thử phiên bản khớp, version đã đổi, thiếu history, PDF khác, scope ngoài phạm vi và tính bất biến của history đã phát hành.
- Gate 0–3 vẫn mở. Chưa có fixture snapshot/PDF thực được duyệt, staging benchmark, UAT hoặc release gate; chưa bật production. Chưa sửa đường ghi publication, không thực hiện deploy hoặc thay đổi dữ liệu thật.

### 12.3 Phạm vi phát hành v26.12.03-b01

Bản phát hành đóng gói route, quyền riêng, API chỉ đọc, bộ lọc mẻ hoàn thành, PDF và lịch sử phiên bản. Triển khai mã qua GitHub/Vercel. Việc bật API và cấp quyền pilot phụ thuộc vào các bước nghiệm thu còn mở. Giữ kết quả số và QC ở chế độ PDF-only cho tới khi có mapping và fixture được duyệt.

Index truy vấn mẻ hoàn thành theo `analysisDate` nằm trong cấu hình repo. Cần xác minh index đã sẵn sàng trong môi trường đích trước khi bật API. Bản phát hành này không yêu cầu ghi dữ liệu nghiệp vụ.

Bản v26.12.03-b02 bổ sung router QR để giảm số Vercel Functions; các URL QR tiếp tục đi qua cùng handler và kiểm tra phương thức như trước.

Bản v26.12.03-b03 đưa helper URL báo cáo vào package API để Vercel nạp endpoint trực tiếp. Giao diện Angular dùng lại cùng helper qua đường dẫn hiện có.

### 12.4 Kiểm chứng sau deploy v26.12.03-b03

- Production phục vụ v26.12.03-b03. Index Firestore `requests(status ASC, analysisDate DESC)` đã được triển khai và xác minh trạng thái READY. API trả 503 khi tính năng tắt và 405 cho POST, kèm no-store.
- Baseline Firestore Emulator dùng fixture 310 mẻ cùng ngày, mẻ tổng hợp/con và 105 phiên bản có số. Mỗi thao tác gọi tuần tự 25 lần sau một lần làm nóng, đo bên trong Node. Danh sách p50/p95 15/17 ms (4.360 byte), trang đầu tìm mẫu hiếm 150/176 ms (486 byte, partial), chi tiết 62/64 ms (844 byte), lịch sử 73/80 ms (4.933 byte). Fixture vẫn xác nhận tìm được mẫu hiếm khi theo cursor, phạm vi lịch sử và tài liệu kiểm tra không thay đổi.
- Số liệu emulator phục vụ baseline kỹ thuật. Benchmark staging, đo cold start, quota, UAT tài khoản thật và đối chiếu fixture snapshot/PDF đã được duyệt vẫn còn mở trước pilot.

### 12.5 Kiểm thử kỹ thuật trên Firebase staging

- Project `lims-activity-stg-260825`: ba index `requests(status ASC, analysisDate DESC|approvedAt DESC|timestamp DESC)` đã xác minh READY.
- Handler API chạy từ máy kiểm thử, dùng Firebase Auth ID token thật của tài khoản thử và Firestore staging trong namespace riêng. Danh sách và chi tiết mẻ hoàn thành 200, thiếu token 401, mất quyền result_view 403, chi tiết mẻ chưa hoàn thành 404, POST 405. Xác minh no-store, trường fixture ngoài DTO bị loại và thời điểm cập nhật tài liệu mẻ không đổi sau thao tác đọc.
- 20 lượt gọi danh sách tuần tự sau làm nóng cho p50 511 ms và p95 568 ms, gồm xác minh token và truy vấn staging. Dataset tổng hợp nhỏ; chưa đo cold start Vercel và tải đại diện.
- Đã xóa một tài khoản và ba document thử. Firebase Authentication staging đã được khởi tạo; provider Email/Password thử nghiệm đã tắt lại. Vẫn cần UAT đối chiếu PDF/snapshot thật và quyết định nghiệp vụ trước rollout production.

### 12.6 Đối chiếu metadata phiên bản với một mẻ thực

- Dùng phiên manager và đọc lịch sử ở phạm vi một mẻ hoàn thành. Hai series hiện hành cùng v1 có document lịch sử tương ứng, khớp series/version, định danh tệp Drive và tập mẫu (lần lượt 3 và 4 mẫu).
- Cả hai document có bản lưu kết quả và dữ liệu trang đầu. Kiểm tra này xác nhận cặp báo cáo và lịch sử ở mức metadata; chưa đối chiếu nội dung PDF theo từng giá trị, đơn vị, qualifier hoặc QC. Không đưa mã mẻ, URL PDF hay dữ liệu mẫu vào repo.

### 12.7 Đối chiếu nội dung PDF Trifluralin GC-MS

- Đọc trực tiếp hai PDF thực v1 trong trình xem LIMS. Dùng bản lưu tương ứng để dựng lại bảng theo helper Trifluralin hiện có, giới hạn bằng tập mẫu đã phát hành. Kiểm tra số thứ tự, mã dòng, ô kết quả và ghi chú.
- Phiếu nhóm khớp 6/6 dòng, phiếu không tiền tố khớp 7/7 dòng. Tổng cộng khớp 7 dòng mẫu và 6 dòng QC gồm Blank, Spike, FINAL của hai phiếu. Các ô kết quả của mẫu đều trống trong snapshot và trong bảng PDF; kết luận không phát hiện được ghi riêng trên phiếu. ND ở Blank, giá trị định lượng và phần trăm ở Spike/FINAL, cùng R² đều khớp. Đơn vị cột trong PDF là µg/kg và khớp cấu hình GAS tương ứng.
- Bằng chứng giới hạn ở hai phiếu thuộc cùng mẻ và cùng SOP. Chưa bao phủ mẫu dương tính, ngưỡng định lượng hoặc SOP khác. Không lưu mã mẫu, URL hay PDF nội bộ vào repo.

### 12.8 Rollout tra cứu PDF trên production

Bản v26.12.03-b04 bật API cho tài khoản có quyền hiện hành. Giữ kết quả số và QC theo PDF trong giai đoạn này. Người dùng đã quyết định kết thúc đợt đối chiếu trước rollout và sẽ phản hồi khi phát sinh sai lệch.

## 13. Kế hoạch tối ưu cho Firebase Spark nghiêm ngặt

Ưu tiên giảm số truy vấn và số document đọc của API Vercel hiện có. Phạm vi đợt đầu là danh sách, PDF và lịch sử chỉ đọc. Mở PDF từ Google Drive theo ACL hiện có. Giữ `result_view`, kiểm tra mẻ còn `completed` và chưa xóa, xác minh phạm vi master/child và phiên bản trước khi trả dữ liệu. Chọn phương án triển khai đầu tiên có **0 thao tác ghi, 0 collection mới, 0 backfill, 0 listener mới**. Chỉ xét thay đổi schema hoặc index khi không đạt mục tiêu sau khi đo.

Firestore Spark có 50.000 reads/ngày, 20.000 writes/ngày, 1 GiB lưu trữ và 10 GiB outbound/tháng trong free tier. Hạn mức đọc dùng chung với toàn dự án LIMS và reset khoảng nửa đêm giờ Pacific. Truy vấn rỗng vẫn tính tối thiểu một read. Query có nhiều trường range có thể tính thêm index-entry reads. [Biểu phí và hạn mức Firestore](https://firebase.google.com/docs/firestore/pricing)

### 13.1 Baseline từ mã nguồn

| Thao tác | Ước lượng hiện tại trước index-entry reads và retry |
|---|---|
| Mở danh sách với 30 ngày trống | 90 lượt đọc truy vấn rỗng từ ba nguồn ngày cho mỗi ngày, cộng 1–2 reads kiểm tra hồ sơ/quyền. Khoảng 90 ngày trống tương ứng 271–272 reads. |
| Tìm từ khóa hiếm hoặc lật lịch sử dài | Ngân sách dữ liệu hiện tại lên đến 285 reads mỗi request, cộng 1–2 reads quyền. Lịch sử legacy quét lại các bản ghi có version để tìm bản ghi thiếu hoặc sai version. |
| Mở chi tiết mẻ thường hoặc mẻ gộp | Mẻ thường khoảng 3–4 reads gồm quyền và kiểm tra lại. Mẻ gộp tối đa 44 reads theo giới hạn 20 mẻ con hiện tại. Mở một phiên bản có thể tới 46 reads gồm document lịch sử và bước kiểm tra lại. |
| Mở liên kết trực tiếp vào mẻ hoặc quay lại lịch sử rỗng | Trang tự tải cả danh sách và chi tiết cho deep link. Lịch sử rỗng có thể bị gọi lại khi người dùng đổi tab. |

Các con số trên suy ra từ code local. `READ_BUDGET` đếm document truy vấn trả về và mức tối thiểu của truy vấn rỗng, chưa tính index-entry reads và tầng quyền. Trần ở bảng dưới là mục tiêu cần xác minh bằng truy vấn thực trên staging.

### 13.2 P0 — Giảm đọc trên schema hiện tại

1. **Danh sách theo khoảng ngày có cursor.** Thử chuyển từ dò từng ngày sang tối đa ba truy vấn range cho lần lấy đầu, mỗi nguồn (`analysisDate`, `approvedAt`, `timestamp`) có cursor riêng. Ghép theo ngày hiệu lực giờ Việt Nam, giữ thứ tự giữa các nguồn hiện có trong ngày và dùng `effectiveDate()` để xác định nguồn của từng mẻ. Chia nhỏ lượt lấy cho mỗi nguồn theo ngân sách còn lại, cộng toàn bộ document nhận từ Firestore, kể cả bản ghi bị loại hoặc đã tải trước nhưng chưa trả. Chỉ tiến cursor qua bản ghi đã xử lý. Khi hết ngân sách mà chưa đủ dữ liệu để xác định thứ tự hoặc kết luận tìm kiếm, trả `partial` kèm cursor, để người dùng bấm tải thêm. Giữ bộ lọc ngày và tìm metadata hiện có. Với dải trống, mục tiêu là kết thúc sau một query trên mỗi nguồn. Xác minh composite index hiện có và chi phí `__name__` bằng Query Explain. Chỉ chốt dạng query đã chứng minh được thứ tự ổn định và mức đọc thấp qua fixture.
2. **Chỉ tải khi cần.** Deep link tải thẳng chi tiết. Danh sách tải khi người dùng chọn quay về hoặc mở danh sách. Loại request trùng đang chạy và kiểm tra tín hiệu hủy trước khi gọi `fetch`. Lịch sử chỉ tải khi mở tab lần đầu cho cặp mẻ/owner, kể cả kết quả rỗng, trong vòng đời chi tiết đang mở. `Tải lại` vẫn đọc mới. Giữ PDF hiện tại mở thẳng Drive. Người dùng chủ động yêu cầu «Kiểm tra phiên bản phát hành» thì API mới đọc document lịch sử tương ứng. Khi server báo 404/409, hiển thị trạng thái và cho tải lại có chủ đích, tránh phát sinh chuỗi request tự động.
3. **Thu nhỏ payload và giữ kiểm tra lại.** Dùng field mask cho chi tiết, các mẻ liên quan và tra đúng một bản lịch sử. Chỉ lấy các trường cần để xác minh eligibility, phạm vi, phiên bản và URL. Dùng mask tối thiểu và `updateTime` ở lần kiểm tra cuối sau khi chứng minh SDK giữ đúng metadata với field mask. Bỏ trường tìm kiếm chỉ khi không có từ khóa và DTO không cần trường đó. Field mask giảm byte tải về, số document reads giữ nguyên. Giữ nguyên quy tắc ẩn phiếu khi master/child chưa xác minh được. Tab lịch sử giữ đường legacy có giới hạn, trả `partial` rõ ràng và đợi người dùng bấm tiếp. Kết quả số/QC tiếp tục đối chiếu PDF đến khi có mapping được duyệt.
4. **Đo chi phí tại API.** Kiểm tra hình dạng yêu cầu trước các Firestore reads cho tham số sai có thể xác định trước bước kiểm tra quyền. Đếm số query, document trả về, truy vấn rỗng, reads quyền, reads xác minh lại và lỗi theo `op`, ghi qua log runtime sẵn có với tổng hợp hoặc sampling. Bỏ UID, tên/mã mẫu, từ khóa, URL PDF và nội dung DTO khỏi log. Dùng Query Explain trên staging cho từng dạng query để xác nhận index-entry reads. Đối chiếu log ước lượng với tổng reads của dự án trên Firebase/Cloud Monitoring qua các cửa sổ giờ đại diện. Ngân sách server dừng việc đọc khi đạt trần, mọi tầng đọc lại có chủ đích phải nằm trong trần.

### 13.3 Ngân sách đề xuất và điều kiện mở pilot

| Thao tác | Mục tiêu ban đầu |
|---|---|
| Mở danh sách 30 ngày trống | ≤5 reads gồm quyền nếu Query Explain xác nhận không phát sinh index-entry reads. |
| Danh sách có dữ liệu hoặc tìm từ khóa | 25 kết quả/trang, trần 50 lượt đọc document ước lượng gồm quyền và query rỗng. Hết trần trả `partial`. Hiệu chỉnh trần sau khi có số staging. |
| Chi tiết mẻ thường / mẻ gộp | ≤4 / ≤44 document reads gồm quyền và revalidation. Xác nhận không phát sinh lượt đọc lịch sử khi mở chi tiết. |
| Mở trang lịch sử | 20 mục mặc định, trần 80 document reads gồm quyền, ngữ cảnh và revalidation. Khi scope xác minh lớn, số lượt đọc còn lại cấp cho trang lịch sử giảm tương ứng. |
| Kiểm tra hoặc xem số liệu của một phiên bản | ≤6 document reads ở mẻ thường, ≤46 ở mẻ gộp. Hiển thị số liệu dùng cùng document lịch sử đã đọc. Một lần mở link PDF đã có: 0 lượt đọc Firestore từ Explorer. |
| Toàn chức năng | 0 Firestore writes cho mọi thao tác. Mức thí điểm tối đa 2.500 reads/ngày hoặc phần còn lại tới 35.000 reads/ngày của toàn LIMS, lấy mức thấp hơn. |

- Lấy baseline toàn LIMS theo ngày quota trong 7–14 ngày đại diện, dùng mức ngày cao hợp lý cho pilot. Ví dụ baseline 33.500 reads/ngày thì Explorer có tối đa 1.500 reads/ngày. Nếu baseline đã đạt 35.000 thì giữ pilot đóng. Tính cả index-entry reads đo được và phần dự phòng retry khi dự báo.
- Dùng giới hạn theo user/route trước Firestore nếu hạ tầng hiện có hỗ trợ giới hạn dùng chung cho nhiều instance và nằm trong chi phí hiện hành. Với giới hạn theo user, xác minh token trước khi dùng UID làm khóa. Các biến đếm trong tiến trình Vercel chỉ cho số liệu cục bộ. Nếu chỉ kiểm soát được bằng nhóm pilot và giám sát, ghi rõ mức 2.500 là ngưỡng vận hành, tập thử cách tắt bằng `LIMS_RESULT_EXPLORER_ENABLED` và kiểm tra thời gian có hiệu lực. Tạm dừng pilot khi dự báo vượt phần được cấp hoặc tổng dự án đạt 40.000 reads trong ngày quota.
- Nghiệm thu trên emulator với fixture dải trống, dày, từ khóa hiếm, mẻ trùng ngày/timestamp, legacy thiếu/sai trường ngày, biên ngày UTC+7, xóa mềm/mở lại, lịch sử dài có bản thiếu version và master/child thay đổi trong lúc đọc. Đối chiếu toàn bộ kết quả sau khi lần hết cursor với bộ fixture kỳ vọng, gồm thứ tự và loại trùng. Chạy `test:results`, `test:ui-results`, `test:firestore-rules` và `typecheck:api`. Trên staging đo reads, index-entry reads, payload, tỷ lệ `partial` và p95 theo từng thao tác. Mục tiêu ban đầu cho mở danh sách thường là p95 ≤2 giây. Pilot chỉ mở sau khi hoàn thành các gate nghiệp vụ/quyền đang áp dụng và có bằng chứng quota.

### 13.4 P1 có điều kiện — Chỉ thêm trường hoặc index khi số đo yêu cầu

- Nếu cách đọc theo khoảng ngày vẫn vượt ngân sách hoặc tỷ lệ `partial` ảnh hưởng đáng kể tới tra cứu thực tế, đo tỷ lệ mẻ legacy và trường hợp tìm kiếm tốn nhất. Ưu tiên một trường ngày hiệu lực trên chính `requests`, cập nhật trong thao tác ghi mẻ đã có, với một composite index nếu Query Explain cho thấy có lợi. Kiểm kê mọi đường cập nhật ngày, hoàn thành, mở lại và xóa mềm. Giữ đường đọc legacy có cursor và giới hạn cho đến khi chứng minh đủ độ phủ. Định lượng reads, writes và dung lượng index trước khi duyệt backfill theo lô có thể tiếp tục. Áp dụng cùng tiêu chí nếu cần đánh dấu lịch sử legacy để tránh quét lại phần có version.
- Hoãn collection projection, dịch vụ tìm kiếm, cache dùng chung và tra giá trị xuyên mẻ cho tới khi số liệu sử dụng chứng minh cần thiết. Duy trì đường Drive-only và triển khai trên hạ tầng hiện có, với Firebase Spark và không phụ thuộc dịch vụ yêu cầu bật billing.

### 13.5 Khắc phục cảnh báo số liệu chưa xác minh theo phiên bản phiếu

Cảnh báo hiện tại được thêm mặc định khi đọc chi tiết mẻ và khi chọn một phiên bản. API trả `results: []` và `qc: []` ngay cả khi đã đối chiếu thành công phiên bản, phạm vi mẫu và liên kết PDF. Các mảng rỗng này biểu thị số liệu chưa được cung cấp qua Explorer. History có thể chứa bản chụp `page1DataBackup` và `resultDataBackup`. Để hiển thị số liệu, Explorer cần chứng minh chúng thuộc đúng phiên bản phiếu và có quy tắc đã kiểm chứng để đọc đúng chỉ tiêu, đơn vị, giá trị hiển thị và QC theo SOP và mẫu phiếu lúc phát hành. Ví dụ, khóa `kqTrifluralin` là ứng viên cho chỉ tiêu Trifluralin trong SOP-03. Cần đối chiếu với PDF cùng phiên bản để xác nhận đơn vị, số chữ số và cách ghi `ND`, `<0.50`, `N/A` hoặc ô trống.

1. **P0 — Sửa thông báo theo từng phiếu.** Chuyển cảnh báo chung ở đầu chi tiết về mục Kết quả/QC và phiên bản đang xem. Khi đang có PDF hợp lệ, dùng câu «Chưa thể hiển thị số liệu của phiên bản này. Xem phiếu PDF đã phát hành.» kèm nút «Mở PDF». Nếu chưa có liên kết hợp lệ, hiển thị trạng thái tương ứng. Khi mở số liệu, gắn lý do cụ thể theo phiên bản như thiếu dữ liệu đã lưu, mẫu phiếu chưa được hỗ trợ hoặc thông tin phiên bản không khớp. Trạng thái kết quả và QC độc lập để có thể hiển thị phần đã kiểm chứng. Điều kiện quyền và phạm vi phiếu áp dụng trước mọi trạng thái hiển thị.
2. **P1 — Xác minh SOP-03 trước bằng logic sẵn có.** Bắt đầu từ cấu hình SOP, hàm xử lý dữ liệu tạo PDF và fixture hiện có theo mục 13.6. Ghép bộ mẫu thử từ PDF phát hành và bản chụp history cùng owner, series và version, có dữ liệu thật được phép dùng và đã ẩn danh. Đối chiếu phiếu toàn mẻ, theo nhóm và các phiên bản khác nhau của cùng phiếu. Với từng mẫu phiếu, ghi rõ dấu hiệu nhận biết phiên bản, khóa dữ liệu theo mẫu/chỉ tiêu, đơn vị, làm tròn, `0`, `ND`, giá trị dưới ngưỡng, `N/A`, ô trống và quy tắc QC. Kiểm tra giá trị, nội dung hiển thị và phạm vi mẫu theo đúng PDF. Chỉ bật adapter cho từng mẫu phiếu sau khi người phụ trách nghiệp vụ đối chiếu và chấp nhận kết quả.
3. **P1 — Đọc đúng một bản lịch sử khi người dùng mở số liệu.** Mở rộng endpoint `op=publication` hiện có. Dùng định danh phiếu, phạm vi mẫu đã xác minh và metadata của phiên bản để chọn adapter, sau đó trả các trường cho phép cùng thông tin phiên bản và phạm vi nguồn. Đọc snapshot cùng lần đọc document lịch sử đã phục vụ kiểm tra phiên bản. Tab danh sách, chi tiết và trang lịch sử tiếp tục tải metadata. Khi thiếu bằng chứng, hoặc phiếu thay đổi trong lúc đọc, giữ trạng thái PDF hoặc yêu cầu tải lại theo điều kiện hiện có. Giữ các trần ≤6/≤46 document reads ở mục 13.3, 0 lần ghi từ Explorer và 0 lượt đọc bổ sung vào lưới kết quả hiện hành.
4. **P1 có điều kiện — Bổ sung dữ liệu cho phiếu phát hành mới nếu lịch sử hiện có thiếu căn cứ.** Gắn metadata tối thiểu nhận diện mẫu phiếu và dữ liệu thực tế đã gửi tạo PDF vào document history đang ghi trong giao dịch phát hành. Ưu tiên định danh phiên bản SOP/mẫu phiếu, phạm vi mẫu và định dạng hoặc quy tắc hiển thị đã dùng. Chỉ lưu thêm số liệu đã phát hành theo phạm vi phiếu khi snapshot hiện có không thể tái tạo chúng. Kiểm tra kích thước document và tính nhất quán khi phát hành lại. Dùng lần ghi history đang có. Phiếu cũ có bằng chứng sẽ được hỗ trợ bằng adapter, phiếu cũ thiếu bằng chứng tiếp tục tra cứu qua PDF. Giữ lịch sử cũ bất biến và triển khai từng SOP khi có fixture được nghiệm thu.

**Nghiệm thu cho mỗi mẫu phiếu:** kết quả hiển thị khớp từng mẫu, chỉ tiêu, giá trị, đơn vị, cách ghi và phạm vi trên PDF bản đã chọn. Kiểm thử hai phiên bản có giá trị khác nhau, mẫu ngoài phiếu nhóm, QC thiếu, legacy không nhận diện được mẫu phiếu và mẻ bị mở lại trong lúc xem. Trường hợp chưa đủ căn cứ hiển thị đúng lý do và đường dẫn PDF hợp lệ nếu có. Đo số lượt đọc và kích thước payload trên staging trước khi bật hiển thị số liệu cho mẫu phiếu đó.

### 13.6 Dùng màn hình quản lý mẻ chạy làm chuẩn đối chiếu

Màn hình «Tra cứu và quản lý kết quả mẻ chạy» mở chi tiết ở `/results-view/:id`. Bảng kết quả và QC lấy dữ liệu hiện hành của mẻ từ `requests` và `results_details`, có hỗ trợ `analysisResult` trên dữ liệu cũ, rồi áp dụng cấu hình SOP và danh mục chỉ tiêu. Khi người dùng chọn một bản lịch sử, khung PDF đổi sang liên kết của bản đó. Bảng kết quả vẫn lấy `draft.resultData` của mẻ hiện hành. Vì vậy, một màn hình có thể hiển thị đúng cả số liệu hiện hành lẫn PDF bản cũ, trên hai nguồn dữ liệu tương ứng. Quy tắc hiển thị hiện hành là cơ sở kiểm tra giao diện. PDF của phiên bản đang chọn là cơ sở kiểm tra số liệu đã phát hành.

1. **Tái sử dụng phần đã có.** Rà `ANGULAR_SOP_CONFIG`, các hàm thuần trong `result-pdf-helper.ts`, `buildBatchReportsProjection()` và các thành phần hiển thị dùng được với dữ liệu truyền vào. Dùng lại cấu hình nhãn cột, quy tắc trình bày và phân nhóm sau khi đối chiếu với đúng mẫu phiếu. Kiểm tra riêng cách chọn đơn vị và tên chỉ tiêu vì màn hình vận hành có chỗ gắn nhãn `µg/kg` trực tiếp, còn luồng in có thể dùng đơn vị từ danh mục chỉ tiêu. Với phiếu lịch sử, lấy phạm vi từ dữ liệu phiên bản đã xác minh và chỉ dùng cấu hình được nhận diện đúng phiên bản đó.
2. **Tái sử dụng cách xem, giữ luồng đọc Spark.** Cho chọn phiếu theo nhóm mẫu, hiện mã phiên bản và nút mở PDF ngay trong ngữ cảnh đang xem. Khi một mẫu phiếu đã được hỗ trợ, bảng kết quả, QC có thể xác minh và nút PDF cùng bám phiên bản đang chọn. Đưa DTO đã xác minh vào phần hiển thị dùng lại. Quyền `result_view` tiếp tục được kiểm tra ở API với một lần tra history theo nhu cầu trong trần mục 13.3. Đường đọc này độc lập với listener `subscribeToDraft()`, tải danh mục chỉ tiêu toàn bộ và tải lịch sử không phân trang của màn hình vận hành.
3. **Nghiệm thu trên cùng một mẻ.** Kiểm tra bảng hiện hành, PDF đã phát hành và số liệu Explorer cho cùng phiếu. Dùng một fixture có giá trị khác giữa bản v1, bản v2 và lưới hiện hành. Khi chọn v1 hoặc v2, số liệu và QC đã xác minh của Explorer phải theo đúng bản PDF tương ứng, kể cả sau khi đổi nhóm hoặc phiên bản liên tiếp. Giữ quy trình vận hành hiện có cho các tác vụ nhập, sửa và phát hành.

### 13.7 Checkpoint triển khai và điều kiện bật trên staging

- API dùng cursor `batches-v3` theo ba nguồn ngày và query theo khoảng. Cursor danh sách và lịch sử được mã hóa và gắn với phiên tra cứu để bảo vệ thông tin về các bản ghi đã quét. Ngân sách danh sách là 48 lượt đọc dữ liệu ước lượng cộng tối đa 2 lượt kiểm tra quyền. Lịch sử dành 78 lượt đọc dữ liệu ước lượng gồm ngữ cảnh và kiểm tra lại, cộng tối đa 2 lượt quyền. Lượt đọc index và chi phí thực tế cần đối chiếu trên staging. Cursor tạo trước thay đổi này yêu cầu tải lại.
- Deep link chỉ yêu cầu chi tiết. Tab lịch sử đọc theo nhu cầu và giữ kết quả của từng nguồn trong phiên xem mẻ, kể cả lần đọc trả rỗng. Tab Kết quả, QC và PDF dùng cùng phiên bản đã chọn. Khi bản ghi thiếu số liệu kiểm chứng, giao diện đưa người dùng đến PDF hợp lệ nếu có. Phiếu lịch sử lưu trữ vẫn cần đúng quyền và phạm vi mẫu trước khi hiển thị.
- Đường phát hành SOP-03 chụp các hàng kết quả và QC từ chính dữ liệu đã gửi tạo PDF. Bản chụp tối đa 16 KiB, ghi trong cùng document history và giao dịch phát hành hiện có, được miễn index. Hệ thống có thể bỏ bản chụp nếu vượt ngân sách kích thước riêng của history. API đối chiếu document lịch sử, phiên bản, phạm vi mẫu và Drive PDF ID trước khi trả dữ liệu. Phiếu cũ thiếu bản chụp và các SOP khác dùng PDF theo cùng cơ chế quyền.
- Trên staging, áp dụng Firestore rules và cấu hình miễn index trước khi cập nhật frontend phát hành phiếu. `LIMS_RESULT_EXPLORER_ENABLED` và `LIMS_RESULT_EXPLORER_CURSOR_SECRET` điều khiển API hiện có. `LIMS_RESULT_EXPLORER_NUMERIC_ENABLED=true` mở số liệu SOP-03 cho môi trường kiểm thử và sau khi có nghiệm thu nghiệp vụ. `LIMS_RESULT_EXPLORER_USAGE_LOG=true` lấy mẫu 10% request và ghi lỗi server để đối chiếu số đọc ước lượng với Query Explain và Firebase Monitoring. Log chứa loại thao tác, trạng thái HTTP và các bộ đếm, không chứa định danh hay nội dung phiếu.
- Kiểm tra local đạt 109/109 test kết quả, 19/19 test giao diện kết quả và 77/77 test Firestore Emulator, cùng lint, typecheck ứng dụng/API, build Angular và kiểm tra test reachability. Fixture xác nhận ba truy vấn cho 30 ngày trống, cursor tiến qua trang không có mục phù hợp, phiếu v1/v2 có số và PDF riêng, history bất biến và việc mở tab QC tái sử dụng phiên bản đã tải.
- Gate còn mở gồm đối chiếu PDF và dữ liệu SOP-03 thật đã ẩn danh, benchmark Query Explain và baseline quota toàn LIMS theo mục 13.3. Mức 2.500 reads/ngày là ngưỡng vận hành dựa trên giám sát cho pilot. Các bước mở rộng như adapter cho SOP khác hoặc trường ngày chuẩn thực hiện theo bằng chứng và điều kiện ở các mục 13.4–13.6.
