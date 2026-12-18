# QC Spike — Kế hoạch triển khai toàn diện kho lịch sử trên Firebase Spark

| Thuộc tính | Nội dung |
|---|---|
| Mã kế hoạch | QC-SPIKE-SPARK-ARCHIVE |
| Phiên bản | 1.0 — 17/12/2026 |
| Trạng thái | Đặc tả triển khai, chưa thay đổi runtime |
| Kế hoạch mẹ | [QC_SHEWHART_IMPLEMENTATION_PLAN.md](QC_SHEWHART_IMPLEMENTATION_PLAN.md) |
| Phạm vi | /qc-spike, toàn bộ SOP có QC_SPIKE theo mapping hiện hành |
| Ràng buộc | Spark, không bắt buộc bật billing, giữ nghiệp vụ và baseline hiện hành |

## 1. Quyết định kiến trúc và phạm vi

Mục tiêu là tích lũy lịch sử qua nhiều năm, mở module nhanh, tra cứu mọi mẻ và phiên bản đã lưu trong phạm vi kiểm kê, lọc và dựng biểu đồ mà không truy vấn lại từng hồ sơ nguồn. Mở máy mới hoặc mất cache phải phục hồi từ kho chung. Dữ liệu cần có khả năng xuất và kiểm chứng độc lập.

- Firestore là nguồn dữ liệu nghiệp vụ chính, baseline chung và nhật ký thay đổi có thể phát lại.
- Google Drive là kho lịch sử QC dùng chung, gồm snapshot và segment JSON nén, manifest, revision và bản sao độc lập. Tách hoàn toàn khỏi thư mục/chính sách retention của backup hiện có.
- IndexedDB là cơ sở dữ liệu đọc của Angular. Bộ lọc, biểu đồ và bảng lịch sử chạy cục bộ.
- API hiện có trên Vercel là nơi xác thực, phân quyền, đồng bộ, phát hành manifest và cung cấp tệp. Tái sử dụng OAuth/backup helper sau khi đánh giá, không dùng chung quyền một cách mặc định.
- Google Sheets, CSV, XLSX phục vụ kiểm tra và xuất theo yêu cầu. Không dùng spreadsheet sửa được như nguồn duy nhất cho lịch sử hoặc baseline.
- Firestore block có thể làm kho tạm nếu Drive chưa khả dụng và ngân sách dung lượng cho phép. Phải dùng cùng schema và giao diện repository, có thời hạn thoát khỏi phương án tạm.
- Không nâng Blaze, không bắt buộc Cloud Functions, Firebase Storage, managed export/PITR hay VPS trả phí. Không mở rộng QC_BLANK, QC_FINAL, QC_CHECK_SAMPLE, mẫu khách hàng, QC_SPIKE_n chưa xác minh. Không chặn lưu, Report hoặc đổi quyền nghiệp vụ, không nâng SIMULATION thành chính thức.

**Điều kiện khả thi:** 100% lịch sử có thể truy xuất chỉ trong phạm vi nguồn thực sự còn tồn tại hoặc đã được capture, đối chiếu và sao lưu. Không thể phục hồi phiên bản đã bị ghi đè/xóa trước lúc triển khai nếu không có backup trước đó. Phải công bố rõ khoảng trống này, không báo đủ 100% nếu chưa kiểm chứng.

## 2. Hiện trạng và hợp đồng phải giữ

| Thành phần | Hiện trạng đã đọc trong repo | Thay đổi dự kiến |
|---|---|---|
| spike-monitor.component.ts | Tổng hợp mới tăng refresh, gọi history.load với refresh; tối đa 4 trang/lượt | Điều phối repository cache-first và sync delta |
| request-history-page.service.ts, request-history-page.ts | Cache RAM 5 phút, tối đa 8 range; truy vấn theo các dạng ngày, 24 docs/trang/dạng | Không dùng để dựng QC mỗi lần; giữ cho các module khác |
| spike-history.component.ts | Map RAM, xóa khi refresh; 4 worker đọc từng mẻ | Lấy snapshot IndexedDB, giữ chart/baseline engine |
| spike-reader.service.ts | getDraft(run.id) rồi savedSpike | Giữ đường đối chiếu nguồn; dùng riêng cho drill-down/backfill |
| result.service.ts | getDraft đọc metadata/detail; saveDraft và publication transaction có nhiều đường ghi | Capture thay đổi QC từ luồng ghi nguồn, không ghi đè kết quả |
| adapters/results-spike.ts, engine/spike-history.ts | savedSpike, eligibleRun, groupHistory, referencePoints, chartHistory | Làm chuẩn đối chiếu, tái sử dụng adapter thuần |
| spike-baseline.store.ts | SHA-256 của 20 điểm thật và version transaction | Giữ khóa, công thức, quyền và xung đột |
| core/services/delta-indexeddb.ts | Hạ tầng cache tăng dần sẵn có | Đánh giá tái sử dụng; kho riêng, phân vùng quyền |
| api/backup.ts, api/_lib/firestore-backup.ts, api/google/drive/download.ts | Cơ chế backup/OAuth/Drive đã có | Tái sử dụng helper an toàn, namespace và retention riêng |
| firestore.rules, firestore.indexes.json | Quyền canUseSopWorkspace, baseline riêng, index nghiệp vụ | Bổ sung quyền tối thiểu và index cho queue, kiểm thử emulator |

Không thay đổi key nhóm hiện hữu gồm SOP, phiên bản, config key, form, tên Spike, biến thể Chloroform, context và chỉ tiêu. Giữ sắp xếp ngày rồi ID, giá trị 0, ND/KPH, null, thiếu cột và xung đột legacy. Mẻ completed, ngày hợp lệ, không deleted, không master/child/gộp mới đủ điều kiện theo eligibleRun. Lưu lý do không đủ điều kiện cho kiểm kê, không đưa vào biểu đồ.

## 3. Hạn mức và ngân sách Spark

Đối chiếu tài liệu chính thức ngày 17/12/2026. Firestore Standard miễn phí 50.000 document reads/ngày, 20.000 writes/ngày, 20.000 deletes/ngày, 1 GiB lưu trữ và giới hạn 1 MiB/document. Hạn mức dùng chung với các module LIMS và được đặt lại khoảng nửa đêm Pacific Time. Chi phí đọc rule dependencies, index entries khi áp dụng, giao dịch retry, listener reconnect, truy vấn rỗng và quyền phải được tính riêng. Không dùng số lượt gọi SDK làm số lượt reads tính phí.

| Hoạt động | Ngân sách khởi điểm đề xuất | Cách đo |
|---|---|---|
| Đọc lịch sử khi đổi bộ lọc | 0 Firestore history reads | Telemetry + kiểm thử network |
| Mở lại với cache còn hạn | 0 history reads; tối đa một kiểm tra manifest sau TTL | Tách manifest, quyền và baseline |
| Máy mới | Không quét requests/results_details | Tải file kho chung theo scope |
| Backfill | 2.000–5.000 document reads/ngày tối đa, chỉ khi còn headroom | Budget reservation, usage console, đếm thao tác |
| Sync thường | Theo lượng event thực, bắt đầu cap 500 reads và 500 writes/ngày cho worker; điều chỉnh sau đo | Queue reads/acks, lease, source reads, retry |
| Kiểm kê toàn nguồn | Chỉ admin, có checkpoint và ngân sách riêng | Không chạy tự động khi mở module |
| Dung lượng queue | Cảnh báo theo tuổi event và bytes; không xóa event chưa xác nhận | Log + console |

Các cap là giới hạn ứng dụng đề xuất, không phải quota do Firebase tự phân bổ. Đo 7–14 ngày usage LIMS trước khi mở backfill; bảo lưu headroom cho nhập/trả kết quả và các module khác. Ví dụ ngưỡng cảnh báo dự kiến 70%, dừng công việc nền ở 85% quota reads hoặc writes, tính theo usage đã xác nhận và khoản dự phòng. Nếu usage global không thể lấy đáng tin cậy hoặc trễ, giảm cap và yêu cầu ngân sách quản trị, không giả định monitor client quan sát được toàn database. Dùng ledger ngày theo timezone quota, reservation chống chạy đồng thời, giới hạn page, retry, thời gian chạy; 429/RESOURCE_EXHAUSTED dừng có checkpoint, không retry vòng lặp.

Ví dụ minh họa, N = 2.000 mẻ xuất hiện ở ba dạng ngày, tổng hợp cũ có thể cần 3N + 2N = 10.000 document reads từ server. Kho Drive không đọc N hồ sơ khi xem; chi phí thường chỉ còn manifest/quyền/baseline và event mới. Nếu dùng block chứa 100 mẻ đã đo kích thước, cold load khoảng 20 blocks + manifest. Không cam kết các con số này là billing production. Mục tiêu nghiệm thu giảm ít nhất 95% reads lịch sử trên cùng workload sau backfill.

Drive REST API có Standard Tier mặc định, quota theo loại request và thay đổi chính sách từ 01/04/2027. Duy trì chế độ không billing bắt buộc, xác minh quota, dung lượng tài khoản, tài khoản sở hữu và chi phí trước khi bật; không nhầm quota MCP với REST. Sheets API có quota 300 read và 300 write requests/phút/project, 60 mỗi loại/phút/user/project theo tài liệu hiện hành. Vercel Hobby cron tối đa một lần/ngày theo tài liệu hiện hành; phải xác nhận plan và điều kiện sử dụng của deployment LIMS, không tự thêm cron tần suất 5 phút. Sync sau commit theo cơ chế gộp và admin sync là đường không phụ thuộc cron. Nếu bất kỳ dịch vụ nào cần trả phí, dừng kích hoạt dịch vụ đó, giữ dữ liệu và báo rõ để chọn phương án miễn phí phù hợp.

Nguồn:

- https://firebase.google.com/docs/firestore/quotas
- https://firebase.google.com/docs/firestore/pricing
- https://developers.google.com/workspace/drive/api/guides/quotas
- https://developers.google.com/workspace/guides/quota-usage-tiers
- https://developers.google.com/workspace/guides/quota-pricing
- https://developers.google.com/workspace/sheets/api/limits
- https://vercel.com/changelog/cron-jobs-now-support-100-per-project-on-every-plan
- https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria

## 4. Luồng và mô hình dữ liệu

```text
Commit nguồn Firestore ──► outbox QC (cùng commit)
                                │
Backfill có checkpoint ──► worker sync / reconcile
                                │
              Drive immutable snapshot + delta + revision
                                │
                 manifest pointer (CAS, generation)
                                │
                 API xác thực + tải phần thay đổi
                                │
          IndexedDB (generation đã kiểm chứng) ──► QC Spike UI
                         │
                         └──► export / truy vết nguồn
```

### 4.1. Record chuẩn hóa

Tên TypeScript dưới đây là đề xuất, cần điều chỉnh theo model thật; tất cả ID phải có app scope. Lưu tối thiểu đủ tái dựng kết quả hiện tại và nguồn QC cần thiết, không sao chép cả lưới mẫu.

| Nhóm | Trường tối thiểu |
|---|---|
| Định danh | appId, requestId, batchCode, sourcePath/reference, schemaVersion |
| Nguồn | status, analysisDate, sopId, sopName, sopVersion, merge/deleted flags, form, configKey, spikeName, matrixVariant, context |
| Dữ liệu QC | rawQcSpikeFields được allowlist, analyteId, sourceColumn, rawValue typed, normalized finite value hoặc null, reason, unit/level/matrix nếu có căn cứ |
| Provenance | sourceRevision gốc, qcRevision/contentHash, sourceUpdateTime server nếu xác minh được, capturedAt, mappingVersion |
| Kiểm kê | ELIGIBLE / INELIGIBLE / NO_SPIKE / UNSUPPORTED_SOP / MISSING_DETAIL / ERROR / DELETED, reasonCode, verifiedAt, source availability |
| Revision | eventId, previousRevision hoặc null, operation, producer, occurredAt, revision ordinal nếu cần |

Kiểm tra runtime schema, size, kiểu timestamp, null/undefined và số hữu hạn. Lưu raw và normalized độc lập. Không tự lấp unit/matrix/level, không biến dữ liệu kiểm duyệt thành 0. Stable key của bản hiện hành là (appId, requestId); stable key revision là (requestId, revision). Series ID dùng đúng tuple hiện hành. Canonical serialization được định nghĩa rõ key sorting, timestamp, kiểu số và UTF-8 trước SHA-256. Không dùng hash client làm bằng chứng nguồn xác thực. Bỏ fallback Date.now/new Date của getDraft khỏi cơ chế revision, phát hiện thiếu revision và đối chiếu nguồn. Revision phải đổi khi thay đổi QC-relevant content, kể cả ngày, trạng thái hoặc nhóm SOP; thay đổi dữ liệu không liên quan không gây revision QC mới.

**Tương thích baseline:** giữ sourceRevision hiện tại cho 20 điểm đã có nếu nó thực sự hợp lệ và dữ liệu không đổi. qcRevision mới dùng đồng bộ riêng. Trước chuyển đổi, đối chiếu sharedSource hash cũ/mới trên cùng 20 điểm. Không tạo khóa baseline mới hàng loạt chỉ vì migrate; nếu cần sửa revision thiếu tin cậy, lập mapping/kiểm tra, hiển thị baseline cũ dưới dạng lịch sử và yêu cầu lưu rõ ràng cho khóa mới. Không tự chuyển chỉnh sửa giữa hai khóa.

### 4.2. Namespace Firestore đề xuất

| Path dưới artifacts/{appId} | Vai trò |
|---|---|
| qc_spike_baselines/{key} | Collection hiện có, không đổi hợp đồng |
| qc_spike_outbox/{eventId} | Payload tối thiểu của một thay đổi QC, bất biến về nội dung |
| qc_spike_sync/control | Lease, fencing token, budget/cursor hoặc tham chiếu ledger |
| qc_spike_sync/manifest | Pointer generation, file ID, manifest hash, verified coverage, publishedAt |
| qc_spike_sync_runs/{runId} | Audit gọn, checkpoint backfill, trạng thái và counter |
| qc_spike_blocks/{blockId} | Chỉ dùng nếu lựa chọn staging kho tạm Firestore |

Tên là proposal, không tạo collection trong đợt tài liệu. Event ID ổn định theo operation/revision, payload tối thiểu không chứa PII ngoài trường thực sự cần. Trạng thái delivery có thể tách khỏi payload hoặc chỉ server sửa trường ack. Chỉ index trường query (trạng thái, thứ tự ổn định, partition cần thiết); exempt payload/hash lớn khi không query. Đo kích thước trước commit. Không dùng TTL deletion tính phí làm dependency; dọn event đã ack theo ngân sách sau restore test và cửa sổ replay.

### 4.3. Drive

```text
QC-SPIKE/<environment>/<appId>/<permission-scope>/
  manifests/g00000001.json
  snapshots/2026/2026-12-part0001.json.gz
  changes/2026/segment-<unique-id>.json.gz
  revisions/2026/part-<unique-id>.json.gz
  inventory/...
  recovery/...
```

Manifest phiên bản gồm generation, previousGeneration, schemaVersion, mappingVersion, createdAt, scope, source watermark/coverage theo phân vùng, inventory counters, unresolved errors, danh sách tệp (Drive file ID, partition, loại, compressedBytes, uncompressedBytes, count, SHA-256 byte nén, optional canonical data hash), revision index và trạng thái completeness. Mỗi generation tham chiếu tệp bất biến; không sửa trực tiếp file đã công bố. Partition tháng theo ngày phân tích, có partition không ngày cho inventory; segment change chứa cả upsert và tombstone, oldPartition/newPartition. Kích thước shard ban đầu 1–4 MiB nén, phải đo giới hạn response/runtime Vercel và bộ nhớ trình duyệt; chia nhỏ trước khi vượt. Với Firestore tạm, đặt soft cap 500–700 KiB/document và đo cả overhead, giới hạn 1 MiB.

Chỉ công bố pointer Firestore sau upload, đọc lại/kiểm tra hash, count, schema và completeness. Pointer compare-and-set theo generation + fencing token; worker cũ không thể ghi đè pointer mới. Tệp upload thất bại hoặc chưa được tham chiếu không được phục vụ, chỉ đưa vào danh sách orphan để dọn an toàn. Compaction thay snapshot + delta bằng snapshot mới, giữ revision archive, manifest cũ và tham chiếu restore cần thiết. Không xóa blob còn được tham chiếu bởi bất kỳ generation giữ lại. Không dùng tên file để xác định identity vì Drive cho phép tên trùng.

### 4.4. IndexedDB

Object stores đề xuất gồm manifests/generations, runs, revisions index, inventory, syncState, partitions và staging. Index theo scope, requestId, analysisDate, sopId, seriesKey, partition. Giữ generation đã commit; download/verify vào staging, activate bằng transaction khi tất cả shard bắt buộc của phạm vi đã đủ. Tab đọc không thấy trạng thái nửa cập nhật; dùng BroadcastChannel hoặc cơ chế tương đương, không cho tab cũ commit lên generation mới hơn. Hỗ trợ schema migration hoặc rebuild cache an toàn; quota full/eviction không được xóa kho chung. Trình duyệt chỉ request persistent storage khi policy cho phép. Logout, đổi app, UID, quyền hoặc shared-device mode phải invalidate và ngăn truy xuất cache cũ. Không lưu access token hoặc secret trong DB.

## 5. Capture thay đổi từ nghiệp vụ

### 5.1. Kiểm kê write paths trước khi code

Rà mọi thao tác ghi requests và results_details, bao gồm saveDraft thường/autosave, completion, publication transaction, restore/reopen, hủy/xóa mềm/cứng, SOP reassignment, đổi ngày, merge/unmerge, admin sửa dữ liệu, import, script và API. Ghi bảng entry point → field ảnh hưởng QC → owner → kiểu commit → fixture → xử lý outbox. Kiểm tra cả đường ghi ngoài Angular. Không suy ra coverage từ chỉ một saveDraft.

### 5.2. Outbox và tính nhất quán

Với mỗi thay đổi có ảnh hưởng tới QC, dùng dữ liệu trước/sau đã được đọc trong nghiệp vụ để tạo QC payload và event trong cùng batch/transaction nguồn. Nếu các thao tác có ghi qua nhiều commit, thiết kế capture theo từng trạng thái thực tế và không coi mẻ hoàn thành cho tới khi đủ nguồn. Không thêm một getDraft vào mỗi autosave. Không tạo event cho heartbeat, lock, lần mở module hoặc thay đổi Report không ảnh hưởng QC. Với chuyển completed→draft, xóa, gộp hoặc sai mapping, phát tombstone/replace snapshot để loại điểm hiện hành, giữ revision lịch sử. Nếu xóa cứng, phải capture snapshot QC trước khi xóa trong cùng thao tác hoặc có đường backup/recovery đã kiểm chứng. Khi xóa cột Spike, thay toàn bộ record, không merge để lại ô cũ.

Không cho lỗi Drive, cron, worker hoặc hết quota đồng bộ chặn nghiệp vụ đã commit. Outbox cùng commit là cơ chế nhất quán và có thể làm thao tác ghi thất bại nếu rules/schema sai hoặc hết quota Firestore; không được triển khai nếu chưa kiểm thử, đo overhead và có rollback. Không tách outbox thành fire-and-forget rồi tuyên bố không mất event. Với đường ghi không thể bổ sung atomically, ghi rõ giới hạn, giữ chức năng cũ và chạy reconciliation có ngân sách; chưa được tuyên bố capture đầy đủ. Thiết kế rules kiểm tra getAfter và quyền tương ứng nếu client ghi outbox, payload tối thiểu, server phải xác minh lại nguồn khi không thể chứng minh payload khớp. Chỉ server ghi manifest/lease/ack.

Đề xuất event gồm eventId, requestId, qcRevision, operation, server timestamp, payload/hash, oldPartition, newPartition, trạng thái pending, schema version. Tính idempotent dựa trên immutable ID + revision. Không dùng analysisDate hoặc client clock làm cursor. Worker query pending theo server timestamp + document ID, xử lý late-arrival và cùng timestamp; không bỏ event pending chỉ vì nhỏ hơn cursor đã xử lý. Khi cần ordering theo mẻ, dùng phiên bản nguồn/counter được cấp trong commit hoặc kiểm chứng authoritative state để ngăn event cũ ghi đè event mới. Không dùng một counter global nóng trên mọi lần lưu.

## 6. Backfill và kiểm kê toàn bộ

1. SG0 xác minh môi trường, dự án, quyền, headroom và backup. Chạy read-only dry run lấy số mẫu, kích thước, tốc độ, coverage; không ghi production.
2. Bật capture cho thay đổi mới ở staging, sau nghiệm thu mới production. Ghi mốc bắt đầu để nhận thay đổi trong lúc quét.
3. Quét requests bằng một cursor ổn định theo document ID, các trang nhỏ, không giới hạn analysisDate khiến mẻ ngày thiếu bị bỏ sót. Chỉ đọc detail cho mẻ cần kiểm tra; với mẻ không đủ điều kiện ghi inventory. Truy vấn bổ sung kiểm tra detail orphan/metadata bất nhất theo budget riêng nếu cần. Không dùng 3 query ngày để tính tổng.
4. Với mỗi page, phân loại từng mẻ, lấy raw QC allowlist và mapped record qua savedSpike/eligibleRun. Không nhận mẻ malformed là NO_SPIKE. Lưu lỗi có requestId, loại lỗi, retry count và next action.
5. Ghi page vào shard staging, kiểm tra count/hash, rồi mới advance checkpoint. Retry page không nhân bản; dừng khi hết thời gian, mạng, quota hoặc quyền. Không giữ toàn lịch sử trong RAM.
6. Replay outbox từ mốc capture, đối chiếu cập nhật mẻ cũ, mẻ chuyển phân vùng, tạo và xóa trong lúc quét. Cursor scan không phải cursor change log.
7. Kiểm kê tổng nguồn đã quét = eligible + ineligible + no spike + unsupported + missing detail + deleted + lỗi; phân loại loại trừ lẫn nhau theo record hiện hành. Báo distinct ID, revision, số cell và điểm hợp lệ/không hợp lệ theo từng SOP/tháng. Các đợt quét có biến động không tạo snapshot point-in-time tuyệt đối; dùng capture/reconcile và mốc verification để chứng minh coverage.
8. Công bố manifest chỉ khi coverage/lỗi minh bạch. Lỗi chưa xử lý giữ trạng thái PARTIAL, không coi lịch sử đầy đủ hoặc kích hoạt baseline cho phạm vi bị ảnh hưởng. Chạy đối chiếu mẫu phân tầng và kiểm tra toàn bộ hash/count trong phạm vi test. Phục hồi phiên bản cũ từ backup chỉ khi có nguồn và được phép, ghi rõ provenance và không ghi ngược vào hồ sơ nghiệp vụ.

Checkpoint lưu runId, schema, scope, start time, last verified document ID, outbox watermark, read/write reservations, counters, shards verified, lỗi, trạng thái và thời điểm tiếp tục. Không reset checkpoint khi reload UI. Resume dùng cùng config hoặc migration có kiểm chứng. Có chế độ pause/cancel và restart có chọn lọc.

## 7. Worker đồng bộ, API và lỗi

Đề xuất endpoint dưới /api/qc-spike với operation manifest, blob, sync, status, reconcile; tên chính thức chọn theo quy ước API/router đang có. Endpoint read nhận app/scope xác minh từ token và manifest, không nhận file ID tùy ý; chỉ tải tệp nằm trong generation được quyền. Mutation admin/sync dùng role phù hợp, cron secret riêng nếu triển khai, không chấp nhận UID client thay xác thực. Validate request, giới hạn page/bytes/time, rate limit theo UID/scope, không cache public/CDN, không để Angular service worker giữ response QC nhạy cảm. Không gửi token qua query hoặc log.

Worker state machine:

```text
PENDING → CLAIMED → STAGED → VERIFIED → PUBLISHED → ACKED
             ↓           ↓          ↓
          RETRY / QUARANTINED (lỗi được ghi và tiếp tục có kiểm soát)
```

- Lấy lease có fencing token và thời hạn, chỉ một publisher cho mỗi app/scope; renew nếu cần. Worker mất lease không publish/ack.
- Đọc batch pending theo ngân sách, xác minh provenance/ordering; dedupe theo eventId và revision. Nếu payload không đủ tin cậy, đọc nguồn theo cap; source bị xóa phải dựa trên tombstone/snapshot trước xóa được kiểm chứng, không biến lỗi quyền thành delete.
- Upload segment, verify byte hash/schema/count, tạo manifest mới; dùng Firestore transaction CAS publish pointer. Ack chỉ sau publish. Nếu crash sau publish trước ack, tìm eventId đã commit trong manifest/segment index và ack idempotent, không phát revision trùng.
- 429/5xx/network retry exponential backoff + jitter với cap; lỗi auth/permission/schema/hash vào quarantine, không retry vô hạn. Giữ generation trước phục vụ; không làm mất pending.
- Sau commit nguồn, gửi tín hiệu đồng bộ gộp/debounce (best effort). Không chờ Drive trong luồng lưu. Worker có thể chạy khi admin sync, thao tác ghi kích hoạt, hoặc lịch hợp lệ với plan. Không mỗi người dùng poll queue, không tạo 1 cron/mẻ. Mục tiêu freshness trong điều kiện hoạt động là 5–15 phút nếu có cơ chế miễn phí phù hợp; nếu scheduler chỉ hằng ngày, UI hiển thị rõ last sync và hỗ trợ manual incremental sync.
- Kiểm kê reconciliation theo partition quay vòng, có budget và lịch riêng, phát hiện drift/đường ghi bỏ sót, sửa kho qua event correction có audit. Không auto scan nguồn khi client cache stale.

## 8. UI và truy xuất

Mở /qc-spike sau xác nhận session/quyền. Nếu cache đúng scope và generation, hiển thị ngay, kiểm tra manifest nền một lần theo TTL khởi điểm 5 phút, dùng ETag/conditional fetch khi phù hợp (quyền vẫn kiểm tra). Chỉ tải shard/segment mới; nếu không đổi generation không rebuild hoặc reset lựa chọn. Máy mới tải partition theo phạm vi rồi có thể tải toàn lịch sử; rõ tiến độ, retry, không quét nguồn. Các filter ngày, SOP, version, analyte và bảng/biểu đồ chạy IndexedDB; đổi filter không gọi getDraft/history.load. Hạn chế re-render Chart.js, giữ trạng thái chọn; dùng virtual scroll cho bảng lớn. Dữ liệu toàn bộ nhiều năm có thể truy xuất theo phân trang cục bộ, không bắt buộc vẽ mọi điểm cùng lúc. Không downsample khi tính thống kê.

| Thao tác | Hành vi |
|---|---|
| Tổng hợp lịch sử | Từ cache/kho chung; giữ label quen thuộc; không clear mọi cache |
| Tải tiếp | Tải partition chưa có hoặc paginate cục bộ |
| Đồng bộ | Incremental, progress và cooldown; không đọc nguồn N lần |
| Xem hồ sơ gốc | Explicit drill-down theo ID; kiểm quyền, tối đa 1 mẻ/lượt, báo thiếu nguồn |
| Xuất dữ liệu | CSV/XLSX theo filter hoặc toàn bộ đã xác minh; metadata generation, revision, invalid reason, coverage |
| Truy vết revision | Bản hiện hành và revision được cấp quyền, nguồn/capture time/hash, tombstone |
| Đối chiếu nguồn | Admin riêng, budget, checkpoint, không mặc định cho người xem |

Hiển thị trạng thái EMPTY/LOADING/PARTIAL/READY/STALE/OFFLINE/ERROR, thời điểm dữ liệu và sync cuối, coverage từ ngày nào đến ngày nào, số mẻ/điểm, lỗi/chờ sync nếu biết, generation. Phân biệt “không có Spike”, “chưa tải”, “không đủ điều kiện”, “lỗi đối chiếu” và “nguồn không còn”. Mất mạng giữ cache chỉ nếu chính sách thiết bị/quyền cho phép, báo chưa xác minh; nếu không cho phép thì khóa UI. Cache thiếu hoặc lỗi integrity không silently fallback scan Firebase. Shared device ưu tiên session-only hoặc purge.

Baseline sử dụng chính xác chartHistory/referencePoints/sharedSource hiện có; chỉ bật giới hạn khi range cần đánh giá đã tải đủ, không lỗi, đủ 20 điểm hợp lệ có revision. Giữ 20 điểm đầu theo ngày/ID, Student mô phỏng hiện hành, chỉnh tay chỉ thay baseline và dùng transaction version; đổi tập/giá trị nguồn thì khóa mới, không chuyển edits tự động. Listener baseline chỉ cho series đang mở và hủy khi đổi/thoát; đo reads riêng, không subscribe mọi series. Không đánh dấu biểu đồ chính thức.

## 9. Bảo mật, retention, restore

- API Admin SDK không chịu rules nên xác thực token, role canUseSopWorkspace tương đương thực tế, tenant/app, trạng thái tài khoản và scope cho manifest, blob, export, revision. Không coi đăng nhập là quyền đọc mọi dữ liệu. Test SOP_VIEW read, batch_run baseline write, user không quyền, token hết hạn, cross-app/scope, file ID tùy ý, quyền bị thu hồi. Chỉ admin thích hợp sync/reconcile/restore.
- Drive folder thuộc tài khoản/đơn vị được phép; không public hoặc anyone link, quyền tối thiểu, token server, rotation/revocation và log không chứa PII/secret. Nếu không thể xác minh quyền sở hữu, scope OAuth, quota và policy dữ liệu đơn vị, không bật kho production. Tách staging/production ngay từ namespace; không sao chép dữ liệu thật sang staging nếu chưa được phép.
- Lịch sử revision, inventory và bản manifest có retention theo quy định đơn vị. Trong khi chưa chốt thời hạn, không tự xóa lịch sử QC. Đề xuất giữ toàn bộ lịch sử và revision capture, snapshot compaction giữ tối thiểu hai generation đã verify cộng các checkpoint phục hồi. Giữ bản sao độc lập với quyền hoặc failure domain khác, có manifest/hash; không coi Trash/Drive version history là backup độc lập.
- Kiểm tra restore hàng quý và trước migration phá vỡ schema, phục hồi từ Drive/bản sao sang kho tách biệt; xác minh hash, schema, count, revision chain, chart/baseline parity. RPO theo event backlog và thời điểm backup, RTO theo kích thước/phần cứng thực đo; mục tiêu tạm RPO ≤ 24 giờ cho bản sao độc lập và RTO ≤ 4 giờ cho dataset chuẩn, phải nghiệm thu thực tế. Nếu thiếu nguồn/backup, ghi phạm vi không phục hồi được.
- Checksum đảm bảo byte integrity, không chứng minh đúng nguồn nếu publisher bị xâm phạm. Đối chiếu source và audit riêng. Cân nhắc encryption-at-rest theo quy định đơn vị, quản lý khóa và restore trước khi bật. Không lưu toàn bộ dữ liệu khách hàng, analyst info hay metadata không cần QC. Không dùng tệp người dùng chỉnh trực tiếp làm kho authoritative.

## 10. Đề xuất cấu trúc mã nguồn

```text
src/app/features/quality-control/
  archive/
    qc-spike-record.ts            # runtime schema, canonical hash, status
    qc-spike-projector.ts         # source → record, dùng savedSpike
    qc-spike-repository.ts        # interface range/search/revision/manifest
    qc-spike-indexeddb.ts         # cache scoped, atomic generation
    qc-spike-archive-client.ts    # authenticated API, verify, incremental
    qc-spike-sync.service.ts      # UI state, dedupe in-flight
    qc-spike-export.ts            # export + provenance
  adapters/spike-reader.service.ts # giữ drill-down
  spike-monitor.component.ts
  spike-history.component.ts
  spike-baseline.store.ts          # giữ hợp đồng baseline
api/
  qc-spike.ts
  _lib/qc-spike/                  # auth, outbox, Drive, manifest, worker, budget
scripts/
  qc-spike-backfill.ts            # dry-run, resume, budget, explicit project
  qc-spike-reconcile.ts
  qc-spike-restore-verify.ts
```

Tên và tổ chức chỉ là đề xuất. Shared projector thuần phải tái sử dụng cùng mapping ở Angular và Node, tránh hai bản logic khác nhau. Nếu API không import được Angular config, tách cấu hình thuần TypeScript được kiểm thử parity. Không thêm phụ thuộc nặng nếu native gzip/WebCrypto/IndexedDB hoặc helper sẵn có đáp ứng. Build với target Node 22 và Angular hiện tại; kiểm tra Safari/iOS, PWA, CSP, compression fallback. Đăng ký test mới vào npm test và reachability audit.

## 11. Backlog thực thi và cổng nghiệm thu

Mỗi ID bắt buộc có commit/test evidence và trạng thái. Tất cả dưới đây **chưa thực hiện**, trừ khảo sát tĩnh được ghi tại mục 2. Không đóng checkbox do chỉ viết tài liệu.

| ID | Việc triển khai | Điều kiện hoàn thành |
|---|---|---|
| SPK-01 | Inventory source, write paths và SOP | Bảng đường ghi đầy đủ; mapping parity fixture |
| SPK-02 | Đo current reads/size/latency 7–14 ngày | Báo cáo usage baseline, page cost, headroom |
| SPK-03 | Xác minh Drive/OAuth, Vercel plan, policy và quota | Có phương án không tăng phí, scope/owner được xác nhận |
| SPK-04 | Chốt scope/retention/RPO/RTO và budget | Quyết định ghi rõ và có người xác nhận |
| SPK-05 | Record/schema/canonical hash | Unit test null, zero, ND, legacy conflict, invalid, hash |
| SPK-06 | Projector dùng savedSpike/eligibleRun | Output parity mọi config, merge, deleted |
| SPK-07 | Repository và IndexedDB | Atomic generation, migration, scope, eviction tests |
| SPK-08 | Cache-first UI | 0 history reads đổi filter; không clear cache vô cớ |
| SPK-09 | Telemetry riêng | Tách history, source, baseline, auth, worker |
| SPK-10 | Capture save/completion/reopen | Atomic commit + failure regression |
| SPK-11 | Capture delete/SOP/date/merge/restore/import | Tombstone và replace, coverage matrix |
| SPK-12 | Rules/indexes | Emulator allow/deny, payload và index exemptions |
| SPK-13 | Lease/budget/retry/outbox idempotency | Concurrent publisher, cap, late event, crash tests |
| SPK-14 | Drive backend và folder riêng | Private ACL, bounded bytes, OAuth failure tests |
| SPK-15 | Immutable segments và manifest CAS | Hash/count, staged pointer, orphan handling |
| SPK-16 | API auth/manifest/blob/sync/status | Cross-scope reject, no public caching, rate limit |
| SPK-17 | Backfill dry-run/checkpoint | Resume, partial, error inventory, no full UI scan |
| SPK-18 | Replay/reconciliation | Xử lý thay đổi trong backfill, drift, old events |
| SPK-19 | Đồng bộ client delta/cold start | Máy mới tải kho, không getDraft hàng loạt |
| SPK-20 | Compaction/revision archive | Không mất revision; restore generation cũ |
| SPK-21 | UI status/coverage/revision/drill-down | Hiển thị partial/stale, explicit source reads |
| SPK-22 | CSV/XLSX và export metadata | Full/range export, count parity, chống formula injection |
| SPK-23 | Baseline compatibility | sharedSource cũ/mới parity, conflict và invalidation |
| SPK-24 | Bảo mật shared device/offline | Logout/scope change, token revoked, cache purge |
| SPK-25 | Backup độc lập và restore | Restore test, hash, RPO/RTO đo được |
| SPK-26 | Test integration và fault injection | Các tình huống mục 12 đạt |
| SPK-27 | Rollout staging và benchmark | Dataset đại diện, đọc giảm ≥95%, regression đạt |
| SPK-28 | Production capture + backfill canary | Budget gate, checkpoint, không ảnh hưởng nghiệp vụ |
| SPK-29 | Shadow parity/coverage | Đối chiếu mẻ/điểm/20 refs, giải thích mọi sai lệch |
| SPK-30 | Cutover cache-first | Feature flag, rollback không scan ngầm |
| SPK-31 | Runbook vận hành/cảnh báo | Ownership, quota, token, backlog, restore |
| SPK-32 | Nghiệm thu sau rollout | Báo cáo 7–14 ngày, không phát sinh phí, backlog và lỗi trong SLA đã chốt |

| Gate | Phạm vi | Điều kiện mở |
|---|---|---|
| SG0 | SPK-01–04 | Scope/quyền/chi phí, số đo và nguồn có căn cứ |
| SG1 | SPK-05–09, 23–24 phần liên quan | Cache parity, source revision và security test |
| SG2 | SPK-10–18 | Capture đầy đủ đường ghi đã kê, replay/crash/budget, kho riêng |
| SG3 | SPK-19–27 | End-to-end, restore, quota, staging benchmark và test hồi quy |
| SG4 | SPK-28–30 | Backfill production theo budget, shadow parity, cutover có rollback |
| SG5 | SPK-31–32 | Báo cáo vận hành, restore drill, lỗi và backlog minh bạch |

## 12. Ma trận kiểm thử

| ID | Kịch bản | Kết quả bắt buộc |
|---|---|---|
| ST01 | Dataset mọi SOP/form; zero, ND, thiếu và legacy conflict | Parity raw/normalized/series/order/invalid reason |
| ST02 | 19/20/21 điểm, S=0, same day, đổi ngày/giá trị trong 20 | Giữ engine cũ; hash mới chỉ khi identity nguồn đổi |
| ST03 | Baseline hai user sửa cùng version, offline | Version conflict, không ghi pending edits thành baseline thật |
| ST04 | 2.000/10.000/50.000 mẻ tổng hợp giả lập | Đo time/bytes/memory; filter 0 history reads, không downsample thống kê |
| ST05 | Warm cache, reload, nhiều tab, cold device, quota IndexedDB | Chỉ shard cần thiết; generation atomic; phục hồi kho chung |
| ST06 | Backfill dừng giữa page, resume cùng ID | Không mất/trùng record; checkpoint sau verified upload |
| ST07 | Mẻ cũ sửa, completed→draft→completed, xóa, đổi tháng/SOP, merge | Replace/tombstone đúng partition; giữ lịch sử revision |
| ST08 | Event đến muộn, timestamp trùng, duplicate/out-of-order | Không skip pending, không ghi đè revision mới bằng cũ |
| ST09 | Crash trước upload, sau upload, sau publish, trước ack | Pointer cũ hoặc mới nhất quán, retry idempotent |
| ST10 | Worker lease hết hạn, hai publisher, CAS conflict | Fencing ngăn stale publish/ack |
| ST11 | Drive 429/5xx/401, gzip corrupt, hash sai, manifest thiếu | Retry bounded hoặc quarantine, giữ generation trước |
| ST12 | Cạn Spark quota/worker timeout/ledger ngày đổi | Dừng job nền, resume an toàn, không auto scan |
| ST13 | Cross-app/UID/role, revoked token, shared device, arbitrary file ID | Deny; không rò cache, không public URL |
| ST14 | Compaction, backup và restore độc lập | Hash/count/revision parity; generation cũ phục hồi |
| ST15 | Xuất toàn bộ/range, Unicode, CSV formula | Đủ cột/rows, provenance, xử lý dữ liệu nguy hiểm |
| ST16 | Lỗi sync trong khi lưu và publish Report | Không chặn do Drive/API; commit capture vẫn nhất quán, nghiệp vụ hồi quy đạt |
| ST17 | Source bị xóa trước capture hoặc không có quyền | Báo gap/unknown rõ, không tuyên bố đầy đủ |
| ST18 | Thay đổi permission scope khi đang tải | Hủy generation staging, không xuất dữ liệu scope cũ |
| ST19 | Tắt flag, rollback và bật lại | Queue giữ nguyên, không ghi đè baseline, không backfill tự phát |

Test tầng unit, contract, emulator, mock Drive, integration staging, UI PWA, benchmark. Chạy npm run test:qc-shewhart, npm run test:firestore-rules, npm run test:results, npm run test:backup, npm run test:reachability-audit, typecheck app/API, build development/staging và release:verify theo quy ước repo trước production. Bổ sung test glob mới nếu hiện tại chưa bao phủ archive/API. Fixture production chỉ đọc khi được phép, tối thiểu hóa/ẩn danh dữ liệu dùng trong test.

## 13. Benchmark, giám sát và tiêu chí nghiệm thu

| Chỉ số | Mục tiêu đề xuất để xác nhận trên staging |
|---|---|
| Warm cached view | p95 ≤ 2 giây đến bảng/biểu đồ hữu dụng với dataset 2.000 mẻ; đo trên máy đại diện |
| Đổi filter | p95 ≤ 500 ms cho dataset chuẩn, 0 reads lịch sử |
| History read savings | ≥95% so với cùng workload cũ, báo riêng baseline/auth/outbox/backfill |
| Cold device | Không quét requests/details; báo time/bytes theo tốc độ mạng và dữ liệu |
| Coverage | 100% distinct source records trong phạm vi đã kiểm kê được phân loại; mọi gap công khai |
| Parity | 100% fixture và mẫu đối chiếu nghiệm thu khớp ID, giá trị, invalid, grouping, thứ tự, 20 refs |
| Sync freshness | p95 5–15 phút khi đường trigger miễn phí hỗ trợ, SLA thực tế sau xác minh scheduler |
| Integrity | 100% tệp tải và manifest được validate trước activate; 0 revision trùng/mất trong fault tests |
| Chi phí | Spark, không bắt buộc billing; không phát sinh phí mới theo kiểm tra plan/usage |

Đo tối thiểu cold, warm, filter 10 lần, reopen 5 lần, multi-user, source drill-down, backfill và sync 100 thay đổi. Đếm document reads/writes/deletes và API calls theo loại, bytes compressed/uncompressed, p50/p95, queue oldest age, last success, retry/quarantine, partial coverage, storage, checksum failures, cache hit, worker duration và nguồn số đo. Log tổng hợp, không log raw giá trị QC trừ audit đã được cấp quyền. Cảnh báo backlog tăng, sync thất bại, quota cao, thiếu backup/restore, permission invalid, manifest mismatch. Không lấy số đo localhost thay billing production.

## 14. Phát hành, chuyển đổi và rollback

1. Tạo flags tách capture, worker, archive-read và legacy comparison. Mặc định tắt production; source reader cũ giữ để drill-down, kiểm kê và đối chiếu có ngân sách.
2. Staging dùng project riêng, dữ liệu fixture, test rules và Drive scope riêng. Không deploy production từ tài liệu này.
3. Canary capture production sau SG3, xác minh quyền/rules và writes overhead; sau đó chạy backfill theo ngân sách đã chốt. Shadow comparison lấy mẫu có budget, không chạy query cũ cho mọi lần mở.
4. Cutover theo scope khi SG4 đạt. Cache-first mặc định, partial/stale rõ ràng. Nếu archive lỗi, dùng generation cuối còn hợp lệ hoặc báo không khả dụng. Legacy đọc từng hồ sơ khi yêu cầu; chế độ tổng hợp legacy chỉ admin explicit với cap.
5. Rollback tắt archive-read/worker nếu lỗi, giữ outbox, checkpoint, tệp, baseline và revision. Nếu lỗi ở capture làm ảnh hưởng lưu, tắt capture qua flag đã kiểm thử, đánh dấu khoảng gap và reconcile từ nguồn/backup sau sửa. Không xóa collection/blob để rollback. Không thay đổi Report.
6. Sau 7–14 ngày đo thực, đóng SG5 nếu đủ bằng chứng. Bàn giao hướng dẫn admin: kiểm tra queue, quota, resume, reauth Drive, verify/restore, export và cách xử lý dữ liệu thiếu. Không tự động áp retention destructive sau rollout.

## 15. Quyết định cần xác minh và nhật ký

| ID | Nội dung | Đề xuất hiện tại | Trạng thái |
|---|---|---|---|
| SD01 | Kho chung | Drive JSON.GZ + IndexedDB, Firestore outbox/baseline | Định hướng triển khai; cần SG0 |
| SD02 | Owner/quyền Drive và policy dữ liệu | Tài khoản/thư mục đơn vị, private, scope tối thiểu | Chưa xác minh |
| SD03 | Scheduler/hosting | Sync theo commit + admin; lịch hằng ngày nếu phù hợp plan | Chưa xác minh plan thực |
| SD04 | Quota/backfill/cap | 2.000–5.000 reads/ngày; bảo lưu headroom | Chưa benchmark |
| SD05 | Retention và revision trước capture | Không tự xóa; dùng backup nếu có nguồn | Chưa xác nhận thời hạn |
| SD06 | Source revision, write coverage | Audit mọi producer, giữ tương thích baseline | Chưa hoàn thiện |
| SD07 | Phạm vi quyền/offline/export | Theo SOP workspace, shared device an toàn | Chưa test |
| SD08 | RPO/RTO và SLO | Các mục tiêu tại 9/13 là tạm thời | Chưa đo |

| Ngày | Việc | Trạng thái | Bằng chứng |
|---|---|---|---|
| 17/12/2026 | PLAN-SPK-01 | Hoàn thành đặc tả tài liệu | Khảo sát mã nguồn và đối chiếu quota công khai; chưa sửa runtime |

**Tiến độ ban đầu:** 0/32 đầu việc triển khai được nghiệm thu, SG0–SG5 chưa đóng. Không khẳng định đã truy cập dữ liệu production, tạo kho Drive, chạy backfill hay đo chi phí thực tế. Các thông số cần được điều chỉnh dựa trên số liệu trước khi bật production.
