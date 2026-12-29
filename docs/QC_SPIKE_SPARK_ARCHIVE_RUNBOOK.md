# Sổ tay vận hành kho lịch sử QC Spike (Firebase Spark + Drive + IndexedDB)

Tài liệu áp dụng cho quản trị viên LIMS vận hành kho lịch sử QC Spike (`QC-SPIKE-SPARK-ARCHIVE`). Toàn bộ cờ tính năng mặc định **TẮT** cho đến khi hoàn tất các cổng nghiệm thu SG0–SG4.

## 1. Biến môi trường, thư mục Drive và chính sách đã chốt (SPK-03 / SPK-04)

| Biến / Cấu hình | Vai trò | Trạng thái & Lưu ý an toàn |
|---|---|---|
| `LIMS_QC_SPIKE_DRIVE_FOLDER_ID` | Thư mục gốc riêng trên Google Drive (`LIMS_QC_SPIKE_ARCHIVE`, ID `1ma3Xd3bJoD55pVO46psiKaUDXksBEqwV`) | **Đã lưu** lên Vercel `nafiqpm6` (Production, Config). Nằm ngang hàng tách biệt hoàn toàn khỏi `LIMS_BACKUPS`; ACL chỉ riêng `chuannafi6@gmail.com` (0 chia sẻ ngoài). |
| `LIMS_QC_SPIKE_BACKUP_COPY_FOLDER_ID` | Thư mục bản sao phục hồi (`LIMS_QC_SPIKE_RECOVERY_BACKUP`, ID `142Fdm3yDMTIspRNBREzIXM4ZlP3UrPjf`) cho diễn tập restore (SPK-25) | **Đã lưu** lên Vercel `nafiqpm6` (Production, Config); ACL chỉ riêng `chuannafi6@gmail.com` (chủ hệ thống chọn vận hành trực tiếp trên tài khoản này, không tạo tài khoản phụ). |
| `LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN` | OAuth refresh token riêng cho server API / worker QC Spike | **Cần chủ hệ thống cấp 1 lần** (xem mục 1.2 bên dưới) và lưu dạng Secret trên Vercel; thu hồi ngay khi nghi ngờ lộ. |
| `LIMS_QC_SPIKE_CRON_SECRET` | Secret cho lịch đồng bộ định kỳ (tùy chọn) | Không gửi qua query string, không ghi vào log. |
| `artifacts/{appId}/config/system`: `qcSpikeArchiveCapture` | Bật/tắt capture outbox nguyên tử trên client | Mặc định `false`. Có thể thử nghiệm theo từng UID bằng `qcSpikeArchiveCanaryUids`. |
| `artifacts/{appId}/config/system`: `qcSpikeArchiveRead` | Bật/tắt giao diện `/qc-spike` đọc cache-first | Mặc định `false`. Chỉ bật sau khi backfill + shadow parity đạt SG4. |

### 1.1. Chính sách lưu trữ, RPO/RTO và ngân sách Spark đã ký duyệt (`SPK-04`, 18/12/2026)

- **Lưu trữ (Retention):** Giữ 100% lịch sử và chuỗi revision đã capture (không tự động xóa hủy dữ liệu QC); sau compaction luôn giữ tối thiểu **2 generation snapshot** đã xác minh kèm danh sách `retainedManifests`.
- **Mục tiêu phục hồi (tạm tính, kiểm chứng theo diễn tập thực tế):** `RPO ≤ 24 giờ` cho bản sao độc lập; `RTO ≤ 4 giờ` cho bộ dữ liệu chuẩn.
- **Ngân sách Firestore Spark khởi điểm (múi giờ `America/Los_Angeles`):**
  - Backfill: tối đa **2.000 lượt đọc/ngày** (chỉ chạy khi còn headroom thực tế của hệ thống LIMS).
  - Worker đồng bộ thường: tối đa **500 lượt đọc + 500 lượt ghi/ngày**.
  - Đổi bộ lọc / xem lịch sử trên `/qc-spike` (khi bật cache-first): **0 lượt đọc lịch sử Firestore**.

### 1.2. Kết nối Google Drive cho kho QC Spike (1 chạm — khuyến nghị)

Cách nhanh nhất (không cần chỉnh Google Cloud Console hay Vercel Dashboard):

1. Mở màn hình **Theo dõi QC Spike** (`/#/qc-spike`) bằng tài khoản **Quản trị viên (Manager)**.
2. Bấm nút **Kết nối Google Drive kho QC Spike** trong khung quản trị ở đầu trang.
3. Chọn đúng tài khoản **`chuannafi6@gmail.com`** (chủ sở hữu thư mục `LIMS_QC_SPIKE_ARCHIVE`) và bấm chấp thuận.
4. Hệ thống tự động xác minh quyền ghi + quyền riêng tư (0 chia sẻ ngoài) trên thư mục `LIMS_QC_SPIKE_ARCHIVE`, mã hóa token bằng AES-256-GCM và lưu vào tài liệu chỉ-server `artifacts/{appId}/qc_spike_sync/oauth_credentials` (`allow read, write: if false`).

*(Tùy chọn nâng cao: nếu muốn ghi đè bằng biến môi trường Vercel, vẫn có thể cấu hình `LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN` trên Vercel — hệ thống sẽ ưu tiên biến môi trường khi có mặt).*

### 1.3. Dự phòng: lấy `LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN` thủ công qua OAuth Playground

Vì kho `LIMS_QC_SPIKE_ARCHIVE` thuộc tài khoản riêng tư `chuannafi6@gmail.com` nhưng cần phục vụ tất cả kiểm nghiệm viên có quyền SOP qua `/api/qc-spike/*`, server Vercel cần 1 refresh token riêng của `chuannafi6@gmail.com` gắn với chính `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` của LIMS:

1. **Xác định scope phù hợp:**
   - **Cách A (Khuyến nghị — dùng trực tiếp 2 thư mục đã tạo sẵn ở trên):** Chọn scope `https://www.googleapis.com/auth/drive`. *(Lý do: vì 2 thư mục được tạo ngoài OAuth Client ID của LIMS, scope hẹp `drive.file` sẽ không nhìn thấy thư mục có sẵn và trả lỗi 404. Mã nguồn `storage.ts` đã khóa chặt mọi thao tác trong `LIMS_QC_SPIKE_DRIVE_FOLDER_ID` và kiểm tra ACL riêng tư sau mỗi lần ghi).*
   - **Cách B (Tối giản quyền tuyệt đối với `drive.file`):** Chọn scope `https://www.googleapis.com/auth/drive.file`, sau đó dùng chính access token vừa cấp tạo 2 thư mục mới bằng API và cập nhật lại `LIMS_QC_SPIKE_DRIVE_FOLDER_ID` & `LIMS_QC_SPIKE_BACKUP_COPY_FOLDER_ID` trên Vercel.
2. **Tạo refresh token an toàn bằng Google OAuth 2.0 Playground:**
   - Mở Google Cloud Console → `APIs & Services → Credentials` → mở OAuth Client đang dùng cho `GOOGLE_OAUTH_CLIENT_ID`, tạm thêm Redirect URI `https://developers.google.com/oauthplayground` (có thể gỡ ngay sau khi lấy xong).
   - Mở `https://developers.google.com/oauthplayground/`, bấm biểu tượng bánh răng (**OAuth 2.0 configuration**) → bật **Use your own OAuth credentials**, nhập `GOOGLE_OAUTH_CLIENT_ID` và `GOOGLE_OAUTH_CLIENT_SECRET`, đảm bảo `Access type = Offline` và `Force prompt = Consent screen`.
   - Tại Step 1 nhập scope đã chọn ở bước 1 → bấm **Authorize APIs** → đăng nhập đúng tài khoản **`chuannafi6@gmail.com`** và chấp thuận.
   - Tại Step 2 bấm **Exchange authorization code for tokens** → sao chép duy nhất giá trị **`Refresh token`** (không lưu ra file trong repo, không chụp màn hình gửi công khai).
3. **Lưu lên Vercel dưới dạng Secret:**
   - Mở Vercel Dashboard → Project `nafiqpm6` → `Settings → Environment Variables` → thêm `LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN` (chọn **Production** và bật **Sensitive/Secret**), hoặc chạy lệnh trên máy quản trị (nhập trực tiếp qua prompt, không gõ token vào shell history):
     ```powershell
     npx vercel env add LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN production --sensitive --project nafiqpm6 --scope babypusscts-projects
     ```
   - *(Tùy chọn)* Nếu muốn bảo vệ endpoint cron đồng bộ riêng, tạo thêm 1 chuỗi ngẫu nhiên 32 byte lưu vào `LIMS_QC_SPIKE_CRON_SECRET` (Production, Sensitive).
   - Sau khi lưu xong, vào Google Cloud Console gỡ bỏ Redirect URI tạm `https://developers.google.com/oauthplayground`.

## 2. Kiểm tra hàng ngày và xử lý sự cố

### 2.0. Đồng bộ tự động mỗi đêm
- Vercel Cron gọi `GET /api/qc-spike?operation=nightly` khoảng 02:00–03:00 giờ Việt Nam, xác thực bằng `CRON_SECRET`. Mỗi đêm đồng bộ tối đa 3 đợt × 50 event; phần dư để đêm sau.
- Khi kho có từ 20 delta segment trở lên, lượt chạy này tự gộp phân đoạn như mục 2.4.
- Chạy tay ngay: `npx vercel crons run "/api/qc-spike?operation=nightly"`. Kết quả nằm trong log `[QcSpike] Nightly sync`.

### 2.1. Kiểm tra trạng thái hàng đợi và generation
- Gọi `GET /api/qc-spike/status` (với Firebase ID token của quản lý) để xem `pointer.generation`, `pointer.complete`, `pointer.publishedAt` và `pendingSampleCount`.
- Nếu `pendingSampleCount` tăng liên tục hoặc tuổi event vượt ngưỡng SLA:
  1. Kiểm tra `artifacts/{appId}/qc_spike_sync/control`: xem lease có bị kẹt không (lease tự hết hạn sau 60 giây, worker kế tiếp sẽ tự chiếm lại bằng fencing token tăng dần).
  2. Kiểm tra `artifacts/{appId}/qc_spike_sync/budget_YYYY-MM-DD` (theo múi giờ Pacific Time — `America/Los_Angeles` của Firestore Spark): nếu `reserved` chạm `cap`, chờ chu kỳ ngày mới hoặc điều chỉnh cap sau khi kiểm tra headroom thực trên Firebase Console.
  3. Chạy đồng bộ thủ công: `POST /api/qc-spike/sync`.

### 2.2. Xử lý event bị cách ly (`QUARANTINED`) hoặc `GAP`
- Event sai hash/schema hoặc mâu thuẫn không tự giải được sẽ chuyển sang `status = 'QUARANTINED'` kèm `quarantineReason`; worker không retry vô hạn và vẫn giữ generation cũ phục vụ ổn định.
- Khi phát hiện drift (ví dụ sau thao tác `backup-restore` chạm `requests` hoặc `results_details`):
  ```bash
  npx tsx scripts/qc-spike-reconcile.ts --project=lims-cloud-by-otada --confirm-project=lims-cloud-by-otada --env=production --partition=2026-12 --max-docs=150
  ```

### 2.3. Backfill có checkpoint và dry-run
- Luôn chạy `--dry-run` (mặc định) trước để đo số mẻ, số lượt đọc detail và danh mục lỗi:
  ```bash
  npx tsx scripts/qc-spike-backfill.ts --project=lims-cloud-by-otada --app-id=lims-cloud-fixed --env=production --page-size=100
  ```
- Chạy thật từng đợt nhỏ có giới hạn reads và resume đúng `--resume=<runId>`:
  ```bash
  npx tsx scripts/qc-spike-backfill.ts --project=lims-cloud-by-otada --confirm-project=lims-cloud-by-otada --env=production --live --resume=<runId> --max-reads=2000
  ```
- Nếu còn mẻ `MISSING_DETAIL` / `ERROR` / `UNSUPPORTED_SOP`, manifest tự đánh dấu `complete: false` (`PARTIAL`) và khóa tính đường cơ sở Shewhart cho tới khi xử lý hết hoặc khoanh vùng rõ.

### 2.4. Gộp phân đoạn (Compaction) và kiểm thử Restore độc lập
- Gộp delta segments định kỳ qua `POST /api/qc-spike/compact`: tạo snapshot generation mới sạch, giữ nguyên 100% `revisionShards` và giữ tối thiểu các manifest trước đó trong `retainedManifests`. Không xóa blob còn được tham chiếu bởi bất kỳ generation nào đang giữ.
- Diễn tập restore hàng quý và trước mọi nâng cấp schema:
  ```bash
  npx tsx scripts/qc-spike-restore-verify.ts --project=lims-cloud-by-otada --app-id=lims-cloud-fixed --env=production --target-folder=142Fdm3yDMTIspRNBREzIXM4ZlP3UrPjf
  ```
- Ghi nhận `rtoMeasuredMs`, `recordCount`, `revisionCount`, `errors` vào biên bản vận hành.

### 2.5. Lỗi Drive OAuth (401/403)
- Tạo lại refresh token OAuth từ tài khoản đơn vị được cấp phép, cập nhật `LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN` trên Vercel Environment Variables, xác minh ACL thư mục không có quyền `anyone`/`domain`, rồi chạy lại `POST /api/qc-spike/sync`. Trong thời gian gián đoạn Drive, nghiệp vụ lưu kết quả và xuất Report không bị ảnh hưởng.

## 3. Rollback khẩn cấp

1. **Lỗi đọc giao diện / cache:** đặt `qcSpikeArchiveRead = false` trong `config/system`. Giao diện `/qc-spike` quay về luồng cũ mà không xóa dữ liệu kho chung, không xóa outbox và không thay đổi baseline.
2. **Lỗi capture ảnh hưởng luồng lưu:** đặt `qcSpikeArchiveCapture = false` (và xóa UID trong `qcSpikeArchiveCanaryUids`). Ghi nhận mốc thời gian tắt capture là khoảng gap; sau khi khắc phục lỗi, chạy `scripts/qc-spike-reconcile.ts` theo từng phân vùng tháng bị ảnh hưởng để bù dữ liệu.
3. **Không xóa collection `qc_spike_outbox`, `qc_spike_baselines` hoặc tệp Drive để rollback.**
