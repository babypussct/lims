# LIMS · Kế hoạch tái cấu trúc và checklist triển khai

V3 · GĐ1 đến GĐ3 phát hành trong v26.12.24-b01, GĐ4 đến GĐ6 trong v26.12.24-b03. Từ 24/12/2026 chạy v26.12.24-b04, GAS phiên bản 138 từ 25/12/2026 · 141/150 mục, còn thử trên thiết bị thật, kiểm tra kết nối QC và các mục chốt

Sau khi phát hành GĐ1–GĐ3 phát hiện và đã sửa hai lỗi của đợt tái cấu trúc trong PR 33: không duyệt được mẻ có SOP lưu trữ, danh mục báo CATALOGUE_CHANGED khi metadata đến muộn. Các ghi chú "Chưa deploy" bên dưới đúng tại thời điểm chốt từng giai đoạn.

28 nhóm hiện có • 6 giai đoạn • 150 mục kiểm tra. Mã M01–M28 giữ thứ tự của bản kiểm toán, thứ tự thực hiện đi theo giai đoạn. Ô đã đánh dấu có bằng chứng kiểm thử bên dưới.

Phạm vi giữ nguyên giao diện, quy trình và phân quyền. Không thêm module, không di chuyển hoặc xóa dữ liệu gốc, không thay đổi chính sách lưu giữ. Chưa triển khai backup gia tăng hay lưu trữ hàng loạt lịch sử.

Firestore giữ giao dịch và dữ liệu chính thức. IndexedDB phục vụ tra cứu. GAS tạo tài liệu và báo cáo. Drive lưu tệp riêng tư có phiên bản. Sheets chỉ dùng khi cần bảng kết xuất. Không mở API ẩn danh, không cấp quyền Drive rộng hơn quyền LIMS.

Mỗi nhóm là một thay đổi độc lập. Trước khi chuyển nhóm, kiểm tra các tình huống liên quan và thử cách quay lại. Khi chức năng đã đáp ứng tiêu chí, chỉ bổ sung kiểm thử còn thiếu, tránh viết lại.

## Quyết định đề xuất sau rà soát

Ưu tiên M01 → M26 → M27. Giữ FirestoreReadMonitor, backup-read-budget, hạn mức worker QC và cơ chế tạm dừng khi resource-exhausted. Không thêm bước thu thập số liệu hoặc thời gian chờ.

M06 dùng DeltaSync và IndexedDB trước. Bản Drive riêng cho máy mới chỉ là phương án dự phòng ngoài phạm vi đợt đầu. M20 kiểm thử độc lập, giữ nguyên cấu hình QC. Không thêm cron vào vercel.json.

Tài liệu liên quan · docs/QC_SPIKE_SPARK_ARCHIVE_PROGRESS.md và docs/lims-spark-backup-comprehensive-plan.md. Các trạng thái triển khai trong tài liệu cũ chỉ đúng tại thời điểm ghi nhận.

## Thứ tự thực hiện

1. Bảo vệ dữ liệu và quyền truy cập (3 nhóm)

2. Chuẩn hóa tải dữ liệu và danh mục (6 nhóm)

3. Bỏ truy vấn thừa trong thống kê và kho chuẩn (6 nhóm)

4. Tích hợp GAS và Drive có chọn lọc (4 nhóm)

5. Hoàn thiện các luồng liên module (9 nhóm)

6. Kiểm thử tích hợp và phát hành từng phần

## Giai đoạn 1 · Bảo vệ dữ liệu và quyền truy cập

Bắt đầu từ hợp đồng sao lưu và quyền hiện hành. Dùng dữ liệu giả lập để kiểm tra trước mọi thay đổi schema.

### M01 · Backup & phục hồi

- [x] Cố định hợp đồng manifest v1 và bộ dữ liệu kiểm thử trước khi đổi catalog. Bộ đọc chọn danh mục chính xác theo phiên bản, từ chối phiên bản lạ và đường dẫn ngoài phạm vi. Không bỏ assertExactStringSet một cách toàn cục.
- [x] Loại trừ qc_spike_sync/oauth_credentials theo đường dẫn ở cả backup đầy đủ, backup tiếp tục, trích xuất tham chiếu Drive và restore. Chặn cả ghi đè và xóa tài liệu này khi phục hồi toàn bộ. Dùng dữ liệu giả để thử bản cũ chứa trường ngoài dự kiến.
- [x] Phân loại 15 tên trước khi thêm vào catalog. Chín tên có cả trong mã và danh sách production đã kiểm toán gồm duty_ai_profiles, public_traceability, qc_spike_outbox, qc_spike_outbox_heads, qc_spike_sync, qc_spike_sync_runs, security_rate_limits, standard_code_events, standard_code_recall_runs.
- [x] Xét riêng năm tên chỉ gặp trong mã gồm duty_swap_requests, qc_spike_baselines, qc_spike_blocks, qc_spike_ledger, stats_reconciliation. Giữ bằng chứng nghiệp vụ đổi ca và baseline. Không tự chạy lại hàng đợi hoặc ledger sau restore.
- [x] maintenance_runs đã xuất hiện trên production. Xác minh chủ sở hữu và mục đích trước khi phân loại. Tách trạng thái giới hạn truy cập khỏi dữ liệu người dùng.
- [x] Bổ sung chính sách theo từng đường dẫn duty_ai_profiles/{id}/reviews, duty_swap_requests/{id}/audit, standard_code_recall_runs/{id}/items và requests/{id}/publication_jobs. Thử cả tài liệu cha không tồn tại và tránh kích hoạt lại job đã hoàn tất.
- [x] Phân loại bản chính, dữ liệu tái tạo và trạng thái tạm. Kiểm tra cả reviews, audit, items, publication_jobs và history khi thiếu tài liệu cha.
- [x] Tạo bộ đọc manifest tương thích trước khi đổi bộ ghi. Giữ bản đầy đủ độc lập trên Drive, kiểm tra tệp và liên kết. Không bỏ qua lỗi catalog.
- [x] Kiểm thử — Đọc được bản cũ lẫn mới, phục hồi thử trong emulator, không hồi sinh phiên hoặc gửi lại sự kiện.

Nếu có lỗi — Dừng ghi định dạng mới, giữ bộ đọc tương thích và bản sao cũ. Không phục hồi đè production.

Đối chiếu mã nguồn · api/_lib/backup-contract.ts:11 api/_lib/backup-resumable.ts:1309 api/_lib/backup-restore.ts:494 api/_lib/firestore-backup.ts:421

**M01 · Kiểm thử cục bộ** — 39/39 qua trong `npm run test:backup` với Firestore Emulator loopback và Drive giả lập. `npm run typecheck:api` đạt. Thử FULL_REPLACE cả v1/v2, bảo vệ phiên, credential, job và dữ liệu mới ngoài v1. Kiểm tra cả hai bộ thu thập với lịch sử mồ côi. Không chạy restore trên production.

**Chuyển phiên bản** — Hoàn tất các phiên sao lưu đang chạy bằng bản cũ trước khi nâng cấp. Phiên v1 dở dang phải tạo lại khi đã chuyển bộ ghi. Manifest v1 đã hoàn tất vẫn được đọc. Không tự chạy lại hàng đợi hoặc phục hồi bộ đếm. Đối soát QC sau khôi phục.

**Xác minh M01** — Truy vấn chỉ đọc ngày 23/12/2026 xác nhận bản ghi `maintenance_runs/security-hardening-v26.09.26-b01` được tạo ngày 26/09/2026. Trường `executor` là `vercel-preview-build`. Các trường `completedAt`, `rulesetName`, `publicLogs`, `projections` ghi lại kết quả bảo trì. Đối chiếu commit `18bc6b7c` của `babypussct` và CHANGELOG cùng phiên bản xác nhận đợt gia cố bảo mật, chuyển đổi bản chiếu truy xuất công khai. Chủ thể kỹ thuật là quy trình phát hành LIMS trên Vercel Preview. Tác giả commit không nhất thiết là người kích hoạt tác vụ. Phân loại bằng chứng phát hành, lưu trong v2, không phục hồi, không xóa khi FULL_REPLACE. Loại riêng `security_rate_limits` khỏi backup.

### M26 · Đăng nhập, QR, tài khoản, vai trò

- [x] Tách trạng thái phiên, quyền và dữ liệu hiển thị. Đưa phạm vi tài khoản, ứng dụng và quyền vào khóa cache.
- [x] Khi đổi tài khoản hoặc quyền, hủy yêu cầu cũ, loại phản hồi đến muộn và xóa cache không còn hợp lệ.
- [x] Dừng kiểm tra QR khi phiên hết hạn, bị hủy hoặc đã dùng. Kiểm tra quyền ở máy chủ trước khi cấp dữ liệu Drive.
- [x] Kiểm thử — Khóa tài khoản, đổi quyền, hết hạn QR, đăng xuất và đổi tài khoản có hiệu lực.

Nếu có lỗi — Bỏ cache mới, đăng ký lại phiên đã xác thực. Từ chối truy cập nếu chưa xác minh quyền.

Đối chiếu mã nguồn · src/app/core/services/auth.service.ts:881 src/app/core/services/auth.service.ts:1017 src/app/core/services/firebase.service.ts:211 api/_lib/qr-http/status.ts:48

**M26 · Kiểm thử cục bộ** — Qua 49 kiểm thử OAuth, QR, giao diện xác thực và DeltaSync, 9 kiểm thử Drive, 40 kiểm thử tiện ích lõi. Kiểm tra kiểu ứng dụng và API đạt. Dùng phiên giả để thử đổi UID, quyền không hợp lệ, token thiếu, QR hết hạn và phản hồi Drive đến muộn. Chưa thử bằng tài khoản production. Khi phát hành cần cập nhật client và API cùng đợt. Cookie Drive cũ thiếu UID phải kết nối lại để mở tệp riêng tư.

### M27 · Cài đặt, chính sách, bảo trì dữ liệu

- [x] Giữ Thùng rác tải khi người dùng chủ động mở. Dòng 614 là truy vấn xem dữ liệu đã ẩn. Chỉ sửa tác vụ chạy tự động nếu tìm thấy điểm gọi thực sự.
- [x] Dùng chung phiên bản cấu hình và vô hiệu hóa đúng nhóm phụ thuộc khi chính sách đổi.
- [x] Tách bước xem trước và thực thi. Chia lô theo ID, kiểm tra tham chiếu và lưu điểm tiếp tục. Không triển khai xóa dữ liệu trong đợt này.
- [x] Kiểm thử — Không chạy bảo trì khi mở trang. Đổi chính sách có hiệu lực và không dọn nhầm bản đang tham chiếu.

Nếu có lỗi — Dừng ở lô an toàn, đối chiếu tác vụ dở dang trước khi chạy lại.

Đối chiếu mã nguồn · src/app/features/config/components/config-general.component.ts:174 src/app/features/config/components/config-general.component.ts:614 src/app/core/services/state.service.ts:1329

**M27 · Kiểm thử cục bộ** — 10/10 kiểm thử cài đặt đạt, bao gồm Firestore Emulator dùng dữ liệu giả. Kiểm tra khởi tạo trang qua mã nguồn, phiên bản từng nhóm, metadata cũ, tiếp tục sau lỗi, trùng ID, đổi quyền, bản ghi đã khôi phục và còn tham chiếu. Giữ quy trình xác nhận cũ. Không chạy lệnh xóa.

- Cấu hình in, an toàn và danh mục dùng chung tài liệu phiên bản. Cấu hình hệ thống vẫn có listener riêng.
- Thùng rác chỉ đọc khi mở. Điểm tiếp tục sau lỗi lưu trong bộ nhớ của màn hình theo phạm vi quyền, mỗi trang 100 bản ghi. Không tự tiếp tục thao tác ghi.
- Bước kiểm tra sau xác nhận có thể phải đọc hết SOP, công thức và yêu cầu theo trang để tìm tham chiếu kho lồng trong mảng. Kiểm tra và ghi không cùng giao dịch. Chưa bảo đảm chặn được tham chiếu phát sinh đồng thời sau kiểm tra.

- [x] Chốt giai đoạn — Khôi phục thử được cả định dạng cũ và mới. Quyền bị thu hồi chặn cả dữ liệu đã lưu trên máy.

**Kết quả GĐ1 ngày 23/12/2026** — Đạt 18/18 ô trong môi trường cục bộ. Chưa deploy. Không chạy restore, thay đổi tài khoản hay dọn rác trên production.

**Kiểm thử bổ sung để chốt GĐ1**

- M01 đạt 39/39 kiểm thử với Firestore Emulator trên cổng 18876. Ca trong [backup-restore.test.ts](../api/_lib/backup-restore.test.ts) xác nhận cả hai bộ thu thập sao lưu bản ghi bảo trì giả đúng một lần. FULL_REPLACE v1 và v2 đều giữ nguyên bản ghi đang có. `npm run typecheck:api` đạt.
- [Kiểm thử Chrome](../scripts/gd1-browser.cjs) chạy bản build Angular cục bộ trên một hồ sơ Chrome tạm. A đăng nhập, mở kho và thấy bản ghi thử. Đã xác nhận bản ghi có trong IndexedDB trước khi thu hồi. Firebase Admin SDK trên emulator thu hồi `inventory_view` từ bên ngoài phiên trình duyệt. Bản ghi biến mất khỏi giao diện, IndexedDB và không có trong localStorage. Tải lại trang không hiện lại dữ liệu.
- Chuyển A sang `pending`, tải lại, đăng xuất rồi đăng nhập B trong cùng trình duyệt. B mở lại đường dẫn kho và nhận trang 403 yêu cầu `inventory_view`. Quay lại trang trước vẫn không thấy bản ghi cũ.
- Kiểm tra riêng API tải tệp dùng danh tính A/B trên Auth Emulator, cookie thử gắn UID của A và phản hồi Google Drive giả lập. A được duyệt nhận 200. A ở trạng thái `pending` và B dùng cookie A đều nhận 403 trước khi gọi Google. Quyền xem kho và trạng thái phê duyệt tài khoản là hai điều kiện riêng. Chưa kiểm tra với Drive production.

**Chạy lại** — Dùng Chrome, `playwright-core@1.66.1` cài trong thư mục tạm, Firebase CLI 14.27.0 và bản build cục bộ. Đặt NODE_PATH tới node_modules tạm nếu cần. Chạy từ thư mục gốc sau khi cài các phụ thuộc của dự án.

```sh
qa_dir=$(mktemp -d)
npm install --prefix "$qa_dir" playwright-core@1.66.1
node_modules/.bin/ng build --output-path "$qa_dir/dist"
export NODE_PATH="$qa_dir/node_modules"
npx --yes --package firebase-tools@14.27.0 firebase --project demo-lims-gd1 emulators:exec --only auth,firestore "node_modules/.bin/tsx scripts/gd1-browser.cjs '$qa_dir/dist/browser'"
```

**Kết quả hồi quy trước lượt chốt**

- `npm test` trả mã 0, tổng hợp 1.678 lượt đạt, 0 lỗi. Một ca M27 yêu cầu emulator được bỏ qua ở lượt chung, đã đạt khi chạy riêng với `FIRESTORE_EMULATOR_HOST=127.0.0.1:18876` và dự án giả `demo-lims-gd1`.
- Kiểm thử lại Drive, hợp đồng giao diện cấu hình và cài đặt đạt 28/28. Kiểm tra kiểu API và ứng dụng, Angular build cục bộ và `git diff --check` đạt. Lint không có lỗi, còn cảnh báo có sẵn ở `date-picker.component.ts` dòng 471.

## Giai đoạn 2 · Chuẩn hóa tải dữ liệu và danh mục

**Kiểm thử cục bộ ngày 24/12/2026** — Giữ dữ liệu nghiệp vụ trên Firestore. Không chạy tác vụ GAS, không thay schema QC, không deploy.

| Màn hình | Nguồn dùng lại theo quyền | Nguồn chỉ tải khi cần |
|---|---|---|
| Home, dashboard, overview | Kho, SOP, mẻ chờ, mẻ gần đây, yêu cầu chuẩn và cấu hình | Lịch sử xa, toàn bộ danh mục và báo cáo |
| Máy tính, trình soạn SOP, Smart Batch | Danh sách SOP, kho, nhóm chỉ tiêu, chất phân tích | Phiên bản cũ của mẻ, lịch sử, nền, thiết bị và mô tả mẫu |
| Pha chế, công thức | Công thức và vật tư theo ID | Danh sách công thức đầy đủ khi mở thư viện |
| Kho | Danh sách kho theo quyền | Tra GTIN, mã tham chiếu, phân trang, thẻ kho, đối soát danh mục thiếu |
| Hướng dẫn, điều khoản, bảo mật, changelog | Trang công khai và nội dung dự phòng | Lịch sử phát hành khi mở changelog. Không khởi tạo nguồn kho của StateService |

Bảng mô tả các nhóm route trong GĐ2. Khi đã vào vùng riêng, các màn hình tiếp tục dùng nguồn chung của Home theo quyền. Không tắt nguồn cần cho thông báo hoặc thao tác liên màn hình.

### M02 · Điều phối tải nền & DeltaSync

- [x] Giữ khóa __ds3__, điều kiện fromCache, xử lý ảnh chụp rỗng, khoảng chồng thời gian và listener pending nhận cả thay đổi rời trạng thái. Viết test tái hiện trước khi sửa.
- [x] Kiểm tra ghi lệch thứ tự bằng hai lần lưu cùng khóa và hai tab. Chặn bản cũ kích hoạt sau bản mới bằng phiên bản tăng dần và giao dịch nguyên tử. Hàng đợi trong một tab không bảo vệ được tab khác.
- [x] Kiểm thử IndexedDB có API nhưng ghi thất bại. Chọn một quy tắc đọc dự phòng nhất quán theo phiên bản và quyền. Thiết bị dùng chung chỉ giữ trong RAM, không lưu sang localStorage.
- [x] Gắn trạng thái đầy đủ, một phần hoặc chưa xác định theo phạm vi truy vấn. Không coi bản cũ thiếu cờ hoặc kết quả chạm giới hạn là toàn bộ danh mục. Thử trường hợp rỗng, vừa chạm trần và bị cắt.
- [x] Phân biệt phân trang có thứ tự (lastUpdated, ID) với listener chồng thời gian. Thử trùng mốc, thiếu trường và cập nhật đến muộn. Bổ sung đường đối soát cho dữ liệu không vào delta, không chỉ tăng khoảng chồng.
- [x] Xóa đúng scope theo cấu trúc khóa, thử hai UID chứa nhau. Tích hợp ở đổi phiên và thu hồi quyền. Ngăn tác vụ đang chờ ghi lại dữ liệu vừa xóa.
- [x] Chỉ tách helper từ QC khi có hai nơi dùng chung và test tương thích. BroadcastChannel báo thay đổi, giao dịch IndexedDB quyết định phiên bản. Không thay schema QC trong đợt này.
- [x] Lập bảng nguồn cần cho từng route. Giữ nguồn bắt buộc cho Home, trì hoãn phần chỉ dùng ở màn hình chuyên biệt.
- [x] Gộp yêu cầu theo quyền, bộ lọc, thứ tự và con trỏ. Phân biệt cache đầy đủ với trang một phần, quản lý vòng đời listener dùng chung.
- [x] Dùng mốc thay đổi kèm ID để xử lý trùng thời gian, xóa mềm và rời bộ lọc. Chỉ thay thế thế hệ IndexedDB sau khi ghi đủ.
- [x] Kiểm thử — Đổi tài khoản không lộ dữ liệu. Mẻ đã duyệt rời danh sách chờ. Quay lại trang không tạo listener trùng.

**M02** — Hai kiểm thử mới thất bại trước khi sửa, sau đó 31/31 ca DeltaSync và IndexedDB đạt. [Hai tab Chrome](../scripts/delta-tabs.cjs) dùng chung IndexedDB, thử ghi đồng thời, ghi đến muộn, hai bản cùng mốc, xóa phạm vi `user1` nhưng giữ `user10` và từ chối ghi lại từ tab cũ. BroadcastChannel chỉ báo đã dọn, không truyền dữ liệu. Đổi tài khoản hoặc thu hồi quyền vẫn dọn toàn bộ cache DeltaSync trên thiết bị theo chính sách GĐ1. Thao tác xóa chọn lọc dùng đúng thành phần khóa.

[Firestore Emulator](../scripts/gd2-emulator.ts) xác nhận hai người dùng chung listener trong cùng phiên, dừng sau khi người cuối rời đi. Hai yêu cầu toàn bộ danh mục chỉ cần một lượt phân trang. 502 bản ghi gồm 500 dòng trùng mốc, một dòng thiếu thời gian và một dòng xóa mềm trả đúng 501 dòng. Kiểm tra thêm pending → approved, cập nhật muộn trong khoảng chồng và xóa mềm. Truy vấn kho theo thời gian dùng ID thứ hai để phân trang. Đối soát theo ID độc lập chỉ chạy khi cần toàn bộ danh mục chưa đủ, không tự quét định kỳ.

Máy cá nhân lưu snapshot và cursor trong cùng giao dịch. Máy dùng chung chỉ giữ DeltaSync trong RAM. Khi ghi IndexedDB thất bại không dùng localStorage để lưu bản thay thế. Không tự coi snapshot cũ thiếu cờ là đầy đủ.

Nếu có lỗi — Bỏ thế hệ mới, khởi tạo lại DeltaSync theo quyền từ nguồn gốc.

Đối chiếu mã nguồn · src/app/core/services/state.service.ts:531 src/app/core/services/delta-sync.service.ts:1239 src/app/core/services/firestore-read-monitor.service.ts:60

### M13 · Nhóm chỉ tiêu, chất phân tích, nền, thiết bị, mô tả mẫu

- [x] Tách phiên bản nhóm chỉ tiêu, chất phân tích, nền, thiết bị và mô tả mẫu.
- [x] Tái dùng DeltaSync cho nhóm đã có. Với danh mục ít đổi, gộp lần tải và chỉ làm mới đúng bảng thay đổi.
- [x] Giữ tên chụp tại thời điểm tạo mẫu. Không thay đổi dữ liệu lịch sử khi sửa danh mục.
- [x] Kiểm thử — Đổi tên, xóa mềm, dữ liệu cũ giữ tên chụp lúc tạo. Chỉ tải lại nhóm thay đổi.

**M13** — Nhóm chỉ tiêu và chất phân tích dùng hai khóa DeltaSync riêng. Nền, thiết bị và mô tả mẫu có phiên bản riêng trong metadata hiện có. Thử đổi tên nền, giữ nguyên tên trên đối tượng đã lấy, ẩn mô tả mẫu và xác nhận danh mục thiết bị không bị tải lại. Kiểm thử không sửa hồ sơ mẫu thật. Nếu ghi metadata thất bại, máy khác còn có thể dùng cache đến khi hết hạn.

Nếu có lỗi — Vô hiệu cache của nhóm lỗi, khôi phục bộ đọc cũ.

Đối chiếu mã nguồn · src/app/features/targets/target.service.ts:57 src/app/features/targets/master-target.service.ts:92 src/app/features/config/matrix-type.service.ts:27 src/app/features/config/master-device.service.ts:27 src/app/features/config/sample-description-master.service.ts:34

### M11 · SOP, trình soạn và máy tính

- [x] Tách danh sách SOP đang dùng khỏi nội dung và lịch sử của SOP đang mở.
- [x] Chỉ tải lịch sử khi cần, phân trang ổn định theo phiên bản. Giữ phép tính hiện tại trên thiết bị.
- [x] Gắn bản SOP dùng để tính với đúng phiên bản mẻ. Kiểm tra xung đột trước khi lưu bản sửa.
- [x] Kiểm thử — SOP lưu trữ, phiên bản cũ và kết quả phép tính giữ nguyên.

**M11** — Thẻ danh sách dùng dữ liệu tóm tắt trong RAM. Firestore vẫn trả tài liệu SOP đầy đủ cho nguồn chung. Lịch sử tải theo yêu cầu, mỗi trang 100 dòng theo ID để giữ cả dữ liệu cũ, sau đó sắp theo phiên bản và thời điểm lưu. Thử 104 dòng, lưu xung đột, tra phiên bản cũ, thiếu và trùng. Khi mã phiên bản yêu cầu khác bản hiện hành, phải tìm được đúng một bản lịch sử. Mẻ cũ không có số phiên bản vẫn dùng hành vi tương thích. Không thể phân biệt hai nội dung nếu trước đây người sửa đã dùng lại cùng số phiên bản của bản đang hoạt động.

Nếu có lỗi — Đọc lại phiên bản gốc, giữ bản nháp để đối chiếu.

Đối chiếu mã nguồn · src/app/core/services/state.service.ts:554 src/app/features/sop/services/sop.service.ts:94

### M12 · Pha chế & công thức

- [x] Giữ bộ tính pha chế và chuẩn hóa đơn vị tại thiết bị.
- [x] Chia sẻ yêu cầu tải công thức theo phiên và quyền, làm mới sau thêm, sửa hoặc ẩn.
- [x] Không thay đổi quy tắc làm tròn và không tự áp công thức mới vào bản đang thao tác.
- [x] Kiểm thử — Đối chiếu đơn vị, làm tròn, công thức sửa, đổi người dùng.

**M12** — Gộp tải danh sách và tra theo ID trong cùng phạm vi. Xác nhận bản đang thao tác giữ nguyên sau khi lưu công thức khác và phản hồi cũ bị loại khi chuyển phiên. Không đổi bộ tính hoặc quy tắc làm tròn. Kiểm thử pha chế nằm trong npm test.

Nếu có lỗi — Loại cache công thức, giữ dữ liệu nhập của người dùng.

Đối chiếu mã nguồn · src/app/features/recipes/recipe.service.ts:30 src/app/features/preparation/prep-calculation.engine.ts:1

### M10 · Kho hóa chất

- [x] Tái dùng inventory trong StateService cho danh sách và cảnh báo khi đầy đủ.
- [x] Gộp tra cứu ID trùng, giữ tra mã GTIN và mã tham chiếu có giới hạn. Phân trang lịch sử theo mặt hàng.
- [x] Kiểm tra tồn trực tuyến khi nhập xuất. Giữ lịch sử gắn với giao dịch, không ghi tồn qua Sheets.
- [x] Kiểm thử — So tồn, ngưỡng cảnh báo, mã vạch, xuất nhập đồng thời, lịch sử nhiều trang.

**M10** — Tồn đầu 20, đồng thời cộng 4 và trừ 2 cho tồn 22. Lịch sử đọc đủ 502 dòng. Đạt tra GTIN, mã tham chiếu, ID lặp, hai trang trùng mốc, hai yêu cầu cùng bộ lọc dùng một lần tải. Bài thử dùng Firestore Emulator cho tồn và lịch sử, thay dịch vụ hoạt động và thông báo bằng đối tượng thử. Chỉ dùng trực tiếp danh mục đầy đủ cho cảnh báo. Trường hợp thiếu giữ truy vấn giới hạn hiện có.

Nếu có lỗi — Đổi lại bộ đọc kho, đối chiếu giao dịch đang chờ trước khi thử lại.

Đối chiếu mã nguồn · src/app/features/inventory/inventory.service.ts:151 src/app/features/inventory/inventory.service.ts:173 src/app/features/inventory/inventory.service.ts:254

### M28 · Trợ giúp, trang công khai, thay đổi phiên bản

- [x] Tách dữ liệu trợ giúp, điều khoản và changelog khỏi khởi tạo dữ liệu riêng.
- [x] Giữ danh sách phiên bản có giới hạn và nội dung dự phòng sẵn có.
- [x] Kiểm tra cache PWA theo phiên bản, không ép tải lại khi còn bản nháp.
- [x] Kiểm thử — Trang công khai không tải kho riêng. Sau cập nhật không dùng nhầm cấu hình hoặc lặp tải.

**M28** — [Chrome với Auth và Firestore Emulator](../scripts/gd1-browser.cjs) đã mở bốn trang công khai, thử tải lại trang bảo mật khi đang đăng nhập, sau đó trở về kho. Kiểm tra nguồn đọc kho bằng công cụ có sẵn trong ứng dụng. Hai chế độ máy đều qua thu hồi quyền, tải lại và đổi A sang B. Danh sách gần đây có giới hạn, trang lịch sử vẫn cho xem toàn bộ. Kiểm thử service worker kiểm tra manifest, chặn tải lặp và chờ bản nháp an toàn. Chrome tự động chặn service worker để cô lập emulator, chưa diễn tập nâng cấp PWA production.

Nếu có lỗi — Trở về gói giao diện tương thích và cơ chế cập nhật cũ.

Đối chiếu mã nguồn · src/app/app.routes.ts:1 src/app/core/services/release.service.ts:54

- [x] Chốt giai đoạn — Cùng phạm vi dùng chung nguồn tải. Dữ liệu thiếu trang không được xem là đầy đủ. Không còn listener của phiên cũ.

**Kết quả GĐ2** — 32/32 mục theo phạm vi kiểm thử cục bộ. Tổng cộng GĐ1 và GĐ2 đạt 50/150 mục. Lượt hồi quy `npm test` đạt 1.680 lượt, không lỗi. Một ca cài đặt cần emulator đã chạy riêng trong bộ 10/10. Sau lượt hồi quy đã tinh chỉnh thẻ SOP, gộp trang kho và thông báo dọn cache. Đã chạy lại các kiểm thử liên quan, Angular production build, lint và Chrome trên bản build cuối. Lint còn một cảnh báo có sẵn ở bộ chọn ngày. Chưa chạy thử nâng cấp trên thiết bị production.

**Cách kiểm tra lại** — Chạy `npm test`, `npm run lint`, `node_modules/.bin/ng build`. Chạy `node scripts/delta-tabs.cjs` với NODE_PATH như GĐ1. Dùng Firestore Emulator độc lập cổng 18876, dự án `demo-lims-gd2`, sau đó chạy `node_modules/.bin/tsx scripts/gd2-emulator.ts`. Bài thử này dùng dữ liệu giả và kiểm tra logic service. Kiểm thử quyền dùng cấu hình Auth và Firestore riêng theo quy trình Chrome GĐ1.

## Giai đoạn 3 · Bỏ truy vấn thừa trong thống kê và kho chuẩn

Dựa trên lớp tải chung. Hoàn thiện đường đọc Firestore trước để có phương án dự phòng độc lập với Google Drive.

### M04 · Thống kê và đối soát

- [x] Chốt đề xuất Asia/Ho_Chi_Minh cho ngày nghiệp vụ trên trình duyệt và API. Giữ ngày YYYY-MM-DD dạng lịch, kiểm tra ngày không hợp lệ. Đối chiếu analysisDate rồi approvedAt ?? timestamp với hành vi cũ.
- [x] Đợt đầu dùng truy vấn theo từng trường ngày, chia lô theo giới hạn truy vấn, hợp nhất ID và áp lại quy tắc ưu tiên. Không bỏ bản cũ chỉ vì thiếu analysisDate. Tách bản không thể xác định ngày để xử lý ngoại lệ.
- [x] Đưa cả ngày A và B vào hàng đợi khi sửa ngày. Kiểm tra A không còn mẻ nào. Chỉ cân nhắc statsDate và backfill riêng sau khi duyệt thay đổi schema.
- [x] Đặc tả quy tắc ngày thống kê, trạng thái hợp lệ, mẻ ảo và ngày trước/sau chỉnh sửa.
- [x] Đổi rebuildStatsDays sang truy vấn theo ngày bị ảnh hưởng. Với runBackfill dùng khoảng ngày và con trỏ. Tách bản thiếu ngày vào luồng xử lý riêng.
- [x] Cập nhật lại đúng kỳ trong monthly_stats, bảo toàn kỳ khác và chỉ xác nhận hàng đợi sau khi ghi thành công.
- [x] Kiểm thử — So khớp ngày biên, mẻ ảo, thu hồi, đổi ngày, thiếu ngày và kỳ chạy lại. Không quét cả kho cho một ngày khi đủ chỉ mục.

**M04 · Kiểm tra cục bộ** — 15 ca thống kê và [emulator](../scripts/gd3-emulator.ts) đạt. Ngày lịch hợp lệ được ưu tiên, sau đó approvedAt ?? timestamp theo UTC+7 như API result-explorer. Chỉ tính approved/completed, bỏ mẻ ảo. Truy vấn từng khoảng liên tục theo trường, mỗi trang 500 dòng. Đổi ngày ghi cả A và B trong giao dịch sửa mẻ, thay toàn bộ trường ngày khi tính lại và bỏ ngày trống. Kiểm tra biên tháng, lặp kỳ, giữ ngày ngoài kỳ. auditUndatedPage là đường kiểm tra quản trị riêng cho dữ liệu không có ngày, không tự quét khi đối soát.

Nếu có lỗi — Dừng bộ tổng hợp mới, giữ hàng đợi lỗi. Tái tạo kỳ ảnh hưởng bằng logic đã xác minh.

Đối chiếu mã nguồn · src/app/core/services/stats.service.ts:241 src/app/core/services/stats.service.ts:365

### M03 · Trang chủ & tổng quan

- [x] Dùng chung dữ liệu monthly_stats cho Home và Stats theo kỳ và quyền.
- [x] Tách cảnh báo cá nhân khỏi thống kê tổng thể. Dùng dữ liệu tồn đã đủ thay vì tải lại.
- [x] Làm mới đúng kỳ sau duyệt, thu hồi hoặc chuyển ngày. Không trả số 0 cho dữ liệu chưa tải.
- [x] Kiểm thử — Mở Home rồi Stats dùng cùng dữ liệu hợp lệ. Đổi tháng và duyệt mới cập nhật đúng kỳ.

**M03 · Kiểm tra cục bộ** — Home và Stats dùng chung yêu cầu đọc theo phạm vi quyền và tháng trong 60 giây. Emulator xác nhận hai nơi nhận cùng đối tượng, thay đổi tháng sau ghi và không tái dùng giữa hai phiên. Cảnh báo cá nhân vẫn độc lập, kho lấy từ StateService. KPI chờ tải hiển thị dấu gạch.

Nếu có lỗi — Quay lại đọc trực tiếp thống kê tháng, bỏ cache tổng hợp mới.

Đối chiếu mã nguồn · src/app/features/dashboard/dashboard.component.ts:460 src/app/features/dashboard/statistics.component.ts:891 src/app/core/services/stats.service.ts:322

### M09 · Quản trị mã chuẩn, nhập và thu hồi

- [x] Giữ isNormalizationCertified làm điều kiện truy vấn nhanh. Khi chưa chứng nhận, đối chiếu đầy đủ theo trang trước khi kết luận không trùng. Thử mã khác khoảng trắng, hoa thường và mã đặc biệt.
- [x] Phân biệt tra một mã, nhập theo lô và kiểm tra toàn kho. Chuẩn hóa mã trước khi tìm, giữ khả năng nhận diện mã cũ.
- [x] Dùng truy vấn theo nhóm ID và chỉ lấy yêu cầu còn liên quan. Xử lý riêng trường hợp mã chưa chuẩn hóa, không suy ra mã trống khi thiếu dữ liệu.
- [x] Ghi điểm tiếp tục cho đợt nhập và thu hồi. Kiểm tra trùng và cấp mã trong transaction, bảo toàn sự kiện cũ.
- [x] Kiểm thử — Mã trùng, mã cũ, chuẩn xóa mềm, yêu cầu mở đều được phát hiện. Cấp mã vẫn xác minh trong giao dịch.

**M09 · Kiểm tra cục bộ** — 258 kiểm thử chuẩn đạt. Thử trên emulator hơn 300 dòng, mã có khoảng trắng và chữ thường, SDHET, chuẩn ẩn và yêu cầu đang chờ trả. Giữ điều kiện chứng nhận trước đường đọc nhanh. Nhập danh mục là một giao dịch nguyên tử có sự kiện hoàn tất, không có lô ghi dở để tự chạy lại. Thu hồi giữ run và trạng thái từng item, đồng bộ mã giữ batch đã ghi. Chỉ thử dữ liệu giả.

Nếu có lỗi — Dừng lô, đối chiếu registry và lịch sử. Không tự hoàn nguyên mã đã cấp.

Đối chiếu mã nguồn · src/app/features/standards/services/standard-code-registry.service.ts:233 src/app/features/standards/services/standard-code-recall.service.ts:313 src/app/features/standards/services/standard-internal-id-sync.service.ts:358

### M07 · Đăng ký, cấp và hoàn chuẩn

- [x] Xác định dữ liệu dùng chung giữa danh sách và cảnh báo PENDING, ORDERED. Không trộn phạm vi người dùng và quản trị.
- [x] Tái sử dụng listener khi đồng nhất điều kiện, phân trang bổ sung khi danh sách bị giới hạn.
- [x] Bảo toàn kiểm tra quyền, trạng thái và tồn trong giao dịch cấp, hủy, hoàn. Cập nhật cache sau khi ghi thành công.
- [x] Kiểm thử — Hai người cùng cấp, hủy và trả lại không sai tồn, không lộ yêu cầu người khác.

**M07 · Kiểm tra cục bộ** — Emulator kiểm tra 105 yêu cầu mua trên hai trang, hai bên dùng chung listener và gỡ hết khi đóng. Hai giao dịch cạnh tranh cho từng thao tác cấp, trả và từ chối chỉ một lần thành công, tồn từ 10 còn 8. Kiểm tra callback cá nhân loại yêu cầu người khác và bản ghi ẩn.

Nếu có lỗi — Tắt nguồn đọc dùng chung, đọc lại yêu cầu và tồn, không gửi lại giao dịch chưa rõ kết quả.

Đối chiếu mã nguồn · src/app/features/standards/services/standard-request.service.ts:70 src/app/features/standards/services/standard-request.service.ts:146 src/app/features/standards/services/standard-request.service.ts:208

### M08 · Sử dụng chuẩn & lịch sử

- [x] Phân biệt standard_usages, logs từng chuẩn và dữ liệu gắn trong yêu cầu. Đối chiếu theo ID gốc.
- [x] Phân trang theo thời điểm và ID. Dùng lại trang hợp lệ khi mở lại chi tiết. Tách sửa lịch sử khỏi tra cứu.
- [x] Khi kết xuất kỳ đã đóng, khử trùng, đưa chỉnh sửa và hoàn trả vào đúng kỳ. Không thay đổi log gốc.
- [x] Kiểm thử — Tổng tiêu hao, người dùng, chỉnh sửa và hoàn trả khớp nguồn. Không tự sửa log trong đợt thử.

**M08 · Kiểm tra cục bộ** — Emulator đối chiếu ID, người và lượng hoàn giữa standard_usages, logs và usageLogs. Kiểm tra phân trang trùng giờ, trang ẩn, sửa lượng trên dữ liệu giả, dùng lại và xóa cache. Excel lấy đủ trang theo kỳ từ standard_usages, khử trùng ID trước bộ lọc chung. Không chạy sửa lịch sử.

Nếu có lỗi — Bỏ bản kết xuất lỗi và quay về lịch sử trực tuyến.

Đối chiếu mã nguồn · src/app/features/standards/services/standard-usage.service.ts:91 src/app/features/standards/services/standard-usage.service.ts:164 src/app/features/standards/services/standard-usage.service.ts:621

### M05 · Thống kê kho chuẩn

- [x] Định nghĩa bộ lọc từng báo cáo, tách số liệu chuẩn hoạt động khỏi toàn bộ lịch sử đăng ký.
- [x] Ưu tiên dữ liệu đã đủ quyền và phạm vi. Nếu thiếu, chỉ lấy phần liên quan theo kỳ hoặc trạng thái.
- [x] Dùng chung dữ liệu cho bảng và Excel. Chỉ dùng GAS định dạng kỳ đã chốt nếu cần, không tải lại kho từ GAS.
- [x] Kiểm thử — Bảng, bản in và Excel khớp theo trạng thái, người và kỳ, kể cả dữ liệu nhiều trang hoặc bị ẩn.

**M05 · Kiểm tra cục bộ** — Emulator chia trang 2 dòng, loại yêu cầu ẩn và đã hoàn tác, kiểm tra phạm vi cá nhân sau quản trị. Kho hoạt động gồm AVAILABLE, IN_USE, DEPLETED, ACTIVE và loại bản ẩn. Chỉ lấy IN_PROGRESS cho đang mượn, kể cả mượn từ trước kỳ. Kỳ áp dụng cho lịch sử hoạt động. Chrome kiểm tra số 2 trên bảng, vùng in A4 và ô B9 của Excel. Bản in và Excel cùng hai người theo cùng thứ tự, loại yêu cầu bị từ chối và ẩn.

**Bổ sung v26.12.25-b02** — Phiếu có đủ ba ngày trước đây bị đọc ba lần khi tải theo khoảng ngày. Nay mỗi phiếu đọc một lần theo `analysisDate`. Hai trường `approvedAt` và `timestamp` chỉ dùng cho khoảng còn phiếu thiếu ngày phân tích, tìm bằng truy vấn đếm. Cần hai chỉ mục `requests(approvedAt, analysisDate)` và `requests(timestamp, analysisDate)`, khi chỉ mục chưa sẵn sàng thì đọc như cũ. [Kiểm thử](../src/app/core/services/approved-request-range.emulator.test.ts). Chưa lưu sẵn dữ liệu các tháng đã qua.

Nếu có lỗi — Bỏ bản tổng hợp, trở về bộ đọc báo cáo cũ và đánh dấu kết quả thiếu.

Đối chiếu mã nguồn · src/app/features/dashboard/statistics.component.ts:936 src/app/core/services/state.service.ts:1444 src/app/core/services/state.service.ts:1528

- [x] Chốt giai đoạn — Đối soát theo ngày, mã và quyền chính xác. Các luồng thông thường không cần quét cả collection để tìm một bản ghi.

**Kết quả GĐ3** — 29/29 mục cục bộ, lũy kế 79/150. Chưa deploy, chưa thay đổi dữ liệu thật, chưa gọi GAS. Mã chưa có chứng nhận vẫn cần đối chiếu đầy đủ theo trang. Không suy diễn mức tiết kiệm Spark từ dữ liệu thử.

- `npm test` đạt 1.679 lượt, 0 lỗi, 1 ca bỏ qua cần emulator. Chạy riêng settings-validation với emulator đạt 10/10, gồm ca này. Sau khi thêm nút **In tình trạng kho chuẩn** đã chạy lại build Angular, kiểm thử UI, guardrails, lint và Chrome. Lint còn cảnh báo OnDestroy có sẵn ở date-picker.component.ts dòng 471.
- [Kiểm thử dịch vụ](../scripts/gd3-emulator.ts) dùng Firestore Emulator riêng ở 127.0.0.1:18876, dự án demo-lims-gd3, dữ liệu giả riêng mỗi lượt. Chạy `npx tsx scripts/gd3-emulator.ts`. Kiểm tra rules nằm trong bộ hồi quy riêng.
- [Kiểm thử Chrome](../scripts/gd3-browser.cjs) dùng Chrome và playwright-core như GĐ1. Chạy `npx ng build` rồi `firebase emulators:exec --only auth,firestore --project demo-lims-gd3 'npx tsx scripts/gd3-browser.cjs dist/lims-cloud-pro/browser'` với đường dẫn thư mục browser của bản build. Script thay hộp thoại máy in bằng kiểm tra vùng in ở chế độ print, tạo PDF trên Chrome và đọc lại tệp Excel. Không gửi lệnh đến máy in vật lý.

## Giai đoạn 4 · Tích hợp GAS và Drive có chọn lọc

Sau giai đoạn 3. Hoàn thiện cache kho chuẩn tại máy, không đổi nguồn ghi. Mỗi đường đọc mới có cờ riêng, mặc định tắt. Giữ nguyên cờ QC đang vận hành.

### M06 · Kho chuẩn và chi tiết

- [x] Dùng lại loadCompleteCatalogueRows, publishCompleteActiveCatalogue và mergeCompleteSnapshot. Tránh tạo thêm pipeline khi đã có bản đầy đủ phù hợp quyền.
- [x] Kiểm tra mở lần đầu, xóa cache, lọc lại, xuất Excel và giao dịch sau khi đổi quyền. Dùng DeltaSync hoặc tra cứu giới hạn nếu dữ liệu thiếu.
- [x] Ghi nhận quyết định sau GĐ2. Nếu cần khởi tạo máy mới từ Drive, lập thay đổi riêng dùng Vercel API TypeScript → Drive REST, thư mục và quyền riêng, manifest có phiên bản và kiểm tra toàn vẹn. Chỉ dùng chung phần lưu tệp phù hợp từ DriveQcArchiveStore. Đề xuất kích hoạt quản trị thủ công khi thử, không thêm GAS, cron hoặc outbox vào đợt này.
- [x] Kiểm thử — So từng ID, CAS dạng chữ, lô, ngày hết hạn, chuẩn ẩn và xuất Excel. Lọc trên bản đủ dữ liệu không đọc thêm tài liệu kho.

**M06 · Kiểm tra cục bộ** — Danh sách đồng bộ sắp theo `lastUpdated` nên không chứa hồ sơ thiếu trường này. Xuất Excel nay đọc đủ kho hoạt động theo ID, dùng chung một bản với Thống kê trong 3 phút, chỉ giữ phần bổ sung khi hộp thoại xuất đang mở. Đọc lỗi thì báo tệp có thể thiếu. 6 ca đơn vị kiểm tra gộp yêu cầu, đổi phiên, đổi quyền, thay đổi giữa lúc đọc, thử lại và CAS dạng chữ. [Emulator](../scripts/gd4-emulator.ts) đọc đủ 503 hồ sơ qua hai trang, loại hồ sơ ẩn và đã xóa, lần sau không đọc thêm. Giao dịch cấp, trả vẫn kiểm tra trên máy chủ.

**Quyết định** — Không tạo bản khởi tạo kho từ Drive. DeltaSync, IndexedDB và bản đọc đủ dùng chung đã đáp ứng M06. Công tắc `config/system.readPathStandardsExport`, mặc định tắt. `readPathCanaryUids` cho phép thử theo tài khoản.

Nếu có lỗi — Bỏ cache mới, quay về bộ đọc kho hiện tại. Không nhập ngược dữ liệu, không thay thế kho bằng bảng Antigravity.

Đối chiếu mã nguồn · src/app/features/standards/services/standard-cache.service.ts:109 src/app/features/standards/services/standard-cache.service.ts:848 src/app/features/standards/services/standard-cache.service.ts:1587

### M24 · Tài liệu, COA, xem Excel và PDF

- [x] Dùng cache thư mục Drive theo tài khoản, quyền và ID thư mục. Làm mới khi thay tệp hoặc đổi quyền.
- [x] Gộp yêu cầu tải cùng tệp, hủy tải khi đóng và giải phóng URL tạm.
- [x] Giữ proxy xác thực cho PDF, COA và Excel. Không chia sẻ tệp bằng liên kết công khai hoặc đặt thông tin xác thực trong URL. **→** Ngoại lệ do chủ hệ thống quyết định ngày 25/12/2026: tệp COA giữ chế độ "ai có liên kết đều xem được".
- [ ] Kiểm thử — Đổi tài khoản, thu hồi quyền, tệp cập nhật, tải thư mục và xem trên điện thoại.

**M24 · Kiểm tra cục bộ** — Cache thư mục và yêu cầu đang tải gắn với phiên quyền, xóa khi đổi tài khoản, đổi quyền hoặc tải tệp mới lên. Các nơi mở cùng một tệp cùng lúc dùng chung một lượt tải, người cuối cùng đóng thì hủy. Không giữ nội dung tệp, nên lần mở sau vẫn qua proxy kiểm tra quyền. Cửa sổ xem PDF hủy tải khi đóng. Công tắc `config/system.readPathDriveCache`, mặc định tắt.

**Phiếu giao nhận mẫu, từ 29/12/2026** — Thư mục này công khai trên Google Drive, nên `PublicDriveService` đọc thẳng từ Google: không qua proxy, không đọc Firestore. Nội dung tệp được giữ tạm trong bộ nhớ của tab (tối đa 80 MB), xóa khi đổi tài khoản. Phiếu kết quả, QC và COA vẫn dùng `GoogleDriveService` với proxy kiểm tra quyền như trên. Bài kiểm thử `documents-ui-primitives.contract.test.ts` chặn việc đưa Firestore hoặc proxy trở lại module này.

**COA** — Chỉ các chỗ tải COA của chất chuẩn gọi `uploadFile` (`google-drive.service.ts`) và đặt "ai có liên kết đều xem được". Chủ hệ thống chấp nhận cách này. Phiếu kết quả, QC và bản sao lưu vẫn riêng tư.

**Còn mở** — Chưa thử trên điện thoại thật.

Nếu có lỗi — Xóa cache hiển thị của phiên và tải lại qua proxy hiện hành.

Đối chiếu mã nguồn · src/app/core/services/google-drive.service.ts:53 src/app/features/documents/documents.component.ts:1

### M18 · Phát hành kết quả, báo cáo GAS và in

- [x] Tách tìm số phiên bản khỏi kiểm tra quyền dùng file. GAS cũng duyệt history để xác minh file Drive. Giữ kiểm tra quyền và đối chiếu mẻ kể cả khi dùng lại PDF.
- [x] Nếu cần chỉ mục file, dùng ánh xạ có giới hạn theo mẻ và phiên bản do backend tin cậy duy trì. Không lưu mảng tăng vô hạn ở tài liệu cha. Thử ID của mẻ khác, tệp bị thu hồi và lịch sử thiếu trang. Không xác minh được thì từ chối.
- [x] Tách tạo bản phát hành khỏi xem và in lại. Khóa nhận dạng gồm mẻ, phiên bản và phạm vi phiếu.
- [x] Giữ kiểm tra quyền, job, SOP và trạng thái trên máy chủ. Chỉ thay quét lịch sử khi có cách cấp phiên bản duy nhất sau reset, kể cả hai người phát hành cùng lúc.
- [x] GAS tái dùng dữ liệu hợp lệ trong cùng tác vụ và PDF đúng phiên bản trên Drive. Khi thử lại kiểm tra job hiện có trước khi tạo tệp.
- [x] Kiểm thử — Hai lần phát hành đồng thời, retry, phiên bản khuyết, PDF cũ, thu hồi, phân quyền và đối chiếu nội dung phải đúng.

**M18 · Kiểm tra cục bộ** — Số phiên bản lấy từ bản ghi có `version` lớn nhất và tra đúng ID, thay cho đọc mọi bản sao kết quả. Dữ liệu cũ thiếu `version` hoặc lưu dạng chữ thì quay về đọc đủ. Giao dịch job và quy tắc chỉ thêm vẫn quyết định phiên bản cuối. [Emulator](../scripts/gd4-emulator.ts) chạy `publishReport` với GAS giả, tắt và bật công tắc cho cùng dãy phiên bản: có khoảng khuyết, sau reset, theo nhóm, hai người cùng phát hành, thử lại sau khi lưu lỗi dùng lại đúng mã yêu cầu PDF. Công tắc `config/system.readPathReportVersion`, mặc định tắt.

**GAS** — Khi lưu trữ tệp, chỉ đọc lịch sử nếu tệp không có trong tài liệu mẻ. Tệp không xác minh được vẫn bị từ chối. Không thêm chỉ mục file. Đã đưa lên ngày 25/12/2026, phiên bản 138.

Nếu có lỗi — Tắt tái dùng PDF, giữ lịch sử bất biến. Đối chiếu job dở dang trước khi tiếp tục.

Đối chiếu mã nguồn · src/app/features/results/services/result.service.ts:1241 gas/LIMS_ReportGenerator.gs:348 gas/LIMS_ReportGenerator.gs:521 gas/LIMS_ReportGenerator.gs:2251 src/app/core/services/print.service.ts:241

### M20 · QC Spike và biểu đồ

- [ ] Đợt kiểm thử riêng, không phụ thuộc M06. Hai cờ đã bật khi kiểm toán, chưa xác nhận trạng thái xác thực hiện tại. Chỉ kiểm tra trạng thái đã cấu hình qua API quản trị, không đọc giá trị bí mật. Nguồn có thể là môi trường hoặc kho mã hóa.
- [x] Giữ triggerManualSync hiện có với quyền quản trị và thời gian chờ giữa hai lần gọi. Phân biệt làm mới giao diện với kích hoạt worker. Giữ đối soát riêng cho quản trị viên, không thêm cron hoặc gọi sau mỗi lần ghi.
- [x] Giữ worker QC, không tạo trigger GAS song song. Đối chiếu outbox, mốc đồng bộ và các thế hệ Drive.
- [x] Xác minh tệp trước khi kích hoạt IndexedDB, giữ thế hệ hợp lệ liền trước. Lọc theo ngày và SOP trong dữ liệu đã đủ.
- [x] Giữ nguồn baseline chính thức và xử lý chỉnh sửa, loại bỏ mẻ, phiên bản muộn. Không coi thiếu lịch sử là không có điểm QC.
- [x] Kiểm thử — So điểm, baseline, giới hạn, revision, zero, ND, mẻ bị loại và lịch sử trước khi tin bản lưu. Kiểm tra phục hồi khi Drive lỗi.

**M20 · Kiểm tra cục bộ** — Nút đồng bộ nay báo riêng kết quả của máy chủ và của màn hình. Máy chủ lỗi thì vẫn làm mới màn hình và giữ sự kiện chờ. Kho cũ, ngoại tuyến hoặc thiếu nguồn không còn được báo là đã đồng bộ. Lần làm mới bắt buộc chờ lần đang chạy. Không thêm cron, trigger GAS hay lần gọi sau mỗi lần ghi. Thế hệ mới chỉ thay thế hệ cũ sau khi kiểm tra hash, số lượng và phạm vi. Bộ test QC và worker trên emulator bao gồm zero, ND, mẻ bị loại, sự kiện đến muộn, baseline, tệp hỏng và phục hồi.

**Kiểm tra bản đang chạy, 25/12/2026** — Cờ đọc đang bật cho tài khoản quản trị. Chưa xem được cờ ghi và kết nối Drive vì Firestore hết hạn mức trong ngày: `/api/qc-spike` sập với lỗi 500 không rõ nguyên nhân. Đã sửa: hết hạn mức trả về 429 kèm giờ đặt lại, lỗi Drive trả về 503. Đọc hỏng không còn bị hiểu là "chưa kết nối Drive", và không thể làm tắt nhầm cờ khi lưu cấu hình. Các API sao lưu, xem tệp Drive, tra cứu kết quả, QR và thông báo dùng chung cách báo này. [Kiểm thử](../api/_lib/firestore-quota.test.ts).

**Còn mở** — Mục 1 cần xem lại sau khi hạn mức được đặt lại.

Nếu có lỗi — Quay về thế hệ hợp lệ hoặc luồng đọc cũ theo quyền. Bảo toàn sự kiện chưa đồng bộ.

Đối chiếu mã nguồn · src/app/features/quality-control/spike-monitor.component.ts:241 src/app/features/quality-control/archive/qc-spike-sync.service.ts:244 api/_lib/qc-spike/worker.ts:49 api/_lib/qc-spike/http.ts:80

- [ ] Chốt giai đoạn — Bản tra cứu đúng phạm vi, tệp lỗi không được kích hoạt. Mọi thao tác ghi và phát hành vẫn đối chiếu nguồn chính thức.

## Giai đoạn 5 · Hoàn thiện các luồng liên module

Áp dụng cách tải dữ liệu chung cho mẻ, kết quả và nghiệp vụ hỗ trợ. Dùng lại kết quả giai đoạn 4 khi cần tài liệu đã phát hành.

### M15 · Yêu cầu và duyệt mẻ

- [x] Kiểm tra ensureApprovedRequestsListener và lịch sử theo khoảng ngày. Không dùng tên trùng làm bằng chứng quyền sở hữu. Thử phản hồi đến muộn sau khi đổi bộ lọc.
- [x] Tách danh sách chờ, công việc đang khóa, nháp cá nhân và lịch sử đã duyệt.
- [x] Ưu tiên UID, chỉ dùng tra tên cũ cho bản ghi cần tương thích. Hợp nhất kết quả theo ID, giữ thứ tự con trỏ ổn định.
- [x] Xác nhận quyền, khóa và trạng thái trước duyệt hoặc thu hồi, làm mới đúng hàng và thống kê liên quan.
- [x] Kiểm thử — Quyền cũ, tên trùng, nháp, chuyển trạng thái và phân trang không thiếu hoặc trùng mẻ.

**M15 · Kiểm tra cục bộ** — Danh sách yêu cầu nhận chủ sở hữu theo UID, tên chỉ dùng cho bản ghi cũ chưa có UID. Từ chối yêu cầu luôn đọc lại trạng thái trong giao dịch. Trước đây màn hình cũ có thể từ chối một mẻ vừa được duyệt mà không hoàn kho. Duyệt và thu hồi đã kiểm tra lại quyền, khóa và trạng thái từ trước. Phân trang lịch sử giữ con trỏ, loại ID trùng và bỏ phản hồi muộn. [Emulator tồn kho](../src/app/core/services/stock-ledger.emulator.test.ts) có thêm ca từ chối mẻ đã duyệt.

Nếu có lỗi — Khôi phục truy vấn cũ, đối chiếu mẻ bị khóa và nháp chưa lưu.

Đối chiếu mã nguồn · src/app/core/services/state.service.ts:1042 src/app/core/services/state.service.ts:1168 src/app/features/requests/request-list.component.ts:1

### M14 · Smart Batch & phiếu làm việc

- [x] Gom ID duy nhất trước khi tải phiếu làm việc, giữ ánh xạ từng mẫu với nền và mẻ con.
- [x] Dùng lại dữ liệu mẻ, log và bản truy xuất trong cùng lần mở. Không gom mẫu chỉ theo tên.
- [x] Xác minh lại phiên bản trước lưu, in hoặc hủy. Giữ nguyên định dạng worksheet và mô tả đã chụp.
- [x] Kiểm thử — Mẻ đơn, mẻ gộp, mẫu trùng mã khác nền, in lại và hủy không mất liên hệ.

**M14 · Kiểm tra cục bộ** — Tải phiếu đã gom ID duy nhất, giữ thứ tự chọn, dùng lại bản chụp trong phiên và đối chiếu mã mẻ. Gỡ mẻ gộp nay luôn đọc lại danh sách mẻ con trong giao dịch, kể cả khi tắt cờ QC. Mẻ con thêm sau khi mở màn hình vẫn được trả liên kết, thao tác lặp bị từ chối. Smart Batch không còn âm thầm bỏ mẫu trùng mã, trùng chỉ tiêu nhưng khác nền: mẫu thứ hai hiện ở danh sách chưa phân bổ. Kiểm thử với quy tắc Firestore thật và [bộ lập kế hoạch](../src/app/features/batch/smart-batch-planner.test.ts).

Nếu có lỗi — Bỏ cache mẻ và nạp lại liên kết từ nguồn chính, giữ nháp.

Đối chiếu mã nguồn · src/app/core/services/batch-worksheet.service.ts:74 src/app/core/services/batch-worksheet.service.ts:88

### M16 · Checklist hằng ngày

- [x] Đọc bản tổng hợp đúng ngày và kiểm tra phạm vi đầy đủ trước khi dùng.
- [x] Gộp yêu cầu theo ngày, chỉ chạy nhánh dữ liệu cũ khi cần. Giữ con trỏ qua các trang và phân biệt lỗi với ngày trống.
- [x] Khi chuyển ngày hoặc hủy mẻ, cập nhật cả ngày cũ và ngày mới.
- [x] Kiểm thử — Ngày rỗng, ngày có hơn một trang, đổi ngày phân tích, thiếu kết nối hiển thị đúng trạng thái.

**M16 · Kiểm tra cục bộ** — Bộ nhớ theo ngày gắn với tài khoản, đổi tài khoản thì bỏ kết quả đang tải. Dữ liệu ngoại tuyến không được giữ như dữ liệu mới. [Emulator](../scripts/gd5-emulator.ts) thử 230 mẻ cũ qua ba trang, ngày trống, hai người mở cùng ngày, đổi ngày phân tích, xóa và đổi tài khoản.

Nếu có lỗi — Dùng truy vấn theo ngày trực tiếp, giữ thay đổi chưa xác nhận.

Đối chiếu mã nguồn · src/app/features/checklist/daily-checklist-data.service.ts:58 src/app/features/checklist/daily-checklist-data.service.ts:134 src/app/core/services/daily-checklist-materializer.service.ts:1

### M17 · Nhập và xem kết quả

- [x] Hàm hiện đã trả về thao tác hủy cả hai listener. Kiểm tra nơi gọi có hủy khi đổi mẻ, xử lý một đầu bị lỗi hoặc đến muộn và trường hợp hợp lệ chưa có detail. Không tạo listener thứ ba.
- [x] Tách danh sách kết quả khỏi nội dung chi tiết. Dùng chung cặp listener meta và detail theo đúng mẻ.
- [x] Chỉ ghép hai phần thuộc cùng phiên bản hợp lệ, hủy đăng ký khi rời mẻ và chặn phản hồi đến muộn.
- [x] Giữ giao dịch lưu, khóa, thu hồi và kiểm tra quan hệ mẻ con. Không cho cache ghi đè kết quả mới.
- [x] Kiểm thử — Hai người mở cùng mẻ, xung đột, mẻ gộp, thu hồi, chuyển SOP, không mất dữ liệu.

**M17 · Kiểm tra cục bộ** — Thông tin mẻ và chi tiết kết quả chỉ hiện khi đã có đủ cặp, một nguồn lỗi thì dừng cả hai và báo lỗi. Rời mẻ thì không còn cập nhật muộn. Lịch sử của mẻ khác không còn hiện nhầm. [Emulator](../scripts/gd5-emulator.ts) lưu năm phiên bản liên tiếp từ máy khác, không thấy cặp lẫn phiên bản.

Nếu có lỗi — Dừng ghép dữ liệu mới, tải lại cặp chính thức và yêu cầu xử lý xung đột nếu có.

Đối chiếu mã nguồn · src/app/features/results/services/result.service.ts:404 src/app/features/results/services/result.service.ts:416 src/app/features/results/result-list.component.ts:2032

### M19 · Tra cứu kết quả

- [x] Giữ con trỏ gắn với bộ lọc và quyền, hợp nhất các trường ngày, loại ID trùng trước khi đọc chi tiết.
- [x] Chỉ lấy thông tin mẻ con cần cho trang. Không tải toàn lịch sử để trả một trang, giữ giới hạn API hiện tại.
- [x] Kiểm tra lại trạng thái công bố và phiên bản trước khi xem PDF. Chưa chuyển chỉ mục sang Drive trong đợt đầu.
- [x] Kiểm thử — Phân trang ba trường ngày, tên mẫu trùng, phiên bản bị thay thế và thu hồi giữa hai trang.

**M19 · Kiểm tra cục bộ** — Đối chiếu mã, không cần đổi luồng đọc. Con trỏ gắn với người dùng và bộ lọc, giới hạn đọc và kiểm tra lại trạng thái đã có sẵn. [Emulator](../api/_lib/result-explorer.emulator.test.ts) bổ sung ca thu hồi giữa hai trang: trang sau không còn mẻ đã thu hồi, dòng đã liệt kê ở trang trước không mở được nữa.

Nếu có lỗi — Giữ đường truy vấn Firestore hiện hành và khởi tạo lại con trỏ khi bộ lọc đổi.

Đối chiếu mã nguồn · api/result-explorer.ts:17 api/result-explorer.ts:274 api/result-explorer.ts:731

### M21 · Truy xuất và phiếu giao nhận

- [x] Tách truy xuất công khai khỏi phiếu nội bộ, giữ đúng tập trường đã duyệt.
- [x] Dùng lại dữ liệu công bố cùng phiên bản, tra print_jobs và logs đúng mẻ, phân trang lịch sử.
- [x] Kiểm tra thu hồi khi mở QR, in hoặc xem lại. Không lấy phiên bản cũ làm dự phòng cho phiếu bị thu hồi.
- [ ] Kiểm thử — QR cũ, thu hồi, mẫu con, phiếu giao nhận trên điện thoại không lộ thông tin nội bộ.

**M21 · Kiểm tra cục bộ** — QR cũ trỏ tới nhật ký duyệt nay đối chiếu trạng thái công khai hiện tại. Mẻ đã thu hồi không còn hiện như đang hợp lệ. Không kiểm tra được trạng thái thì báo lỗi, không hiện bản cũ. Người chưa đăng nhập không đọc tài liệu nội bộ nào. Nhật ký của phiếu tải theo trang 100 và dừng khi rời phiếu. [Kiểm thử](../src/app/features/traceability/standard-traceability.test.ts) gồm mẻ hợp lệ, thu hồi, từ chối và mất mạng.

**Còn mở** — Mục 4: [Chrome khung điện thoại](../scripts/gd6-browser.cjs) đã đạt với QR cũ và mới của mẻ hợp lệ, chờ duyệt và bị từ chối. Còn cần quét và mở phiếu giao nhận trên điện thoại thật.

Nếu có lỗi — Vô hiệu bản công bố lỗi, kiểm tra nguồn chính thức trước khi hiển thị lại.

Đối chiếu mã nguồn · src/app/features/traceability/traceability-data.service.ts:129 src/app/features/traceability/traceability.component.ts:1537 src/app/features/traceability/traceability.component.ts:1569

### M25 · Nhãn và mã vạch

- [x] Tách dữ liệu dùng chung của đợt in khỏi phần riêng của từng nhãn.
- [x] Dùng chung tác vụ tạo mã vạch theo nội dung và thông số, loại cache sai phiên bản.
- [x] Giữ thứ tự, số bản, kích thước và liên kết mẫu khi in lại.
- [ ] Kiểm thử — In nhiều bản không truy vấn lại theo từng nhãn, quét đúng mã và đúng phiên bản.

**M25 · Kiểm tra cục bộ** — Mỗi đợt in chụp thông số một lần. Ảnh mã lưu theo nội dung và đúng thông số lúc vẽ, nên đổi cỡ hoặc loại mã giữa chừng không lẫn ảnh. Mã không tạo được thì dừng in và báo lỗi, trước đây nhãn in ra thiếu mã. Tải thư viện lỗi thì lần sau thử lại được. [Kiểm thử](../src/app/shared/utils/label-code-images.test.ts): 50 bản cùng nhãn chỉ vẽ một lần.

**Còn mở** — Mục 4 cần in thử và quét nhãn bằng máy thật.

Nếu có lỗi — Xóa bộ đệm hình và dựng lại nhãn theo dữ liệu gốc, không tự gửi lệnh in.

Đối chiếu mã nguồn · src/app/features/labels/label-print.component.ts:673 src/app/core/services/print.service.ts:241

### M22 · Lịch trực, đổi ca và đánh giá

- [x] Giới hạn listener theo khoảng ngày và người đang xem. Dừng nguồn cũ khi đổi tháng hoặc vai trò.
- [x] Tái dùng danh sách nhân sự đúng phạm vi, tách quyền đọc đánh giá khỏi lịch chung.
- [x] Giữ kiểm tra trạng thái hiện hành khi đổi ca, chỉ làm mới lịch liên quan. Không đưa đánh giá lên Sheets.
- [x] Kiểm thử — Đổi tháng, đổi ca đồng thời, nhân sự ngừng hoạt động và quyền đọc đánh giá.

**M22 · Kiểm tra cục bộ** — Sửa lỗi duyệt đổi ca hai chiều: giao dịch ghi ca thứ nhất trước khi đọc ca thứ hai nên Firestore luôn từ chối. Duyệt nay kiểm tra lại người nhận ca còn hoạt động. Danh sách đổi ca của quản lý giới hạn 200 yêu cầu mới nhất, màn hình hiển thị tối đa 20. Mất quyền quản lý thì danh sách được xóa ngay. Nguồn dữ liệu bị ngắt sẽ mở lại ở lần xem sau. Đánh giá AI vẫn ở nguồn riêng, mọi tài khoản đăng nhập đọc được như quy tắc hiện hành. [Emulator](../scripts/gd5-emulator.ts) thử đổi tháng, hai quản lý duyệt cùng lúc, ca đã thay đổi, nhân sự ngừng hoạt động và đổi vai trò.

Nếu có lỗi — Nạp lại lịch gốc và xác nhận trạng thái yêu cầu trước khi xử lý tiếp.

Đối chiếu mã nguồn · src/app/features/duty-stats/duty-schedule.service.ts:81 src/app/features/duty-stats/duty-schedule.service.ts:127 src/app/features/duty-stats/duty-shift-swap.service.ts:69 src/app/features/duty-stats/duty-ai-review.service.ts:23

### M23 · Thông báo, hoạt động, nhật ký

- [x] Phân biệt thông báo cá nhân, theo vai trò và toàn đơn vị. Chỉ lấy nhóm người nhận cần thiết.
- [x] Gộp truy vấn người và quyền trong từng lần xử lý, giữ kiểm tra quyền của từng người. Khử trùng theo sự kiện và người nhận.
- [x] Dừng listener dư, phân trang nhật ký. Giữ cron hiện tại, không thêm GAS gửi lại hoặc xóa log.
- [x] Kiểm thử — Đúng người, số chưa đọc, admin, đổi quyền, retry không gửi lại, truy xuất log vẫn đủ.

**M23 · Kiểm tra cục bộ** — Tài khoản đã ẩn danh không còn nằm trong nhóm nhận. Người nhận theo quyền tại thời điểm phát, thông báo cũ được giữ. Gửi lại cùng sự kiện không tạo thêm bản nào. Nhật ký ngừng do lỗi sẽ mở lại ở lần xem sau, tra theo ngày vẫn phân trang 500. Giữ nguyên cron và thời hạn lưu. [Emulator](../scripts/notification-workflow.emulator.test.ts) thử toàn đơn vị, quản trị, theo quyền, cá nhân, đổi quyền và gửi lại.

Nếu có lỗi — Quay về chọn người nhận cũ, bảo toàn trạng thái đã gửi và tạm dừng phát lại khi chưa rõ kết quả.

Đối chiếu mã nguồn · api/notifications.ts:221 api/notifications.ts:455 src/app/core/services/activity-feed.service.ts:151 src/app/core/services/notification.service.ts:139 src/app/core/services/audit-log.service.ts:64 api/notifications-retention.ts:44

- [ ] Chốt giai đoạn — Các quan hệ giữa mẻ, mẫu, kết quả, phiên bản, phiếu và nhật ký được giữ nguyên cả khi thu hồi hoặc đổi quyền. (Chờ hai mục cần thiết bị thật ở M21 và M25.)

## Giai đoạn 6 · Kiểm thử tích hợp và phát hành từng phần

- [x] Chỉ khi thay đổi index hoặc Rules đã duyệt, kiểm tra đích production và bản diff. Chạy npm run deploy:indexes cho index mới, chờ READY trước truy vấn phụ thuộc. Chạy npm run deploy:rules khi đổi Rules, giữ tương thích client cũ và kiểm tra quyền từ chối. Vercel không thực hiện hai bước Firebase này. **→** Bản này không đổi Rules và index, không cần deploy Firebase.
- [x] Tách phát hành GAS khỏi Vercel khi sửa .gs. Xác minh phiên bản triển khai và giữ phiên bản quay lại. Không chạy lệnh deploy khi duyệt kế hoạch. **→** Đã đưa lên ngày 25/12/2026: phiên bản 138, cùng đường dẫn và quyền truy cập. Mã trên Google khớp kho mã. Phiên bản quay lại là 137. Chưa thử lưu trữ tệp thật vì thao tác đó xóa kết quả của mẻ.

- [x] Chạy kiểm tra kiểu, build, unit test, kiểm thử Rules và API trên emulator với dữ liệu mô phỏng. Bổ sung ca dữ liệu nhiều trang, thiếu trường cũ và thay đổi đồng thời. **→** Xem kết quả lượt cuối bên dưới.
- [x] Chạy xuyên suốt luồng cấp chuẩn → sử dụng → hoàn → xem lịch sử → thống kê. Đối chiếu tồn và nhật ký từng bước. **→** [Kiểm thử xuyên suốt](../src/app/core/services/lifecycle.emulator.test.ts) với Rules thật. Phát hiện và sửa lỗi: chuẩn thiếu số CAS, hãng hoặc số lô không ghi sử dụng được.
- [x] Chạy luồng tạo mẻ → checklist → nhập kết quả → duyệt → phát hành → in lại → truy xuất → thu hồi. Kiểm tra cả mẻ gộp, phiên bản cũ và thay đổi ngày. **→** Cùng bài kiểm thử, gồm đổi ngày, hai phiên bản, in lại phiếu cũ, QR và thu hồi. Mẻ gộp ở kiểm thử M14. Mẻ đã nhập kết quả thì không thu hồi được, đúng quy tắc hiện hành.
- [ ] Kiểm tra máy tính, điện thoại và PWA với các vai trò hiện có. Mở nhiều tab, đổi tài khoản, thu hồi quyền khi đang tải, thử lại sau mất mạng. **→** Chrome đã đạt: đăng nhập hai chế độ, đổi tài khoản, thu hồi quyền, hai tab, in, xuất Excel và [QR trên khung điện thoại](../scripts/gd6-browser.cjs). Còn thử trên điện thoại thật và PWA đã cài.
- [x] Mô phỏng GAS hết thời gian, Drive từ chối quyền, checksum sai, mất một phần dữ liệu và IndexedDB hỏng. Xác nhận không ghi trùng, không lộ dữ liệu và không dùng bản cũ cho giao dịch. **→** GAS hết thời gian không tạo phiên bản, thử lại dùng đúng yêu cầu PDF cũ. Drive từ chối quyền, tệp hỏng, tải thiếu và IndexedDB hỏng đã có trong bộ kiểm thử Drive, QC và DeltaSync.
- [x] Diễn tập tắt từng đường đọc mới độc lập. Kiểm tra phiên bản cũ vẫn đọc được dữ liệu mới và restore thử không phát sinh gửi lại thông báo hoặc job. **→** Ba công tắc bật tắt độc lập, mặc định tắt. Emulator GĐ4 chạy cùng dãy phiên bản khi tắt và bật. Bản này không thêm trường dữ liệu nên bản cũ vẫn đọc được. Khôi phục (đọc mã, chưa diễn tập) không gọi API gửi thông báo và loại hẳn hàng đợi QC, tác vụ xuất bản cùng mã thiết bị nhận thông báo.
- [x] Trước mỗi lần phát hành, xác định bản quay lại, thay đổi schema, thứ tự triển khai và các cờ liên quan. Đưa bộ đọc tương thích lên trước bộ ghi, chỉ mở từng nhóm sau khi kiểm thử đạt. **→** Bản quay lại v26.12.24-b02. Không đổi schema. Ba công tắc GĐ4 tắt khi phát hành, mở từng cái sau.
- [ ] Nếu sai quyền, sai tồn, sai số liệu hoặc sai phiên bản, dừng mở rộng, tắt phần thay đổi, giữ dữ liệu và tác vụ đang chờ, đối chiếu nguồn chính thức rồi kiểm thử lại.
- [ ] Chốt đợt sau khi các ca liên quan đều đạt, đã thử quay lại và không còn lỗi nghiệp vụ chưa xử lý. Giữ dữ liệu gốc, không tự chuyển sang phát triển module mới.

**Kết quả lượt cuối** — 141/150 mục tính đến 25/12/2026. Số liệu kiểm thử dưới đây là của v26.12.24-b03, đã phát hành. `npm test` 1.858 lượt đạt, 0 lỗi, 1 ca bỏ qua có từ trước. Trong đó Rules, API và luồng xuyên suốt 125 ca. Quy trình thông báo 16 ca. Lint không lỗi, còn một cảnh báo cũ. Kiểu ứng dụng, kiểu API, build, kiểm tra bố cục, bốn bài Chrome và emulator GĐ2 đến GĐ5 đều đạt. Chưa thử trên dữ liệu và thiết bị thật.
