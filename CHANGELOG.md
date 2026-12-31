# 📢 Nhật Ký Cập Nhật — LIMS Cloud

Lịch sử phiên bản đầy đủ được hiển thị tại mục [/changelog trên ứng dụng](/changelog), với nội dung tập trung vào những thay đổi hữu ích cho công việc kiểm nghiệm.

## Phiên bản hiện tại: v26.12.31-b03

### v26.12.31-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Cập nhật các bản vá nhỏ và bản vá bảo mật cho thư viện nền; cách sử dụng không thay đổi.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cập nhật thư viện hiển thị trang, biểu đồ, đọc PDF, quét QR và kết nối máy chủ lên bản vá mới nhất trong cùng đời.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.31-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Khôi phục một lọ chuẩn đúng lúc người khác đang trả mã của lọ đó không còn báo lỗi nhầm.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Khôi phục chất chuẩn tự đọc lại dữ liệu mới nhất khi có người vừa trả mã cùng lọ, thay vì báo cần đối soát.

### v26.12.31-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tài khoản Chỉ chất chuẩn có tên, menu, tìm kiếm, thông báo và hướng dẫn riêng, không còn mục nào của phòng thí nghiệm.

#### ✨ Tính Năng Mới

- Thêm bài hướng dẫn Dùng tài khoản Chỉ chất chuẩn.
- Tài khoản Chỉ chất chuẩn quét mã sẽ mở đúng lọ chuẩn, tìm theo số lô, hoặc báo khi mã không phải của chất chuẩn.

#### ⚡ Cải Tiến & Tối Ưu

- Trang Hồ sơ hiện thêm quyền mượn chuẩn và chỉ liệt kê các nhóm quyền đang có.
- Menu điện thoại ghi vai trò bằng tiếng Việt.

#### 🐛 Sửa Lỗi Hệ Thống

- Quét QR trên nhãn chuẩn đã in nay mở đúng lọ chuẩn; trước đây mở nhầm Kho Hóa Chất.
- Quét mã STD nay lọc đúng danh mục chất chuẩn theo mã vừa quét.
- Nội dung ô tìm kiếm chất chuẩn của người trước không còn hiện khi đổi tài khoản trên cùng máy.

### v26.12.30-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Quản trị viên có thể cấp tài khoản Chỉ chất chuẩn: vào thẳng Chất Chuẩn Đối Chiếu và không xem được kho hóa chất, SOP, mẻ phân tích, kết quả hay lịch trực.

#### ✨ Tính Năng Mới

- Vai trò mới Chỉ chất chuẩn có bốn mức: Tra cứu, Người dùng, Thủ kho và Người duyệt.
- Người duyệt loại này không tự duyệt hoặc tự gán chuẩn cho mình; Thủ kho nhận trả và đếm kiểm kê nhưng không duyệt, không giao chuẩn.

#### ⚡ Cải Tiến & Tối Ưu

- Quyền của tài khoản Chỉ chất chuẩn có trần cố định: lỡ cấp nhầm quyền khác cũng không có tác dụng.
- Mục Nhập danh mục chuẩn từ tệp chỉ hiện với quản trị viên, đúng với quyền đang áp dụng; nhân viên khác bấm vào trước đây chỉ nhận báo lỗi.
- Quyền và cách làm việc của nhân viên hiện tại không thay đổi.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.30-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Tài khoản đã xóa và ẩn danh không còn quyền nào trong LIMS, kể cả khi hồ sơ cũ vẫn còn ghi vai trò.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Theo Dõi Mẫu Ngày, kho hóa chất, chất chuẩn, SOP, yêu cầu và kết quả đều từ chối tài khoản đã ẩn danh.
- Tra cứu kết quả cũng từ chối tài khoản đã ẩn danh.

### v26.12.30-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tài khoản đang chờ duyệt không còn xem được dữ liệu phòng thí nghiệm; chỉ tài khoản đã được duyệt mới xem được.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Theo Dõi Mẫu Ngày chỉ mở dữ liệu cho người có quyền xem SOP, vận hành mẻ hoặc duyệt SOP.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.29-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Phiếu giao nhận mẫu đọc thẳng từ Google Drive, nên duyệt thư mục, mở tệp và tải ZIP không còn tốn lượt đọc Firestore.
- Nhận dạng chữ tiếng Việt trong PDF scan ngay trong trình xem, miễn phí và không gửi tệp ra ngoài; cần đối chiếu mã và số với ảnh.
- Kiểm kê chất chuẩn ngay trong phần mềm: quét mã, nhập lượng thực tế, duyệt chênh lệch và lưu biên bản.
- Duyệt hoặc nhận trả nhiều lọ chuẩn trong một lần.
- Màn Theo dõi QC Spike hiển thị thời gian theo giờ Việt Nam, dạng giờ:phút ngày/tháng/năm.

#### ✨ Tính Năng Mới

- Xem được tệp Word ngay trong LIMS bằng trình xem của Google.
- Có nút đổi giữa trình xem của LIMS và của Google; nếu LIMS không đọc được tệp, tệp tự mở bằng Google.
- Lối tắt trong Google Drive mở đúng thư mục hoặc tệp mà nó trỏ tới.
- Nút Kiểm kê trong Kho Chất Chuẩn mở phiên kiểm kê theo vị trí. Nhiều người đếm cùng lúc được, biên bản in ra hoặc xuất Excel.
- Trang Yêu Cầu Chất Chuẩn có nút Duyệt nhiều lọ và Nhận trả nhiều lọ khi có từ hai yêu cầu đang chờ. Vẫn sửa được lượng của từng lọ.

#### ⚡ Cải Tiến & Tối Ưu

- Mở PDF nhẹ hơn vì không còn tải kèm bộ xem Excel.
- Mở lại thư mục hoặc tệp vừa xem gần như tức thì; tệp lớn hiện phần trăm đang tải.
- Tải thư mục thành ZIP nhanh hơn nhờ tải bốn tệp cùng lúc.
- Chép chữ từ PDF giữ đúng dòng và tách cột của bảng, thay vì mỗi từ một dòng.
- Người đang giữ lọ hết hạn được nhắc trả lọ, và thấy cảnh báo khi ghi sử dụng.

#### 🐛 Sửa Lỗi Hệ Thống

- Các tệp trên 4,5 MB trong Phiếu giao nhận mẫu không còn bị giới hạn của máy chủ chặn khi xem.
- Bôi đen chữ trong PDF không còn nhảy sang chỗ khác khi kéo chuột qua khoảng trắng, và vẫn đúng khi xoay trang.
- Lọ chuẩn không còn bị báo hết hạn ngay trong ngày hết hạn ở trang Yêu Cầu Chất Chuẩn.
- Dòng Đồng bộ gần nhất và cột Thời điểm trong lịch sử phiên bản QC Spike không còn chậm 7 tiếng so với giờ Việt Nam.

### v26.12.29-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Kho lịch sử QC Spike tự đồng bộ khoảng 02:00–03:00 mỗi đêm, quản lý không cần bấm nút Đồng bộ hằng ngày.

#### ✨ Tính Năng Mới

- Mỗi đêm hệ thống đồng bộ tối đa 150 thay đổi QC Spike; phần còn lại chuyển sang đêm sau. Nút Đồng bộ vẫn dùng được khi cần số liệu ngay.

#### ⚡ Cải Tiến & Tối Ưu

- Mỗi lần đồng bộ QC Spike chạy nhanh hơn nhờ kiểm tra các thay đổi theo nhóm.
- Kho QC Spike tự gộp các tệp nhỏ để thiết bị mới mở kho không phải tải quá nhiều tệp.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.28-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Tab Sổ mã & Sự kiện chỉ còn hiện sổ mã, không còn kèm phần lịch sử đồng bộ ở phía trên.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Khi không tải được sổ mã hoặc lịch sử đồng bộ, màn hình báo lỗi tải thay vì báo không có dữ liệu.

#### 🐛 Sửa Lỗi Hệ Thống

- Tab Sổ mã & Sự kiện không còn báo nhầm “Chưa có đợt đồng bộ mã nào được thực hiện” khi thực tế đã có.

### v26.12.28-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Các công cụ mã chất chuẩn và Nhật ký dùng chuẩn lấy dữ liệu cũ từ bản chụp trên Google Drive riêng, chỉ đọc thêm phần vừa thay đổi từ Firestore.
- Nhật ký dùng chuẩn hiện đủ các lần dùng từ tháng 4 và đầu tháng 5/2026 mà trước đây màn hình bỏ sót.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ mã nội bộ, đối soát mã trùng, thu hồi mã và sổ mã dùng bản chụp khi xem trước; trước khi ghi, hệ thống vẫn kiểm tra trực tiếp trên Firestore.
- Lịch sử đồng bộ mã chỉ tải các đợt gần nhất được hiển thị.
- Nếu bản chụp thiếu, lỗi hoặc không khớp số dòng, màn hình tự đọc đầy đủ từ Firestore như trước.

#### 🐛 Sửa Lỗi Hệ Thống

- Các lần dùng chuẩn cũ không có ngày cập nhật không còn bị ẩn khỏi Nhật ký dùng chuẩn.

### v26.12.28-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Báo cáo nhập - xuất - tồn tính đúng cả các lần thu hồi và sửa phiếu cũ, nên tồn đầu kỳ và tồn cuối kỳ khớp với thẻ kho từ ngày 01/03/2026.
- Báo cáo tự đối chiếu với số tồn đã ghi trong nhật ký và nêu tên vật tư nếu có chênh lệch.

#### ✨ Tính Năng Mới

- Bảng nhập - xuất - tồn tự kiểm tra với các lần nhập, xuất kho đã ghi và báo vật tư nào cần xem lại thẻ kho.

#### ⚡ Cải Tiến & Tối Ưu

- Nhập - xuất - tồn tính từ 01/03/2026, ngày kho được theo dõi chính thức; khoảng thời gian trước đó có ghi chú rõ.
- Mỗi lần lập báo cáo đều lấy tồn kho mới nhất.
- Khi tạo vật tư trùng mã, ứng dụng hướng dẫn nhập thêm kho hoặc khôi phục vật tư cũ.

#### 🐛 Sửa Lỗi Hệ Thống

- Lượng hóa chất trả lại kho khi thu hồi phiếu cũ không còn bị bỏ sót trong báo cáo.
- Lọc nhập - xuất - tồn theo quy trình không còn sót phiếu duyệt cũ.
- Số lượng gõ nhầm rồi sửa ngay khi nhập kho không còn làm tăng số nhập và xuất.

### v26.12.27-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Báo cáo nhập - xuất - tồn cả năm không còn bị chặn bởi phiếu duyệt ngày 23/07/2026: phiếu này được tính theo số lượng cuối cùng và báo cáo ghi chú rõ điều đó.
- Báo cáo của tháng có nhiều hoạt động lấy dữ liệu từ bản chụp trên Google Drive thay vì đọc lại toàn bộ từ Firestore.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bảng nhập - xuất - tồn và file Excel ghi chú phiếu nào được tính theo số lượng cuối cùng.

#### 🐛 Sửa Lỗi Hệ Thống

- Báo cáo nhập - xuất - tồn chạy được khi khoảng thời gian có phiếu 23/07/2026; dữ liệu gốc của phiếu giữ nguyên.

### v26.12.26-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Báo cáo cả năm đối chiếu được số dòng nhật ký với Firestore, nên dùng bản chụp trên Google Drive thay vì đọc lại toàn bộ.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Bước đếm nhật ký theo khoảng ngày không còn bị Firestore từ chối.

### v26.12.26-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Khi mạng chậm, app chờ bản chụp trên Google Drive tải xong nếu dữ liệu vẫn đang về, không còn bỏ cuộc sau 20 giây rồi đọc lại toàn bộ từ Firestore.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Nếu đường truyền đứng hẳn 25 giây, app mới chuyển sang đọc trực tiếp từ Firestore.

### v26.12.26-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Báo cáo từ 45 ngày trở lên lấy danh sách phiếu cũ từ bản chụp trên Google Drive riêng, chỉ đọc thêm phiếu vừa thay đổi từ Firestore.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Nếu bản chụp thiếu, lỗi hoặc không khớp số phiếu, báo cáo tự đọc đầy đủ từ Firestore như trước.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.26-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Trong Báo cáo, chuyển từ "Tháng này" sang "Quý này", "Năm nay" hoặc tất cả thời gian lấy nhật ký cũ từ bản chụp trên Google Drive, không còn đọc lại từng dòng từ Firestore.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Báo cáo dài ngày không còn bỏ qua bản chụp khi trước đó đã mở một khoảng thời gian ngắn hơn.

### v26.12.26-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mở Thống kê và xuất Excel kho chuẩn lấy phần dữ liệu cũ từ bản chụp trên Google Drive riêng, không còn đọc lại cả kho từ Firestore.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bản chụp dữ liệu trên Google Drive đã được bật cho mọi người. Nếu không dùng được bản chụp, hệ thống tự đọc đầy đủ từ Firestore như trước.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.26-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Trên máy dùng chung, rời màn hình chuẩn rồi quay lại trong vòng 4 giờ chỉ tải phần vừa thay đổi, không tải lại toàn bộ kho chuẩn.

#### ✨ Tính Năng Mới

- Có thể lưu bản chụp dữ liệu cũ trên Google Drive riêng để danh sách chuẩn, yêu cầu chuẩn và báo cáo dài ngày bớt đọc từ Firestore. Chức năng này đang tắt.

#### ⚡ Cải Tiến & Tối Ưu

- Dữ liệu giữ lại chỉ nằm trong thẻ đang mở, được xóa khi đăng xuất hoặc đổi quyền.

#### 🐛 Sửa Lỗi Hệ Thống

- Chuẩn bị xóa trong lúc màn hình đang đóng sẽ biến mất khỏi danh sách khi mở lại.

### v26.12.25-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mở và xuất Báo cáo quản trị không còn tải trùng cùng một phiếu nhiều lần, giúp hệ thống ít bị hết lượt đọc trong ngày.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Lấy mẫu theo ngày ở màn hình In nhãn cũng dùng cách tải mới.
- Phiếu cũ chưa có ngày phân tích vẫn được đưa vào báo cáo theo ngày duyệt hoặc ngày tạo như trước.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.25-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Khi hệ thống hết hạn mức dữ liệu trong ngày, thông báo nêu rõ nguyên nhân và giờ dùng lại được, thay vì báo lỗi chung chung.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Trang Theo dõi QC Spike nói rõ lỗi do hết hạn mức hay do kết nối Google Drive.

#### 🐛 Sửa Lỗi Hệ Thống

- Hết hạn mức không còn bị báo nhầm là hết phiên đăng nhập khi sao lưu hoặc xem tệp Google Drive.
- Lưu cấu hình kho QC Spike lúc máy chủ không đọc được dữ liệu sẽ dừng lại, không làm tắt nhầm chức năng đang bật.

### v26.12.24-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Mở và xuất Báo cáo quản trị nhiều lần không còn tải lại toàn bộ nhật ký, giúp hệ thống ít bị hết lượt đọc trong ngày.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Khi báo cáo nhập - xuất - tồn thiếu số liệu, thông báo nêu rõ mã phiếu, ngày duyệt và SOP cần kiểm tra.

#### 🐛 Sửa Lỗi Hệ Thống

- Duyệt yêu cầu không có phiếu pha chế vẫn ghi đủ lượng hóa chất đã trừ kho vào nhật ký, để báo cáo nhập - xuất - tồn tính được.

### v26.12.24-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Quản lý duyệt được yêu cầu đổi ca hai chiều; trước đây thao tác này luôn báo lỗi.
- Ghi sử dụng và trả được chất chuẩn có hồ sơ thiếu số CAS, hãng sản xuất hoặc số lô.
- Quét QR cũ của mẻ đã thu hồi hiện đúng trạng thái hiện tại, không còn hiện như đang hợp lệ.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Nhãn in dừng lại và báo lỗi khi không tạo được mã vạch, thay vì in ra nhãn thiếu mã.
- Smart Batch báo mẫu trùng mã, trùng chỉ tiêu nhưng khác nền ở danh sách chưa phân bổ.
- Đồng bộ QC báo riêng kết quả của máy chủ và của màn hình.

#### 🐛 Sửa Lỗi Hệ Thống

- Từ chối yêu cầu trên màn hình cũ không còn đóng nhầm mẻ vừa được duyệt.
- Gỡ mẻ gộp luôn theo danh sách mẻ con hiện tại.
- Màn hình kết quả không còn hiện lẫn số liệu của hai lần lưu hoặc lịch sử của mẻ khác.
- Không duyệt đổi ca cho người đã ngừng xếp lịch.

### v26.12.24-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Thẻ kho ghi lại mọi lần duyệt mẻ, hoàn tác, sửa phiếu và chuyển SOP, kèm mã phiếu.
- Hoàn tác một mẻ không còn cộng trả kho hai lần khi hai người cùng thao tác.

#### ✨ Tính Năng Mới

- Quản lý có thể tạo mốc đối soát cho hóa chất có lịch sử kho chưa khớp; thẻ kho in từ mốc gần nhất, số tồn và lịch sử cũ giữ nguyên.

#### ⚡ Cải Tiến & Tối Ưu

- Hoàn tác hoặc sửa phiếu dừng lại và nêu tên hóa chất nếu hóa chất đó không còn trong kho, thay vì bỏ qua.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa thông tin hóa chất không còn ghi đè số tồn vừa thay đổi do người khác duyệt mẻ.
- Duyệt mẻ có một hóa chất xuất hiện nhiều dòng kiểm tra tổng lượng cần trước khi trừ kho.

### v26.12.24-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Nhập Excel chất chuẩn dùng lại mã của lô đã hết hạn sẽ tạo hồ sơ mới cho lô mới, không ghi đè hồ sơ lô cũ.
- Kho hóa chất kiểm soát chặt hơn việc sửa tồn kho; thẻ kho chỉ được thêm dòng mới, không sửa hoặc xóa dòng cũ.
- Phiếu kết quả giữ đúng ND và 0 đã nhập khi in.

#### ✨ Tính Năng Mới

- Thêm nút In tình trạng kho chuẩn trong trang Thống kê.

#### ⚡ Cải Tiến & Tối Ưu

- Trang chủ và Thống kê dùng chung số liệu theo tháng, hiện dấu — khi số liệu chưa tải xong thay vì hiện số 0.
- Danh mục, kho và lịch sử tải theo từng phần, giảm số lần đọc lại dữ liệu khi chuyển trang.
- Bảng xem trước khi nhập Excel chất chuẩn hiện cảnh báo của từng dòng.
- Đổi tài khoản hoặc thu hồi quyền sẽ xóa dữ liệu đã lưu tạm trên máy. Để mở tệp riêng tư trên Google Drive, có thể cần kết nối lại Drive một lần.
- Bản sao lưu bao gồm thêm các nhóm dữ liệu mới. Bản sao lưu đang tạo dở từ phiên bản trước cần được tạo lại.

#### 🐛 Sửa Lỗi Hệ Thống

- Phiếu Form Đơn không còn bỏ trống ô đã nhập ND.
- Phiếu Dichlorvos và Chloroform không còn mất kết quả 0 khi dòng có ghi chú.
- Duyệt được mẻ đang chờ khi SOP của mẻ đã chuyển vào lưu trữ, nếu đúng phiên bản SOP mẻ đã ghi.
- Danh mục nền mẫu, thiết bị, mô tả mẫu và công thức không còn báo lỗi khi mở ngay sau lúc khởi động ứng dụng.
- Đồng bộ mã chất chuẩn không còn tự gắn nhật ký của lọ cũ sang lọ mới dùng lại cùng mã; trường hợp không rõ được chuyển sang đối chiếu thủ công.

### v26.12.21-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục cảnh báo phục hồi nội dung khi mở một số tệp Excel chất chuẩn trong Microsoft Excel.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Điều chỉnh cấu trúc trang tính để giữ dữ liệu, thiết lập in và gom nhóm khi mở tệp.

### v26.12.21-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Phân biệt dữ liệu có sẵn, thông tin suy ra từ phương pháp và các ô kiểm kê điền sau khi xuất.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bảng tổng hợp cho biết số chuẩn chưa ghi nhận lượng tồn hoặc có lượng không hợp lệ.

#### 🐛 Sửa Lỗi Hệ Thống

- Không chuyển lượng tồn chưa ghi nhận thành số 0 hoặc tính chênh lệch kiểm kê khi thiếu dữ liệu.
- Cảnh báo hạn dùng và đơn vị theo dữ liệu thực tế của chất chuẩn.

### v26.12.21-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Cấu hình dữ liệu, cột và cách trình bày khi xuất danh mục chất chuẩn ra Excel.

#### ✨ Tính Năng Mới

- Chọn mẫu xuất có sẵn, lưu mẫu cá nhân và xem trước dữ liệu trước khi xuất.
- Hỗ trợ biểu mẫu kiểm kê kho và mẫu xuất để chỉnh sửa, nhập lại dữ liệu.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung sắp xếp, bộ lọc và bảng tổng hợp phù hợp với dữ liệu được chọn.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.19-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục cảnh báo thiếu dữ liệu đối với các mẻ phân tích cũ lưu kết quả nhưng để trống trang thông tin phụ, giúp mở khóa đầy đủ biểu đồ Shewhart và giới hạn kiểm soát.
- Hỗ trợ đối chiếu riêng các mẻ có cảnh báo thay vì phải quét lại toàn bộ lịch sử phòng thí nghiệm.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tải song song các phân mảnh kho lịch sử QC Spike giúp rút ngắn thời gian đối chiếu và đóng gói dữ liệu.

#### 🐛 Sửa Lỗi Hệ Thống

- Các mẻ phân tích hoàn thành từ giữa năm 2026 không có thông tin trang 1 nay được nhận diện đầy đủ kết quả QC Spike như luồng xem trực tiếp.

### v26.12.19-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Rút ngắn thời gian đóng gói dữ liệu lịch sử QC Spike khi tổng hợp ban đầu bằng cách tải và xử lý song song theo từng lô.
- Hỗ trợ quản trị viên tiếp tục tiến trình tổng hợp lịch sử đã tạm dừng và điều chỉnh giới hạn đọc trong ngưỡng an toàn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Gom gọn tệp tạm theo từng đợt tổng hợp giúp quá trình đóng gói dữ liệu lịch sử QC Spike lên Google Drive nhanh và ổn định hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trạng thái hiển thị khi tiếp tục tiến trình tổng hợp lịch sử QC Spike sau lúc tạm dừng do chạm giới hạn ngày.

### v26.12.19-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục tình trạng màn hình quay về trang chủ khi xác nhận kết nối Google Drive, giúp hoàn tất kết nối kho QC Spike chỉ trong một lượt.
- Tăng tốc đáng kể bước quét và tổng hợp dữ liệu lịch sử QC Spike ban đầu.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đọc đồng loạt hồ sơ chi tiết theo từng lô khi tổng hợp lịch sử QC Spike giúp giảm mạnh thời gian chờ.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi trình duyệt chặn bước hoàn tất đăng nhập Google Drive khi mở LIMS ở chế độ ứng dụng web.

### v26.12.19-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Quản trị viên có thể kết nối trực tiếp kho Google Drive cho QC Spike ngay trên màn hình Theo dõi QC Spike chỉ với một lần đăng nhập.
- Tự động kiểm tra đúng thư mục riêng tư và chỉ cho phép bật chế độ đọc mới khi dữ liệu lịch sử đã sẵn sàng.

#### ✨ Tính Năng Mới

- Bổ sung nút kết nối Google Drive kho QC Spike dành riêng cho quản trị viên tại màn hình Theo dõi QC Spike.
- Cho phép chạy kiểm tra thử khối lượng dữ liệu QC Spike trước khi thực hiện đồng bộ lịch sử chính thức.

#### ⚡ Cải Tiến & Tối Ưu

- Tăng cường an toàn chuyển đổi: ngăn bật chế độ đọc từ kho mới khi chưa hoàn tất kết nối Google Drive hoặc chưa tạo xong bản sao dữ liệu đầu tiên.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.18-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung hạ tầng lưu trữ dài hạn cho dữ liệu QC Spike để tra cứu nhiều năm nhanh và ổn định hơn khi quản trị viên kích hoạt.
- Hỗ trợ xuất bảng theo dõi QC Spike ra tệp CSV và Excel kèm thông tin truy xuất nguồn gốc để phục vụ kiểm tra và đối chiếu.

#### ✨ Tính Năng Mới

- Bổ sung kho lưu trữ lịch sử QC Spike tách biệt trên Google Drive và cơ chế đồng bộ tăng dần giữa các máy, không làm gián đoạn thao tác nhập kết quả hay xuất báo cáo.
- Cho phép xem lịch sử phiên bản đã lưu, mở nhanh hồ sơ gốc của từng mẻ phân tích và xuất dữ liệu QC Spike ra CSV hoặc Excel theo bộ lọc hoặc toàn bộ.

#### ⚡ Cải Tiến & Tối Ưu

- Tăng cường bảo vệ dữ liệu trên máy dùng chung bằng cách tự động xóa dữ liệu tạm của QC Spike khi đăng xuất hoặc đổi tài khoản.
- Giữ nguyên toàn bộ biểu đồ Shewhart, bộ 20 điểm chuẩn cơ sở và quy trình lưu kết quả hiện tại trong thời gian chuẩn bị chuyển đổi.

#### 🐛 Sửa Lỗi Hệ Thống

- Đảm bảo các mẻ gộp ảo đã hủy bỏ hoặc các mẻ bị chỉnh sửa, đổi SOP không làm sai lệch lịch sử theo dõi QC Spike.

### v26.12.17-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Xem xu hướng nồng độ Spike theo chỉ tiêu và chia sẻ bộ dữ liệu cơ sở giữa các máy.

#### ✨ Tính Năng Mới

- Tổng hợp các mẻ hoàn thành, vẽ biểu đồ Shewhart tham khảo từ 20 kết quả và đồng bộ các điều chỉnh qua Firebase.

#### ⚡ Cải Tiến & Tối Ưu

- SOP 9.23 tự điền khối lượng ngẫu nhiên từ 5,00 đến 5,10 g khi thiếu dữ liệu. Kiểm tra lại theo số cân thực tế trước khi xuất báo cáo.

#### 🐛 Sửa Lỗi Hệ Thống

- Cập nhật cách hiển thị khối lượng trên biểu mẫu và báo cáo phân tích.

### v26.12.16-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Trình duyệt tải trực tiếp tệp đăng nhập Google để tránh lỗi đăng nhập trên thiết bị đã dùng LIMS từ trước.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp đăng nhập Google không phản hồi khi trình duyệt còn sử dụng chính sách kết nối cũ.

### v26.12.16-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Phiếu 9.23 tự điền 5.00 g cho BL, SP và mẫu thử. Người dùng không cần nhập khối lượng.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị khối lượng danh định với hai chữ số thập phân trên phiếu mới và giữ số cân đã nhập trên phiếu cũ.

#### 🐛 Sửa Lỗi Hệ Thống

- Bỏ yêu cầu nhập khối lượng từng dòng khi xuất phiếu 9.23.

### v26.12.16-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Phiếu đơn hiển thị ND đã nhập và R² của đúng hoạt chất đang chọn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Nhập hoặc dán khối lượng thực cân của từng mẫu, BL và SP. Phiếu mới để trống các ô khối lượng chờ số cân thực tế.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ kết quả ND trên bản in và kiểm tra khối lượng trong khoảng 4,9 đến 5,1 g trước khi phát hành.

### v26.12.16-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Phiếu SOP 9.23 mới mặc định kết thúc ở mẫu thử cuối cùng. Có thể thêm FINAL khi cần.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ nguyên lựa chọn FINAL trên các phiếu đã lưu.

#### 🐛 Sửa Lỗi Hệ Thống

- Bỏ cảnh báo bắt buộc có mẫu kiểm soát cuối dãy khi phát hành phiếu 9.23.

### v26.12.16-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Khi lập mẻ, chọn nền TACN để sử dụng SOP 9.23 cho nhóm Fipronil và Chlorpyrifos.

#### ✨ Tính Năng Mới

- Chọn pha mới hoặc dùng lại đường chuẩn để tính lượng nội chuẩn và dung môi cần cấp.

#### ⚡ Cải Tiến & Tối Ưu

- SOP 9.23 sử dụng khối lượng mẫu 5 g và hai mẫu kiểm soát chiết riêng theo mặc định.

#### 🐛 Sửa Lỗi Hệ Thống

- Liên kết hóa chất và hỗn hợp A, B với kho. Đồng bộ tên hoạt chất trên phiếu với danh mục chỉ tiêu.

### v26.12.16-b01

#### 🚀 Điểm Nổi Bật Bản Này

- SOP 9.23 có phiếu riêng cho từng hoạt chất, tự điền tên chất và sáu điểm chuẩn.

#### ✨ Tính Năng Mới

- Nhập kết quả cho sáu hoạt chất của nhóm Fipronil và Chlorpyrifos theo SOP 9.23.

#### ⚡ Cải Tiến & Tối Ưu

- Phiếu mới điền sẵn BL, SP và R² 0.999 cho từng chất. Kiểm nghiệm viên có thể sửa theo số liệu thực tế.

#### 🐛 Sửa Lỗi Hệ Thống

- Nhận diện cột Chuẩn trong biểu mẫu đơn 9.23 khi xuất phiếu.

### v26.12.14-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Trung tâm hướng dẫn sử dụng có đủ 14 hình minh họa đồng bộ cho 7 danh mục và các bài hướng dẫn nghiệp vụ trọng tâm, giúp tra cứu trực quan và dễ hiểu hơn.
- Bấm trực tiếp vào hình minh họa trong bài viết để phóng to xem rõ chi tiết trên cả máy tính và điện thoại.

#### ✨ Tính Năng Mới

- Thêm gợi ý nhanh có biểu tượng ngay đầu trang Trung tâm hướng dẫn để mở nhanh các bài thường dùng theo quyền tài khoản.
- Hỗ trợ phóng to hình minh họa trong bài hướng dẫn và hiển thị thông báo gọn gàng khi đường truyền tải ảnh bị gián đoạn.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung biểu tượng nhận diện riêng cho từng bài hướng dẫn trên trang chủ, danh mục, kết quả tìm kiếm và ngăn trợ giúp nhanh.
- Thu gọn kích thước hình minh họa trong ngăn trợ giúp nhanh để xem song song các bước thao tác thuận tiện hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp nhấn phím Escape khi đóng ảnh phóng to bên trong ngăn trợ giúp làm đóng luôn cả ngăn trợ giúp.

### v26.12.14-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Chọn Hướng dẫn sử dụng ở cuối trang đăng nhập để tìm cách đăng nhập, cài đặt ứng dụng và xử lý lỗi thường gặp.

#### ✨ Tính Năng Mới

- Tra cứu 33 bài viết thuộc 7 danh mục. Các bài nghiệp vụ hiển thị theo quyền của bạn.
- Chọn dấu hỏi trên thanh tiêu đề để đọc hướng dẫn cho màn hình đang mở.

#### ⚡ Cải Tiến & Tối Ưu

- Tìm bài viết bằng tiếng Việt có dấu, không dấu hoặc từ viết tắt.
- Cập nhật hướng dẫn cài đặt trên điện thoại và máy tính.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.14-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Nút đăng nhập Google và biểu mẫu tài khoản nằm trực tiếp phía trên phần chọn thiết bị, giúp thao tác nhanh và dễ nhận biết hơn.
- Bổ sung mục Hướng dẫn sử dụng ở cuối trang đăng nhập để xem nhanh cách đăng nhập bằng Google, tài khoản và mã QR.

#### ✨ Tính Năng Mới

- Thêm hộp thoại Hướng dẫn đăng nhập LIMS khi chọn Hướng dẫn sử dụng ở cuối trang đăng nhập.

#### ⚡ Cải Tiến & Tối Ưu

- Thống nhất nút chuyển giao diện sáng/tối ở góc trên khung đăng nhập trên cả máy tính và điện thoại.
- Gom Chính sách bảo mật, Điều khoản sử dụng, Hướng dẫn sử dụng, thông tin bản quyền và phiên bản hệ thống về một vùng cuối trang rõ ràng.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi hiển thị rút gọn tên phiên bản trên trang đăng nhập để luôn thể hiện đầy đủ mã bản phát hành.

### v26.12.14-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Chọn Hiển thị mã QR để đăng nhập bằng điện thoại mà vẫn giữ nguyên thông tin đã nhập.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Hai thẻ Google và Tài khoản dùng chung lựa chọn thiết bị. Trên điện thoại, mã QR nằm dưới biểu mẫu đăng nhập.
- Hướng dẫn cài đặt LIMS hiển thị các bước theo thiết bị và hỗ trợ giao diện tối.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ phần đăng nhập QR trùng lặp và ngăn phản hồi của phiên cũ ghi đè lên mã mới.

### v26.12.14-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Khi nhập kết quả phân tích, bạn có thể chọn ngày mà không bị tiêu đề SOP che lịch.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Lịch tự điều chỉnh vị trí theo khoảng trống trên màn hình khi mở và khi cuộn trang.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi lịch chọn ngày bị che trong biểu mẫu kết quả phân tích.
- Tra cứu kết quả chỉ báo đã kiểm tra hết khi đã quét xong toàn bộ khoảng ngày.

### v26.12.12-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Ô nhập từ khóa và nút Tìm kiếm trong Tra cứu kết quả luôn rộng rãi, dễ thao tác ngay cả khi mở rộng thanh điều hướng trên màn hình laptop.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tách hàng chọn khoảng ngày hiệu lực ra dòng riêng dưới ô tìm kiếm chính để các nút không bị chèn ép hay xuống dòng ở màn hình kích thước vừa.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng ô tìm kiếm bị thu hẹp và nút Tìm kiếm bị ngắt 2 dòng trên màn hình laptop khi mở thanh menu bên trái.

### v26.12.12-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tra cứu kết quả nhanh hơn trong một bước: bỏ quy trình chọn 3 bước cũ, nhập từ khóa hoặc mã mẫu và bấm tìm ngay trên cùng một thanh công cụ.
- Bộ lọc nâng cao cho phép chọn trực tiếp SOP và Chỉ tiêu từ danh mục có sẵn, chỉ cần nhập tay hoặc dán danh sách Mã số mẫu và Mã mẻ từ Excel.
- Siết chặt phạm vi phân quyền: khi thu hồi quyền trên vai trò, thay đổi có hiệu lực ngay và tài khoản chỉ có quyền tra cứu không xem được các mẻ chưa hoàn thành.

#### ✨ Tính Năng Mới

- Mở Tổng quan → Tra cứu kết quả để chuyển nhanh giữa hai chế độ Theo mẻ phân tích và Theo mã mẫu (phiếu) ngay trên đầu trang.
- Chọn nhiều SOP và Chỉ tiêu trực tiếp từ danh sách tìm nhanh theo tên, mã hoặc số CAS; dán cột Mã số mẫu và Mã mẻ từ Excel để tự động tách thành thẻ lọc.
- Lọc nhanh ngay trong bảng Kết quả và QC đang xem, đồng thời tự động đánh dấu nổi bật mã mẫu vừa tra cứu.
- Theo dõi tiến độ kiểm tra theo số ngày hiệu lực và xem lịch sử các phiên bản phiếu phát hành theo từng nhóm phiếu.

#### ⚡ Cải Tiến & Tối Ưu

- Khi mở mẻ chỉ có một phiếu phát hành hợp lệ hoặc mở từ dòng tra cứu mã mẫu, hệ thống tự động chọn đúng phiếu tương ứng khi xem Kết quả và QC.
- Tối ưu bố cục gọn gàng, đồng bộ chế độ Sáng/Tối trên cả máy tính và điện thoại, có nút mở rộng bảng khi cần xem số liệu dài.
- Giữ nguyên danh sách đang xem và vị trí cuộn khi quay lại từ màn chi tiết trên điện thoại.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng quyền cũ còn sót lại khi quản trị viên thu hồi hoặc thay đổi quyền của vai trò.
- Khắc phục lỗi bộ lọc Chỉ tiêu bỏ sót một số mẻ cũ hoặc trả nhầm mẻ không thực hiện chỉ tiêu đã chọn.
- Khắc phục việc chuyển qua lại giữa thẻ Kết quả và QC làm hủy và tải lại dữ liệu phiếu đang mở.

### v26.12.11-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Trang chủ ngừng làm mới định kỳ mẻ đang thực hiện và cảnh báo chất chuẩn khi người dùng không thao tác.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Khi quay lại hoặc tương tác với Trang chủ, ứng dụng kiểm tra độ mới của dữ liệu trước khi tải lại.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.10-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Trang chủ ưu tiên việc cần xử lý và công việc đang thực hiện, sau đó là lối tắt cá nhân.
- Tùy chỉnh tối đa 6 lối tắt hiển thị theo nhu cầu công việc và quyền truy cập.

#### ✨ Tính Năng Mới

- Thêm hộp thoại tùy chỉnh lối tắt với chức năng ghim, bỏ ghim, sắp xếp và khôi phục mặc định.
- Mở nhanh Lập mẻ phân tích, Chuẩn bị dung dịch, Chất chuẩn đối chiếu và Truy xuất nguồn gốc qua hộp thoại chuyên biệt.

#### ⚡ Cải Tiến & Tối Ưu

- Điều hướng trực tiếp đến Kết quả phân tích, Kho hóa chất, Phiếu giao nhận mẫu và Yêu cầu chất chuẩn.
- Tách trang Tổng quan khỏi Trang chủ, đơn giản hóa menu và nút quét mã trên thiết bị di động.
- Ưu tiên Chất chuẩn đối chiếu và Truy xuất nguồn gốc trong chế độ Standard Audit.

#### 🐛 Sửa Lỗi Hệ Thống

- Bảo toàn lối tắt đã ghim khi quyền truy cập tạm thay đổi hoặc chuyển chế độ Standard Audit.
- Giữ trạng thái bỏ hết ghim và thứ tự tùy chỉnh sau khi tải lại trang.

### v26.12.10-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Trên Trang chủ, kiểm nghiệm viên chỉ thấy cảnh báo hết hạn của các lô chất chuẩn mình từng mượn hoặc sử dụng và vẫn còn đang quản lý.
- Tự động ẩn cảnh báo khi lô chất chuẩn cũ đã dùng hết, thanh lý hoặc xóa, không nhầm sang lô mới nhập thay thế.
- Mở lại Trang chủ nhanh và nhẹ hơn nhờ hạn chế tải lặp lại dữ liệu cảnh báo chất chuẩn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Phân tách rõ cảnh báo chất chuẩn sắp hết hạn trên Trang chủ giữa người quản lý chất chuẩn (theo dõi toàn bộ danh mục chất chuẩn) và kiểm nghiệm viên (chỉ theo dõi các lô mình từng sử dụng).
- Hạn chế tải lại dữ liệu lịch sử mượn chất chuẩn khi chuyển qua lại giữa các màn hình và Trang chủ, đồng thời tự làm mới ngay khi có thay đổi cấp phát hoặc trạng thái chất chuẩn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng kiểm nghiệm viên thấy cảnh báo sắp hết hạn của các lô chất chuẩn không liên quan hoặc hiển thị nhầm cảnh báo khi chuyển đổi tài khoản trên cùng thiết bị.
- Không còn giữ cảnh báo đối với các lô chất chuẩn đã xóa, đã dùng hết hoặc đã kết thúc vòng đời quản lý.

### v26.12.10-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Mở ứng dụng nhẹ và nhanh hơn ngay từ màn hình đầu tiên vì hệ thống chỉ tải phần trình xem bảng tính khi bạn mở tài liệu Excel.
- Mở file Excel trong mục Tài liệu ổn định hơn và tự phục hồi tốt hơn khi kết nối mạng chập chờn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giảm thời gian chờ lúc mở ứng dụng bằng cách chỉ tải phần hiển thị bảng tính khi người dùng mở tài liệu Excel.
- Chỉ tải hộp thoại thiết lập mật khẩu khi người dùng mở chức năng này, giúp màn hình làm việc sẵn sàng nhanh hơn.
- Tránh tải trùng lặp và tự động cho phép thử lại sạch sẽ nếu việc tải trình xem bảng tính bị gián đoạn do mạng.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.09-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Tìm chất chuẩn theo tên, mã lô, mã sản phẩm và CAS, đồng thời hạn chế việc tải dữ liệu không cần thiết.
- Hiển thị đúng các mẻ đang thực hiện của người dùng trên Trang chủ.
- Cải thiện độ tin cậy của dữ liệu khi mất mạng và kết nối trở lại.

#### ✨ Tính Năng Mới

- Chọn phạm vi Chất chuẩn trong tìm kiếm chung hoặc bấm Tìm thêm trong Chất chuẩn khi cần.

#### ⚡ Cải Tiến & Tối Ưu

- Tự làm mới các cảnh báo chất chuẩn sắp hết hạn và mẻ đang thực hiện khi quay lại Trang chủ hoặc sang ngày mới.
- Giảm các lần tải lại dữ liệu không cần thiết khi tìm kiếm và chuyển màn hình.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng bỏ sót chất chuẩn khi dữ liệu chưa tải đầy đủ hoặc kết nối mạng bị gián đoạn.
- Yêu cầu chọn đúng lô khi mã QR có nhiều kết quả phù hợp, tránh tự chọn nhầm.
- Khắc phục trường hợp mẻ đang thực hiện không xuất hiện trên Trang chủ và đồng nhất quyền truy cập.
- Ngăn kết quả truy vấn cũ hiển thị sai sau khi chuyển tài khoản.

### v26.12.09-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Tìm phiếu kết quả đã công bố theo mã số mẫu chính xác trong khoảng ngày đã chọn.
- Mở PDF nguồn hoặc xem mẻ phân tích và lịch sử công bố ngay từ danh sách tra cứu.
- Tăng cường bảo vệ quyền truy cập Google Drive khi đăng xuất, đặc biệt trên máy dùng chung.

#### ✨ Tính Năng Mới

- Trong Tra cứu kết quả, chọn Theo mẫu đã công bố, nhập mã mẫu và khoảng ngày tối đa 90 ngày để tìm các phiếu công bố hiện hành.
- Hiển thị riêng từng mẻ và lần chạy lại, phiên bản phiếu, SOP, ngày công bố và trạng thái cần cập nhật.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị phạm vi ngày đã kiểm tra và cho phép tải thêm kết quả khi phạm vi tra cứu chưa hoàn tất.
- Đồng nhất khoảng cách nội dung trên màn hình Thống kê và tính toán SOP ở thiết bị di động.

#### 🐛 Sửa Lỗi Hệ Thống

- Chờ xác nhận kết quả thu hồi quyền truy cập Google Drive khi đăng xuất và cảnh báo rõ nếu chưa thể xác nhận.

### v26.12.09-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chạm hoặc bấm một tệp PDF ngay trong hộp thoại Phiếu giao nhận mẫu trên Trang Chủ để mở thẳng bản xem trước của đúng tệp đó.
- Phân biệt chính xác từng tệp ngay cả khi có nhiều phiếu PDF trùng tên trong cùng một thư mục.
- Khi đóng bản xem trước, màn hình vẫn giữ nguyên thư mục đang xem, đầy đủ thanh đường dẫn thư mục và bộ lọc tên tệp để tiếp tục thao tác.

#### ✨ Tính Năng Mới

- Tại Trang Chủ → Bắt đầu nhanh → Phiếu giao nhận mẫu, các tệp PDF được đánh dấu biểu tượng riêng và mở thẳng trình xem trước PDF ngay khi chọn.

#### ⚡ Cải Tiến & Tối Ưu

- Tái sử dụng danh sách thư mục vừa mở nên việc chuyển sang bản xem trước diễn ra nhanh gọn mà không phải tải lại thư mục.
- Tự động hủy yêu cầu mở bản xem trước cũ nếu người dùng chuyển sang thư mục khác trong lúc đang tải hoặc khi mất kết nối mạng.
- Khi tải lại trang Giao Nhận Mẫu sau khi mở từ Trang Chủ, hệ thống không tự bật lại bản xem trước ngoài ý muốn.

#### 🐛 Sửa Lỗi Hệ Thống

- Hiển thị thông báo rõ ràng ngay tại danh sách kèm nút Hiện tất cả tệp nếu phiếu PDF đã bị di chuyển hoặc xóa khỏi thư mục.

### v26.12.08-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Mở rộng khu vực Bắt đầu nhanh trên Trang Chủ lên 6 lối tắt riêng, giúp vào nhanh Phiếu giao nhận mẫu và Truy xuất nguồn gốc ngay sau khi đăng nhập.
- Chọn thư mục hoặc tệp phiếu trực tiếp từ Trang Chủ, tự động mở đúng thư mục kèm bộ lọc tên tệp điền sẵn và giữ nguyên đường dẫn quay lại thư mục cha.
- Quét mã QR, nhập mã hồ sơ để mở thẳng hồ sơ truy xuất, hoặc tìm nhanh theo mã mẫu trong các mẻ gần đây theo đúng quyền tài khoản.

#### ✨ Tính Năng Mới

- Thêm thẻ và hộp thoại Phiếu giao nhận mẫu ngay tại Trang Chủ → Bắt đầu nhanh, cho phép đi vào từng thư mục ngày, lọc nhanh theo tên tệp và mở đúng vị trí thư mục với bộ lọc điền sẵn.
- Thêm thẻ và hộp thoại Truy xuất nguồn gốc tại Trang Chủ → Bắt đầu nhanh, hỗ trợ quét mã QR, mở thẳng hồ sơ theo mã hợp lệ hoặc tìm mẻ phân tích theo mã mẫu kèm lối tắt xem kết quả.

#### ⚡ Cải Tiến & Tối Ưu

- Mở Trang Chủ vẫn nhẹ và nhanh vì danh sách thư mục phiếu chỉ tải khi người dùng mở hộp thoại Phiếu giao nhận mẫu.
- Áp dụng nhất quán phạm vi quyền trên Trang Chủ và trong hộp thoại: chế độ Standard Audit và tài khoản không có quyền xem mẻ sẽ ẩn danh sách tìm mẻ nội bộ và hướng dẫn nhập mã hồ sơ hoặc quét mã QR truy xuất.
- Khi mở tệp hoặc thư mục lồng sâu từ Trang Chủ sang màn hình Giao Nhận Mẫu, thanh đường dẫn thư mục vẫn giữ đầy đủ các cấp cha để quay lại thuận tiện.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi ô lọc bị xóa trắng khi chuyển từ Trang Chủ sang màn hình Giao Nhận Mẫu với tên tệp đã chọn sẵn.
- Hiển thị rõ phạm vi tìm kiếm theo từng thư mục đang mở và thông báo chính xác khi mã mẫu không nằm trong các mẻ gần đây đã tải.

### v26.12.08-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mở ứng dụng nhẹ và vào việc ngay trên Trang Chủ mới với khu vực Việc cần xử lý, Tiếp tục công việc và Bắt đầu nhanh.
- Tách màn hình giám sát KPI, biểu đồ hiệu suất, hoạt động gần đây và lịch trực sang mục Tổng Quan để theo dõi tập trung.
- Thêm 4 hộp thoại khởi tạo nhanh cho Lập mẻ phân tích, Chuẩn bị dung dịch, Sử dụng chất chuẩn và Nhập kết quả.

#### ✨ Tính Năng Mới

- Trang Chủ mới hiển thị việc cần duyệt, yêu cầu của bạn đang chờ xử lý, các mẻ đang nhập dở và lối tắt chức năng theo đúng quyền của tài khoản.
- Cho phép ghim tối đa 6 chức năng hay dùng nhất và sắp xếp thứ tự riêng cho từng tài khoản tại mục Ghim của tôi.
- Hộp thoại Bắt đầu nhanh hỗ trợ chọn sẵn SOP để vào thẳng bước lập mẻ, chọn nhanh chế độ pha chế, quét mã QR để mượn hoặc tra cứu chất chuẩn, và mở thẳng mẻ hoặc lọc danh sách Kết Quả Phân Tích theo SOP.
- Thanh tìm kiếm thống nhất hỗ trợ gõ tiếng Việt không dấu để tìm nhanh chức năng, SOP, hóa chất, chất chuẩn và mã truy xuất.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ quyền truy cập giữa thanh điều hướng, tìm kiếm nhanh và Trang Chủ; tự động làm sạch trạng thái và lối tắt riêng khi đổi tài khoản trên máy dùng chung.
- Cảnh báo chất chuẩn hiển thị rõ cả các lô đã hết hạn lẫn sắp hết hạn trong 30 ngày để phòng thí nghiệm kịp thời xử lý.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng đếm sai cảnh báo tồn kho thấp đối với các hóa chất được đặt định mức bằng 0 ở cả Kho Hóa Chất, Trang Chủ và Tổng Quan.
- Hiển thị đầy đủ cả yêu cầu mượn và yêu cầu trả chất chuẩn đang chờ xác nhận trong mục việc đang chờ của kiểm nghiệm viên.
- Ngăn việc tạo trùng yêu cầu mượn trên cùng một lô chất chuẩn đang có yêu cầu chờ xử lý và tự động mở chế độ xem khi mẻ kết quả đang được người khác khóa.
- Sửa lỗi hiển thị màu biểu tượng của mục đang mở trong menu điều hướng trên điện thoại.

### v26.12.08-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bảo vệ luồng cấp quyền Google Drive dành cho sao lưu.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cập nhật chính sách quyền riêng tư và điều khoản sử dụng.
- Hạn chế quyền đọc danh bạ người dùng và dữ liệu của tài khoản đã ẩn danh.

#### 🐛 Sửa Lỗi Hệ Thống

- Vô hiệu hóa tài khoản khi yêu cầu xóa thông tin cá nhân, thu hồi phiên và gỡ liên kết nhà cung cấp đăng nhập.
- Kiểm tra quyền quản trị và phiên Google OAuth cho thao tác sao lưu.

### v26.12.04-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Mặc định tra cứu từ đầu tháng đến ngày hiện tại.

#### ✨ Tính Năng Mới

- Chọn phạm vi mẻ đã hoàn thành hoặc mẻ chưa hoàn thành.

#### ⚡ Cải Tiến & Tối Ưu

- Chặn chọn ngày tra cứu trong tương lai.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.04-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Xem khoảng ngày đã kiểm tra và ngày bắt đầu của lượt tải tiếp theo.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị giới hạn mỗi lượt và xác nhận khi đã kiểm tra hết phạm vi tra cứu mẻ.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.04-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Chọn tiêu chí, nhập điều kiện và xác nhận trước khi tải danh sách mẻ hoàn thành.

#### ✨ Tính Năng Mới

- Kết hợp nhiều mã mẫu, mã mẻ, SOP, chỉ tiêu và khoảng ngày trong cùng lượt tra cứu.

#### ⚡ Cải Tiến & Tối Ưu

- Tái sử dụng trang kết quả khi quay lại từ chi tiết. Hiển thị trạng thái riêng khi mới kiểm tra một phần khoảng ngày.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.04-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Điều hướng responsive nhất quán và tối ưu lượt đọc tra cứu kết quả.

#### ✨ Tính Năng Mới

- Lưu snapshot số liệu Trifluralin theo phiên bản phiếu phát hành; hiển thị theo cấu hình tính năng.

#### ⚡ Cải Tiến & Tối Ưu

- Section Switcher hỗ trợ bàn phím và focus; tự cuộn đến bộ lọc vừa chọn.
- Giảm truy vấn Firestore, tải lịch sử khi cần và tái sử dụng dữ liệu đã tải.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ tên mục quản trị khi tìm kiếm và cập nhật trạng thái mép cuộn khi nội dung đổi kích thước.
- Loại bỏ cơ chế tự cuộn trùng lặp ở Settings.
- Củng cố kiểm tra dữ liệu phiên bản phiếu và cursor phân trang.
- Sửa đường dẫn nạp module trong kiểm thử tích hợp Result Explorer trên CI.

### v26.12.04-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Điều hướng responsive nhất quán và tối ưu lượt đọc tra cứu kết quả.

#### ✨ Tính Năng Mới

- Lưu snapshot số liệu Trifluralin theo phiên bản phiếu phát hành; hiển thị theo cấu hình tính năng.

#### ⚡ Cải Tiến & Tối Ưu

- Section Switcher hỗ trợ bàn phím và focus; tự cuộn đến bộ lọc vừa chọn.
- Giảm truy vấn Firestore, tải lịch sử khi cần và tái sử dụng dữ liệu đã tải.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ tên mục quản trị khi tìm kiếm và cập nhật trạng thái mép cuộn khi nội dung đổi kích thước.
- Loại bỏ cơ chế tự cuộn trùng lặp ở Settings.
- Củng cố kiểm tra dữ liệu phiên bản phiếu và cursor phân trang.

### v26.12.03-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Tài khoản có quyền tra cứu có thể tìm mẻ hoàn thành và xem PDF cùng lịch sử phiên bản.

#### ✨ Tính Năng Mới

- Tra cứu theo khoảng ngày và thông tin mẫu, SOP hoặc chỉ tiêu.
- Đối chiếu phiếu đang phát hành với lịch sử và hiển thị cảnh báo khi thiếu dữ liệu đã xác minh.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.03-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn bị màn hình tra cứu chỉ đọc cho mẻ hoàn thành, PDF và lịch sử phiên bản.
- Chức năng cần được bật theo môi trường và cấp quyền tra cứu trước khi sử dụng.

#### ✨ Tính Năng Mới

- Lọc danh sách mẻ theo ngày và thông tin mẫu, SOP hoặc chỉ tiêu.
- Đối chiếu PDF hiện tại với phiên bản lịch sử và hiển thị cảnh báo khi thiếu dữ liệu đã xác minh.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Gộp các endpoint đăng nhập QR vào một Vercel Function để đáp ứng hạn mức triển khai, giữ nguyên URL sử dụng.
- Đóng gói bộ kiểm tra liên kết PDF cùng API tra cứu để Vercel nạp được endpoint.

### v26.12.03-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn bị màn hình tra cứu chỉ đọc cho mẻ hoàn thành, PDF và lịch sử phiên bản.
- Chức năng cần được bật theo môi trường và cấp quyền tra cứu trước khi sử dụng.

#### ✨ Tính Năng Mới

- Lọc danh sách mẻ theo ngày và thông tin mẫu, SOP hoặc chỉ tiêu.
- Đối chiếu PDF hiện tại với phiên bản lịch sử và hiển thị cảnh báo khi thiếu dữ liệu đã xác minh.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Gộp các endpoint đăng nhập QR vào một Vercel Function để đáp ứng hạn mức triển khai, giữ nguyên URL sử dụng.

### v26.12.03-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn bị màn hình tra cứu chỉ đọc cho mẻ hoàn thành, PDF và lịch sử phiên bản.
- Chức năng cần được bật theo môi trường và cấp quyền tra cứu trước khi sử dụng.

#### ✨ Tính Năng Mới

- Lọc danh sách mẻ theo ngày và thông tin mẫu, SOP hoặc chỉ tiêu.
- Đối chiếu PDF hiện tại với phiên bản lịch sử và hiển thị cảnh báo khi thiếu dữ liệu đã xác minh.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.12.02-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Khi mất kết nối trong lúc tạo phiếu, có thể thử lại để nhận đúng tệp đã tạo.
- Mỗi phiếu xuất riêng ghi nhận đúng danh sách mẫu và phiên bản tương ứng.

#### ✨ Tính Năng Mới

- Lưu vị trí phiếu qua chuyển hướng xác thực Google Drive và ghi nhật ký yêu cầu in đơn lẻ hoặc in gộp.
- Tiếp tục giao dịch xuất phiếu đang chờ sau khi tải lại trang.

#### ⚡ Cải Tiến & Tối Ưu

- Đối chiếu mã yêu cầu và liên kết Docs, PDF trước khi ghi nhận phiếu vào lịch sử.
- Lưu mức thu phóng PDF, hỗ trợ vừa chiều rộng hoặc vừa trang tùy trình xem.

#### 🐛 Sửa Lỗi Hệ Thống

- Hạn chế tạo phiếu trùng khi thao tác thử lại hoặc mất phản hồi giữa chừng.
- Ngăn ghi nhận phiếu khi dữ liệu kết quả đã thay đổi trong lúc xuất.

### v26.11.27-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Tự mở danh sách PDF sau khi xuất nhiều phiếu; điều hướng và in tất cả từ cùng một cửa sổ.

#### ✨ Tính Năng Mới

- Lưu vị trí phiếu qua chuyển hướng xác thực Google Drive và ghi nhật ký yêu cầu in đơn lẻ hoặc in gộp.
- Cảnh báo khi phát hiện phiên bản phiếu mới hơn từ dữ liệu máy chủ.

#### ⚡ Cải Tiến & Tối Ưu

- Ghi kết quả, metadata và lịch sử xuất phiếu trong cùng giao dịch Firestore.
- Lưu mức thu phóng PDF, hỗ trợ vừa chiều rộng hoặc vừa trang tùy trình xem.

#### 🐛 Sửa Lỗi Hệ Thống

- Kiểm tra revision dữ liệu để chặn retry từ snapshot cũ và xung đột khi xuất phiếu đồng thời.
- Chặn thử lại khi mất snapshot hoặc chỉ số phần xuất không hợp lệ.

### v26.11.27-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tự mở đúng PDF khi xuất thành công một phiếu; nhận diện mã mẻ, SOP, mẫu và phiên bản.

#### ✨ Tính Năng Mới

- Điều hướng phiếu trước/sau và in nhanh các phiếu ngay từ kết quả xuất bản.
- Theo dõi trạng thái từng phiếu khi xuất nhiều phần.

#### ⚡ Cải Tiến & Tối Ưu

- Cố định danh sách mẫu, cách chia phiếu và payload trong một lượt xuất khi thử lại.
- Chỉ cho phép in và tải xuống sau khi PDF của phiếu đã chọn tải và kiểm tra thành công.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn liên kết xem và tải PDF có ID Drive khác nhau để tránh in nhầm.

### v26.11.18-b02

#### 🚀 Điểm Nổi Bật Bản Này

- In toàn bộ các phiếu PDF của mẻ qua một bản xem trước chung, không cần mở từng phiếu.

#### ✨ Tính Năng Mới

- Trung tâm báo cáo PDF và khung Báo cáo & PDF có nút In nhanh tất cả phiếu, Chọn phiếu và Tải PDF gộp.
- Sau khi xuất báo cáo, xem và in đúng các phiếu vừa xuất; hiển thị rõ khi lượt xuất chưa đầy đủ.

#### ⚡ Cải Tiến & Tối Ưu

- Tự chọn phiếu hiện hành, cảnh báo bộ phiếu thiếu và chặn các lựa chọn trùng mẫu trước khi in.
- Theo dõi tiến trình chuẩn bị PDF, hủy khi cần và thử lại khi một phiếu tải lỗi.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.11.18-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Giữ nguyên giá trị kết quả đã nhập khi cờ ND cũ vẫn còn bật trong SOP 9.14.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ cách nhận diện mẫu phát hiện và mẫu không phát hiện giữa phiếu đầy đủ, phiếu gộp và PDF.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp PDF bỏ trống kết quả đã báo cáo do cờ ND chưa được cập nhật.
- Khắc phục trạng thái phát hiện bị xác định sai khi giá trị kết quả và cờ ND không nhất quán.

### v26.11.17-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Nâng cấp giao diện responsive trên điện thoại và máy tính bảng cho các phân hệ LIMS.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa modal, drawer và giao diện dùng chung để hỗ trợ vùng an toàn, bàn phím ảo và cuộn trên màn hình nhỏ.
- Tối ưu nhập kết quả SOP, quản lý kho, chất chuẩn, yêu cầu và truy xuất với bố cục thẻ trên mobile.
- Cải thiện Dashboard, lịch trực, thống kê, máy tính, tài liệu, cấu hình và in nhãn trên nhiều kích thước màn hình.
- Tăng vùng chạm, tối ưu biểu mẫu và thanh công cụ ở các màn hình đăng nhập, công thức, checklist và kế hoạch mẻ.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tràn ngang và tình trạng modal bị che khuất khi thu nhỏ viewport, zoom hoặc mở bàn phím ảo.
- Khắc phục khóa cuộn, nút thao tác khó chạm và hiện tượng chồng lấn nội dung trên thiết bị di động.

### v26.11.16-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Nâng cấp không gian nhập kết quả, kiểm tra trước xuất bản và tra cứu báo cáo PDF.

#### ✨ Tính Năng Mới

- Chọn mẻ nguồn cho từng mã mẫu trùng khi gộp mẻ và lưu nguồn kết quả để truy xuất.

#### ⚡ Cải Tiến & Tối Ưu

- Thống nhất bảng nhập SOP, thao tác dán và hoàn tác, trạng thái báo cáo và bố cục màn hình kết quả.

#### 🐛 Sửa Lỗi Hệ Thống

- Siết quyền ghi Firestore theo nghiệp vụ, trạng thái mẻ và chủ sở hữu khóa; tách quyền duyệt SOP khỏi quyền nhập kết quả.
- Nhận, gia hạn, tiếp quản và giải phóng khóa bằng giao dịch nguyên tử, xử lý xung đột giữa các tài khoản.
- Bảo vệ lịch sử báo cáo đã xuất bản chỉ được thêm mới; lưu kết quả và lịch sử xuất bản trong cùng một lần ghi nguyên tử.
- Yêu cầu mở lại mẻ đã hoàn thành trước khi sửa hoặc xuất bản phiên bản mới.

### v26.11.10-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Có thể chọn Đối soát ngay sau khi chọn các mã đủ điều kiện.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tự ghi lý do mặc định vào lịch sử từng mã khi để trống ô lý do; vẫn cho phép nhập lý do riêng và xác nhận trước khi thực hiện.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục nút Đối soát mã đã chọn bị vô hiệu do điều kiện nhập tối thiểu 10 ký tự trong ô lý do.

### v26.11.10-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Bỏ bước nhập DOI SOAT khi xác nhận xử lý mã chất chuẩn trùng.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cho phép đối soát ngay sau khi chọn mã đủ điều kiện và nhập lý do hợp lệ; vẫn hiển thị hộp thoại xác nhận trước khi thực hiện.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.11.10-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung hoán đổi nhân sự giữa hai ca trực và đối soát mã nội bộ chất chuẩn trùng giữa hồ sơ cũ đã ẩn và hồ sơ mới.

#### ✨ Tính Năng Mới

- Người quản lý có thể hoán đổi trực tiếp hai người ở hai ngày trực khác nhau và giữ nguyên vị trí phân công, bao gồm vị trí chủ trì.
- Công cụ đối soát mã chất chuẩn trùng cho phép quét, lọc, chọn mã đủ điều kiện và xác nhận xử lý có kiểm soát.

#### ⚡ Cải Tiến & Tối Ưu

- Hoán đổi hai ca trong một giao dịch Firestore và ghi nhật ký điều chỉnh lịch trực.
- Hiển thị hồ sơ cũ, hồ sơ mới, trạng thái sổ mã, lý do chặn và kết quả xử lý theo từng mã đối soát.

#### 🐛 Sửa Lỗi Hệ Thống

- Kiểm tra điều kiện vòng đời và quyền sở hữu khi giải phóng mã ở hồ sơ chất chuẩn đã ẩn, hạn chế ảnh hưởng đến hồ sơ mới đang sử dụng mã.
- Bổ sung kiểm thử hồi quy cho hoán đổi ca trực, đối soát mã trùng và giao dịch theo Firestore Rules.

### v26.11.09-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bảo vệ việc cấp, đồng bộ và thu hồi mã nội bộ của chất chuẩn bằng các kiểm tra vòng đời chặt chẽ hơn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Sổ mã phân biệt bản ghi mã chuẩn với các mã bí danh lịch sử, hạn chế nhận nhầm quyền sở hữu khi thu hồi mã.
- Thùng rác hướng dẫn đồng bộ và thu hồi mã chất chuẩn trước khi xóa vĩnh viễn hồ sơ.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn tạo hồ sơ chất chuẩn với mã tái sử dụng khi chưa cấp quyền sở hữu mã đồng thời trong sổ mã.
- Ngăn trả mã còn thuộc hồ sơ đang hoạt động và xóa vĩnh viễn chất chuẩn chưa kết thúc vòng đời mã.
- Ngăn tạo yêu cầu mượn khi chất chuẩn không khả dụng hoặc chưa được giữ chỗ trong cùng giao dịch.

### v26.11.06-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Danh sách nhãn phương pháp thử trong Hoàn trả chuẩn hiển thị gọn trong hộp thoại, hỗ trợ tên phương pháp dài.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Danh sách có thanh cuộn, tự xuống dòng và thu gọn sau khi chọn; áp dụng cả khi Admin tiếp nhận chuẩn trả.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục danh sách lựa chọn tràn màn hình và che nội dung hộp thoại.
- Ngăn chọn trùng nhãn đã thêm và giữ giới hạn 10 nhãn.

### v26.11.06-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Nhãn danh mục trong cửa sổ quản lý chất chuẩn và Hoàn trả chuẩn hiển thị rõ chữ ở cả chế độ sáng và chế độ tối.

#### ✨ Tính Năng Mới

- Nhãn phạm vi công nhận, trạng thái đã ẩn và mã thiết bị có màu chữ phù hợp với nền hiển thị.
- Các ô thống kê xem trước danh mục và danh sách nhãn phương pháp thử giữ độ tương phản rõ ràng trong cửa sổ bật lên.

#### ⚡ Cải Tiến & Tối Ưu

- Màu chữ và màu nền của nhãn danh mục được đồng bộ giữa chế độ sáng và chế độ tối, kể cả trong luồng Hoàn trả chuẩn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi danh sách Nhãn phương pháp thử trong Hoàn trả chuẩn bị hiện trắng hoặc không đọc được nội dung.

### v26.11.06-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Nhãn danh mục trong cửa sổ quản lý chất chuẩn hiển thị rõ chữ ở cả chế độ sáng và chế độ tối.

#### ✨ Tính Năng Mới

- Nhãn phạm vi công nhận, trạng thái đã ẩn và mã thiết bị có màu chữ phù hợp với nền hiển thị.
- Các ô thống kê xem trước danh mục giữ độ tương phản rõ ràng trong cửa sổ bật lên.

#### ⚡ Cải Tiến & Tối Ưu

- Màu chữ và màu nền của nhãn danh mục được đồng bộ giữa chế độ sáng và chế độ tối.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi một số nhãn danh mục bị hiện trắng hoặc khó đọc trong cửa sổ quản lý nhãn.

### v26.11.05-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Thu hồi mã của chuẩn đã ẩn có xem trước, dừng và tiếp tục an toàn khi gián đoạn.
- Bổ sung sổ mã và lịch sử cấp, trả, khôi phục để đối chiếu từng hồ sơ.

#### ✨ Tính Năng Mới

- Tra cứu sổ mã theo trạng thái, tìm kiếm và xuất danh sách CSV.
- Lưu bộ nhớ đệm danh mục bằng IndexedDB để giảm tải lại dữ liệu trên thiết bị.

#### ⚡ Cải Tiến & Tối Ưu

- Tái sử dụng danh mục đã tải đầy đủ cho nhập Excel; kiểm tra chuẩn hóa trước khi áp dụng truy vấn mã tối ưu.
- Hiển thị trạng thái đồng bộ tạm dừng và cho phép thử lại sau khi kết nối hoặc hạn mức phục hồi.
- Tải đúng các sự kiện vòng đời mới nhất và bảo vệ thao tác thu hồi, khôi phục diễn ra đồng thời.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ kết quả chưa xác định khi mất mạng và ghi bổ sung nhật ký mà không trả mã lặp.
- Không coi danh mục có giới hạn hoặc thiếu hồ sơ cũ là danh mục đầy đủ.
- Giữ cache IndexedDB khi localStorage hết dung lượng; đồng bộ dữ liệu và mốc cập nhật cùng nhau.
- Dừng các lượt đếm và gửi thông báo lặp khi Firestore chạm hạn mức; giải thích rõ lỗi hạn mức khi phát hành báo cáo.
- Thử làm mới phiên đăng nhập một lần khi API sao lưu từ chối token hết hạn.

### v26.11.03-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Lịch tháng hiển thị đầy đủ nhân sự, người chủ trì và các vị trí cần xác minh.

#### ✨ Tính Năng Mới

- Thẻ ca cá nhân bổ sung mức kỳ vọng riêng, vai trò chủ trì và đồng nghiệp cùng ca.
- Thống kê nhân sự bổ sung tỷ trọng lượt trực, chênh lệch so với kỳ vọng và ngày trực tiếp theo.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị ghi chú, giờ trực tùy chỉnh và trạng thái chưa phân công trên lịch và các thẻ thông tin.
- Đồng bộ ca cá nhân sắp tới trên máy tính và điện thoại trong phạm vi lịch đang tải.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục việc ẩn bớt tên nhân sự trong ô lịch và bỏ sót ca cá nhân đầu tháng kế tiếp trong phạm vi theo dõi.
- Xác định đồng nghiệp cùng ca theo mã nhân sự và sắp xếp ca tiếp theo theo ngày.

### v26.11.03-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Các mục lựa chọn và cửa sổ bật lên hiển thị rõ chữ ở cả chế độ sáng và chế độ tối.

#### ✨ Tính Năng Mới

- Danh sách lựa chọn có màu nền và màu chữ đồng bộ với giao diện đang sử dụng.
- Nội dung trong các cửa sổ bật lên có màu chữ mặc định rõ ràng, dễ đọc.

#### ⚡ Cải Tiến & Tối Ưu

- Các mục bị vô hiệu hóa trong danh sách lựa chọn vẫn được phân biệt rõ với các mục có thể chọn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi chữ trong một số danh sách lựa chọn và cửa sổ bật lên bị hiện trắng, khó đọc.

### v26.11.03-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung luồng quét, xem trước và thu hồi mã quản lý nội bộ của chuẩn đã ẩn về kho mã chung.

#### ✨ Tính Năng Mới

- Ghi lịch sử cấp–trả bất biến, operation ID chống xử lý trùng và projection theo từng đợt thu hồi.
- Thêm khôi phục hồ sơ có reserve mã atomically, nút dừng sau transaction và xuất báo cáo JSON trên modal thu hồi.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ quy tắc sở hữu mã giữa thêm mới, import, trả mã, khôi phục và công cụ đồng bộ; hồ sơ ẩn chưa trả mã không bị tái cấp nhầm.
- Bảo vệ Firestore Rules cho restore, event lịch sử và batch import trong giới hạn access-call; giữ QR trỏ tới hồ sơ vật lý.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn trạng thái registry sẵn sàng nhưng còn chủ cũ và xử lý riêng mã nghiệp vụ SDHET ngoài kho mã tái cấp.

### v26.10.22-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tải toàn bộ thư mục Phiếu giao nhận mẫu hoặc một thư mục con thành một tệp ZIP.

#### ✨ Tính Năng Mới

- Thêm nút tải ZIP cho thư mục hiện tại và từng thư mục trong danh sách, trên máy tính và điện thoại.
- Giữ cấu trúc thư mục con, thư mục trống và các tệp khi tạo ZIP; hỗ trợ xuất Google Docs, Sheets và Slides.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị tiến trình, cho phép hủy lượt tải và tránh ghi đè khi có tên tệp trùng nhau.
- Thông báo rõ khi thư mục vượt giới hạn tải trên trình duyệt để người dùng chọn từng thư mục con.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.10.20-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mỗi nhân sự có một tường cá nhân để xem lịch sử lượt trực, xu hướng theo tháng và các dấu hiệu dồn ca trong kỳ phân tích.

#### ✨ Tính Năng Mới

- Thêm các khoảng phân tích 3, 6, 12 tháng hoặc toàn bộ lịch sử, kèm biểu đồ cá nhân, bình quân phòng và mức kỳ vọng ước tính.
- Cho phép quản trị viên tạo prompt số liệu riêng cho từng nhân sự, kiểm tra kết quả AI bên ngoài rồi công bố bản nhận xét bất biến lên tường cá nhân.
- Lưu lịch sử nhận xét AI theo nhân sự, kỳ phân tích và dấu vân tay dữ liệu để nhận biết khi lịch trực đã thay đổi.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung heatmap ngày, xu hướng tuần, lượt cuối tuần, khoảng cách giữa các ca và các nhận xét tự động mang tính tham khảo.
- Giữ phân tích theo mã nhân sự, loại trừ ca đã hủy và không suy diễn từ lịch trực sang năng lực, sức khỏe hoặc hiệu suất làm việc.
- Giới hạn quyền công bố nhận xét ở người quản lý lịch trực; bản đã công bố chỉ đọc và không thể sửa hoặc xóa từ client.

#### 🐛 Sửa Lỗi Hệ Thống

- Bổ sung kiểm tra schema Firestore cho nhận xét AI, bao gồm kỳ ngày hợp lệ, độ dài nội dung, dấu vân tay dữ liệu và thời gian tạo từ server.
- Bổ sung test release cho các trường hợp dữ liệu rỗng, vượt biên tháng/năm, nhân sự chưa được phân công và thay đổi lịch làm mất hiệu lực nhận xét cũ.

### v26.10.20-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Xem cách tính mức kỳ vọng của từng nhân sự theo tháng để hiểu rõ sự chênh lệch lượt trực trong kỳ.

#### ✨ Tính Năng Mới

- Mở mục “Kỳ vọng là gì?” trong Lịch trực để xem công thức, ví dụ và ý nghĩa của mức kỳ vọng khi xếp ca.
- Bấm dấu hỏi cạnh mức kỳ vọng của từng nhân sự để xem số lượt, số người có hiệu lực và phép tính của từng tháng.

#### ⚡ Cải Tiến & Tối Ưu

- Giải thích rõ mức kỳ vọng riêng và các ngưỡng gợi ý phân công, giúp người xếp lịch dễ cân bằng lượt trực.
- Hiển thị lý do chưa đủ dữ liệu khi chưa xác định được mức kỳ vọng của nhân sự.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.10.14-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Theo dõi rõ từng bước khi xuất bản report PDF và biết ngay hệ thống đang gửi yêu cầu, chờ GAS hay đã nhận file.

#### ✨ Tính Năng Mới

- Hiển thị cửa sổ tiến trình với thời gian đã chờ, số phần đang xử lý và nút xem PDF sau khi xuất bản thành công.
- Cho phép thử lại từ đúng phần report bị lỗi thay vì tạo lại các phần đã hoàn tất.

#### ⚡ Cải Tiến & Tối Ưu

- Đặt thời gian chờ phản hồi GAS tối đa 7 phút và hướng dẫn kiểm tra Drive khi GAS có thể vẫn đang tạo PDF.
- Giữ trạng thái xuất bản thành công ngay cả khi việc tải lại lịch sử báo cáo gặp lỗi tạm thời.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn đóng cửa sổ và gửi lặp trong lúc report đang được xử lý; báo lỗi rõ ràng khi GAS không trả về đường dẫn PDF.

### v26.10.09-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Trạm Pha Chế có thêm nhiều hóa chất và thuốc thử phổ biến để chọn nhanh khi tính toán pha dung dịch.

#### ✨ Tính Năng Mới

- Tìm hóa chất theo tên tiếng Việt, tiếng Anh, công thức hoặc số CAS ngay cả khi không có mạng.
- Lọc hóa chất theo nhóm để nhanh chóng chọn đúng chất cần pha.

#### ⚡ Cải Tiến & Tối Ưu

- Phân biệt rõ các dạng ngậm nước và các chất có cùng công thức khi chọn hóa chất.
- Hiển thị thông tin nhận diện hóa chất và nhắc kiểm tra độ tinh khiết, nồng độ, khối lượng riêng theo nhãn hoặc chứng nhận của từng lô.

#### 🐛 Sửa Lỗi Hệ Thống

- Khi chuyển giữa hóa chất rắn và lỏng, biểu mẫu xóa thông số của chất trước để tránh dùng nhầm trong phép tính.

### v26.10.09-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bản in bảng theo dõi mẫu ngày hiển thị rõ bộ chỉ tiêu và từng chỉ tiêu kiểm để dễ đối chiếu.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Các chỉ tiêu nằm ngoài bộ được liệt kê đầy đủ, mỗi chỉ tiêu trên một dòng ở cả hai kiểu in.
- Cải thiện cách tính bố cục và ngắt trang để hạn chế thiếu nội dung khi in danh sách chỉ tiêu dài.

#### 🐛 Sửa Lỗi Hệ Thống

- Mẫu chỉ có Trifluralin chỉ hiển thị tên Trifluralin, không kèm dòng thừa về bộ chỉ tiêu.
- Bộ 10 chỉ tiêu TTS được phân công 8/10 hiển thị rõ hai chỉ tiêu còn thiếu là Aldrin và Dieldrin; các chỉ tiêu khác được in riêng từng dòng.

### v26.10.07-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Tạo nhanh danh sách chạy từ các mẫu trong mẻ và sao chép vào Excel, mỗi mẫu nằm trên một hàng riêng.

#### ✨ Tính Năng Mới

- Thêm nút LẬP BATCH NHANH cạnh thao tác của từng mẻ tại Theo Dõi Mẫu & Kết Quả Ngày.
- Điền sẵn phương pháp chạy có thể sửa và tự lấy mã batch của mẻ được chọn; danh sách cập nhật ngay khi đổi phương pháp hoặc chọn mẻ khác.
- Tạo tên theo dạng PHƯƠNG PHÁP_HẬU TỐ_MÃ SỐ MẪU, giữ số 0 đầu và tiền tố chữ của mã mẫu.

#### ⚡ Cải Tiến & Tối Ưu

- Danh sách chạy lấy đúng các mẫu thực tế của từng mẻ, kể cả khi bảng theo dõi đang lọc hoặc gom nhiều mẻ cùng phương pháp.
- Các nút thao tác tự xuống dòng để dễ sử dụng trên màn hình hẹp; hiển thị thông báo khi mẻ chưa có mẫu hoặc mã mẫu chưa đủ thông tin.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.10.07-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Kiểm nghiệm viên xem được toàn bộ tên chỉ tiêu ngoài bộ trên bảng theo dõi mẫu ngày, cửa sổ xem trước và bản in.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bố cục in dạng bảng và dạng thẻ tính theo danh sách chỉ tiêu ngoài bộ đầy đủ.

#### 🐛 Sửa Lỗi Hệ Thống

- Thay phần rút gọn '+Y chỉ tiêu khác' bằng danh sách tên đầy đủ; các chỉ tiêu thuộc bộ tiếp tục hiển thị theo tên bộ.

### v26.10.05-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bỏ qua hình sắc ký đồ và thành phần đính kèm khi nhập Excel kết quả phân tích.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ nguyên dữ liệu bảng tính khi lọc ảnh, đối tượng nhúng và thiết lập máy in khỏi bản Excel dùng để đọc.
- Tự thử lại bằng file gốc nếu đọc hoặc phân tích bản đã lọc thất bại; áp dụng cho worker và chế độ tương thích.
- Hiển thị thống nhất số thành phần đính kèm đã bỏ qua ở hai chế độ nhập Excel.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ nguyên file gốc khi cấu trúc ZIP không được hỗ trợ hoặc metadata không nhất quán.
- Sửa nút In bảng trong checklist hằng ngày để dùng đúng giao diện nút hiện có.

### v26.10.04-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mở Kết Quả Phân Tích với Tất cả thời gian, chỉ lọc ngày khi tự chọn.
- Chọn nhanh hoặc nhập khoảng ngày duyệt để tra cứu đúng các mẻ cần xử lý.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ lựa chọn Tất cả thời gian hoặc khoảng ngày đã chọn khi quay lại danh sách từ mẻ phân tích.
- Giữ trang đang xem khi mở lại Lọc nâng cao mà chưa thay đổi khoảng ngày.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lịch và danh sách chọn nhanh bị che khuất trong Lọc nâng cao; chọn ngày được trên máy tính và điện thoại.
- Lọc danh sách, số mẻ theo trạng thái và lịch sử theo ngày duyệt, kể cả khi ngày phân tích khác ngày duyệt.
- Bỏ giới hạn Hôm nay khi mở Kết Quả Phân Tích lần đầu.

### v26.10.04-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chọn một vài mã mẫu để tách sang mẻ mới dùng SOP khách hàng chỉ định.
- Giữ SOP, kết quả nháp và số liệu QC của các mẫu còn lại trong mẻ gốc.

#### ✨ Tính Năng Mới

- Trong Kết quả → Chuyển SOP, chọn Chọn mã mẫu, đánh dấu mẫu cần chuyển rồi chọn SOP đích.
- Tìm mã mẫu, chọn tất cả hoặc bỏ chọn; xem số mẫu chuyển và số mẫu giữ lại trước khi xác nhận.
- Mở mẻ mới ngay từ thông báo sau khi tách mẫu và chuyển SOP thành công.

#### ⚡ Cải Tiến & Tối Ưu

- Danh sách SOP chuyển đến xét đúng chỉ tiêu được giao cho các mẫu đã chọn, gồm SOP chỉ định thủ công.
- Tính lại vật tư, QC, phiếu thao tác và kiểm tra hằng ngày cho cả hai mẻ sau khi tách.
- Lưu bản nháp trước khi tách; từ chối chuyển nếu thiếu tồn kho, mẻ đã thay đổi hoặc có báo cáo được phát hành.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ kết quả mẫu còn lại khi tách chuyển SOP và ghi rõ mẫu đã chuyển để tra cứu sau này.

### v26.10.03-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chọn đúng SOP chỉ định thủ công khi chuyển quy trình kiểm nghiệm cho mẻ.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Nhận biết SOP chỉ định thủ công ngay trong danh sách SOP chuyển đến.
- Xem lý do SOP chưa đủ điều kiện chuyển, gồm chỉ tiêu còn thiếu hoặc biểu mẫu kết quả chưa có.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục SOP phù hợp bị ẩn khi cùng chỉ tiêu được lưu bằng mã khác nhau ở mẻ cũ và SOP chuyển đến.
- Giữ đúng chỉ tiêu được giao cho từng mẫu khi chuyển SOP của mẻ cũ.

### v26.10.02-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Hiển thị đầy đủ thông báo, trạng thái xử lý và cửa sổ xem trước khi in hoặc xuất PDF từ trang truy xuất.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tinh gọn trang Kết quả bằng cách bỏ bộ chọn và nút Phiếu phân tích bị trùng lặp với luồng thao tác đã chuẩn hóa.

#### 🐛 Sửa Lỗi Hệ Thống

- Hiển thị lại thông báo và cửa sổ xem trước khi in hoặc xuất PDF từ trang truy xuất, giúp người dùng theo dõi kết quả thao tác.
- Hiển thị trạng thái đang tạo tài liệu trên toàn màn hình, tránh bấm in nhiều lần khi hệ thống đang xử lý.

### v26.10.02-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Xem, in và tải PDF phiếu phân tích ngay từ mẻ đã duyệt; chọn nhiều mẻ để in cùng một đợt.
- Tra cứu và in lại đúng phiên bản phiếu trước hoặc sau khi sửa thông số, chuyển SOP.
- Trạm Pha Chế gọn hơn, hỗ trợ chọn hóa chất hoặc nhập công thức để điền thông số tính toán.

#### ✨ Tính Năng Mới

- Duyệt & xem phiếu tại Yêu cầu, mở phiếu các mẻ vừa tạo tại SmartBatch và in phiếu từ Kết quả hoặc Chi tiết mẻ.
- Chọn In nhiều phiếu tại Yêu cầu → Đã duyệt hoặc Kết quả; dùng Tải thêm mẻ để tìm các mẻ cũ.
- Sửa thông số mẻ đã duyệt theo quyền khi chưa có kết quả và không bị người khác khóa; giữ phiếu của các phiên bản trước để truy xuất.
- Tra cứu hóa chất thường dùng và nhập công thức muối, chất ngậm nước để hỗ trợ tính khối lượng mol và quy đổi về chất cần xác định.

#### ⚡ Cải Tiến & Tối Ưu

- Thay Hàng đợi in bằng thao tác Phiếu phân tích tại các màn hình nghiệp vụ; liên kết cũ mở danh sách Kết quả.
- Danh sách mẻ tải từng phần và dùng lại dữ liệu đã xem, giúp mở trang và quay lại khoảng ngày nhanh hơn.
- Trạm Pha Chế tập trung vào năm công việc tính toán và sao chép kết quả; bỏ lưu nháp tự động và phiếu in riêng.
- Nhập nhanh dãy chuẩn & QC, quy đổi kết quả bằng thể tích định mức và hệ số pha loãng, mở thêm bước xử lý khi cần.
- Cửa sổ xem báo cáo dành nhiều diện tích cho tài liệu, gom thao tác ở phía trên; mã mẫu và chỉ tiêu trên bảng theo dõi ngày dễ đọc hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- QR trên phiếu mới mở đúng nhật ký của phiên bản đã duyệt hoặc sửa; phiếu cũ tiếp tục truy xuất theo mã mẻ.
- Chặn in cả nhóm khi thiếu phiếu hoặc dữ liệu gốc, tránh in thiếu mẻ hay nhầm sang phiên bản khác.
- Xóa phiếu đang xem khi đổi tài khoản hoặc quyền truy cập, tránh giữ nội dung của phiên làm việc trước.
- Chặn sửa thông số khi mẻ đã có kết quả, là mẻ tổng hợp hoặc đang bị người khác khóa.

### v26.10.01-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Xem trước trang giấy trước khi in phiếu pha chế, lịch trực, bảng theo dõi mẫu và các hồ sơ nghiệp vụ.
- Phiếu dài tự phân trang, giữ đầy đủ nội dung và hỗ trợ tải PDF theo bố cục đã xem.

#### ✨ Tính Năng Mới

- Phiếu Smart Prep cho năm chế độ tính, có thông tin phương pháp, lượng dự tính/thực tế, công thức, cảnh báo và vùng ký tay.
- In thẻ kho đã đối soát, phiếu kiểm kê theo phạm vi đang lọc và nhãn hóa chất sang chiết A4 tự cắt.
- In phiếu bàn giao mẫu để ghi nhận thực tế, thông tin cấu hình SOP và hồ sơ truy xuất trong phạm vi dữ liệu đã tải.

#### ⚡ Cải Tiến & Tối Ưu

- Preview hỗ trợ zoom vừa chiều rộng, thao tác trên điện thoại, giao diện sáng/tối và thông báo khi nội dung chưa sẵn sàng.
- Lịch trực có preview A4 ngang; bảng theo dõi mẫu giữ lựa chọn danh sách/lưới gọn, dọc/ngang và mô tả mẫu.
- Nhãn chất chuẩn hiển thị mã nội bộ; kiểm tra kích thước A4 và đợi QR/ảnh sẵn sàng trước khi in.

#### 🐛 Sửa Lỗi Hệ Thống

- Hàng đợi giữ thứ tự phiếu và chặn in khi chưa tải đủ dữ liệu.
- Tránh cắt nội dung phiếu SOP dài; lặp đầu bảng và thông tin nhận diện khi sang trang.
- Giữ nội dung đến khi hộp thoại in kết thúc và dọn đúng vùng in khi hủy, đóng hoặc gặp lỗi.
- Giữ đúng phiên bản và thông tin báo cáo khi tải PDF liên tiếp hoặc gặp lỗi in.

### v26.10.01-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Nhận biết người sử dụng ngay tại từng mốc nhật ký và mở phiếu mượn bằng một lần nhấn.
- Tra cứu phiếu mượn hoặc từng lần sử dụng chất chuẩn trong Truy xuất nguồn gốc.

#### ✨ Tính Năng Mới

- Hiển thị ảnh đại diện, lượng dùng và cảnh báo hết chuẩn tại từng lần sử dụng; ghi rõ người nhập bù hồ sơ.
- Xem thông tin phiếu mượn cùng lịch sử gửi yêu cầu, phê duyệt, sử dụng và trả chất chuẩn theo quyền được cấp.

#### ⚡ Cải Tiến & Tối Ưu

- Sắp xếp nhật ký theo thời điểm sử dụng thực tế và cho phép tải thêm lịch sử của phiếu.
- Thông báo rõ khi chỉ đọc được một phần lịch sử hoặc chưa có đủ thông tin, giúp đối chiếu lượng đã dùng chính xác hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Mã phiếu mượn và mã nhật ký sử dụng chất chuẩn được nhận diện đúng khi tra cứu.
- Tránh hiển thị lặp cùng một lần sử dụng và tránh nhầm hồ sơ khi đổi mã tra cứu liên tiếp.
- Tự động tra cứu lại liên kết hồ sơ sau khi khôi phục phiên đăng nhập, giúp mở liên kết được gửi từ đồng nghiệp thuận tiện hơn.

### v26.10.01-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Nhận biết người sử dụng ngay tại từng mốc nhật ký và mở phiếu mượn bằng một lần nhấn.
- Tra cứu phiếu mượn hoặc từng lần sử dụng chất chuẩn trong Truy xuất nguồn gốc.

#### ✨ Tính Năng Mới

- Hiển thị ảnh đại diện, lượng dùng và cảnh báo hết chuẩn tại từng lần sử dụng; ghi rõ người nhập bù hồ sơ.
- Xem thông tin phiếu mượn cùng lịch sử gửi yêu cầu, phê duyệt, sử dụng và trả chất chuẩn theo quyền được cấp.

#### ⚡ Cải Tiến & Tối Ưu

- Sắp xếp nhật ký theo thời điểm sử dụng thực tế và cho phép tải thêm lịch sử của phiếu.
- Thông báo rõ khi chỉ đọc được một phần lịch sử hoặc chưa có đủ thông tin, giúp đối chiếu lượng đã dùng chính xác hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Mã phiếu mượn và mã nhật ký sử dụng chất chuẩn được nhận diện đúng khi tra cứu.
- Tránh hiển thị lặp cùng một lần sử dụng và tránh nhầm hồ sơ khi đổi mã tra cứu liên tiếp.

### v26.10.01-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Nhấn vào số lô, mã sản phẩm, hãng sản xuất hoặc số CAS để sao chép nhanh khi tra cứu chất chuẩn.

#### ✨ Tính Năng Mới

- Sao chép thông tin ngay tại Chi tiết chất chuẩn và cả dạng bảng, dạng thẻ trong Quản lý chất chuẩn.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị gợi ý sao chép và thông báo xác nhận; có thể dùng phím Enter hoặc Space khi chọn trường thông tin.

#### 🐛 Sửa Lỗi Hệ Thống

- Không cho sao chép trường chưa nhập và thông báo rõ khi trình duyệt không cho phép sao chép.

### v26.10.01-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mã QR chất chuẩn hiển thị trở lại để quét, phóng to và in nhãn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ liên kết trong mã QR chất chuẩn đồng nhất với liên kết chia sẻ.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi ảnh QR chất chuẩn không hiển thị trên bản phát hành chính thức.
- Sửa cùng nguyên nhân gây lỗi tạo QR khi in nhãn và giữ các luồng đăng nhập, truy xuất bằng QR hoạt động ổn định.

### v26.10.01-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Xem chất chuẩn rõ ràng trên điện thoại, phóng to mã QR và chia sẻ liên kết cho đồng nghiệp.
- Nhận biết hồ sơ còn thiếu dữ liệu để bổ sung đúng thông tin về lượng, hạn dùng và bảo quản.
- Tra cứu mẻ phân tích bằng mã hồ sơ khi chưa có mã mẻ riêng.

#### ✨ Tính Năng Mới

- Trong Chất chuẩn → Chi tiết, dùng Chia sẻ để gửi liên kết hoặc sao chép liên kết; dùng Phóng to để quét mã QR dễ hơn.
- Xem độ tinh khiết, quy cách, phương pháp thử, thiết bị và chứng nhận phân tích tại tab Hồ sơ & quy chuẩn.

#### ⚡ Cải Tiến & Tối Ưu

- Sắp xếp thông tin chất chuẩn thành các khối dễ đọc và đưa các thao tác mượn, trả, in nhãn xuống thanh thao tác trên điện thoại.
- Hiển thị các mục cần bổ sung và cho phép người có quyền sửa mở nhanh hồ sơ để cập nhật.
- Gắn nhãn Theo nhật ký sử dụng cho ngày mở nắp suy ra từ lịch sử, để người dùng đối chiếu trước khi xác nhận trong hồ sơ.

#### 🐛 Sửa Lỗi Hệ Thống

- Phân biệt lượng chưa nhập với lượng bằng 0; không báo đã hết hoặc hiển thị tỷ lệ còn lại sai khi thiếu dữ liệu.
- Giữ trang chi tiết chất chuẩn hiển thị đầy đủ khi ngày không hợp lệ và chỉ rõ thông tin cần kiểm tra.
- Giữ trống lượng và đơn vị chưa ghi nhận khi sửa hồ sơ, đồng thời yêu cầu nhập đủ trước khi lưu.
- Sửa lỗi mã QR không hiển thị trong một số bản phát hành.
- Hiển thị mã hồ sơ mẻ nhất quán trong Kết quả, khi gộp mẻ, xem báo cáo và đặt tên tệp nhập Excel nếu chưa có mã mẻ riêng.

### v26.09.29-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Đóng gói toàn bộ biểu tượng GHS trong LIMS để loại bỏ request ngoài và ổn định Service Worker dưới CSP nghiêm ngặt.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đóng gói 9 biểu tượng GHS vào assets nội bộ và dùng đường dẫn same-origin.
- Kiểm tra allowlist theo từng CSP directive cho script, connect, frame, worker, image, media, manifest và form.
- Bổ sung guardrail chống inline event-handler và ngăn các phụ thuộc font, icon hoặc avatar CDN ngoài allowlist.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ hoàn toàn request tới upload.wikimedia.org, tránh CSP violation và 504/429 từ dịch vụ ảnh bên ngoài.
- Loại bỏ inline onerror khỏi giao diện tài liệu để script-src không chặn xử lý lỗi ảnh.
- Giữ nguyên CSP tối thiểu, không thêm unsafe-eval hoặc các CDN runtime không cần thiết.

### v26.09.29-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Đồng bộ CSP runtime với toàn bộ tài nguyên an toàn hóa chất và các luồng Firebase Auth, Google Drive, PWA của LIMS.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung allowlist cho request ảnh GHS qua Service Worker trong connect-src.
- Kiểm tra allowlist theo từng CSP directive cho script, connect, frame, worker, image, media, manifest và form.
- Bổ sung guardrail chống inline event-handler và ngăn các phụ thuộc font, icon hoặc avatar CDN ngoài allowlist.

#### 🐛 Sửa Lỗi Hệ Thống

- Cho phép Service Worker tải các biểu tượng GHS từ https://upload.wikimedia.org mà không bị connect-src từ chối.
- Loại bỏ inline onerror khỏi giao diện tài liệu để script-src không chặn xử lý lỗi ảnh.
- Giữ nguyên CSP tối thiểu, không thêm unsafe-eval hoặc các CDN runtime không cần thiết.

### v26.09.29-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Đồng bộ CSP với toàn bộ luồng Firebase Auth, Google Drive, PWA và tài liệu của LIMS.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Kiểm tra allowlist theo từng CSP directive cho script, connect, frame, worker, image, media, manifest và form.
- Bổ sung guardrail chống inline event-handler và ngăn các phụ thuộc font, icon hoặc avatar CDN ngoài allowlist.

#### 🐛 Sửa Lỗi Hệ Thống

- Cho phép Firebase Auth hoàn tất request tới https://apis.google.com/js/api.js qua connect-src, loại bỏ lỗi auth/internal-error khi xử lý Google redirect.
- Loại bỏ inline onerror khỏi giao diện tài liệu để script-src không chặn xử lý lỗi ảnh.
- Giữ nguyên CSP tối thiểu, không thêm unsafe-eval hoặc các CDN runtime không cần thiết.

### v26.09.28-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Đăng nhập Google trên production hoạt động ổn định dưới chính sách CSP nghiêm ngặt.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ allowlist CSP tối thiểu cho Firebase Auth, Google Identity Services, Drive, Firestore, PDF/print và các worker nội bộ.
- Bổ sung kiểm thử hồi quy cho script Firebase Auth tải động từ apis.google.com.

#### 🐛 Sửa Lỗi Hệ Thống

- Cho phép Firebase Auth tải https://apis.google.com/js/api.js, loại bỏ lỗi auth/internal-error khi xử lý Google redirect.
- Giữ nguyên các giới hạn CSP an toàn, không thêm unsafe-inline hoặc unsafe-eval.

### v26.09.28-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Ứng dụng tự đồng bộ và tải lại khi phát hiện client vẫn đang chạy phiên bản PWA cũ đã được cài sẵn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cho phép media và nội dung frame cục bộ dùng blob URL trong CSP để các luồng xem nội dung nội bộ hoạt động đúng mà không nới quyền script.
- Bổ sung kiểm thử hồi quy để ngăn việc đưa lại các phụ thuộc font, icon hoặc avatar CDN đã loại bỏ khỏi runtime.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp tab đang mở bỏ lỡ sự kiện VERSION_READY và tiếp tục bám phiên bản service worker cũ sau khi bản mới đã được cài đặt.

### v26.09.26-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Khôi phục đầy đủ stylesheet, font và icon để giao diện LIMS hiển thị ổn định trên Vercel khi CSP đang bật.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đóng gói Open Sans, Font Awesome và avatar SVG nội bộ thay vì phụ thuộc CDN runtime bên ngoài.
- Thu hẹp CSP sau khi loại bỏ các request font/avatar không cần thiết từ CDN.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi stylesheet bị giữ ở media print khiến toàn bộ layout production rơi về HTML mặc định.
- Sửa lỗi icon Font Awesome không được áp dụng trên production khiến nhiều nút và thẻ chỉ còn ô màu hoặc chữ.
- Sửa lỗi CSP chặn Google Fonts và DiceBear khiến console phát sinh hàng loạt lỗi fetch khi tải dashboard và avatar.

### v26.09.26-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Khôi phục stylesheet production và icon Font Awesome để giao diện LIMS hiển thị đầy đủ trên Vercel khi CSP đang bật.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ cấu hình CSP chặt chẽ, tải CSS trực tiếp và đóng gói bộ icon nội bộ thay vì phụ thuộc CDN bên ngoài.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi stylesheet bị giữ ở media print khiến toàn bộ layout production rơi về HTML mặc định.
- Sửa lỗi icon Font Awesome không được áp dụng trên production khiến nhiều nút và thẻ chỉ còn ô màu hoặc chữ.

### v26.09.26-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Khôi phục đầy đủ stylesheet production để giao diện LIMS hiển thị đúng trên Vercel khi CSP đang bật.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ cấu hình CSP chặt chẽ và tải CSS trực tiếp, không phụ thuộc inline event handler bị CSP chặn.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi stylesheet bị giữ ở media print khiến toàn bộ layout production rơi về HTML mặc định.

### v26.09.26-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn hóa domain Vercel canonical trong công cụ cấu hình môi trường để các origin được thiết lập đúng theo production hiện tại.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Công cụ thiết lập biến môi trường Vercel dùng trực tiếp domain production nafiqpm6.vercel.app.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ domain Vercel cũ không còn tồn tại khỏi cấu hình ALLOWED_ORIGINS.

### v26.09.26-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Đăng nhập bằng QR được bổ sung mã năng lực riêng cho máy tính, chống đọc trộm trạng thái, phát lại và nhận token nhiều lần.
- Truy xuất công khai theo mã yêu cầu chỉ dùng một bản chiếu tối thiểu, không cho người chưa đăng nhập dò dữ liệu yêu cầu hoặc hàng đợi in.
- Thống kê được chuẩn hóa theo dữ liệu nguồn và có cơ chế đối soát lại an toàn khi cập nhật projection thất bại.

#### ✨ Tính Năng Mới

- Bổ sung cơ chế đối soát thống kê có thể chạy lại nhiều lần mà không cộng trừ trùng dữ liệu.
- Bổ sung migration cho dữ liệu truy xuất công khai lịch sử theo request ID.

#### ⚡ Cải Tiến & Tối Ưu

- Dữ liệu Firestore nghiệp vụ chỉ lưu trong bộ nhớ trình duyệt; chế độ thiết bị chỉ còn điều khiển độ bền phiên đăng nhập.
- QR chất chuẩn được tạo hoàn toàn trong ứng dụng thay vì gửi URL và ID sang dịch vụ QR bên thứ ba.
- Telemetry hệ thống dùng đúng monthly_stats và báo trạng thái không xác định khi phép đếm thất bại thay vì hiển thị sai là 0.
- Luồng sửa yêu cầu đã được rà soát để đối soát cả ngày thống kê cũ và mới khi ngày phân tích thay đổi.

#### 🐛 Sửa Lỗi Hệ Thống

- Khóa khả năng lộ poll token của QR login trong mã QR và bổ sung hủy session có xác thực.
- Đảm bảo custom token QR chỉ được phát hành một lần ngay cả khi có nhiều poll đồng thời.
- Bổ sung kiểm thử Firestore rules cho projection truy xuất công khai, hàng đợi đối soát thống kê và quyền truy cập theo vai trò.
- Bổ sung kiểm tra hồi quy quyền camera iOS và loại bỏ CSP cho dịch vụ QR ngoài không còn sử dụng.

### v26.09.25-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Các màn hình chính dùng ngôn ngữ nghiệp vụ nhất quán hơn, tập trung vào việc cần làm và ý nghĩa dữ liệu.
- Thông báo lỗi được rút gọn theo từng thao tác để người dùng biết cách xử lý mà không phải đọc chi tiết hệ thống.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ mã quản lý nội bộ của chất chuẩn nay tập trung vào hồ sơ có vấn đề, mã hiện tại, mã đề xuất, dữ liệu liên quan và kết quả thay đổi.
- Checklist, lập mẻ phân tích, Kết quả, Kho, Cấu hình và tài khoản được đổi nhãn theo thuật ngữ quen thuộc trong phòng thí nghiệm.
- Khi chưa có mã nghiệp vụ, hệ thống hiển thị trạng thái chưa có mã thay vì dùng mã nội bộ của hệ thống làm mã thay thế.
- Các thao tác lưu, tải, xóa và kết nối có thông báo lỗi thống nhất, dễ hiểu và dễ xử lý hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn hiển thị mã nội bộ của hệ thống ở các vị trí đã được chuẩn hóa cho chất chuẩn, mẻ phân tích, hàng đợi in và một số biểu mẫu cấu hình.
- Loại bỏ các nhãn mô tả cách hệ thống vận hành khỏi các màn hình nghiệp vụ như Checklist, lập mẻ, Thùng rác và Kết quả.
- Giảm trường hợp thông báo lỗi chứa nội dung khó hiểu khi thao tác với chất chuẩn, Kho, Cấu hình, Kết quả, truy xuất và tài khoản.

### v26.09.25-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục lỗi danh sách backup 503, Firestore Listen 400 và cảnh báo CSP frame-ancestors trong luồng Google Drive.
- Củng cố quy trình xuất PDF kết quả với thông báo lỗi rõ ràng và khả năng thử lại đúng phần bị lỗi.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ Firebase lên một phiên bản 12.19.0 duy nhất và loại bỏ AngularFire không còn được sử dụng.
- Xem trước Google Docs/Slides qua PDF và Google Sheets qua XLSX bằng proxy same-origin thay cho iframe Google Drive.
- Đưa Thư viện công thức vào khu vực Cài đặt và đồng bộ đường dẫn từ menu, QR và phân quyền.

#### 🐛 Sửa Lỗi Hệ Thống

- API danh sách backup trả trạng thái thiết lập khi Google Drive chưa sẵn sàng thay vì HTTP 503.
- Ngăn metadata báo cáo đã xuất bị ghi đè khi retry theo từng chunk và giữ đúng phiên bản báo cáo đã thành công.
- Cải thiện xử lý phản hồi GAS để phân biệt lỗi HTTP, HTML, body rỗng và JSON không hợp lệ khi tạo PDF.

### v26.09.24-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Tối ưu đồng bộ nền để yêu cầu, cấu hình hệ thống và dữ liệu chất chuẩn cập nhật nhất quán hơn giữa các màn hình.
- Giảm các lượt đọc Firestore dư thừa trong đăng nhập, nhập dữ liệu và quy trình cấp phát/hoàn trả chất chuẩn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- DeltaSync xử lý an toàn khi bộ nhớ localStorage đầy, giữ con trỏ đồng bộ trong phiên và tự dọn các cache không còn hoạt động trước khi thử ghi lại.
- Danh mục chất chuẩn duy trì snapshot hoàn chỉnh dùng chung cho báo cáo và import, đồng thời cập nhật cache trực tiếp từ dữ liệu transaction đã xác nhận.
- Import nhật ký chất chuẩn chỉ truy vấn lịch sử theo đúng ngày cần kiểm tra và tái sử dụng các document đã đọc trong bước kiểm tra trùng.

#### 🐛 Sửa Lỗi Hệ Thống

- Yêu cầu đang chờ được loại khỏi cache ngay khi chuyển sang trạng thái khác, tránh hiển thị dữ liệu pending đã cũ.
- Kiểm tra đổi SOP dùng chữ ký dữ liệu ổn định để phát hiện thay đổi đồng thời chính xác hơn trước khi ghi cập nhật.

### v26.09.24-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Cập nhật phần nhập kết quả của SOP 03 theo thay đổi hiện có trên nhánh main.
- Sửa lỗi SOP 9.20 Chloroform có thể lỗi khi mở màn hình nhập kết quả trước khi dữ liệu dòng được khởi tạo đầy đủ.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- SOP 9.20 Chloroform tải dữ liệu master bất đồng bộ mà không chặn quá trình khởi tạo dữ liệu kết quả cần cho giao diện.
- Tự đồng bộ trạng thái QC cuối cho các bản ghi Chloroform cũ đã đánh dấu hoàn tất nhưng chưa có dòng QC_FINAL.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn lỗi TypeError khi giao diện SOP 9.20 Chloroform truy cập trạng thái lựa chọn trước khi resultData được khởi tạo.

### v26.09.21-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Thống kê lượt trực đêm so sánh từng nhân sự với mức kỳ vọng theo các tháng họ thực sự có hiệu lực.
- Giữ riêng hai hồ sơ Huỳnh và Huynh theo ID, không gộp hai người chỉ vì tên gần giống nhau.

#### ✨ Tính Năng Mới

- Hiển thị mức kỳ vọng riêng, phần trăm lệch, số tháng hiệu lực và đường kỳ vọng tương ứng trong thống kê, dashboard và biểu đồ.

#### ⚡ Cải Tiến & Tối Ưu

- Mỗi tháng phân bổ tổng lượt trực cho đúng nhóm nhân sự có hiệu lực trong tháng đó; nhân sự mới bắt đầu từ đầu tháng xuất hiện đầu tiên.
- Nhân sự ngừng sử dụng kết thúc hiệu lực vào cuối tháng có lượt cuối; cùng một công thức được dùng cho trang thống kê, dashboard và gợi ý xếp ca.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ cách chia tổng lượt cho toàn bộ số người trong lịch sử, vốn làm sai lệch phần trăm So với bình quân khi có người mới tham gia hoặc đã nghỉ.
- Bổ sung kiểm thử hồi quy cho mốc bắt đầu, mốc kết thúc, nhân sự chưa đủ dữ liệu và hai tên Huỳnh/Huynh.

### v26.09.21-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn hóa Superadmin thành tài khoản Manager có cờ bảo vệ tin cậy, dùng cùng một định nghĩa trên giao diện và lớp bảo mật Firestore.
- Tăng cường bảo vệ tài khoản quản trị gốc để dữ liệu quyền sai lệch không thể vô tình nhận đặc quyền Superadmin.

#### ✨ Tính Năng Mới

- Bổ sung công cụ quản trị tin cậy để kiểm tra, cấp và thu hồi Superadmin theo UID với bước xác nhận rõ ràng.

#### ⚡ Cải Tiến & Tối Ưu

- Các màn hình và dịch vụ dùng chung kiểm tra Manager/Superadmin thay vì tự kiểm tra role rải rác.
- Bổ sung tài liệu vận hành và bất biến bảo mật cho việc quản lý Superadmin.

#### 🐛 Sửa Lỗi Hệ Thống

- Cờ protectedAdmin chỉ cấp đặc quyền Superadmin khi tài khoản đồng thời có role Manager.
- Bổ sung kiểm thử Firestore Rules để ngăn profile Staff có protectedAdmin nhận quyền quản trị cao nhất.

### v26.09.20-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Quy trình yêu cầu, duyệt, cấp và hoàn trả chất chuẩn được ràng buộc chặt chẽ hơn giữa phiếu yêu cầu và trạng thái thực tế của lọ chuẩn.
- Gán chuẩn trực tiếp được thực hiện trong một giao dịch nguyên tử, tránh để lại yêu cầu chờ hoặc khóa lô khi thao tác bị gián đoạn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Xuất Excel yêu cầu chất chuẩn đọc toàn bộ lịch sử có phân trang thay vì chỉ dùng tối đa 1.000 bản ghi trong bộ nhớ màn hình.
- Nút Yêu cầu mua sắm của quản lý mở đúng danh sách chờ xử lý.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ nguyên lượng dự kiến đã khai báo khi quản lý mở hộp duyệt và xác nhận giao chuẩn.
- Gộp cập nhật mục đích, lượng dự kiến và thao tác cấp chuẩn vào cùng một giao dịch để không phát sinh trạng thái nửa hoàn tất.
- Siết Firestore Rules để người vận hành chỉ được tạo hoặc chuyển trạng thái yêu cầu theo các luồng duyệt, từ chối, tiếp tục sử dụng, hoàn trả, gán trực tiếp và nhập bù hợp lệ.

### v26.09.20-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Mẻ đã xuất đủ báo cáo sẽ tự trở về trạng thái hoàn tất nếu người dùng chỉ mở khóa chỉnh sửa nhưng không thay đổi dữ liệu.
- Báo cáo đã phát hành chỉ mất hiệu lực khi hệ thống phát hiện dữ liệu có ảnh hưởng đến báo cáo thực sự thay đổi.

#### ✨ Tính Năng Mới

- Phiên mở khóa không thay đổi được tự kiểm tra sau 3 phút và tự khóa lại; khi quay về danh sách, hệ thống kiểm tra và khóa lại ngay nếu dữ liệu vẫn nguyên vẹn.

#### ⚡ Cải Tiến & Tối Ưu

- Tiến độ xuất báo cáo dùng chung một cơ chế tính coverage, loại trừ mẫu QC nội bộ và hỗ trợ đúng báo cáo ALL chia nhiều phần.
- Thao tác chọn mẫu trên giao diện không bị xem là thay đổi nội dung báo cáo.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp báo cáo hiển thị 100% nhưng mẻ vẫn ở trạng thái nháp sau khi mở khóa thủ công.
- Khắc phục trạng thái xuất từng phần bị ghi nhận như nháp chủ động, làm cơ chế tự hoàn tất không thể phục hồi đúng trạng thái.

### v26.09.20-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung nghiệp vụ Chuyển SOP ngay từ danh sách phiếu và màn hình nhập kết quả, giúp đổi phương pháp cho mẻ phù hợp mà vẫn giữ đầy đủ truy vết.
- Đồng bộ việc chuyển SOP với dữ liệu mẻ, tồn kho, Daily Checklist, thống kê và nhật ký hoạt động trong cùng một giao dịch được kiểm soát.

#### ✨ Tính Năng Mới

- Người có quyền duyệt SOP có thể chuyển mẻ đã duyệt hoặc đang nhập nháp sang SOP khác khi SOP đích phủ đủ chỉ tiêu và có biểu mẫu kết quả tương ứng.
- Hiển thị bước kiểm tra trước khi chuyển SOP và chặn thao tác khi mẻ đã phát hành báo cáo, thuộc cấu trúc master/child hoặc đang bị người khác khóa chỉnh sửa.

#### ⚡ Cải Tiến & Tối Ưu

- Khu vực báo cáo đang hoạt động và lịch sử được sắp xếp rõ hơn, tránh hiển thị trùng phiên bản đang còn hiệu lực trong danh sách lịch sử.
- Khi chỉnh sửa phiếu đã duyệt, việc đổi SOP trực tiếp trong máy tính SOP được khóa và dẫn người dùng sang đúng nghiệp vụ Chuyển SOP.
- Nút Chuyển SOP được mở cho người có quyền duyệt SOP trên danh sách phiếu đã duyệt, không phụ thuộc quyền quản trị hệ thống.

#### 🐛 Sửa Lỗi Hệ Thống

- Siết Firestore Rules để thay đổi định danh SOP chỉ được thực hiện qua giao dịch Chuyển SOP hợp lệ, đồng thời yêu cầu xóa kết quả đang hoạt động và cập nhật các dữ liệu liên quan nhất quán.

### v26.09.20-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tách Lịch trực, Nhân sự và Thống kê thành ba khu vực rõ ràng để thao tác nhanh hơn trên điện thoại, máy tính bảng và máy tính.
- Gom điều hướng kỳ, bộ lọc nhân sự và các công cụ xuất lịch thành cụm gọn, giảm tình trạng nút bị chen chúc trên màn hình nhỏ.

#### ✨ Tính Năng Mới

- Chuyển nhanh giữa dạng Tháng, Tuần và Danh sách; bộ lọc cho phép xem tất cả ca, ca của tôi hoặc ca của từng nhân sự.
- Menu Công cụ tập trung thao tác tạo khung lịch, nhập lịch, sao chép hoặc tải ảnh, in lịch và xuất CSV.

#### ⚡ Cải Tiến & Tối Ưu

- Danh sách ca trên điện thoại ưu tiên thao tác chính và đưa các thao tác phụ vào menu gọn hơn.
- Thông báo đổi ca chỉ nhấn mạnh các yêu cầu đang cần chính người dùng xử lý.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.09.19-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn hóa manifest cho ứng dụng dùng hash routing, bao gồm launch URL, shortcut, định danh và màu giao diện PWA.
- Khắc phục mở sai màn hình khi người dùng bấm push notification trong lúc ứng dụng đang đóng.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung regression contract cho installability, standalone mode, manifest shortcut, service worker và chính sách offline online-first.
- Đồng bộ theme color giữa web manifest và document metadata để splash/status bar nhất quán hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục shortcut PWA mở URL không tương thích HashLocationStrategy.
- Khắc phục FCM cold launch dùng route nội bộ trực tiếp thay vì URL PWA dạng hash.

### v26.09.19-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Đưa header mobile vào luồng bố cục tự nhiên để nội dung luôn bắt đầu sau đúng chiều cao header thực tế.
- Phiếu giao nhận mẫu được kiểm tra trực tiếp ở viewport 390x844 và 320x720, không còn bị header chồng lên nội dung.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Loại bỏ công thức offset mobile riêng giữa header và vùng nội dung, giảm sai lệch trên PWA có safe area.
- Bổ sung kiểm tra hình học mobile để phát hiện hồi quy khi header che phần đầu trang.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục dứt điểm trường hợp header PWA mobile che phần đầu của Phiếu giao nhận mẫu và các màn hình dùng app shell.

### v26.09.19-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục header trên PWA mobile có thể che nội dung khi thiết bị có status bar hoặc notch.
- Ổn định bố cục đăng nhập trên màn hình hẹp để tab và nội dung không bị cắt ngang.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ khoảng trống nội dung với chiều cao thực của mobile header khi có safe-area-inset-top.
- Bổ sung regression contract cho mobile header safe area và giới hạn chiều rộng giao diện đăng nhập.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục Phiếu giao nhận mẫu và các màn hình PWA mobile có thể bị header/status bar lấn lên phần nội dung đầu trang.
- Khắc phục thẻ đăng nhập, tab phương thức đăng nhập và lựa chọn chế độ thiết bị bị tràn hoặc cắt ở viewport hẹp.

### v26.09.19-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tối ưu giao diện trên điện thoại, tablet và màn hình landscape hẹp để các luồng chính không còn bị ép cột, tràn ngang hoặc khó thao tác.
- SOP Editor tự chuyển sang bố cục xếp dọc trên màn hình dưới desktop và giữ bố cục hai cột khi đủ không gian.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tăng vùng chạm cho nút, checkbox, bộ lọc, bộ chọn ngày và các thao tác quan trọng trên mobile trong Dashboard, Checklist, Standards, Requests, Results và Settings.
- Cải thiện bố cục responsive cho Duty Stats, Target Groups, Standard Usage, Print Queue và các màn hình quản trị để giữ nội dung dễ đọc ở độ rộng nhỏ.
- Mở rộng browser acceptance audit với ma trận responsive cho SOP Editor, kiểm tra overflow và phục hồi đúng media mode sau kiểm thử in.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục các trường hợp control bị co quá hẹp, nút khó bấm, filter/menu bị lệch hoặc rơi khỏi viewport trên điện thoại.
- Khắc phục Date Picker cỡ nhỏ trên mobile để input và nút mở/xóa lịch có vùng chạm phù hợp mà vẫn giữ mật độ desktop.
- Khắc phục audit sau bước in bị giữ ở print media khiến phép đo layout responsive trả về kích thước 0.

### v26.09.18-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Siết release gate để mọi test file trong repo phải được một release runner tham chiếu, giúp ngăn regression bị bỏ sót khi CI vẫn xanh.
- Khắc phục race condition của QR scanner khi rời màn hình trong lúc thư viện camera đang tải.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đưa các test trước đây nằm ngoài npm test vào release gate cho Auth/device mode, formatting, Standards cleanup, Results, Smart Batch và Daily Checklist.
- Nâng Firebase Admin lên 14.4.0, cập nhật cây dependency và giữ tương thích CommonJS cho Vercel API runtime.
- Làm sạch production dependency audit về 0 vulnerabilities và loại bỏ trạng thái npm dependency invalid ở các nhánh uuid production.

#### 🐛 Sửa Lỗi Hệ Thống

- QR scanner dùng reader ID riêng cho từng instance, hủy an toàn sau async load/start và không còn cố khởi tạo camera trên DOM đã bị destroy.
- Bổ sung regression contract cho vòng đời QR scanner và kiểm tra tự động phát hiện test file chưa được release runner bao phủ.
- Khắc phục lỗi Firebase Admin runtime do jwks-rsa 4.x gọi jose ESM từ CommonJS bằng dependency override tương thích đã được runtime test bảo vệ.

### v26.09.18-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tái cấu trúc widget Lịch trực trên Dashboard để giữ đầy đủ thông tin vận hành và thống kê nhân sự nhưng giảm đáng kể chiều cao, giúp truy cập nhanh hơn các phân hệ phía dưới.

#### ✨ Tính Năng Mới

- Bổ sung dải tóm tắt vận hành, cảnh báo ca cần xác minh và yêu cầu đổi ca trực ngay trên Dashboard.
- Bổ sung luồng đổi ca dạng drawer trên màn hình Lịch trực, kèm chỉ báo yêu cầu đang chờ xử lý trên desktop và mobile.

#### ⚡ Cải Tiến & Tối Ưu

- Thu gọn Trực hôm nay, Ca của bạn và Thống kê theo người; giữ tổng lượt và độ lệch so bình quân nhưng chuyển các chỉ số công bằng chuyên sâu sang trang thống kê đầy đủ.
- Tối ưu lịch tháng theo kiểu fit-to-screen với lưới 5/6 tuần tự co giãn, hiển thị trạng thái xác minh, ca của bạn, người chủ trì và số nhân sự bổ sung mà không cần cuộn dọc calendar.
- Chuyển bố cục Calendar và Thống kê sang hai cột từ màn hình laptop rộng, đồng thời giới hạn vùng cuộn thống kê ở viewport hẹp để Dashboard gọn hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ phần Ca sắp tới bị lặp trên Dashboard desktop và các KPI trùng thông tin, giúp giảm chiều cao widget và tránh lặp dữ liệu.
- Khắc phục tình trạng calendar và thống kê vẫn xếp dọc trên nhiều màn hình laptop do breakpoint quá muộn.

### v26.09.17-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Toàn bộ trường ngày nghiệp vụ trong LIMS dùng chung Soft UI Date Picker, hiển thị ổn định định dạng DD/MM/YYYY và lưu trữ date-only theo ISO YYYY-MM-DD.

#### ✨ Tính Năng Mới

- Bổ sung calendar popover dùng chung với preset nghiệp vụ, nhập nhanh DDMMYYYY, keyboard navigation, CVA/Reactive Forms, ngModel và Signal model.
- Thêm cơ chế căn chỉnh left/right/auto và clamp popover theo viewport để lịch không bị cắt trên màn hình nhỏ.

#### ⚡ Cải Tiến & Tối Ưu

- Tối ưu Date Range Filter cho mobile bằng field full-width, layout xếp dọc dưới breakpoint sm, input 16px và touch affordance.
- Chuẩn hóa date-only arithmetic và xử lý timezone cho date range, đồng thời bổ sung guardrail tự động ngăn native date input quay lại production.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi cắt hai chữ số cuối của năm trong các container hẹp như Hiệu Suất Phân Tích, request list và standards modal.
- Khắc phục nguy cơ popover tràn mép trái/phải và lệch ngày do timezone khi lọc, nhập hoặc xuất dữ liệu nghiệp vụ.

### v26.09.17-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Logo trong giao diện LIMS nay dùng riêng bản thương hiệu nền trong suốt, giúp hiển thị tự nhiên trên cả nền sáng và nền tối mà không còn khung app icon màu trắng.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tách rõ logo dùng trong giao diện với bộ icon PWA/iOS để mỗi loại tài nguyên phục vụ đúng ngữ cảnh hiển thị.
- Đơn giản hóa LogoComponent về một nguồn ảnh thương hiệu 512 px, giữ đầy đủ chi tiết và hiệu ứng của logo ở mọi kích thước UI.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ các lớp bo góc, cắt tràn, viền và scale thừa quanh logo tại sidebar, màn hình đăng nhập và màn hình khởi động để logo không còn bị cắt hoặc đóng khung sai.

### v26.09.16-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung quy trình đổi ca/trực hộ ngay trong LIMS: người được đề nghị xác nhận, quản lý phê duyệt và lịch chỉ được cập nhật khi dữ liệu ca vẫn còn khớp với thời điểm gửi yêu cầu.
- Lịch trực có thêm chế độ xem theo tuần, biểu đồ thống kê trực và khả năng sao chép hoặc tải ảnh PNG để chia sẻ nhanh.
- Giao diện điều hướng, dashboard và nhiều màn hình nghiệp vụ được đồng bộ theo hệ Soft UI mới để dễ đọc, thao tác tốt hơn trên desktop lẫn màn hình hẹp.

#### ✨ Tính Năng Mới

- Thêm yêu cầu đổi ca hai chiều hoặc trực hộ với trạng thái xử lý, lịch sử audit, thời hạn yêu cầu và thông báo tới đúng người liên quan.
- Thêm màn hình tuần cho lịch trực, bộ xuất ảnh lịch theo tuần/tháng và biểu đồ phân bố ngày thường, cuối tuần, lượt chủ trì và mức bình quân phòng lab.
- Bổ sung các UI primitive dùng chung gồm Timeline, Progress và Avatar Group để thống nhất cách hiển thị trạng thái và tiến độ trên toàn hệ thống.

#### ⚡ Cải Tiến & Tối Ưu

- Tách modal phân công lịch trực thành component riêng, nhóm gợi ý nhân sự theo tải 90 ngày và hiển thị cảnh báo ca liền kề rõ hơn khi xếp lịch.
- Cải tiến header, shell, navigation panel và các màn hình Dashboard, Checklist, Kết quả, Tiêu chuẩn, Target, Truy xuất cùng một số workspace khác để giảm mật độ thông tin và tăng tính nhất quán.
- Mở rộng bộ contract test và kiểm thử quy tắc Firestore cho các thành phần UI mới và luồng đổi ca.

#### 🐛 Sửa Lỗi Hệ Thống

- Siết quyền đọc/ghi yêu cầu đổi ca trong Firestore Rules, kiểm tra snapshot ca trước khi phê duyệt và chỉ cho phép các thay đổi trạng thái hợp lệ theo từng vai trò.
- Mở rộng API notification cho toàn bộ vòng đời yêu cầu đổi ca, đồng thời kiểm tra người gửi, trạng thái và người nhận trước khi phát thông báo.
- Khắc phục một số vấn đề bố cục, responsive và hiển thị trạng thái phát sinh khi chuẩn hóa các màn hình sang bộ UI dùng chung.

### v26.09.15-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Bản in Theo Dõi Mẫu & Kết Quả Ngày rút gọn SOP theo dạng Tên SOP · X mẫu và ưu tiên tên bộ chỉ tiêu thay cho danh sách target dài.
- Màn hình theo dõi ngày dùng cùng cơ chế nhận diện bộ chỉ tiêu để các mẻ lớn dễ đọc hơn nhưng vẫn có thể mở toàn bộ danh sách chỉ tiêu.
- Nhóm chỉ tiêu lớn thiếu dưới 5 chỉ tiêu được nhận diện gần đúng và luôn ghi rõ tỷ lệ khớp cùng các chỉ tiêu còn thiếu.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Nhận diện đồng thời nhiều bộ chỉ tiêu cấu hình trong một nhóm phân công và loại bỏ các bộ con bị bao hàm để tránh lặp thông tin.
- Tính số chỉ tiêu đã được đại diện bằng hợp các target thực tế để tránh cộng trùng giữa các nhóm có giao nhau.
- Bộ tính bố cục màn hình và bản in sử dụng nội dung rút gọn mới để hạn chế card quá rộng và giảm xuống dòng không cần thiết.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa trường hợp mẫu L9308 không được rút gọn theo các bộ Nhóm Chlor, Nhóm Cúc và Nhóm Lân do Nhóm Lân thiếu Chlorfenvinphos và Isofenphos methyl.
- Không còn hiển thị số hiệu và phiên bản SOP trong dòng SOP của bản in checklist ngày.
- Giữ khả năng truy xuất đầy đủ target bằng nút Xem danh sách ngay cả khi giao diện đang hiển thị tên bộ chỉ tiêu rút gọn.

### v26.09.15-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Màn hình đăng nhập dùng một lựa chọn thống nhất giữa Máy dùng chung và Duy trì đăng nhập cho Google, mật khẩu và QR.
- Chế độ Máy dùng chung tiếp tục ưu tiên an toàn phiên đăng nhập, còn thiết bị cá nhân có thể duy trì phiên qua lần mở trình duyệt tiếp theo.
- Bản in checklist hiển thị số mẻ vật lý và phiên bản SOP để phản ánh đúng khối lượng thao tác thực tế.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung hướng dẫn chế độ thiết bị ngay trên màn hình đăng nhập và hỗ trợ thao tác bàn phím cho bộ chọn chế độ.
- Đồng bộ trạng thái chế độ thiết bị qua một nguồn duy nhất để các luồng đăng nhập Google, mật khẩu, QR và idle-timeout dùng cùng cấu hình.
- Bổ sung dữ liệu khóa CocoaPods/workspace cho phần iOS để môi trường native có thể tái lập dependency ổn định hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ tình trạng hai cờ Máy dùng chung và Duy trì đăng nhập có thể xung đột; dữ liệu cũ được tự động chuyển về chế độ thiết bị hợp lệ và mặc định an toàn.
- Chờ Firebase persistence hoàn tất trước khi đăng nhập để tránh race condition khi người dùng vừa đổi chế độ thiết bị.
- Sửa metadata bản in checklist từ số mẫu duy nhất sang số mẻ vật lý, đồng thời hiển thị phiên bản SOP khi có.

### v26.09.14-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Chế độ Một mẫu duy nhất có workspace split-view với preview phân rã mẻ theo thời gian thực.
- Planner dùng chung phân bổ target theo SOP, matrix, tồn kho và forced assignment một cách nhất quán.
- Luồng commit chỉ tạo mẻ khi toàn bộ target đã được bao phủ và tài nguyên đã được kiểm tra.

#### ✨ Tính Năng Mới

- Bổ sung SingleSampleDispatchWorkspaceComponent độc lập cho chế độ Một mẫu duy nhất.
- Bổ sung chẩn đoán target chưa được phân phối và candidate SOP thay thế khi forced SOP không hợp lệ.

#### ⚡ Cải Tiến & Tối Ưu

- Debounce preview, fingerprint draft và sequence guard để loại bỏ preview cũ trong các thao tác nhập nhanh.
- Đồng bộ draft hai chiều, hỗ trợ mô tả mẫu từ master/alias và cho phép matrix tùy chọn khi SOP không yêu cầu lọc nền.
- Tách UI chế độ Một mẫu duy nhất khỏi wizard Ghép nhiều mẫu và bổ sung các contract/guardrail test tương ứng.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn commit kế hoạch còn target chưa được phân phối, thiếu tồn kho, lỗi công thức hoặc đang tính toán.
- Không còn fallback âm thầm khi forced SOP không tồn tại, không chứa target hoặc xung đột matrix.
- Khôi phục masterId cho snapshot mô tả mẫu và thay thế icon fa-times không còn phù hợp với UI guardrails.
- Đồng bộ toàn bộ màu nhấn của workspace Một mẫu duy nhất về palette Soft UI fuchsia để đáp ứng UI contract của feature.

### v26.09.14-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chế độ Một mẫu duy nhất có workspace split-view với preview phân rã mẻ theo thời gian thực.
- Planner dùng chung phân bổ target theo SOP, matrix, tồn kho và forced assignment một cách nhất quán.
- Luồng commit chỉ tạo mẻ khi toàn bộ target đã được bao phủ và tài nguyên đã được kiểm tra.

#### ✨ Tính Năng Mới

- Bổ sung SingleSampleDispatchWorkspaceComponent độc lập cho chế độ Một mẫu duy nhất.
- Bổ sung chẩn đoán target chưa được phân phối và candidate SOP thay thế khi forced SOP không hợp lệ.

#### ⚡ Cải Tiến & Tối Ưu

- Debounce preview, fingerprint draft và sequence guard để loại bỏ preview cũ trong các thao tác nhập nhanh.
- Đồng bộ draft hai chiều, hỗ trợ mô tả mẫu từ master/alias và cho phép matrix tùy chọn khi SOP không yêu cầu lọc nền.
- Tách UI chế độ Một mẫu duy nhất khỏi wizard Ghép nhiều mẫu và bổ sung các contract/guardrail test tương ứng.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn commit kế hoạch còn target chưa được phân phối, thiếu tồn kho, lỗi công thức hoặc đang tính toán.
- Không còn fallback âm thầm khi forced SOP không tồn tại, không chứa target hoặc xung đột matrix.
- Khôi phục masterId cho snapshot mô tả mẫu và thay thế icon fa-times không còn phù hợp với UI guardrails.

### v26.09.13-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Bộ lọc chuẩn đang hoạt động đã được triển khai đồng bộ trên các luồng vận hành.
- Các chuẩn đã xóa mềm vẫn được giữ nguyên cho khôi phục, audit và các nghiệp vụ lịch sử.
- Cấu hình index production đã được tinh chỉnh theo phản hồi kiểm tra của Firestore.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ điều kiện trạng thái hoạt động trong truy vấn Firestore để không đọc lại các chuẩn đã xóa mềm trong luồng thường ngày.
- Tinh chỉnh bộ composite index chỉ còn các tổ hợp thực sự cần cho danh sách, FEFO, dashboard và báo cáo vận hành.
- Giữ telemetry cho các đường đọc chất chuẩn trước đây chưa được theo dõi đầy đủ.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ composite index status + mã tài liệu không cần thiết theo kiểm tra cấu hình Firestore.
- Giữ lớp lọc client-side để bảo vệ giao diện khi dữ liệu trạng thái và cờ xóa mềm không nhất quán.

### v26.09.13-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Danh sách chất chuẩn, dashboard và các tra cứu vận hành chỉ tải các chuẩn đang hoạt động.
- Các chuẩn đã xóa mềm vẫn được giữ nguyên cho khôi phục, audit và các nghiệp vụ lịch sử.
- Không thay đổi cách hiển thị hoặc quy trình sử dụng chất chuẩn của nhân viên.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đưa điều kiện trạng thái hoạt động vào truy vấn Firestore để không đọc lại các chuẩn đã xóa mềm trong luồng thường ngày.
- Bổ sung các chỉ mục cần thiết cho truy vấn danh sách, FEFO, dashboard và báo cáo vận hành.
- Bổ sung telemetry cho các đường đọc chất chuẩn trước đây chưa được theo dõi đầy đủ.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn chuẩn có trạng thái DELETED lọt vào kết quả query vận hành trước khi client lọc dữ liệu.
- Giữ lớp lọc client-side để bảo vệ giao diện khi dữ liệu trạng thái và cờ xóa mềm không nhất quán.

### v26.09.13-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Thông báo được tạo và hiển thị ổn định hơn trong các quy trình xử lý của phòng kiểm nghiệm.
- Mở ứng dụng sau khi có bản cập nhật nhẹ nhàng hơn, giảm các cảnh báo không cần thiết.
- Thông tin của từng tài khoản được giữ đúng hơn khi đăng nhập lại hoặc chuyển phiên làm việc.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giảm cảnh báo lặp lại khi ứng dụng kiểm tra và hoàn tất cập nhật.
- Dọn thông báo cũ an toàn hơn mà không ảnh hưởng đến danh sách thông báo hiện tại.
- Giữ nội dung hiển thị đúng tài khoản đang sử dụng khi chuyển đổi phiên đăng nhập.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi một số thông báo không được tạo hoặc không hiển thị do lỗi xử lý phía máy chủ.
- Sửa lỗi cảnh báo quyền truy cập xuất hiện lặp lại khi dọn các thông báo đã hết hạn.
- Sửa cảnh báo preload xuất hiện khi mở các phần nội dung được cập nhật của ứng dụng.

### v26.09.13-b03

#### 🚀 Điểm Nổi Bật Bản Này

- npm audit toàn bộ dependency và audit production đều về 0 vulnerability; Angular, Firebase và công cụ build đã được nâng lên nhánh tương thích hiện hành.
- Cài sạch npm ci đã loại thêm các cảnh báo deprecated cũ của ExcelJS mà không làm thay đổi API ứng dụng.
- Lint, typecheck, build production và toàn bộ test suite LIMS đều đạt sau khi cài sạch từ package-lock.json.

#### ✨ Tính Năng Mới

- Tách Firebase CLI khỏi dependency tree ứng dụng và cố định phiên bản CLI trong các lệnh deploy/emulator, tránh xung đột stream-json trong harness.
- Thay contract type-only của Vercel bằng type contract nội bộ để API typecheck không kéo theo package dev đã lỗi thời.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa Date từ workbook đã parse theo wall-clock Excel và giữ ngày không có giờ ổn định giữa các timezone.
- Persist bản nháp pha chế một lượt đồng bộ khi khởi tạo để bản nháp rỗng được dọn ổn định ngay cả khi effect scheduler chưa flush.
- Harness emulator tắt các dò metadata/diagnostic log dự kiến, giữ output test tập trung vào lỗi thật.
- ExcelJS dùng các nhánh archiver, fast-csv và unzipper hiện hành đã kiểm thử tương thích để loại bỏ nhóm glob/inflight/lodash.isequal/fstream cũ.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa template Angular 20 dùng pipe date với fallback rõ ràng, loại bỏ cảnh báo compiler strict template.
- Sửa chuyển đổi Buffer sang ArrayBuffer trong luồng Google Drive backup để tương thích TypeScript/Node fetch hiện hành.
- Loại bỏ các advisory transitive còn lại bằng nâng cấp/override có kiểm soát và xác nhận lại bằng npm ci sạch.
- Xác nhận round-trip XLSX/CSV của các dependency Excel đã thay thế, bảo đảm đọc/ghi workbook vẫn hoạt động.

### v26.09.13-b02

#### 🚀 Điểm Nổi Bật Bản Này

- npm audit toàn bộ dependency và audit production đều về 0 vulnerability; Angular, Firebase và công cụ build đã được nâng lên nhánh tương thích hiện hành.
- Lint, typecheck, build production và toàn bộ test suite LIMS đều đạt sau khi cài sạch từ package-lock.json.

#### ✨ Tính Năng Mới

- Tách Firebase CLI khỏi dependency tree ứng dụng và cố định phiên bản CLI trong các lệnh deploy/emulator, tránh xung đột stream-json trong harness.
- Thay contract type-only của Vercel bằng type contract nội bộ để API typecheck không kéo theo package dev đã lỗi thời.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa Date từ workbook đã parse theo wall-clock Excel và giữ ngày không có giờ ổn định giữa các timezone.
- Persist bản nháp pha chế một lượt đồng bộ khi khởi tạo để bản nháp rỗng được dọn ổn định ngay cả khi effect scheduler chưa flush.
- Harness emulator tắt các dò metadata/diagnostic log dự kiến, giữ output test tập trung vào lỗi thật.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa template Angular 20 dùng pipe date với fallback rõ ràng, loại bỏ cảnh báo compiler strict template.
- Sửa chuyển đổi Buffer sang ArrayBuffer trong luồng Google Drive backup để tương thích TypeScript/Node fetch hiện hành.
- Loại bỏ các advisory transitive còn lại bằng nâng cấp/override có kiểm soát và xác nhận lại bằng npm ci sạch.

### v26.09.13-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Các luồng nhập và xem Excel được chặn tệp rỗng, sai phần mở rộng hoặc vượt giới hạn kích thước trước khi parser chạy.
- Luồng nhập kết quả MassHunter vẫn nhận workbook lớn hơn với giới hạn 50 MB và giữ xử lý trong Web Worker khi trình duyệt hỗ trợ.

#### ✨ Tính Năng Mới

- Bổ sung helper bảo mật dùng chung cho kiểm tra kích thước/phần mở rộng và cấu hình SheetJS tối thiểu cho dữ liệu Excel không tin cậy.
- Áp dụng cấu hình đọc an toàn cho nhập danh mục chất chuẩn, nhật ký sử dụng, mô tả mẫu, chỉ tiêu gốc và kết quả MassHunter.

#### ⚡ Cải Tiến & Tối Ưu

- Excel Viewer giới hạn workbook 50 MB, vẫn giữ công thức/style cần cho chế độ chỉ xem nhưng tắt VBA, file phụ, HTML và dependency metadata không cần thiết.
- Luồng import chỉ tiêu gốc chuyển sang async/await và luôn dọn trạng thái loading, kể cả khi đọc tệp hoặc parse workbook thất bại.
- Bổ sung test hồi quy cho giới hạn tệp, phần mở rộng và các tùy chọn parser được phép dùng.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn các luồng Excel phụ bỏ qua giới hạn 10 MB đã áp dụng cho nhập danh mục chuẩn.
- Ngăn tệp quá lớn hoặc workbook rỗng đi vào SheetJS/ExcelJS, giảm nguy cơ treo giao diện và giảm bề mặt xử lý dữ liệu thừa.
- Giữ lại giới hạn 50 MB riêng cho workbook MassHunter để không làm hỏng các tệp có chromatogram artifact.

### v26.09.12-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Trang Phiếu giao nhận mẫu vào nhanh hơn vì bộ xem trước Excel/PDF chỉ tải khi người dùng thực sự mở tài liệu.
- Luồng xem trước có trạng thái đang tải và lỗi rõ ràng, không làm chặn lần render đầu của danh sách tài liệu.

#### ✨ Tính Năng Mới

- Dùng Angular defer block cho DocumentPreviewModalComponent để tách phần preview nặng khỏi lazy chunk chính của route documents.
- Giữ nguyên hành vi mở, đóng và xem trước các định dạng PDF, Excel, ảnh, video, audio, text và tài liệu Google Drive.

#### ⚡ Cải Tiến & Tối Ưu

- Giảm công việc JavaScript cần tải trước khi người dùng có thể duyệt thư mục và danh sách tài liệu.
- Hiển thị overlay loading ngắn trong lúc tải lần đầu bộ xem trước để thao tác mở tài liệu có phản hồi rõ ràng.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn lỗi tải module preview làm biến mất phản hồi của màn hình tài liệu bằng trạng thái lỗi có thể nhìn thấy.
- Giữ route tài liệu nhẹ hơn trong lần truy cập đầu mà không bỏ các viewer đang được sử dụng trong modal.

### v26.09.12-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Cache hit của lịch sử phiếu đã duyệt được ghi nhận đúng là 0 Firestore reads, giúp telemetry không phóng đại chi phí.
- Hậu kiểm production xác nhận service worker b03, security headers mới và toàn bộ ma trận UI zero-jump đều xanh.

#### ✨ Tính Năng Mới

- Giữ cache báo cáo chỉ tái sử dụng kết quả đã tải đầy đủ trong 30 giây, tự vô hiệu hóa khi có mutation hoặc realtime update để tránh giữ dữ liệu cũ.
- Bổ sung contract test cho read accounting của cache, security headers và hậu kiểm release production.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ nguyên ba trường ngày fallback để tương thích dữ liệu lịch sử, nhưng tránh phát sinh ba nhóm query mới khi cùng một cửa sổ báo cáo vừa được tải.
- Giữ Permissions-Policy ở mức tối thiểu: cho phép camera same-origin và tắt các quyền microphone, geolocation, payment, USB và cảm biến không dùng.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn các lần render/chuyển màn hình liên tiếp đọc lại cùng một lịch sử đã hoàn tất trong thời gian ngắn.
- Sửa trường reads trên cache hit để phản ánh đúng số query Firestore phát sinh trong lần gọi hiện tại.

### v26.09.12-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Giảm Firestore reads lặp lại khi cùng một khoảng lịch sử phiếu đã duyệt được mở từ báo cáo, xuất dữ liệu hoặc danh sách yêu cầu.
- Bổ sung Referrer-Policy và Permissions-Policy cho ứng dụng production mà vẫn giữ quyền camera cần thiết cho quét QR.

#### ✨ Tính Năng Mới

- Cache báo cáo chỉ tái sử dụng kết quả đã tải đầy đủ trong 30 giây, tự vô hiệu hóa khi có mutation hoặc realtime update để tránh giữ dữ liệu cũ.
- Thêm contract test cho cache lịch sử phiếu và security headers, đưa kiểm tra cấu hình Vercel vào release test suite.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ nguyên ba trường ngày fallback để tương thích dữ liệu lịch sử, nhưng tránh phát sinh ba nhóm query mới khi cùng một cửa sổ báo cáo vừa được tải.
- Giữ Permissions-Policy ở mức tối thiểu: cho phép camera same-origin và tắt các quyền microphone, geolocation, payment, USB và cảm biến không dùng.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn các lần render/chuyển màn hình liên tiếp đọc lại cùng một lịch sử đã hoàn tất trong thời gian ngắn.
- Bảo vệ cấu hình header khỏi bị sửa lệch mà không có test phát hiện trước khi deploy.

### v26.09.12-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Release verification nay bao gồm lint, giúp chặn sớm lỗi chất lượng mã trước khi build và deploy.
- Cập nhật jsPDF và PDF.js lên bản mới hơn để giảm các cảnh báo bảo mật trực tiếp của bộ đọc và xuất PDF.

#### ✨ Tính Năng Mới

- Bổ sung kiểm tra kiểu dữ liệu và cấu trúc interface nhất quán cho các bề mặt quản trị, sao lưu, cài đặt và đồng bộ header.
- Giữ nguyên quy trình phát hành qua GitHub Release Gate và Vercel Git Integration, đồng thời ghi nhận đầy đủ release metadata cho build mới.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa khai báo mảng, regex kiểm thử, const và inject() theo lint policy mà không thay đổi nghiệp vụ.
- Dựng số liệu master data bằng cấu trúc MasterCounts đầy đủ để tăng an toàn kiểu khi tổng hợp dữ liệu quản trị.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại toàn bộ lỗi lint hiện hữu và đưa lint thành một bước bắt buộc trong release:verify.
- Xác nhận lại test suite, typecheck API/app và production build sau khi nâng phụ thuộc tài liệu.

### v26.09.12-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Tài khoản Audit chỉ xem các trường Chất chuẩn đã được phê duyệt, phù hợp nhu cầu kiểm tra và truy vết.
- Có thể mở trực tiếp chứng chỉ phân tích (CoA) từ danh sách hoặc chi tiết chất chuẩn trong chế độ Audit.

#### ✨ Tính Năng Mới

- Bổ sung quyền standard_audit_view và dùng chung giao diện Chất chuẩn hiện có, chỉ hiển thị các trường được phê duyệt và không mở các thao tác nghiệp vụ.
- Bổ sung nút xem CoA dùng lại preview hiện hữu và chỉ xuất hiện khi bản ghi có tài liệu đính kèm.

#### ⚡ Cải Tiến & Tối Ưu

- Ánh xạ rõ Khối lượng chai vào initial_amount và Quy cách vào unit trong bề mặt Audit.
- Đồng bộ danh sách, lưới và chi tiết Audit bằng điều kiện ẩn/hiện trên UI hiện hữu; tiếp tục dùng cache/DeltaSync, không tạo projection, collection, API hoặc localStorage mới.
- Ẩn các menu, route, lịch sử và thao tác ngoài phạm vi Audit; CoA được mở mà không hiển thị URL certificate_ref.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn tài khoản Audit truy cập các luồng yêu cầu/sử dụng chuẩn hoặc thao tác vận hành; trang chi tiết dùng chung nhưng chỉ hiển thị whitelist.
- Bảo đảm thao tác CoA không kích hoạt nhầm điều hướng dòng dữ liệu trong bảng Audit.

### v26.09.11-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Tài khoản Audit chỉ xem các trường Chất chuẩn đã được phê duyệt, phù hợp nhu cầu kiểm tra và truy vết.
- Có thể mở trực tiếp chứng chỉ phân tích (CoA) từ danh sách hoặc chi tiết chất chuẩn trong chế độ Audit.

#### ✨ Tính Năng Mới

- Bổ sung quyền standard_audit_view và dùng chung giao diện Chất chuẩn hiện có, chỉ hiển thị các trường được phê duyệt và không mở các thao tác nghiệp vụ.
- Bổ sung nút xem CoA dùng lại preview hiện hữu và chỉ xuất hiện khi bản ghi có tài liệu đính kèm.

#### ⚡ Cải Tiến & Tối Ưu

- Ánh xạ rõ Khối lượng chai vào initial_amount và Quy cách vào unit trong bề mặt Audit.
- Đồng bộ danh sách, lưới và chi tiết Audit bằng điều kiện ẩn/hiện trên UI hiện hữu; tiếp tục dùng cache/DeltaSync, không tạo projection, collection, API hoặc localStorage mới.
- Ẩn các menu, route, lịch sử và thao tác ngoài phạm vi Audit; CoA được mở mà không hiển thị URL certificate_ref.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn tài khoản Audit truy cập các luồng yêu cầu/sử dụng chuẩn hoặc thao tác vận hành; trang chi tiết dùng chung nhưng chỉ hiển thị whitelist.
- Bảo đảm thao tác CoA không kích hoạt nhầm điều hướng dòng dữ liệu trong bảng Audit.

### v26.09.11-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mã nghiệp vụ SDHET được xử lý độc lập, không còn phát cảnh báo trùng mã hoặc xung đột quyền sở hữu.
- Các màn hình dữ liệu dày trên thiết bị di động được bảo vệ khỏi tràn ngang và dễ thao tác hơn.

#### ✨ Tính Năng Mới

- Bổ sung ngoại lệ SDHET xuyên suốt tạo mới, import, đồng bộ mã, snapshot, registry và Firestore Rules.
- Hiển thị thông tin bản ghi Thùng rác theo nhãn nghiệp vụ thay vì tên trường kỹ thuật.

#### ⚡ Cải Tiến & Tối Ưu

- Cải thiện chế độ danh sách/lưới và bộ lọc màn hình Chất chuẩn theo kích thước viewport.
- Bổ sung hướng dẫn cuộn ngang cho nhật ký sử dụng trên màn hình nhỏ.
- Giữ quy tắc độc quyền A/B/C nguyên vẹn trong khi loại bỏ kiểm tra độc quyền không phù hợp với SDHET.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ cảnh báo false-positive do nhiều hồ sơ nghiệp vụ cùng sử dụng mã SDHET.
- Sửa các bố cục mobile có thể bị đẩy rộng bởi bảng, mã dài hoặc nhóm thao tác.

### v26.09.11-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Đồng bộ delta theo phạm vi người dùng cho các luồng dữ liệu inventory, SOP, request và target.
- Cải thiện cập nhật realtime sau thao tác tạo, sửa, xóa để giảm tải đọc Firestore.

#### ✨ Tính Năng Mới

- Bổ sung cơ chế publish mutation sau ghi thành công để trạng thái giao diện cập nhật ngay trong canary.

#### ⚡ Cải Tiến & Tối Ưu

- Giảm truy vấn đọc lặp lại bằng DeltaSync singleton cache.
- Cải thiện chuyển đổi phiên đăng nhập và làm sạch cache theo scope người dùng.
- Ổn định đồng bộ realtime khi reconnect và cập nhật mutation cục bộ.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa luồng cập nhật dữ liệu sau mutation để tránh chờ vòng đọc Firestore mới.

### v26.09.10-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bảo vệ đầy đủ dữ liệu lịch trực và danh sách nhân sự trực trong sao lưu và khôi phục.
- Nâng cấp Thùng rác để xem toàn bộ dữ liệu bản ghi đã xóa trước khi khôi phục hoặc xóa vĩnh viễn.

#### ✨ Tính Năng Mới

- Cho phép xóa vĩnh viễn từng bản ghi trong Thùng rác bằng bước xác nhận bắt buộc riêng.

#### ⚡ Cải Tiến & Tối Ưu

- Kiểm soát tài nguyên dành cho sao lưu để dành dung lượng xử lý cho công việc hằng ngày.
- Giảm phần lưu trữ phụ cho nội dung biểu mẫu, kết quả và bản in.
- Ngừng theo dõi dữ liệu khi màn hình không còn sử dụng, tránh duy trì kết nối cập nhật không cần thiết.
- Cải thiện độ ổn định của luồng Hoạt Động Gần Đây và đồng bộ dữ liệu khi thay đổi màn hình.

#### 🐛 Sửa Lỗi Hệ Thống

- Bổ sung dữ liệu lịch trực còn thiếu trong phạm vi sao lưu và khôi phục.

### v26.09.08-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Tăng độ ổn định của Hoạt Động Gần Đây khi kết nối chậm hoặc gián đoạn; có thể thử tải lại ngay trên bảng hoạt động.

#### ✨ Tính Năng Mới

- Bổ sung bộ lọc và nhãn Lịch trực trong Hoạt Động Gần Đây.

#### ⚡ Cải Tiến & Tối Ưu

- Phân biệt rõ bảng hoạt động đang tạm tắt, chưa có dữ liệu và gặp lỗi kết nối.
- Cải thiện xuất dữ liệu lưu trữ với nhiều trang lịch sử, bảo toàn nội dung chi tiết dài và tránh trùng tên sheet báo cáo.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa cơ chế tải dự phòng để không phụ thuộc kết nối cập nhật trực tiếp đang gặp sự cố.
- Không kết luận bảng hoạt động đã tải xong khi mới nhận dữ liệu lưu trên máy; giới hạn thời gian chờ và bỏ qua phản hồi cũ.
- Giữ bảng hoạt động được bật với cấu hình cũ chưa có tùy chọn này, đồng thời tôn trọng cấu hình tắt rõ ràng.
- Sửa lỗi biên dịch ở chức năng xuất dữ liệu Excel.

### v26.09.08-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục tình trạng Hoạt Động Gần Đây có thể tải mãi trên Chrome hoặc Edge ở Windows.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Để Firebase tự chọn cơ chế kết nối Firestore phù hợp với từng trình duyệt và mạng.
- Tự tải dữ liệu trực tiếp từ máy chủ nếu kết nối realtime chưa trả snapshot ban đầu sau 8 giây.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ cấu hình ép long-polling toàn cục có thể làm listener Activity Feed bị treo trên một số môi trường Windows.

### v26.09.07-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Nhập mã hoặc dán liên kết truy xuất ngay trong ô tìm kiếm để mở hồ sơ.
- Xem ảnh đại diện của người tham gia trong thống kê lịch trực.

#### ✨ Tính Năng Mới

- Mở Truy Xuất Nguồn Gốc từ danh sách hành động nhanh trong ô tìm kiếm.

#### ⚡ Cải Tiến & Tối Ưu

- Ưu tiên hồ sơ truy xuất khi nhập mã phù hợp, đồng thời giữ tìm kiếm chức năng quen thuộc.
- Bổ sung nút tìm kiếm thuận tiện trên máy tính bảng.
- Hiển thị ảnh đại diện theo tài khoản liên kết của người trực để nhận diện chính xác hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa tình trạng không cuộn được trang Truy Xuất Nguồn Gốc khi mở ngoài giao diện chính.
- Giữ nguyên chữ hoa, chữ thường của mã khi tra cứu từ liên kết hoặc ô tìm kiếm.

### v26.09.07-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn bị dung dịch nay có 5 tác vụ ngang hàng: Pha dung dịch, Kiểm tra nồng độ đã pha, Pha dãy chuẩn & QC, Thêm chuẩn vào mẫu và Quy đổi kết quả mẫu.
- Luồng pha dung dịch hiển thị trực tiếp lượng thực tế đã cân hoặc hút để tính nồng độ đạt được và độ lệch so với mục tiêu.
- Bổ sung công cụ thao tác nhanh cho pipet, hóa chất đậm đặc, dãy chuẩn, hệ số muối/ngậm nước và tự động lưu nháp trên trình duyệt.

#### ✨ Tính Năng Mới

- Thêm 6 lựa chọn nhanh HNO₃ 65%, HCl 37%, H₂SO₄ 98%, CH₃COOH băng 99,8%, NH₃ 25% và H₃PO₄ 85% với hàm lượng, khối lượng riêng và khối lượng mol danh định.
- Tạo nhanh nhiều điểm chuẩn từ chuỗi nồng độ, thể tích định mức và nguồn dùng chung.
- Tính hệ số muối/ngậm nước theo khối lượng mol hoạt chất hoặc ion, dạng muối/ngậm nước và hệ số stoichiometry.
- Tự động lưu và khôi phục phiếu tính đang làm dở bằng localStorage; Phiếu tính mới xóa sạch bản nháp.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị gợi ý micropipet phù hợp cạnh thể tích hút và cảnh báo khi thể tích dưới 10 µL, kèm gợi ý cân nhắc chuẩn trung gian 1/10.
- Tối ưu bảng dãy chuẩn và xử lý mẫu để thao tác gọn hơn trên màn hình laptop và máy tính bảng.
- Giữ calculation engine thuần tính toán, không phụ thuộc kho hóa chất, Firestore hoặc giao dịch tồn kho.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa hiển thị khối lượng cân sang mg trước khi làm tròn theo độ đọc tham chiếu 0,01 mg.
- Bản nháp dãy chuẩn chấp nhận danh sách chất thêm rỗng và giữ tham chiếu nguồn cũ để KNV có thể sửa thay vì âm thầm thay đổi dữ liệu.
- Chất rắn yêu cầu khai báo độ tinh khiết hoặc hàm lượng thay vì tự mặc định 100%.

### v26.09.06-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Superadmin nay kiểm soát avatar mặc định global cho toàn LIMS, trong khi mỗi nhân viên chỉ có thể ghi đè avatar của chính mình.
- Avatar của người dùng được hiển thị thống nhất giữa header, dashboard, cài đặt, danh sách người dùng và các nhật ký truy xuất.
- Trang truy xuất hồ sơ được tinh gọn khi mở trực tiếp bằng mã, giảm các thành phần tra cứu dư thừa và làm rõ thông tin hồ sơ.

#### ✨ Tính Năng Mới

- Nhân viên có thể chọn avatar riêng hoặc quay lại chế độ Theo mặc định hệ thống; lựa chọn cá nhân không làm thay đổi avatar global.
- Superadmin có thể đặt avatar mặc định toàn hệ thống trực tiếp từ trang hồ sơ hoặc cấu hình hệ thống.

#### ⚡ Cải Tiến & Tối Ưu

- Bộ phân giải avatar dùng chung tách rõ cấu hình global và override cá nhân, tránh cache nhầm giá trị mặc định thành lựa chọn riêng.
- Trang Người dùng & quyền hiển thị đúng avatar riêng của từng tài khoản thay vì ép tất cả dùng avatar global.
- Header truy xuất bổ sung nhãn Mã truy xuất, Ghi nhận và Hồ sơ liên quan; mã hồ sơ liên quan trùng mã truy xuất sẽ không bị lặp.

#### 🐛 Sửa Lỗi Hệ Thống

- Khóa Firestore để chỉ protected Superadmin được thay đổi hoặc xóa avatarStyle global; manager thường và quyền system_manage không thể vượt phạm vi này.
- Chặn protected Superadmin tạo override avatar cá nhân mới, đồng thời cho phép xóa dữ liệu override cũ để tài khoản này luôn theo global.
- Khi mở trang truy xuất trực tiếp bằng ID, khối nhập mã không còn xuất hiện sai ngữ cảnh và hành động lỗi được rút gọn còn Thử lại.

### v26.09.06-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Wizard Nhóm mẻ của SmartBatch được thu gọn để hiển thị nhiều thông tin hơn trong cùng một màn hình và chuyển bước nhanh hơn.
- Nhập nhanh mã mẫu nay có thể gắn cùng một mô tả cho toàn bộ dãy mã, đồng thời gợi ý mô tả từ danh mục mẫu đã cấu hình.
- Nền mẫu được xác định ngay khi bắt đầu lập mẻ, ưu tiên Thực phẩm khi có trong danh mục để giảm thao tác chọn lặp lại.

#### ✨ Tính Năng Mới

- Công cụ Nhập nhanh trong SmartBatch tạo dãy mã mẫu kèm mô tả theo dạng mã và mô tả, sau đó tự đưa vào nhóm đang thao tác.
- Mô tả mẫu được chọn từ danh mục có sẵn hoặc nhập tự do, và có thể tiếp tục chỉnh riêng từng mẫu sau khi chèn.
- SmartBatch tải dữ liệu thiết lập cần thiết trước khi mở wizard để nền mẫu mặc định và các danh mục liên quan sẵn sàng ngay từ đầu.

#### ⚡ Cải Tiến & Tối Ưu

- Header, danh sách nhóm, vùng nhập liệu và thanh hành động SmartBatch được thu gọn khoảng cách và kích thước nút để giảm cuộn trên màn hình nhỏ.
- Trạng thái hoàn tất được rút gọn thành số nhóm hợp lệ trên tổng số nhóm, giúp nhận biết nhanh khi nào có thể tối ưu kế hoạch.
- Nút quay lại được chuyển lên header với nhãn Đổi cách lập mẻ, giữ vùng wizard tập trung vào dữ liệu của nhóm hiện tại.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ trạng thái nền mẫu Bất kỳ trong wizard để tránh mở bước SOP khi chưa có nền mẫu cụ thể.
- Đồng bộ kiểm tra giao diện SmartBatch với bố cục mới và luồng nhập nhanh có mô tả mẫu.

### v26.09.06-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Dashboard Lịch trực được sắp xếp lại để thấy ngay người trực hôm nay, ca kế tiếp của bạn và mức phân bổ lượt trực trong tháng.
- Ngôn ngữ trên nhiều màn hình được chuẩn hóa sang tiếng Việt dễ hiểu hơn, giảm các thuật ngữ kỹ thuật trong thông báo, cấu hình, sao lưu, kết quả và thao tác hằng ngày.
- Các khu vực Sao lưu & Phục hồi, Chất chuẩn, Kết quả, SOP và Cấu hình được làm rõ hơn để người dùng biết trạng thái, bước tiếp theo và phạm vi thao tác trước khi xác nhận.

#### ✨ Tính Năng Mới

- Lịch trực có thẻ nhanh Trực hôm nay và Lịch của bạn, kèm số lượt tháng, ca kế tiếp, số ngày còn lại và tiến độ so với bình quân.
- Thống kê theo người bổ sung nhận diện nhanh, số ca Thứ 2, cuối tuần, số lần chủ trì, độ lệch so với bình quân, tỷ trọng tháng và ca sắp tới.
- SmartBatch hiển thị rõ trạng thái tối ưu kế hoạch và kiểm tra độ bao phủ trước khi duyệt đồng thời nhiều mẻ.

#### ⚡ Cải Tiến & Tối Ưu

- Các thẻ, lịch tháng, nút hành động và trạng thái trên Dashboard được đồng bộ theo phong cách Soft UI, giảm viền cứng và tăng phân cấp thông tin.
- Nhập kết quả Excel, xem trước PDF, in nhãn Brother/A4 và các hướng dẫn thao tác được viết lại rõ hơn, đồng thời giảm tải phần xem trước với dữ liệu lớn.
- Các màn hình sao lưu, Google Drive, thông báo, phân quyền và quyền riêng tư dùng cách diễn đạt gần với nghiệp vụ phòng kiểm nghiệm hơn.
- Công cụ tính chuẩn bị mẫu và thêm chuẩn làm rõ cách tính, đơn vị, phần mẫu, độ thu hồi và các cảnh báo khi thể tích hoặc tỷ lệ không hợp lý.

#### 🐛 Sửa Lỗi Hệ Thống

- Nhiều thông báo lỗi và cảnh báo trước đây dùng từ kỹ thuật khó hiểu đã được thay bằng hướng dẫn có thể xử lý trực tiếp.
- Các nhãn và mô tả không thống nhất giữa một số màn hình đã được chuẩn hóa để tránh hiểu sai khi nhập dữ liệu, in nhãn, khôi phục hoặc quản lý tài khoản.

### v26.09.06-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Giao diện thao tác Lịch trực được thiết kế lại theo Soft-UI với phân cấp toolbar rõ ràng, segmented control và các nút hành động có icon dễ nhận biết trên desktop lẫn mobile.
- Loại bỏ hoàn toàn luồng mã nhân viên khỏi Lịch trực vì phòng không sử dụng: không còn nhập, hiển thị, tìm kiếm, kiểm tra trùng hay cảnh báo thiếu mã.

#### ✨ Tính Năng Mới

- Mobile Action Sheet chuyển sang Action Cards cho In lịch, Xuất CSV, Nhập TSV và Tạo khung tháng, kèm icon, mô tả ngắn và phản hồi chạm.
- Các thao tác Sửa, Hủy ca, Ngừng dùng và Kích hoạt được chuẩn hóa bằng icon, màu trạng thái và vùng bấm rõ ràng; thẻ mobile dùng touch target cao 40px.

#### ⚡ Cải Tiến & Tối Ưu

- Toolbar desktop được nhóm theo thứ tự Công cụ tháng, Xuất/In và Primary CTA; điều hướng kỳ dùng chevron và trạng thái active mượt hơn.
- Ba tab Lịch trực, Nhân sự và Thống kê dùng segmented control Soft-UI trong khi vẫn giữ sticky navigation trên mobile.
- Modal Xếp ca tăng độ rõ của nút sắp thứ tự và bổ sung nút viền đứt nét cho vị trí chưa xác định.

#### 🐛 Sửa Lỗi Hệ Thống

- Danh sách và thống kê nhân sự không còn hiển thị trạng thái Chưa khai báo mã nhân viên hoặc phụ thuộc vào dữ liệu employeeCode cũ.

### v26.09.05-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Trải nghiệm Lịch trực trên điện thoại được thiết kế lại theo hướng Mobile-First với agenda, lịch tháng thu gọn, bottom sheet chi tiết ngày và Dashboard tập trung vào ca sắp tới.
- Khi xếp ca, LIMS phân tích tải trực 90 ngày gần nhất để gợi ý nhân sự theo bốn mức Nên xếp, Cân bằng, Cân nhắc và Đang nhiều.

#### ✨ Tính Năng Mới

- Bổ sung hai chỉ số công bằng nghiệp vụ: số ca cuối tuần và số ca đứng vai trò chủ trì, đồng thời thay cột Thứ 2 trên bảng thống kê bằng hai chỉ số này.
- Danh sách nhân sự trong cửa sổ xếp ca hiển thị tổng lượt 90 ngày, phần trăm lệch so với bình quân, số ca cuối tuần, số lần chủ trì và cảnh báo ca liền kề.
- Thuật toán gợi ý dùng cửa sổ rolling 90 ngày thực sự, tự loại trừ ca đang sửa khỏi baseline và vẫn giữ quyền quyết định cuối cùng cho người quản lý.

#### ⚡ Cải Tiến & Tối Ưu

- Mobile mặc định dùng agenda thay cho lưới lịch rộng; lịch tháng compact có bottom sheet chi tiết, menu công cụ rút gọn, sticky tabs và thống kê dạng thẻ dễ thao tác bằng một tay.
- Dashboard mobile được rút gọn theo thứ tự Ca của bạn sắp tới, Trực hôm nay và 7 ngày tới thay cho lưới tháng desktop thu nhỏ.
- Bảng thống kê desktop và mobile đồng bộ chỉ số Cuối tuần và Chủ trì; danh sách ứng viên ưu tiên người có ít lượt, ít ca cuối tuần và ít lần chủ trì hơn trong cùng nhóm khuyến nghị.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngữ cảnh ca liền kề hôm trước và hôm sau được tách khỏi baseline 90 ngày để cảnh báo đúng mà không làm sai số tải dùng cho gợi ý phân công.

### v26.09.05-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Lưới lịch tháng được thu gọn chiều cao nhưng tăng cỡ chữ tên, ngày, giờ và trạng thái để quan sát nhanh hơn trên cùng một màn hình.
- Thống kê lịch trực bổ sung so sánh từng người với mức bình quân, giúp nhận biết ngay ai đang trực nhiều hơn, ít hơn hoặc tương đối cân bằng.

#### ✨ Tính Năng Mới

- Màn hình Thống kê có ba phạm vi: kỳ đang chọn, cả năm và toàn bộ dữ liệu lịch trực đã lưu.
- Mỗi nhân sự có chỉ số phần trăm lệch so với bình quân và số lượt chênh lệch tuyệt đối trong cùng phạm vi thống kê.
- Nhân sự đang hoạt động chưa từng được xếp ca vẫn xuất hiện trong thống kê với 0 lượt để phản ánh đầy đủ mức phân bổ.

#### ⚡ Cải Tiến & Tối Ưu

- Các ô lịch tháng giảm khoảng trống và tăng độ dễ đọc của tên nhân sự, giờ trực và nhãn trạng thái trên Dashboard và màn hình Lịch trực.
- Thông tin mã nhân viên được diễn đạt rõ: có mã sẽ hiển thị theo dạng Mã NV, chưa có mã sẽ ghi Chưa khai báo mã nhân viên thay cho nhãn mơ hồ Chưa có mã.
- Bình quân lượt trực được tính trên toàn bộ nhân sự đang hoạt động trong thống kê, kể cả người có 0 lượt, để chỉ số cân bằng không bị lệch.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.09.05-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Nhập lịch trực tháng theo luồng dán TSV từ Gemini, bắt buộc một lượt nhận diện độc lập lần hai trước khi cho phép ghi vào LIMS.
- Dashboard hiển thị lịch tháng, thống kê lượt trực và làm nổi bật đúng tên nhân sự đang đăng nhập cùng ca trực sắp tới.

#### ✨ Tính Năng Mới

- Có nút sao chép prompt Gemini cho lượt nhận diện đầu và prompt xác minh riêng; lượt hai yêu cầu mở chat Gemini mới, tải lại đúng ảnh nguồn và đọc lại độc lập.
- Các vị trí chưa đọc chắc chắn như ?, Đạt (?) hoặc CHƯA RÕ vẫn có thể nhập với trạng thái Cần xác minh, giữ nguyên cách ghi nguồn và sửa bổ sung về sau.
- Lịch trực phát thông báo qua Bell/Push đến tài khoản đã liên kết khi được phân công, thay đổi hoặc hủy ca; quản lý lịch nhận cảnh báo riêng khi còn vị trí cần xác minh.
- Notification Center có tab Lịch trực và Activity Feed ghi nhận thao tác cập nhật hoặc nhập lịch tháng.

#### ⚡ Cải Tiến & Tối Ưu

- Luồng nhập ưu tiên dán TSV trực tiếp, giảm thao tác tải file TSV xuống rồi tải ngược lên hệ thống.
- Bộ kiểm tra TSV đối chiếu cấu trúc, ngày, giờ, nhân sự và kết quả giữa hai lượt Gemini trước khi mở nút nhập.
- Tên thật của nhân sự luôn được giữ nguyên trên lịch; trạng thái cá nhân chỉ dùng để làm nổi bật và hiển thị ca gần nhất, không thay tên bằng 'Bạn'.
- Khi nhập cả tháng, thông báo được gom theo từng người để tránh gửi một thông báo cho từng ngày trực.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.09.05-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Lịch trực → Nhập lịch TSV giúp dán hoặc tải lịch cả tháng, kiểm tra từng ngày và lưu sau khi đối chiếu ảnh gốc.

#### ✨ Tính Năng Mới

- Sao chép sẵn yêu cầu đọc ảnh cho Gemini, tự điền tháng đang chọn và tên nhân sự đang hoạt động.
- Xem trước nhân sự, giờ và ghi chú; giữ lịch hiện có hoặc chọn riêng từng ngày cần thay thế.
- Tải mẫu và tải lại lịch đã đối chiếu để lưu cùng ảnh nguồn cho những lần sử dụng sau.

#### ⚡ Cải Tiến & Tối Ưu

- Báo rõ ngày trùng, sai tháng, sai giờ, tên chưa khớp hoặc thông tin chưa đọc chắc chắn trước khi nhập.
- Kiểm tra lại các ca trước khi lưu cả tháng và yêu cầu xem trước lại nếu người khác vừa chỉnh sửa lịch.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.09.05-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Mở Lịch trực theo một tháng sẽ hiển thị ngay dạng lưới và cho thấy đầy đủ tên của tất cả nhân sự trong từng ngày.

#### ✨ Tính Năng Mới

- Lưới lịch trở thành kiểu hiển thị mặc định khi chọn một tháng cụ thể; chế độ danh sách vẫn có thể chọn khi cần.

#### ⚡ Cải Tiến & Tối Ưu

- Mỗi ô ngày tự xuống dòng để hiển thị từng người trực, giúp kiểm tra phân công ngay trên lưới mà không cần mở ca.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn thay tên người trực thứ hai và thứ ba bằng mô tả số lượng phối hợp.

### v26.09.05-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Lịch trực đã có đầy đủ 295 ca được đối chiếu từ 14 bảng lịch, giúp tra cứu và thống kê ngay từ tháng 06/2025 đến tháng 08/2026.

#### ✨ Tính Năng Mới

- Chuyển nhanh giữa danh sách và lưới tháng; người quản lý có thể bấm trực tiếp vào một ngày để thêm hoặc chỉnh sửa ca.
- Tạo khung ca cho cả tháng, ngày trong tuần hoặc cuối tuần trong một lần và tự động giữ nguyên những ngày đã có lịch.
- Lọc riêng Ca của bạn và in lịch trực khổ A4 ngang, có người chủ trì, nhân viên phối hợp, ghi chú và vùng ký duyệt.

#### ⚡ Cải Tiến & Tối Ưu

- Cảnh báo khi phân công một người vào ca liền kề hôm trước hoặc hôm sau để người xếp lịch dễ cân đối.
- Hiển thị rõ ngày hiện tại, ngày cuối tuần, ca chưa phân công và trạng thái đang tải trên cả máy tính lẫn điện thoại.

#### 🐛 Sửa Lỗi Hệ Thống

- Chuẩn hóa đúng các tên dễ nhầm trong lịch gốc như Dĩ, Bến, Đạt (O), Đạt (N), đồng thời giữ riêng Huynh và Huỳnh theo danh tính thực tế.

### v26.09.04-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung module Lịch trực đêm với quản lý nhân sự, xếp ca, thống kê và widget tổng quan ngay trên Dashboard.

#### ✨ Tính Năng Mới

- Cho phép người dùng đã đăng nhập xem lịch trực; Manager hoặc người có quyền Quản lý lịch trực có thể tạo, chỉnh sửa và hủy ca.
- Hỗ trợ liên kết nhân sự trực với tài khoản LIMS để đánh dấu Ca của bạn trên lịch và Dashboard.
- Bổ sung bảng thống kê có thể sắp xếp theo nhân viên, lượt trực, số ca Thứ 2, số tháng tham gia và ngày trực gần nhất.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị lịch dạng bảng trên desktop và dạng card dọc trên thiết bị di động, kèm trạng thái, người chủ trì, ghi chú và thao tác phù hợp quyền.
- Cải thiện khả năng tiếp cận của bảng thống kê bằng nút bàn phím, chỉ báo chiều sắp xếp và thuộc tính aria-sort.

#### 🐛 Sửa Lỗi Hệ Thống

- Bổ sung Firestore rules cho dữ liệu Lịch trực để tài khoản đã đăng nhập có thể đọc và mọi thao tác ghi được kiểm soát theo quyền.

### v26.09.04-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Bản in Theo Dõi Mẫu & Kết Quả Ngày luôn gom dải mã mẫu liên tục và cho phép chọn có hoặc không kèm mô tả mẫu.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Thay checkbox gom dải mẫu bằng tùy chọn Kèm mô tả mẫu; mặc định vẫn hiển thị mô tả để giữ trải nghiệm hiện tại.
- Khi bỏ chọn mô tả, bản in chỉ hiển thị mã số mẫu đã gom dải và bộ lập kế hoạch in tự tính lại bố cục theo nội dung ngắn hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn việc tắt tùy chọn in làm mã mẫu bị bung thành danh sách rời thay vì giữ dạng dải liên tục.

### v26.09.04-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Settings dùng một hệ điều hướng phía trên thống nhất, bỏ hoàn toàn sidebar nội bộ và giữ ngữ cảnh rõ ràng giữa tài khoản cá nhân với khu vực quản trị.
- Manager vẫn toàn quyền, đồng thời Staff có thể được ủy quyền từng module quản trị bằng các quyền system_manage, master_data_manage, policy_manage và bộ quyền Backup riêng biệt.

#### ✨ Tính Năng Mới

- Bổ sung catalog quyền dùng chung cho Users, Roles, route guards và các module quản trị; hỗ trợ permissionsAny cho các hub cần nhiều quyền thay thế.
- Chuẩn hóa Master Data dưới /settings/data/master/* với sub-navigation riêng, deep-link canonical và giữ trạng thái tìm kiếm/lọc bằng query parameter.
- Trung tâm Manager hiển thị trạng thái vận hành có hành động: người dùng chờ duyệt, sức khỏe backup, bảo trì và số lượng dữ liệu nền.
- Backup & phục hồi phân quyền riêng cho tạo, kiểm tra và khôi phục; trạng thái sức khỏe được dùng chung cho người có bất kỳ quyền Backup nào.
- Bổ sung xác nhận nhập chính xác cho thao tác purge thùng rác và khóa tài khoản quản trị được bảo vệ ở cả UI lẫn Firestore Rules.

#### ⚡ Cải Tiến & Tối Ưu

- Thiết kế lại tab Bảo mật để loại bỏ nội dung lặp; các trang quản trị dùng compact header, breadcrumb và thanh top navigation theo phong cách Soft UI.
- Loại bỏ Chẩn đoán, công cụ migration runtime đã hoàn tất và các luồng Excel restore/permanent-delete không còn phù hợp với cơ chế disaster recovery.
- Hợp nhất các editor Master Data về cùng layout Settings trên desktop expanded/collapsed, mobile và dark mode; các URL cũ vẫn redirect để tương thích bookmark.
- Users và Roles cùng dùng catalog quyền trung tâm, có tìm kiếm quyền, phân biệt quyền kế thừa/quyền gán trực tiếp và bảo vệ Manager cuối cùng.
- Chính sách hao hụt hiển thị phạm vi ảnh hưởng, cảnh báo orphan/duplicate; cấu hình chữ ký in được nối trực tiếp vào mặc định PrintService.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn pending/viewer tự mang custom permission và chặn delegated user_manage tự cấp hoặc thay đổi vai trò Manager trong Firestore Rules.
- Sửa Manager overview không còn hiển thị số 0 giả khi nguồn dữ liệu lỗi; trạng thái không khả dụng được phân biệt rõ với dữ liệu thực sự bằng 0.
- Cập nhật UI zero-jump audit theo các route Settings canonical và phát hiện/sửa lệch ngang giữa các editor Master Data khi sidebar ứng dụng thu gọn.
- Đổi các liên kết nội bộ còn dùng alias Master Data sang canonical Settings route để điều hướng luôn nhất quán.

### v26.09.04-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Thanh Quản trị hệ thống chỉ xuất hiện khi người dùng thực sự đi vào khu vực quản trị, không còn chiếm chỗ trên các tab tài khoản cá nhân.
- Loại bỏ Chẩn đoán và hợp nhất toàn bộ công cụ lưu trữ dữ liệu cũ vào Backup & phục hồi.

#### ✨ Tính Năng Mới

- Route Vòng đời dữ liệu cũ tự chuyển sang Backup & phục hồi để các bookmark/liên kết cũ tiếp tục hoạt động.
- Kho Lưu Trữ & Phục Hồi hiện nằm trực tiếp trong trang Backup & phục hồi cùng các chức năng backup, verify, restore và thùng rác.

#### ⚡ Cải Tiến & Tối Ưu

- Gỡ trang Chẩn đoán cùng khối Tài Nguyên liên quan khỏi Settings và Trung tâm quản trị.
- Loại bỏ công cụ Migration lastUpdated một lần sau khi DeltaSync đã chuyển sang cơ chế ghi lastUpdated thường trực.
- Trung tâm quản trị và thanh điều hướng được rút gọn theo đúng các chức năng vận hành còn sử dụng.
- Giữ nguyên guard manager và cấu trúc điều hướng trên cùng cho toàn bộ các trang quản trị còn lại.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục việc cụm Quản trị hệ thống vẫn hiển thị khi manager đang xem Hồ sơ, Bảo mật, Thông báo hoặc Quyền riêng tư.
- Loại bỏ các menu và trang chức năng đã dư thừa để Settings không còn lặp khái niệm Backup, lưu trữ và chẩn đoán.

### v26.09.03-b07

#### 🚀 Điểm Nổi Bật Bản Này

- Thống nhất toàn bộ Settings về một layout điều hướng trên cùng, loại bỏ sidebar quản trị xuất hiện lại khi mở các trang con.
- Mở rộng Trung tâm quản trị để hiển thị đầy đủ các chức năng hệ thống, dữ liệu, truy cập và quy tắc vận hành hiện có.

#### ✨ Tính Năng Mới

- Thêm thanh điều hướng quản trị chuyên sâu ngay dưới cụm tab tài khoản, luôn sẵn sàng trên mọi trang Settings đối với manager.
- Bổ sung tìm nhanh cài đặt quản trị ngay trên thanh điều hướng để truy cập trực tiếp các khu vực chuyên sâu.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ nguyên header hồ sơ và phong cách Soft UI cho cả trang cá nhân lẫn các trang quản trị sâu, tránh thay đổi bố cục khi chuyển route.
- Thanh quản trị có đủ Tổng quan, Cấu hình chung, Dữ liệu nền, Backup & phục hồi, Vòng đời dữ liệu, Chẩn đoán, Người dùng, Vai trò và Định mức & tiêu hao.
- Trung tâm quản trị được chia theo bốn nhóm nghiệp vụ với đủ tám chức năng chuyên sâu và số lượng chức năng hiển thị rõ ràng.
- Giữ nguyên toàn bộ guard manager của từng route nên thay đổi điều hướng không làm nới quyền truy cập.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng một số trang con Settings vẫn quay về sidebar cũ sau khi người dùng chọn chức năng quản trị.
- Khắc phục việc nhiều route quản trị tồn tại nhưng không có lối truy cập trực tiếp từ Trung tâm quản trị.

### v26.09.03-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Thiết kế lại tab Bảo mật theo luồng đăng nhập rõ ràng, loại bỏ nội dung và thao tác mật khẩu bị lặp.
- Bổ sung tab Quản trị chỉ hiển thị cho quản trị viên, tập trung các lối vào quản lý người dùng, hệ thống, backup và chẩn đoán.

#### ✨ Tính Năng Mới

- Thêm Trung tâm quản trị với các nhóm quyền quản trị nổi bật và lối vào trực tiếp tới các khu vực cấu hình chuyên sâu.

#### ⚡ Cải Tiến & Tối Ưu

- Gom Google và Mật khẩu LIMS thành hai phương thức đăng nhập song song, mỗi phương thức có trạng thái và hành động riêng.
- Đưa yêu cầu tối thiểu 8 ký tự vào đúng card mật khẩu thay vì tạo một khối hướng dẫn trùng lặp bên dưới.
- Đổi Nhật ký bảo mật thành Hoạt động bảo mật gọn hơn, tập trung vào thời điểm đổi mật khẩu gần nhất.
- Giữ nguyên các guard quản trị hiện có cho từng màn hình chuyên sâu để tab Quản trị không làm thay đổi phạm vi phân quyền.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục việc thiếu điểm vào Quản trị trên thanh tab ngang đối với tài khoản manager.
- Khắc phục bố cục Bảo mật có hai khu vực Mật khẩu LIMS với nội dung và nút thao tác trùng nhau.

### v26.09.03-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Gộp trải nghiệm cấu hình cá nhân về một thanh điều hướng ngang thống nhất, loại bỏ khu điều khiển bên trái bị trùng trên các trang tài khoản.
- Bổ sung header hồ sơ dùng chung với avatar, vai trò, trạng thái phiên và các tab Hồ sơ, Bảo mật, Thông báo, Quyền riêng tư.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa phần Thông tin cơ bản theo bố cục field-card rõ ràng hơn, đồng thời giữ nguyên dữ liệu định danh và audit hiện có.
- Bổ sung khối hướng dẫn yêu cầu mật khẩu ngay trong trang Bảo mật để người dùng nắm rõ điều kiện trước khi thiết lập hoặc đổi mật khẩu.
- Giữ nguyên sidebar và tìm kiếm cho các trang cấu hình quản trị, tránh làm mất đường dẫn vận hành hệ thống khi tối giản khu vực tài khoản cá nhân.
- Cải thiện khả năng sử dụng trên màn hình nhỏ với thanh tab ngang có cuộn và tự đưa mục đang hoạt động vào vùng nhìn thấy.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng trang cấu hình cá nhân đồng thời hiển thị nhiều khu điều hướng gây trùng lặp và chiếm không gian nội dung.

### v26.09.03-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Tinh gọn cây phụ thuộc UniverJS và Vercel để giảm mạnh dung lượng cài đặt cục bộ mà vẫn giữ đầy đủ luồng xem Excel chỉ đọc.
- Tối ưu pipeline Vercel để commit chỉ thay đổi tài liệu, CI hoặc test có thể được bỏ qua đúng cách thay vì luôn kích hoạt full build.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Khởi tạo UniverJS bằng các plugin runtime cần thiết thay cho gói preset tổng hợp, đồng thời loại các preset UI và CSS không sử dụng.
- Giữ Filter, Find, hyperlink, note, number format và các bảo vệ read-only của Excel viewer trong khi giảm kích thước lazy bundle chính.
- Chuyển Vercel CLI sang lệnh npx có phiên bản cố định để không lưu toàn bộ CLI và các adapter framework trong node_modules của dự án.
- Giữ Git metadata trên máy build Vercel để bước kiểm tra phạm vi thay đổi có thể so sánh commit trước khi quyết định build.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng ignored build step luôn fail-open do .vercelignore xóa .git trước khi script kiểm tra thay đổi chạy.

### v26.09.03-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Thống nhất thanh điều hướng trên di động vào phần đầu ứng dụng để truy cập tìm kiếm, thông báo và menu thuận tiện hơn.
- Tinh gọn Dashboard về một khu vực chào mừng duy nhất, giảm các khối điều khiển lặp lại và giữ thao tác Quét mã ngay tại tiêu đề trang.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Ẩn thanh điều hướng cố định ở cạnh dưới trên di động và chuyển nút mở menu lên thanh đầu trang.
- Đưa chuông thông báo lên thanh đầu trang di động và bổ sung mục Nhật ký cập nhật vào menu điều hướng.
- Giảm khoảng đệm đáy của nội dung sau khi bỏ thanh điều hướng dưới, giúp không gian hiển thị gọn hơn.
- Đồng nhất tiêu đề Dashboard giữa desktop và di động, đồng thời loại bỏ toolbar Tổng quan vận hành bị trùng chức năng.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ thao tác mở menu di động hoạt động qua cùng thành phần điều hướng sau khi thay đổi vị trí hiển thị.

### v26.09.03-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Sắp xếp lại thanh điều hướng và khu vực đầu trang để tập trung hơn vào các chức năng sử dụng thường xuyên trong vận hành phòng kiểm nghiệm.
- Chuyển bộ lọc thời gian vào đúng khối Hiệu Suất Phân Tích và cho phép người dùng có quyền Vận hành SOP xem dữ liệu phân tích trên Dashboard.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đưa ô Tìm chức năng vào chính giữa thanh đầu trang và chuyển nút thu gọn thanh điều hướng về vị trí riêng ở cuối sidebar.
- Ẩn Vận Hành SOP và Theo Dõi Mẫu Ngày khỏi sidebar để giảm trùng lặp, trong khi vẫn giữ khả năng truy cập chức năng từ Dashboard hoặc tìm kiếm.
- Chuyển Quản Lý Yêu Cầu sang nhóm Quản trị để phản ánh đúng cấu trúc nghiệp vụ.
- Loại bỏ các mục Nhật ký thay đổi và Giao diện Sáng/Tối bị lặp trong menu tài khoản.

#### 🐛 Sửa Lỗi Hệ Thống

- Đồng bộ quyền đọc monthly_stats giữa giao diện, dịch vụ thống kê và Firestore Rules để người có SOP_VIEW xem được Hiệu Suất Phân Tích mà không cần REPORT_VIEW.
- Giữ trang Báo Cáo chuyên sâu tiếp tục yêu cầu REPORT_VIEW, tránh mở rộng quyền ngoài phạm vi Dashboard.

### v26.09.03-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn hóa toàn bộ khu vực đầu trang trên tất cả các màn hình nghiệp vụ (Kho, Chất chuẩn, Yêu cầu, Kết quả, Báo cáo...), giữ vị trí ổn định và không còn hiện tượng nhảy giật khi chuyển trang.
- Tăng kích thước các nút chuyển tab lựa chọn trên di động, giúp kiểm nghiệm viên thao tác bằng ngón tay nhanh và chính xác hơn.
- Cải thiện tốc độ tải và đảm bảo phiếu in Bảng theo dõi mẫu ngày luôn chuẩn nét, không bị tràn trang khi in ấn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ vị trí biểu tượng, tiêu đề và dòng mô tả của tất cả các trang làm việc, mang lại trải nghiệm liền mạch và tập trung khi tra cứu hoặc nhập liệu liên tục giữa các phân hệ.
- Cải thiện các thanh lựa chọn chế độ hiển thị tại trang Kết quả và Yêu cầu với nút bấm êm và rõ nét hơn trên cả màn hình cảm ứng lẫn máy tính để bàn.
- Tối ưu hóa Bảng theo dõi mẫu ngày, hiển thị thông báo tải mẻ phân tích rõ ràng và duy trì định dạng xem trước khi in ổn định.
- Đảm bảo bố cục giao diện giữ nguyên vị trí hoàn hảo khi kiểm nghiệm viên bật hoặc tắt chế độ nền tối (Dark mode).

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiện tượng xê dịch nhẹ của đầu trang giữa các danh mục cài đặt và nghiệp vụ kiểm nghiệm khi đóng/mở thanh điều hướng.
- Sửa lỗi ẩn các nút chuyển đổi chế độ xem không cần thiết trên màn hình điện thoại nhỏ để dành trọn không gian cho dữ liệu mẫu.

### v26.09.02-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Tinh chỉnh Dashboard, hồ sơ tài khoản và khu vực Cài đặt sát hơn với bố cục, mật độ và bề mặt của Creative Tim Soft UI Dashboard PRO, đồng thời giữ nguyên dữ liệu và nghiệp vụ LIMS.
- Chuẩn hóa sidebar, navbar, card, điều hướng cài đặt và thông tin hồ sơ theo cùng một ngôn ngữ Soft UI nhẹ, nổi khối và nhất quán hơn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tinh chỉnh app header và sidenav theo tỷ lệ Soft UI, đưa nút thu gọn về khu vực utility và giảm các border, shadow nặng không cần thiết.
- Điều chỉnh Dashboard để thông tin phạm vi thời gian nằm đúng ngữ cảnh khối phân tích và giữ bố cục tổng quan gọn hơn.
- Thiết kế lại Settings shell với điều hướng dạng Soft UI, card không viền và mật độ nội dung gần live demo hơn trên cả desktop lẫn mobile.
- Tổ chức lại trang hồ sơ tài khoản thành các card thông tin, cá nhân hóa và quyền truy cập rõ ràng hơn, đồng thời giữ nguyên các thao tác sao chép UID và chọn avatar.

#### 🐛 Sửa Lỗi Hệ Thống

- Cập nhật regression contracts để bảo vệ cấu trúc desktop chrome theo tham chiếu Soft UI và tránh sai lệch bố cục ở các lần chỉnh giao diện tiếp theo.

### v26.09.02-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Tinh chỉnh Dashboard desktop sát hơn với bố cục, mật độ và bề mặt của Creative Tim Soft UI Dashboard PRO, đồng thời giữ nguyên dữ liệu và nghiệp vụ LIMS.
- Chuẩn hóa sidebar, navbar, KPI, khối phân tích và bảng hoạt động theo cùng một ngôn ngữ Soft UI nhẹ, nổi khối và nhất quán hơn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đưa logo vào sidenav nổi, thu gọn header và utility controls, đồng thời loại bỏ phần chào desktop để Dashboard bắt đầu trực tiếp từ tổng quan vận hành.
- Thu gọn bốn KPI card, đa dạng gradient icon và chuyển các chỉ số phụ sang bố cục divider nhẹ hơn theo tỷ lệ Soft UI.
- Giảm chiều cao các panel phân tích/hoạt động, bỏ border cứng và nền lồng không cần thiết, đồng thời đồng bộ toolbar và ô tìm kiếm với shared Soft UI controls.

#### 🐛 Sửa Lỗi Hệ Thống

- Cập nhật regression contracts để bảo vệ cấu trúc desktop chrome theo tham chiếu Soft UI và tránh lặp changelog trong Dashboard.

### v26.09.02-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Đồng bộ ngôn ngữ thiết kế Soft UI PRO trên toàn bộ các khu vực nghiệp vụ hiện có của LIMS, giữ nguyên luồng xử lý và phân quyền.
- Tăng khả năng sử dụng trên desktop, tablet và mobile với vùng bấm rõ hơn, thao tác bàn phím tốt hơn và hành động không còn phụ thuộc vào hover.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa shell, sidebar, header, trang cài đặt, bảng dữ liệu, modal và các primitive dùng chung theo hệ thống màu, bo góc, bóng đổ và khoảng cách Soft UI.
- Cải thiện độ dễ đọc và kích thước control tại Results, Standards, SOP, Recipes, Targets, Config, Inventory, Documents và các màn hình xác thực.
- Tối ưu trạng thái focus, selected, responsive action và các control sao chép, in nhãn, chọn dữ liệu, lịch sử phiên bản để thao tác nhất quán hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục nhiều vùng tương tác chỉ dùng div/span hoặc chỉ hiện khi hover bằng control semantic, trạng thái ARIA và hỗ trợ bàn phím phù hợp.
- Loại bỏ các token màu giao diện cũ còn sót và thống nhất các trạng thái tương tác chính về palette Soft UI của hệ thống.

### v26.09.02-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Vercel CLI được khóa theo phiên bản của dự án để các lần triển khai dùng cùng một công cụ ổn định.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung các lệnh kiểm tra trạng thái Vercel, đồng bộ cấu hình, kéo biến môi trường và deploy preview trực tiếp từ npm scripts.
- Luồng deploy production tiếp tục đi qua release gate và dùng Vercel CLI cài trong dự án thay vì tải CLI phát sinh trong lúc triển khai.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.09.02-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bản cập nhật hệ thống nay đếm liên tục đến khi áp dụng, loại bỏ trạng thái dừng cố định ở mốc 10 giây.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung cơ chế Reload Safety dùng chung để chỉ tải lại ứng dụng khi các tác vụ lưu dữ liệu quan trọng đã hoàn tất.
- Màn hình nhập kết quả tự báo trạng thái modified, saving và error cho luồng cập nhật để tránh tải lại khi autosave chưa an toàn.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ yêu cầu di chuột, nhấn phím hoặc chạm màn hình để tiếp tục countdown cập nhật ở mốc 10 giây.
- Khi countdown về 0 trong lúc dữ liệu đang lưu, hệ thống chờ đến trạng thái synced rồi áp dụng phiên bản mới ngay thay vì ép reload hoặc thêm delay cố định.

### v26.09.01-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Cơ chế cập nhật PWA nay version hóa đồng bộ index.html cùng JavaScript và CSS, giảm nguy cơ lệch phiên bản trong lúc deploy.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung regression test cho manifest Service Worker và hợp đồng VERSION_READY để các release sau tiếp tục phát hiện, hiển thị và kích hoạt bản cập nhật đúng luồng.

#### 🐛 Sửa Lỗi Hệ Thống

- Stale-chunk recovery nay fail-closed khi sessionStorage không khả dụng, tránh nguy cơ tạo vòng lặp tải lại khi trình duyệt chặn storage.

### v26.09.01-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Import Chất chuẩn đối chiếu nay nhận diện đúng từng hồ sơ theo Mã quản lý nội bộ, tránh cập nhật nhầm chuẩn cũ khi tên hoặc số lô trùng nhau.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Khi một dòng import có Mã quản lý khác hồ sơ đang có, hệ thống tạo hồ sơ chất chuẩn mới thay vì fallback theo Tên chuẩn + Số lô và ghi đè hồ sơ cũ.

### v26.09.01-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Gia cố các luồng quản trị nhạy cảm trong Cài đặt để tránh ghi đè vai trò, mất quyền âm thầm và trạng thái lưu thành công giả khi backend gặp lỗi.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Phân biệt rõ trạng thái tải lỗi và danh sách người dùng thực sự trống, đồng thời giữ các tài khoản lưu batch thất bại ở trạng thái được chọn để quản trị viên thử lại.
- Bổ sung validation danh mục dữ liệu và định mức hao hụt: không bỏ qua dòng nhập dở, chặn mã trùng và giới hạn phần trăm trong khoảng 0–100%.
- Bổ sung loading/error feedback cho vai trò, tài nguyên chẩn đoán và các thao tác lưu cấu hình hệ thống.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn tạo vai trò có ID hoặc tên trùng để không ghi đè cấu hình hiện có; chặn xóa vai trò còn nhân viên đang sử dụng.
- Sửa lưu phân quyền để tài khoản Manager/Viewer/Pending không bị gán nhầm roleId mặc định của Staff.
- Sửa modal phân quyền chỉ đóng sau khi lưu thành công và bổ sung xử lý lỗi cho avatar, maintenance, locked features, broadcast và clipboard.

### v26.09.01-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Làm mới toàn diện khu vực Cài đặt với điều hướng responsive, nhãn vai trò rõ ràng và bố cục cấu hình nhất quán trên desktop lẫn mobile.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa giao diện các trang Cài đặt, loại bỏ header trùng lặp và bổ sung các biến thể hiển thị theo ngữ cảnh.
- Tối ưu bảng quy tắc hao hụt trên màn hình nhỏ bằng thẻ xếp chồng và chuẩn hóa các utility class Tailwind.
- Hiển thị chính xác nhãn cho đầy đủ các vai trò quản trị, nhân viên, chỉ xem và chờ phê duyệt.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa auto-scroll điều hướng Cài đặt để tính theo geometry thực của container, tránh cuộn lệch khi deep-link trên desktop và mobile.
- Bổ sung kiểm thử hành vi cho phép tính auto-scroll và giới hạn cuộn ở hai đầu container.

### v26.08.31-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Quy trình kiểm tra trước khi phát hành nay hoàn tất rõ ràng hơn, không còn các cảnh báo lặp lại từ những thành phần đã được xác minh.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa cách hệ thống nhận diện các thành phần hỗ trợ xem tài liệu và bảng tính.
- Giữ nguyên chức năng hiện có trong khi giúp việc kiểm tra bản cập nhật dễ theo dõi hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ các cảnh báo không cần thiết từng xuất hiện trong bước chuẩn bị bản cập nhật.

### v26.08.31-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Nền tảng ứng dụng được tinh gọn để giảm rủi ro xung đột từ các thành phần cũ không còn sử dụng.
- Quy trình kiểm tra và vận hành được thống nhất để các bản cập nhật tiếp theo dễ xác minh và an toàn hơn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Loại bỏ các thành phần cũ không còn tham gia vào các màn hình và nghiệp vụ hiện tại.
- Cập nhật hướng dẫn cài đặt, kiểm tra và phát hành để người phụ trách hệ thống thao tác theo một quy trình duy nhất.
- Giữ nguyên các chức năng nghiệp vụ hiện có trong khi giảm phần dư thừa cần bảo trì.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa hướng dẫn chạy thử cũ không còn phù hợp, tránh người phụ trách hệ thống sử dụng nhầm lệnh hoặc cấu hình không cần thiết.

### v26.08.31-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Settings Center được hoàn thiện cho các luồng tài khoản, hệ thống, dữ liệu, phân quyền, chính sách và chẩn đoán theo từng route rõ ràng.
- Luồng ẩn danh hóa tài khoản nay bảo đảm tính nhất quán giữa Firebase Auth và hồ sơ Firestore, có rollback khi cập nhật một phía thất bại.
- Người dùng có thể quản lý đăng ký thông báo đẩy của thiết bị hiện tại và chủ động tắt đăng ký mà không bị tự bật lại ngoài ý muốn.

#### ✨ Tính Năng Mới

- Bổ sung trạng thái bật/tắt và nút gỡ đăng ký FCM cho thiết bị hiện tại trong Cài đặt → Thông báo.
- Bổ sung opt-out push theo từng tài khoản trên trình duyệt để lần mở lại ứng dụng không tự đăng ký lại thiết bị đã tắt.
- Bổ sung kiểm thử route Settings, manager guard, redirect tương thích /config và các contract kiểm tra lỗi một phần của ẩn danh hóa; giữ contract test ngoài thư mục API để không phát sinh Serverless Function ngoài hạn mức.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ các workflow backup/restore hiện hành và bổ sung release verification cho thay đổi Settings mà không thay đổi chính sách dữ liệu backup.
- Chuẩn hóa namespace mặc định của endpoint ẩn danh hóa về artifacts/lims-cloud-fixed, đồng bộ với client và các API khác.
- Cải thiện thông báo trạng thái và lỗi trên giao diện Thông báo để phân biệt thiết bị đã đăng ký, chưa đăng ký và thao tác thất bại.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi mở trực tiếp deep-link Settings trong môi trường phát triển gây resolve sai đường dẫn bundle và màn hình trắng bằng cách khai báo base path chuẩn.
- Ngăn endpoint privacy trả thành công khi Firebase Auth hoặc Firestore chưa được cập nhật nhất quán.
- Ngăn thiết bị đã tắt thông báo bị tự động đăng ký FCM lại trong lần khởi động hoặc đăng nhập tiếp theo.

### v26.08.31-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Settings Center được hoàn thiện cho các luồng tài khoản, hệ thống, dữ liệu, phân quyền, chính sách và chẩn đoán theo từng route rõ ràng.
- Luồng ẩn danh hóa tài khoản nay bảo đảm tính nhất quán giữa Firebase Auth và hồ sơ Firestore, có rollback khi cập nhật một phía thất bại.
- Người dùng có thể quản lý đăng ký thông báo đẩy của thiết bị hiện tại và chủ động tắt đăng ký mà không bị tự bật lại ngoài ý muốn.

#### ✨ Tính Năng Mới

- Bổ sung trạng thái bật/tắt và nút gỡ đăng ký FCM cho thiết bị hiện tại trong Cài đặt → Thông báo.
- Bổ sung opt-out push theo từng tài khoản trên trình duyệt để lần mở lại ứng dụng không tự đăng ký lại thiết bị đã tắt.
- Bổ sung kiểm thử route Settings, manager guard, redirect tương thích /config và các contract kiểm tra lỗi một phần của ẩn danh hóa.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ các workflow backup/restore hiện hành và bổ sung release verification cho thay đổi Settings mà không thay đổi chính sách dữ liệu backup.
- Chuẩn hóa namespace mặc định của endpoint ẩn danh hóa về artifacts/lims-cloud-fixed, đồng bộ với client và các API khác.
- Cải thiện thông báo trạng thái và lỗi trên giao diện Thông báo để phân biệt thiết bị đã đăng ký, chưa đăng ký và thao tác thất bại.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi mở trực tiếp deep-link Settings trong môi trường phát triển gây resolve sai đường dẫn bundle và màn hình trắng bằng cách khai báo base path chuẩn.
- Ngăn endpoint privacy trả thành công khi Firebase Auth hoặc Firestore chưa được cập nhật nhất quán.
- Ngăn thiết bị đã tắt thông báo bị tự động đăng ký FCM lại trong lần khởi động hoặc đăng nhập tiếp theo.

### v26.08.31-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Thay trang Config dạng tab bằng Settings Center theo route, tách Hồ sơ, Bảo mật, Thông báo, Hệ thống, Dữ liệu, Phân quyền, Chính sách và Chẩn đoán thành các khu vực rõ ràng.
- Backup/restore nay có checkpoint resumable cho bước verify và restore lớn, có thể tiếp tục an toàn qua nhiều lượt xử lý thay vì phụ thuộc một invocation dài.
- Sau khi backup mới verify đạt, hệ thống tự giữ bản hợp lệ mới nhất và đưa các backup cũ vào Thùng rác Google Drive để vẫn có khả năng phục hồi khi cần.

#### ✨ Tính Năng Mới

- Bổ sung Settings Center responsive với tìm kiếm cài đặt, deep-link theo từng domain và route guard cho các khu vực quản trị.
- Bổ sung cơ chế retention cho backup đã verify cùng thông tin retention trong giao diện Backup & Recovery.
- Bổ sung khả năng repair payload Firestore và tiếp tục verify/restore từ checkpoint đã lưu khi phiên serverless bị ngắt.

#### ⚡ Cải Tiến & Tối Ưu

- Các luồng từ header, bottom navigation, QR, activity, notification và master-data đều điều hướng trực tiếp tới route Settings phù hợp; /config chỉ còn redirect tương thích ngược.
- Loại bỏ state, method và nhánh giao diện Config cũ không còn consumer, đồng thời bỏ chế độ monolithic view=all của ConfigGeneralComponent.
- Backup bỏ qua collection runtime backup_locks, theo dõi tiến độ verify chi tiết hơn và xử lý các backup cũ có lỗi policy/catalog theo hướng resumable repair.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn command palette tạo mục Config legacy trùng với Settings mới và loại các direct navigation còn sót về /config.
- Sửa các trường hợp backup bị kẹt ở trạng thái FAILED do collection runtime hoặc manifest cũ dù dữ liệu chính vẫn có thể repair và verify lại.
- Giữ fail-closed cho integrity/restore thật sự lỗi, đồng thời phân biệt lỗi transport tạm thời với kết quả verify thất bại cuối cùng.

### v26.08.29-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Khi một tệp Drive không thể backup, thông báo lỗi giờ cho biết các đường dẫn dữ liệu đang tham chiếu tới tệp đó để quản trị viên xác định đúng nguồn cần xử lý.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Danh sách đường dẫn tham chiếu được sắp xếp ổn định và giữ đồng nhất giữa manifest backup và thông báo lỗi.

#### 🐛 Sửa Lỗi Hệ Thống

- Giữ nguyên cơ chế fail-closed cho tài nguyên Drive không truy cập được; hệ thống chỉ bổ sung thông tin chẩn đoán, không tự bỏ qua hoặc sửa tham chiếu dữ liệu.

### v26.08.29-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Backup FAILED do live Apps Script giờ có thể tiếp tục tại chỗ: hệ thống retry Apps Script trước, cập nhật deployment part hiện có và sau đó quay lại đúng checkpoint Drive/repair thay vì tạo snapshot trùng.
- Ba collection lịch sử daily_checks, public và stats_aggregates được backup/restore như retained legacy nhưng vẫn tách khỏi catalog 32 collection active; collection drift khác tiếp tục fail-closed.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Trạng thái backup hiển thị riêng số collection active và retained legacy để quản trị viên thấy rõ phạm vi coverage mà không làm thay đổi contract schema active của manifest.
- Tài liệu vận hành ghi rõ cơ chế resume Apps Script/Drive in-place và policy retained legacy sau audit production ngày 29/08/2026.

#### 🐛 Sửa Lỗi Hệ Thống

- Session FAILED có liveCapture Apps Script lỗi được reopen về APPS_SCRIPT, xóa trạng thái lỗi/verification cũ nhưng giữ deployment part để retry update in-place.
- Sau retry Apps Script, phase transition tôn trọng Drive plan/progress hiện có và tự chuyển sang DRIVE_REPAIR nếu còn asset lỗi.
- Loại stale unknownCollections ở đúng top-level path của retained legacy khỏi manifest failure; nested drift hoặc collection chưa audit vẫn tiếp tục làm backup FAILED.

### v26.08.29-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Khi tiếp tục một backup đã kết thúc FAILED, client nhận đúng trạng thái cuối từ API và dừng vòng retry thay vì lặp lại DRIVE_REPAIR/FINALIZE vô hạn.
- Màn hình cấu hình hiển thị trạng thái backup gần nhất cùng lỗi manifest để quản trị viên có thể chẩn đoán nguyên nhân thất bại ngay tại UI.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Toast sau khi tạo hoặc tiếp tục backup dùng mức error cho trạng thái FAILED và kèm lỗi đầu tiên nếu manifest trả về chi tiết chẩn đoán.
- Card backup gần nhất phân biệt trực quan FAILED với trạng thái hợp lệ và hiển thị tối đa ba lỗi manifest để tránh phải suy đoán từ trạng thái tổng quát.

#### 🐛 Sửa Lỗi Hệ Thống

- HTTP 422 kèm done=true từ /api/backup/create được coi là kết quả terminal của session đang resume thay vì lỗi transient cần retry.
- Ngăn vòng lặp FAILED → DRIVE_REPAIR → FINALIZE → FAILED khi backup không thể được hoàn tất sau bước repair.

### v26.08.29-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung cơ chế backup tùy chỉnh mã hóa lên Google Drive cho Firestore, Firebase Auth, tệp CoA/PDF/Google Docs/Excel, mẫu báo cáo và cấu hình Apps Script.
- Mỗi backup được kiểm tra đọc ngược, checksum, cấu trúc catalog và quyền truy cập trước khi được công nhận hoàn tất; không sử dụng Firestore managed export cần gói thanh toán.
- Có thể tiếp tục đúng backup đã chọn và sửa lại riêng các tệp Drive lỗi mà không chạy lại snapshot Firestore/Auth đã hoàn tất.

#### ✨ Tính Năng Mới

- Thu thập đệ quy toàn bộ catalog Firestore hiện tại, các subcollection/collection group, hồ sơ người dùng và đối soát UID giữa Auth với hồ sơ Firestore.
- Quét cây Drive nguồn, các ID tệp được tham chiếu trong dữ liệu, toàn bộ template cấu hình và native copy cho tệp Workspace để phục hồi tốt hơn.
- Chụp source/config Apps Script trong repository và kiểm chứng thêm project, content, deployments đang sống qua Apps Script API với quyền chỉ đọc.
- Thêm màn hình quản trị, quyền BACKUP_CREATE/BACKUP_VERIFY/BACKUP_RESTORE, audit log token-free và hướng dẫn cấu hình OAuth/quota/restore.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung guard dung lượng Drive trước và sau backup, giới hạn đọc/ghi Firestore, manifest minh bạch về consistency boundary và cảnh báo khi dữ liệu nguồn có vấn đề.
- Khôi phục Drive theo quan hệ parent trước, tự remap link Firestore khi tệp bị tạo lại bằng ID mới, đồng thời bảo vệ thay đổi nghiệp vụ hiện có trong RECOVER_MISSING.
- Thêm retry/backoff có giới hạn cho lỗi đọc/export Drive 429 và 5xx, đồng thời giữ lỗi 404/không hỗ trợ ở trạng thái chặn để không chứng nhận backup thiếu dữ liệu.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn coi backup chỉ gồm hai collection sops và inventory là backup toàn hệ thống.
- Sửa các trường hợp restore batch/JSON cũ có thể gây lỗi hoặc ghi đè không kiểm soát; bổ sung kiểm tra kiểu dữ liệu Firestore, catalog và Drive ACL.
- Ngăn việc công nhận backup hoàn tất nếu thiếu live Apps Script snapshot, thiếu payload/tệp, checksum sai, quyền chia sẻ không an toàn hoặc không đọc lại được manifest.
- Sửa cấu hình đóng gói function Vercel để deployment production có thể trace source Apps Script và khởi chạy đúng schema.
- Gom router backup và OAuth vào các function dùng chung, giữ tổng số Serverless Functions trong giới hạn Hobby miễn phí mà không đổi các URL API hiện hữu.
- Sửa trường hợp backup đã đi hết Drive nhưng fail ở finalize: session FAILED có thể repair các asset chưa BACKED_UP và cập nhật manifest cũ tại chỗ thay vì tạo manifest hoặc snapshot mới.

### v26.08.28-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung cơ chế backup tùy chỉnh mã hóa lên Google Drive cho Firestore, Firebase Auth, tệp CoA/PDF/Google Docs/Excel, mẫu báo cáo và cấu hình Apps Script.
- Mỗi backup được kiểm tra đọc ngược, checksum, cấu trúc catalog và quyền truy cập trước khi được công nhận hoàn tất; không sử dụng Firestore managed export cần gói thanh toán.
- Có dry-run, khôi phục an toàn phần còn thiếu, restore chọn lọc, full replace có xác nhận riêng và checkpoint mã hóa để tiếp tục khi restore bị gián đoạn.

#### ✨ Tính Năng Mới

- Thu thập đệ quy toàn bộ catalog Firestore hiện tại, các subcollection/collection group, hồ sơ người dùng và đối soát UID giữa Auth với hồ sơ Firestore.
- Quét cây Drive nguồn, các ID tệp được tham chiếu trong dữ liệu, toàn bộ template cấu hình và native copy cho tệp Workspace để phục hồi tốt hơn.
- Chụp source/config Apps Script trong repository và kiểm chứng thêm project, content, deployments đang sống qua Apps Script API với quyền chỉ đọc.
- Thêm màn hình quản trị, quyền BACKUP_CREATE/BACKUP_VERIFY/BACKUP_RESTORE, audit log token-free và hướng dẫn cấu hình OAuth/quota/restore.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung guard dung lượng Drive trước và sau backup, giới hạn đọc/ghi Firestore, manifest minh bạch về consistency boundary và cảnh báo khi dữ liệu nguồn có vấn đề.
- Khôi phục Drive theo quan hệ parent trước, tự remap link Firestore khi tệp bị tạo lại bằng ID mới, đồng thời bảo vệ thay đổi nghiệp vụ hiện có trong RECOVER_MISSING.
- Loại bỏ đường export/import JSON cũ có nguy cơ khôi phục không an toàn; mọi thao tác restore mới đều đi qua kiểm tra integrity và xác thực quyền quản trị.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn coi backup chỉ gồm hai collection sops và inventory là backup toàn hệ thống.
- Sửa các trường hợp restore batch/JSON cũ có thể gây lỗi hoặc ghi đè không kiểm soát; bổ sung kiểm tra kiểu dữ liệu Firestore, catalog và Drive ACL.
- Ngăn việc công nhận backup hoàn tất nếu thiếu live Apps Script snapshot, thiếu payload/tệp, checksum sai, quyền chia sẻ không an toàn hoặc không đọc lại được manifest.
- Sửa cấu hình đóng gói function Vercel để deployment production có thể trace source Apps Script và khởi chạy đúng schema.
- Gom router backup và OAuth vào các function dùng chung, giữ tổng số Serverless Functions trong giới hạn Hobby miễn phí mà không đổi các URL API hiện hữu.

### v26.08.28-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung cơ chế backup tùy chỉnh mã hóa lên Google Drive cho Firestore, Firebase Auth, tệp CoA/PDF/Google Docs/Excel, mẫu báo cáo và cấu hình Apps Script.
- Mỗi backup được kiểm tra đọc ngược, checksum, cấu trúc catalog và quyền truy cập trước khi được công nhận hoàn tất; không sử dụng Firestore managed export cần gói thanh toán.
- Có dry-run, khôi phục an toàn phần còn thiếu, restore chọn lọc, full replace có xác nhận riêng và checkpoint mã hóa để tiếp tục khi restore bị gián đoạn.

#### ✨ Tính Năng Mới

- Thu thập đệ quy toàn bộ catalog Firestore hiện tại, các subcollection/collection group, hồ sơ người dùng và đối soát UID giữa Auth với hồ sơ Firestore.
- Quét cây Drive nguồn, các ID tệp được tham chiếu trong dữ liệu, toàn bộ template cấu hình và native copy cho tệp Workspace để phục hồi tốt hơn.
- Chụp source/config Apps Script trong repository và kiểm chứng thêm project, content, deployments đang sống qua Apps Script API với quyền chỉ đọc.
- Thêm màn hình quản trị, quyền BACKUP_CREATE/BACKUP_VERIFY/BACKUP_RESTORE, audit log token-free và hướng dẫn cấu hình OAuth/quota/restore.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung guard dung lượng Drive trước và sau backup, giới hạn đọc/ghi Firestore, manifest minh bạch về consistency boundary và cảnh báo khi dữ liệu nguồn có vấn đề.
- Khôi phục Drive theo quan hệ parent trước, tự remap link Firestore khi tệp bị tạo lại bằng ID mới, đồng thời bảo vệ thay đổi nghiệp vụ hiện có trong RECOVER_MISSING.
- Loại bỏ đường export/import JSON cũ có nguy cơ khôi phục không an toàn; mọi thao tác restore mới đều đi qua kiểm tra integrity và xác thực quyền quản trị.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn coi backup chỉ gồm hai collection sops và inventory là backup toàn hệ thống.
- Sửa các trường hợp restore batch/JSON cũ có thể gây lỗi hoặc ghi đè không kiểm soát; bổ sung kiểm tra kiểu dữ liệu Firestore, catalog và Drive ACL.
- Ngăn việc công nhận backup hoàn tất nếu thiếu live Apps Script snapshot, thiếu payload/tệp, checksum sai, quyền chia sẻ không an toàn hoặc không đọc lại được manifest.
- Sửa cấu hình đóng gói function Vercel để deployment production có thể trace source Apps Script và khởi chạy đúng schema.

### v26.08.28-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung cơ chế backup tùy chỉnh mã hóa lên Google Drive cho Firestore, Firebase Auth, tệp CoA/PDF/Google Docs/Excel, mẫu báo cáo và cấu hình Apps Script.
- Mỗi backup được kiểm tra đọc ngược, checksum, cấu trúc catalog và quyền truy cập trước khi được công nhận hoàn tất; không sử dụng Firestore managed export cần gói thanh toán.
- Có dry-run, khôi phục an toàn phần còn thiếu, restore chọn lọc, full replace có xác nhận riêng và checkpoint mã hóa để tiếp tục khi restore bị gián đoạn.

#### ✨ Tính Năng Mới

- Thu thập đệ quy toàn bộ catalog Firestore hiện tại, các subcollection/collection group, hồ sơ người dùng và đối soát UID giữa Auth với hồ sơ Firestore.
- Quét cây Drive nguồn, các ID tệp được tham chiếu trong dữ liệu, toàn bộ template cấu hình và native copy cho tệp Workspace để phục hồi tốt hơn.
- Chụp source/config Apps Script trong repository và kiểm chứng thêm project, content, deployments đang sống qua Apps Script API với quyền chỉ đọc.
- Thêm màn hình quản trị, quyền BACKUP_CREATE/BACKUP_VERIFY/BACKUP_RESTORE, audit log token-free và hướng dẫn cấu hình OAuth/quota/restore.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung guard dung lượng Drive trước và sau backup, giới hạn đọc/ghi Firestore, manifest minh bạch về consistency boundary và cảnh báo khi dữ liệu nguồn có vấn đề.
- Khôi phục Drive theo quan hệ parent trước, tự remap link Firestore khi tệp bị tạo lại bằng ID mới, đồng thời bảo vệ thay đổi nghiệp vụ hiện có trong RECOVER_MISSING.
- Loại bỏ đường export/import JSON cũ có nguy cơ khôi phục không an toàn; mọi thao tác restore mới đều đi qua kiểm tra integrity và xác thực quyền quản trị.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn coi backup chỉ gồm hai collection sops và inventory là backup toàn hệ thống.
- Sửa các trường hợp restore batch/JSON cũ có thể gây lỗi hoặc ghi đè không kiểm soát; bổ sung kiểm tra kiểu dữ liệu Firestore, catalog và Drive ACL.
- Ngăn việc công nhận backup hoàn tất nếu thiếu live Apps Script snapshot, thiếu payload/tệp, checksum sai, quyền chia sẻ không an toàn hoặc không đọc lại được manifest.

### v26.08.27-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Mục “Mới kể từ lần truy cập trước” trên Dashboard được ghi nhận theo từng lần mở lại, phản ánh đúng các hoạt động phát sinh sau lần xem gần nhất.
- Hộp thông báo áp dụng vòng đời 7 ngày và tự dọn hằng ngày, giảm dữ liệu dư thừa nhưng không ảnh hưởng nhật ký nghiệp vụ.

#### ✨ Tính Năng Mới

- Bổ sung cleanup backend có xác thực CRON_SECRET, xử lý theo batch 400 bản ghi và giới hạn 2.000 bản ghi mỗi lần chạy để phù hợp quota Spark.
- Giữ Activity Feed, audit log và mốc lần xem cuối độc lập với retention của hộp thông báo.

#### ⚡ Cải Tiến & Tối Ưu

- Ẩn ngay thông báo quá hạn khỏi giao diện và badge, đồng thời dọn bù an toàn các bản ghi cũ đã được listener tải về trước lịch chạy nền.
- Dùng một cơ chế khởi tạo Firebase Admin dùng chung cho API thông báo và tác vụ dọn định kỳ, giảm cấu hình trùng lặp.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi Dashboard đánh dấu trạng thái đã xem ở phạm vi dùng chung, khiến lần truy cập sau không hiển thị đúng hoạt động mới.
- Sửa lỗi thông báo cũ hơn thời hạn vẫn có thể xuất hiện trong danh sách hoặc số đếm chưa đọc.
- Bổ sung kiểm tra không xóa các bản ghi thông báo thiếu hoặc có timestamp không hợp lệ để tránh dọn nhầm dữ liệu.

### v26.08.27-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Nhật ký hoạt động không còn bị ẩn chỉ vì một số phiếu lịch sử thiếu dữ liệu phục vụ riêng cho báo cáo kho.
- Báo cáo nhập - xuất - tồn khôi phục được các biến động lịch sử khi phiếu gốc vẫn còn thông tin đầy đủ.

#### ✨ Tính Năng Mới

- Bổ sung khả năng đối chiếu phiếu gốc và lịch sử chỉnh sửa để tính lại số liệu kho trong các kỳ báo cáo cũ.
- Giữ nguyên trạng thái cảnh báo đối với những biến động không đủ căn cứ xác minh, tránh hiển thị số liệu phỏng đoán.

#### ⚡ Cải Tiến & Tối Ưu

- Tách điều kiện đầy đủ dữ liệu của Nhật ký hoạt động khỏi điều kiện tái dựng báo cáo nhập - xuất - tồn.
- Tiếp tục tải đầy đủ lịch sử báo cáo theo khoảng ngày, không phụ thuộc danh sách hoạt động gần đây.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi toàn bộ nhật ký nghiệp vụ bị biến mất khi dữ liệu phiếu in lịch sử không còn đầy đủ.
- Sửa lỗi báo cáo nhập - xuất - tồn bỏ sót lượng dùng và các lần điều chỉnh của một số phiếu SmartBatch cũ.
- Bổ sung kiểm tra an toàn để chỉ phục hồi số liệu khi lịch sử phiếu có đủ căn cứ đối chiếu.

### v26.08.27-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Báo cáo thống kê tải đầy đủ dữ liệu lịch sử theo từng trang và chỉ kết luận khi đã xác minh nguồn dữ liệu hoàn tất.
- Production chỉ được gán domain sau khi Release Gate thành công, đồng thời tự chặn thay đổi ứng dụng không có version và changelog mới.

#### ✨ Tính Năng Mới

- Bổ sung bộ kiểm tra release discipline cho code, API, GAS, Firestore và cấu hình production trước khi push hoặc promote deployment.
- Bổ sung dữ liệu biến động tồn kho trong lịch sử audit để báo cáo có thể tái dựng nhập, xuất và hoàn trả theo thời gian.

#### ⚡ Cải Tiến & Tối Ưu

- Phân trang toàn bộ yêu cầu chất chuẩn, chuẩn đối chiếu và yêu cầu đã duyệt thay vì dùng cache hoặc giới hạn bản ghi gần nhất cho báo cáo.
- Giữ lịch sử phiếu in phục vụ audit khi người dùng xóa mục khỏi hàng đợi và giảm các listener nền không cần thiết cho tài khoản chỉ xem báo cáo.
- Bỏ qua Vercel build đối với commit chỉ thay đổi tài liệu, CI hoặc kiểm thử để lịch sử production không còn nhiễu.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa báo cáo thiếu dữ liệu lịch sử do nhầm cache vận hành có giới hạn là dữ liệu hoàn chỉnh.
- Sửa cảnh báo báo cáo chưa hoàn tất xuất hiện sai sau khi các nguồn dữ liệu bắt buộc đã tải thành công.
- Đồng bộ quyền đọc Firestore tối thiểu cho tài khoản có quyền xem báo cáo mà không mở rộng quyền ghi, sửa hoặc xóa.

### v26.08.26-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Đồng bộ mã nội bộ chất chuẩn theo từng batch an toàn, có quét lại trước và sau khi ghi để bảo vệ dữ liệu nghiệp vụ.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tự chia nhỏ các thay đổi liên quan đến registry, yêu cầu và nhật ký theo ngân sách truy cập Firestore Rules, đồng thời lưu audit snapshot Before/After cho từng batch.
- Tăng thời gian chờ cho các lượt quét lớn và chỉ cho phép sửa tham chiếu nhật ký khi mã của chuẩn cha đã được xác minh hợp lệ.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi batch đồng bộ bị từ chối do các lượt tra cứu Security Rules trùng lặp trong cùng một ghi atomic.
- Không còn phân loại nhầm thay đổi nhật ký là an toàn khi hồ sơ chuẩn cha đang thiếu hoặc có mã không hợp lệ.

### v26.08.26-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Các lần thử lại khi xuất báo cáo PDF được nhận diện đúng theo nội dung dữ liệu thực tế, tránh nhầm lẫn giữa các bản báo cáo khác nhau.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ khả năng dùng lại bản PDF đã tạo khi người dùng gửi lại đúng cùng một nội dung sau sự cố mạng hoặc lưu nháp.
- Bổ sung kiểm thử hồi quy cho các trường hợp thay đổi kết quả, thông tin mẻ và thứ tự trường dữ liệu trước khi xuất bản lại.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi không thể xuất lại báo cáo sau khi dữ liệu kết quả hoặc metadata đã được chỉnh sửa trong khi vẫn ở cùng phiên bản hiển thị.
- Giữ nguyên cơ chế chống tạo PDF trùng của GAS trong khi phân biệt đúng các payload báo cáo khác nhau.

### v26.08.26-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Quét và đồng bộ mã nội bộ Chất chuẩn phản hồi ổn định hơn khi dữ liệu lớn hoặc kết nối chậm, tránh cửa sổ bị giữ ở trạng thái đang xử lý quá lâu.
- Báo cáo GAS tiếp tục giữ đúng lựa chọn QC của người dùng ngay cả khi biểu mẫu thực tế có khác biệt nhỏ về khoảng trắng hoặc cách trình bày checkbox.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tăng tốc bước rà soát nhật ký Chất chuẩn bằng cách xử lý nhiều nhóm dữ liệu đồng thời nhưng vẫn giới hạn tải an toàn.
- Cho phép người dùng Quét lại khi một lần quét mã nội bộ mất quá lâu thay vì phải đóng và mở lại cửa sổ.
- Bổ sung kiểm tra tự động để bảo đảm dữ liệu QC của SOP 9.14 được giữ nguyên khi tạo PDF.

#### 🐛 Sửa Lỗi Hệ Thống

- Đồng bộ mã nội bộ sẽ dừng an toàn trước khi ghi nếu lần kiểm tra dữ liệu mới nhất không hoàn tất kịp thời, tránh ghi từ trạng thái chưa được xác minh.
- Sửa nhận dạng các dòng QC trong biểu mẫu GAS khi nhãn có xuống dòng hoặc khoảng trắng khác với cấu hình.
- Biểu mẫu GAS không còn bắt buộc phải có lựa chọn N/A riêng nếu nghiệp vụ biểu diễn N/A bằng trạng thái bỏ chọn cả Đạt và Không đạt.

### v26.08.26-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Đồng bộ trạng thái đánh giá giữa giao diện LIMS và PDF kết quả cho SOP 9.14 cùng các biểu mẫu GAS dùng chung renderer.
- Loại bỏ các giá trị nghiệp vụ mặc định bị tự suy diễn khi payload không cung cấp dữ liệu, giúp PDF phản ánh đúng dữ liệu người dùng đã nhập.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa xử lý checkbox Unicode và ASCII để luôn ghi đè trạng thái tick có sẵn trong template theo dữ liệu hiện tại.
- Trạng thái phát hiện/không phát hiện được suy ra từ kết quả mẫu thực tế và bỏ qua các mẫu QC kiểm soát khi đánh giá toàn mẻ.
- Bổ sung regression test cho mapping QC SOP 9.14, Form Check/Form Đơn, pagination, nhận dạng mẫu và dữ liệu số 0.

#### 🐛 Sửa Lỗi Hệ Thống

- QC thiếu dữ liệu không còn bị đánh giá ngầm là Đạt; renderer chuyển về N/A hoặc bỏ chọn theo đúng ngữ cảnh.
- Không còn tự gán F=1, khối lượng 10 g, loại mẫu Thủy sản hoặc tình trạng Bình thường khi metadata tương ứng bị thiếu.
- Sửa mapping SOP 9.14 để các mục Mẫu kiểm tra nội bộ, Độ lệch thời gian lưu, yêu cầu nhận dạng, mẫu thêm chuẩn 5 ppb và độ thu hồi IS đồng bộ giữa UI và PDF.
- Template có checkbox tick sẵn như ☑, ☒, [x] hoặc (x) được xóa/ghi đè đúng thay vì giữ trạng thái cũ.

### v26.08.25-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Activity Feed và chuông thông báo V2 đã được bật global sau migration, Rules cutover, role smoke và observation production.
- Đường đọc Dashboard legacy đã được loại bỏ; Activity Feed hiện dùng duy nhất canonical event theo audience và registry.
- Print Queue cá nhân đã chuyển hoàn toàn sang ownership bằng actorUid; Firestore Rules printable đã siết UID-only.
- Backfill production đã chuẩn hóa toàn bộ event hiện có và giữ các trường compatibility trong document để traceability/rollback dữ liệu.

#### ✨ Tính Năng Mới

- Dashboard, Statistics và Traceability lấy nhãn, icon, module và mức độ từ Activity Action Registry thay vì heuristic theo chuỗi action.
- Notification dispatch tiếp tục dùng eventId canonical, recipient resolution server-side, actor suppression và retry idempotence.
- Các role Manager, QC Lead, Lab Technician, Viewer, Pending và Staff default đã có smoke evidence tương ứng.
- Rules Emulator, Auth/Firestore notification workflow Emulator và production public/private boundary đã được kiểm tra trong release gate.

#### ⚡ Cải Tiến & Tối Ưu

- Dashboard chỉ khởi động ActivityFeedService khi rollout global/canary hợp lệ; scope thay đổi realtime sẽ clear listener trước khi publish.
- Các query printable cá nhân không còn phụ thuộc displayName, tránh nhầm quyền khi đổi tên hoặc trùng tên.
- Dữ liệu cũ vẫn giữ user, printable và printJobId để bảo toàn traceability; cleanup reader không xóa lịch sử.
- Feature flag và cấu hình rollback vẫn được giữ ở mức rollout để có thể tắt surface V2 nếu cần điều tra.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ fallback Dashboard theo log global/personal và state Activity adapter không còn consumer.
- Loại bỏ các phân loại action bằng includes trong Dashboard, Statistics và Traceability; action không đăng ký không được suy đoán.
- Rules từ chối truy vấn printable theo user/displayName và chỉ cho phép actorUid của tài khoản hiện tại.
- Cập nhật contract/Rules Emulator tests để khóa UID-only ownership và ngăn legacy reader quay lại.

### v26.08.25-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung rollout canary theo UID đã xác minh để kiểm tra Activity Feed và chuông thông báo theo từng tài khoản trước khi mở rộng toàn hệ thống.
- Hoạt động trên phiếu, kết quả, kho và chất chuẩn được trình bày theo đúng phạm vi công việc người dùng được phân quyền.
- Thông báo chuông và hoạt động liên quan dùng cùng một nội dung, liên kết mở đúng hồ sơ và hạn chế gửi lặp.
- Lịch sử in, báo cáo và kiểm tra mẫu được giữ ổn định khi giao diện Hoạt động được nâng cấp; các bản ghi cũ được gắn đúng tài khoản đã xác minh.

#### ✨ Tính Năng Mới

- Bổ sung cách xem hoạt động theo nhóm nghiệp vụ, mức độ quan trọng, tìm kiếm theo thông tin có cấu trúc và mở nhanh hồ sơ liên quan.
- Bổ sung cảnh báo tồn kho sắp hết theo thời điểm chuyển ngưỡng để người dùng nhận đúng thông tin cần xử lý.
- Lịch sử đánh dấu và bỏ đánh dấu kiểm tra mẫu được hiển thị nhất quán trong hoạt động.
- Các bản ghi hoạt động trước đây được chuẩn hóa theo tài khoản đã xác minh để tra cứu đúng người thực hiện.

#### ⚡ Cải Tiến & Tối Ưu

- Feature flag V2 vẫn fail-closed cho người chưa đăng nhập; cấu hình sai hoặc thiếu UID không thể tự bật rollout.
- Người dùng có quyền phù hợp có thể xem hoạt động chung của workspace thay vì chỉ thấy thao tác do chính mình thực hiện.
- Hàng đợi in, thống kê và tra cứu nguồn gốc tiếp tục hoạt động độc lập, không bị ảnh hưởng khi bộ lọc Hoạt động thay đổi.
- Giao diện Dashboard và chuông thông báo được cải thiện cho màn hình nhỏ, thao tác bàn phím và trạng thái trống hoặc bị từ chối.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn việc thử nghiệm canary làm thay đổi hành vi của toàn bộ người dùng khi công tắc global vẫn đang tắt.
- Ngăn phân loại sai hoạt động khi người thực hiện là quản lý, QC hoặc nhân viên phòng thí nghiệm; quyền hiển thị được xác định theo nghiệp vụ của hoạt động.
- Ngăn liên kết ngoài, dữ liệu nhạy cảm và nội dung không hợp lệ đi vào hoạt động hoặc thông báo.
- Giữ quyền sở hữu lịch sử theo tài khoản ngay cả khi người dùng đổi tên hiển thị hoặc bị giảm quyền.

### v26.08.25-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Hoạt động trên phiếu, kết quả, kho và chất chuẩn được trình bày theo đúng phạm vi công việc người dùng được phân quyền.
- Thông báo chuông và hoạt động liên quan dùng cùng một nội dung, liên kết mở đúng hồ sơ và hạn chế gửi lặp.
- Lịch sử in, báo cáo và kiểm tra mẫu được giữ ổn định khi giao diện Hoạt động được nâng cấp; các bản ghi cũ được gắn đúng tài khoản đã xác minh.

#### ✨ Tính Năng Mới

- Bổ sung cách xem hoạt động theo nhóm nghiệp vụ, mức độ quan trọng, tìm kiếm theo thông tin có cấu trúc và mở nhanh hồ sơ liên quan.
- Bổ sung cảnh báo tồn kho sắp hết theo thời điểm chuyển ngưỡng để người dùng nhận đúng thông tin cần xử lý.
- Lịch sử đánh dấu và bỏ đánh dấu kiểm tra mẫu được hiển thị nhất quán trong hoạt động.
- Các bản ghi hoạt động trước đây được chuẩn hóa theo tài khoản đã xác minh để tra cứu đúng người thực hiện.

#### ⚡ Cải Tiến & Tối Ưu

- Người dùng có quyền phù hợp có thể xem hoạt động chung của workspace thay vì chỉ thấy thao tác do chính mình thực hiện.
- Hàng đợi in, thống kê và tra cứu nguồn gốc tiếp tục hoạt động độc lập, không bị ảnh hưởng khi bộ lọc Hoạt động thay đổi.
- Giao diện Dashboard và chuông thông báo được cải thiện cho màn hình nhỏ, thao tác bàn phím và trạng thái trống hoặc bị từ chối.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn phân loại sai hoạt động khi người thực hiện là quản lý, QC hoặc nhân viên phòng thí nghiệm; quyền hiển thị được xác định theo nghiệp vụ của hoạt động.
- Ngăn liên kết ngoài, dữ liệu nhạy cảm và nội dung không hợp lệ đi vào hoạt động hoặc thông báo.
- Giữ quyền sở hữu lịch sử theo tài khoản ngay cả khi người dùng đổi tên hiển thị hoặc bị giảm quyền.

### v26.08.25-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Hoạt động trên phiếu, kết quả, kho và chất chuẩn được trình bày theo đúng phạm vi công việc người dùng được phân quyền.
- Thông báo chuông và hoạt động liên quan dùng cùng một nội dung, liên kết mở đúng hồ sơ và hạn chế gửi lặp.
- Lịch sử in, báo cáo và kiểm tra mẫu được giữ ổn định khi giao diện Hoạt động được nâng cấp.

#### ✨ Tính Năng Mới

- Bổ sung cách xem hoạt động theo nhóm nghiệp vụ, mức độ quan trọng, tìm kiếm theo thông tin có cấu trúc và mở nhanh hồ sơ liên quan.
- Bổ sung cảnh báo tồn kho sắp hết theo thời điểm chuyển ngưỡng để người dùng nhận đúng thông tin cần xử lý.
- Lịch sử đánh dấu và bỏ đánh dấu kiểm tra mẫu được hiển thị nhất quán trong hoạt động.

#### ⚡ Cải Tiến & Tối Ưu

- Người dùng có quyền phù hợp có thể xem hoạt động chung của workspace thay vì chỉ thấy thao tác do chính mình thực hiện.
- Hàng đợi in, thống kê và tra cứu nguồn gốc tiếp tục hoạt động độc lập, không bị ảnh hưởng khi bộ lọc Hoạt động thay đổi.
- Giao diện Dashboard và chuông thông báo được cải thiện cho màn hình nhỏ, thao tác bàn phím và trạng thái trống hoặc bị từ chối.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn phân loại sai hoạt động khi người thực hiện là quản lý, QC hoặc nhân viên phòng thí nghiệm; quyền hiển thị được xác định theo nghiệp vụ của hoạt động.
- Ngăn liên kết ngoài, dữ liệu nhạy cảm và nội dung không hợp lệ đi vào hoạt động hoặc thông báo.
- Giữ quyền sở hữu lịch sử theo tài khoản ngay cả khi người dùng đổi tên hiển thị hoặc bị giảm quyền.

### v26.08.25-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Hoạt động trên phiếu, kết quả, kho và chất chuẩn được trình bày theo đúng phạm vi công việc người dùng được phân quyền.
- Thông báo chuông và hoạt động liên quan dùng cùng một nội dung, liên kết mở đúng hồ sơ và hạn chế gửi lặp.
- Lịch sử in và báo cáo được giữ ổn định khi giao diện Hoạt động được nâng cấp.

#### ✨ Tính Năng Mới

- Bổ sung cách xem hoạt động theo nhóm nghiệp vụ, mức độ quan trọng, tìm kiếm theo thông tin có cấu trúc và mở nhanh hồ sơ liên quan.
- Bổ sung cảnh báo tồn kho sắp hết theo thời điểm chuyển ngưỡng để người dùng nhận đúng thông tin cần xử lý.

#### ⚡ Cải Tiến & Tối Ưu

- Người dùng có quyền phù hợp có thể xem hoạt động chung của workspace thay vì chỉ thấy thao tác do chính mình thực hiện.
- Hàng đợi in, thống kê và tra cứu nguồn gốc tiếp tục hoạt động độc lập, không bị ảnh hưởng khi bộ lọc Hoạt động thay đổi.
- Giao diện Dashboard và chuông thông báo được cải thiện cho màn hình nhỏ, thao tác bàn phím và trạng thái trống hoặc bị từ chối.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn phân loại sai hoạt động khi người thực hiện là quản lý, QC hoặc nhân viên phòng thí nghiệm; quyền hiển thị được xác định theo nghiệp vụ của hoạt động.
- Ngăn liên kết ngoài, dữ liệu nhạy cảm và nội dung không hợp lệ đi vào hoạt động hoặc thông báo.
- Giữ quyền sở hữu lịch sử theo tài khoản ngay cả khi người dùng đổi tên hiển thị hoặc bị giảm quyền.

### v26.08.24-b07

#### 🚀 Điểm Nổi Bật Bản Này

- Ctrl+A trong Excel Viewer giờ chỉ chọn đúng vùng dữ liệu thực tế của sheet thay vì toàn bộ worksheet của Univer.
- Smart Fit tự tính độ rộng cột, wrap text và chiều cao hàng cho mọi sheet để nội dung dài luôn hiển thị đầy đủ.
- Chuyển sheet không còn xuất hiện hộp thoại quyền do các bước tinh chỉnh layout được hoàn tất trước khi khóa bản xem trước ở chế độ chỉ đọc.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tinh gọn thanh công cụ Excel Viewer thành nhóm điều hướng và nhóm công cụ xem, giảm các thao tác định dạng không cần thiết trong bản xem trước chỉ đọc.
- Bổ sung Smart Fit deterministic làm fallback cho cả sheet chưa render, sau đó dùng cơ chế auto-resize của Univer để tinh chỉnh khi skeleton đã sẵn sàng.
- Cải thiện thao tác cảm ứng trên bảng tính và bổ sung regression tests cho used range, Smart Fit, shortcut ownership và hành vi chuyển sheet.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn command select-all gốc của Univer bằng CanceledError để Ctrl+A không thể ghi đè vùng dữ liệu đã chọn.
- Sửa lỗi wrap text và auto height không có hiệu lực ổn định trên các sheet chưa active bằng cách áp kích thước trực tiếp từ display values trước khi refine.
- Sửa regression bật popup 'phạm vi đã được bảo vệ' khi đổi sheet bằng cách hoàn tất toàn bộ thao tác format trước khi thiết lập quyền read-only.

### v26.08.24-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục lỗi Excel Viewer tạo được workbook nhưng vùng bảng trắng do canvas có chiều cao 0.
- Khôi phục layout đúng của thanh sheet và vùng bảng bằng cách nạp CSS preset Univer ở phạm vi global.
- Bổ sung regression guard và checklist QA để ngăn lỗi CSS Univer quay trở lại trong các lần phát hành sau.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Chuyển sáu stylesheet preset của Univer vào global styles của Angular để CSS utility áp dụng đầy đủ cho DOM động.
- Bổ sung kiểm thử xác nhận các stylesheet Univer luôn nằm trong angular.json và không bị import lại ở component scope.
- Ghi nhận checklist QA cho Excel Viewer với baseline production, kết quả xác nhận local và tiêu chí đóng defect EXCEL-VIEW-001.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi canvas Excel Viewer cao 0px khiến workbook một sheet hoặc nhiều sheet đều không hiển thị dữ liệu.
- Sửa lỗi các tab sheet bị xếp dọc và chiếm toàn bộ chiều rộng do utility flex/grid của Univer không được áp dụng đúng phạm vi.
- Giữ nguyên chế độ chỉ đọc và các công cụ tìm kiếm, đi tới ô, filter, sort, copy và reset sau khi sửa layout.

### v26.08.24-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Ngăn việc chạy lại quy trình phát hành làm tăng thêm số build ngoài ý muốn: cùng một release được đồng bộ nhiều lần vẫn giữ nguyên phiên bản.
- Lịch sử cập nhật nay tự bảo toàn các release đã phát hành và có thể phục hồi release bị rơi từ lịch sử Git.
- Đồng bộ version thống nhất giữa package.json, package-lock.json, Service Worker, giao diện và metadata ứng dụng.

#### ✨ Tính Năng Mới

- Bổ sung cơ chế nhận biết release đã được chuẩn bị hoặc đã đồng bộ để tái sử dụng đúng version hiện tại thay vì tự động tăng build ở mỗi lần chạy.
- Bộ sinh release-history hợp nhất release hiện tại, lịch sử đang có, lịch sử trong HEAD, các snapshot Git trước đó và nguồn dữ liệu lịch sử đã khôi phục.
- Bổ sung release gate cho pre-push và pre-deploy: production chỉ được deploy từ main khi working tree sạch và HEAD đã trùng commit thực tế trên remote.

#### ⚡ Cải Tiến & Tối Ưu

- Validator kiểm tra thêm package-lock.json và chặn trường hợp release-history làm mất một phiên bản đã tồn tại trong HEAD.
- Chuẩn hóa các lệnh release patch/minor/major về cùng pipeline CalVer để tránh một bước thay đổi version riêng trước khi đồng bộ.
- Bổ sung kiểm thử hồi quy cho trường hợp chạy sync nhiều lần, chạy lại sau một lần đồng bộ dở và bảo toàn release cũ qua nhiều nguồn lịch sử.
- Chuẩn hóa chuỗi release:prepare → release:verify → commit → release:prepush → push → release:predeploy → deploy, tránh deploy từ working tree chưa được commit/push.
- Pin Node.js 22 cho môi trường phát hành và bổ sung GitHub Release Gate chạy lại toàn bộ kiểm thử, typecheck và production build trên main/PR.
- Bổ sung runtime gate kiểm tra Node/npm trước verify, pre-push và pre-deploy; CI đọc trực tiếp phiên bản npm từ packageManager để loại bỏ cấu hình version trùng lặp.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục nguyên nhân làm build có thể nhảy b01 → b03 hoặc b02 → b04 khi bước đồng bộ version được gọi hai lần cho cùng một release.
- Khắc phục lỗi release hiện tại trước đó biến mất khỏi changelog sau khi phát hành bản mới vì bộ sinh lịch sử chỉ ghép current release với legacy snapshot.
- Khôi phục release v26.08.24-b02 đã bị mất khỏi public/release-history.json và CHANGELOG.md.
- Loại bỏ thứ tự deploy trước rồi mới commit/push vốn khiến production khó truy vết chính xác về một commit bất biến.

### v26.08.24-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Nhật ký cập nhật ưu tiên đọc dữ liệu phát hành đầy đủ từ release-history.json đi kèm ứng dụng thay vì chỉ phụ thuộc vào Service Worker manifest.
- Tự phát hiện và sửa bản ghi phát hành trực tuyến bị rỗng bằng nội dung chi tiết đã đóng gói trong ứng dụng.
- Màn hình changelog tiếp tục hiển thị nội dung đầy đủ ngay cả khi dữ liệu trực tuyến cũ chỉ còn bản ghi giữ chỗ.

#### ✨ Tính Năng Mới

- Bổ sung cơ chế hợp nhất dữ liệu phát hành theo từng nhóm, lấy nội dung đóng gói làm fallback khi bản ghi trực tuyến thiếu chi tiết.

#### ⚡ Cải Tiến & Tối Ưu

- Khi đồng bộ Firestore, hệ thống giữ lại nội dung hợp lệ đã có và chỉ dùng dữ liệu fallback để bổ sung phần còn thiếu.
- Bổ sung kiểm thử hồi quy cho trường hợp bản ghi trực tuyến rỗng nhưng release-history.json có đầy đủ bốn nhóm nội dung.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng changelog hiển thị bốn dòng 'Không có thay đổi trong nhóm này' do bản ghi rỗng trên Firestore lấn át dữ liệu đóng gói.
- Khắc phục việc tự tạo release rỗng khi không đọc được ngsw.json ở môi trường không có Service Worker manifest.

### v26.08.24-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Xem bảng tính Excel trực tiếp trong mục Tài liệu với chế độ chỉ xem an toàn tuyệt đối, ngăn ngừa hoàn toàn nguy cơ vô tình chỉnh sửa biểu mẫu gốc.
- Bổ sung thanh công cụ và phím tắt tiện ích: tìm kiếm nhanh, đi tới ô dữ liệu, lọc và sắp xếp trực quan ngay trên bản xem trước.
- Khắc phục triệt để lỗi trang tính bị trắng khi mở các tập tin có cài đặt bộ lọc, tối ưu hiển thị mượt mà trên cả máy tính và điện thoại.

#### ✨ Tính Năng Mới

- Thanh công cụ xem bảng tính tiện lợi: hỗ trợ tìm kiếm nội dung (Ctrl+F), chọn nhanh vùng dữ liệu (Ctrl+A), đi tới ô hoặc phạm vi chỉ định (Ctrl+G), bật bộ lọc nhanh (Ctrl+Shift+L) và sắp xếp thứ tự dữ liệu.
- Menu thao tác nhanh qua chuột phải hoặc chạm giữ trên màn hình cảm ứng: cho phép sao chép dữ liệu linh hoạt, tra cứu nhanh giá trị ô, xem thông tin chi tiết và điều chỉnh căn lề hiển thị.
- Bảng trạng thái xem trực quan: tự động ghi nhận và hiển thị các bộ lọc, sắp xếp hoặc ẩn hiện hàng cột đang áp dụng trong phiên xem, cho phép đặt lại trạng thái ban đầu bất kỳ lúc nào.

#### ⚡ Cải Tiến & Tối Ưu

- Khóa an toàn chế độ chỉ xem toàn diện: vô hiệu hóa thanh nhập công thức và thao tác gõ nhầm vào ô dữ liệu, kèm thông báo bảo vệ rõ ràng khi thao tác.
- Bảo toàn trọn vẹn bố cục bảng tính: giữ nguyên công thức, ghi chú, liên kết an toàn, màu sắc ô và định dạng ngày giờ chuẩn xác theo biểu mẫu gốc.
- Tối ưu giao diện xem tài liệu trên thiết bị di động: tự động co giãn vừa màn hình, hỗ trợ vuốt cuộn mượt mà và thao tác menu chạm giữ thuận tiện.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi trang tính hiển thị trắng khi mở các tập tin Excel có thiết lập bộ lọc trên một hàng dữ liệu đơn lẻ.
- Khắc phục lỗi phím Escape đóng toàn bộ cửa sổ xem tài liệu khi đang sử dụng hộp thoại tìm kiếm hoặc điều hướng ô.

### v26.08.23-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Xem trực tiếp bảng tính Excel trong mục Tài liệu với giao diện đầy đủ trang tính, công thức và giữ nguyên định dạng gốc.
- Bảo toàn chính xác định dạng ngày giờ địa phương và bảo vệ nội dung biểu mẫu ở chế độ chỉ đọc an toàn.
- Nâng cao độ ổn định và an toàn phân quyền khi đồng bộ chuẩn hóa mã quản lý nội bộ cho danh mục chất chuẩn lớn.

#### ✨ Tính Năng Mới

- Bổ sung trình xem bảng tính Excel chuyên dụng trong mục Tài liệu, cho phép chuyển đổi qua lại giữa các sheet, tra cứu công thức và tải về file gốc nhanh chóng.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị bảng tính chuẩn xác về màu sắc, căn lề ô, phông chữ và kích thước dòng cột tương tự ứng dụng văn phòng quen thuộc.
- Tối ưu tốc độ tải và khả năng hiển thị các bảng dữ liệu kiểm nghiệm và biểu mẫu có cấu trúc nhiều sheet.
- Tăng cường độ an toàn phân quyền và chia nhỏ đợt xử lý khi quản trị viên đồng bộ mã quản lý nội bộ chất chuẩn, tránh quá tải dữ liệu.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiện tượng ngày tháng và thời gian trong file Excel hiển thị lệch múi giờ khi mở xem trực tuyến.
- Khắc phục nguy cơ gián đoạn quyền hạn khi đồng bộ nhật ký hoạt động trên tập dữ liệu chất chuẩn có quy mô lớn.

### v26.08.22-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Quá trình đồng bộ mã nội bộ cho danh mục chất chuẩn số lượng lớn diễn ra an toàn, liền mạch và không bị gián đoạn quyền hạn giữa chừng.
- Cửa sổ đồng bộ mã nội bộ hiển thị trạng thái hoàn tất rõ ràng, tự động quét xác minh và làm mới dữ liệu ngay sau khi cập nhật.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giao diện đồng bộ mã nội bộ phân định rõ giai đoạn cập nhật dữ liệu và giai đoạn quét xác minh, giúp người dùng dễ dàng theo dõi tiến trình thực tế.
- Nếu bước làm mới dữ liệu sau đồng bộ gặp sự cố mạng, hệ thống vẫn giữ kết quả thành công và cho phép nhấn Quét lại để xác nhận.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi gián đoạn do thiếu quyền khi đồng bộ chuẩn hóa danh mục mã chất chuẩn và các liên kết mã cũ trên tập dữ liệu lớn.
- Khắc phục hiện tượng thanh tiến độ đạt 100% nhưng giao diện chưa phản hồi trạng thái hoàn thành.

### v26.08.20-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Thao tác in và xem trước tài liệu Phiếu giao nhận mẫu trên điện thoại và máy tính bảng diễn ra an toàn và ổn định hơn.
- Tự động tối ưu giao diện hiển thị cho các bảng tính dữ liệu khi xem trên thiết bị di động.

#### ✨ Tính Năng Mới

- Hỗ trợ xem trước mượt mà và đồng bộ các tài liệu giao nhận mẫu từ tệp PDF, bảng tính Excel đến các tệp hình ảnh và văn bản.

#### ⚡ Cải Tiến & Tối Ưu

- Trải nghiệm xem bảng tính trên màn hình nhỏ được tự động mở rộng tối đa vùng dữ liệu quan sát.
- Tính năng tìm kiếm tài liệu hỗ trợ nhận diện tiếng Việt không dấu chuẩn xác, giúp tra cứu nhanh chóng trong các thư mục.
- Sao chép vùng dữ liệu bảng tính đã chọn giữ đúng cấu trúc dòng cột khi dán sang các ứng dụng khác.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiện tượng nút In PDF trong menu thao tác trên điện thoại có thể nhấn khi tài liệu chưa tải xong.

### v26.08.20-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Mã số mẫu trong bảng theo dõi hàng ngày luôn giữ đúng thứ tự tăng dần chuẩn xác, giúp tra cứu nhanh chóng.
- Tự động gom gọn phần mô tả cho các mẫu liền kề cùng loại, tránh lặp lại thông tin và giúp bảng theo dõi trực quan hơn.
- Làm nổi bật rõ ràng phần mã số mẫu trên cả màn hình theo dõi và các bản in.

#### ✨ Tính Năng Mới

- Hiển thị danh sách mẫu theo từng đoạn liền kề thông minh trong mục Theo Dõi Mẫu & Kết Quả Ngày, tự động rút gọn dãy mã số liên tiếp cùng mô tả.
- Hỗ trợ định dạng làm đậm riêng cho mã số mẫu để dễ phân biệt với tên mô tả mẫu trong ngoặc đơn trên giao diện và bản in.

#### ⚡ Cải Tiến & Tối Ưu

- Thứ tự sắp xếp mã số mẫu được duy trì chuẩn xác và đồng nhất giữa thẻ theo dõi thu gọn, thẻ mở rộng và phiếu in.
- Bản in dạng danh sách và bản in thu gọn được căn chỉnh gọn gàng, tiết kiệm không gian khi có nhiều mẫu cùng loại.
- Tra cứu và tìm kiếm mẻ phân tích theo từng mã số mẫu hoặc tên mẫu vẫn hoạt động chính xác ngay cả khi mã đã được gom hiển thị rút gọn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiện tượng mã số mẫu bị đổi vị trí khi các mẫu có cùng mô tả nằm xen kẽ nhau trong cùng một mẻ phân tích.
- Khắc phục tình trạng lặp lại mô tả mẫu nhiều lần trên các mẻ có số lượng lớn mẫu cùng loại.

### v26.08.17-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung nút chọn nhanh từng đợt giúp người dùng dễ dàng chạy thử nghiệm từng phần nhỏ trước khi đồng bộ toàn bộ.
- Tự động phân chia thông minh các đợt đồng bộ lớn để bảo đảm an toàn tuyệt đối và không gây nghẽn thao tác.
- Hiển thị chi tiết đợt xử lý kế tiếp và tiến độ trực quan trong suốt quá trình thực hiện.

#### ✨ Tính Năng Mới

- Thêm nút Chọn nhanh đợt tiếp theo trong hộp thoại Đồng bộ Mã quản lý nội bộ, tự động chọn đúng số lượng hồ sơ an toàn cho từng lần chạy mà không cần tích chọn thủ công.
- Hiển thị thông tin trực quan về đợt xử lý kế tiếp và số lượng thay đổi hợp lệ tương ứng.

#### ⚡ Cải Tiến & Tối Ưu

- Tối ưu thao tác chạy thử nghiệm trên một vài hồ sơ mẫu trước khi áp dụng trên quy mô lớn.
- Duy trì tính nhất quán tuyệt đối giữa hồ sơ chất chuẩn và sổ ngân hàng mã trong từng đợt chạy.

#### 🐛 Sửa Lỗi Hệ Thống

- Đảm bảo phạm vi chọn đợt xử lý luôn khớp chính xác với kế hoạch phân chia hiển thị trên màn hình.

### v26.08.15-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Tự động phân chia thông minh các đợt đồng bộ lớn để bảo đảm an toàn tuyệt đối và không gây nghẽn thao tác.
- Hiển thị thanh tiến độ thời gian thực giúp theo dõi chính xác từng giai đoạn và số lượng hồ sơ được ghi nhận.
- Bổ sung cơ chế bảo vệ và xử lý gián đoạn rõ ràng, dễ dàng tiếp tục phần còn lại chỉ với một lần bấm.

#### ✨ Tính Năng Mới

- Thêm thanh tiến độ trực quan trong hộp thoại Đồng bộ Mã quản lý nội bộ, hiển thị phần trăm và số lượng hồ sơ đang thực hiện.
- Bổ sung cảnh báo thông minh khi quá trình đồng bộ bị gián đoạn mạng, cho phép kiểm tra ngay các mục đã hoàn tất và quét tiếp phần còn lại.

#### ⚡ Cải Tiến & Tối Ưu

- Gom nhóm chặt chẽ hồ sơ chất chuẩn và ngân hàng mã tương ứng để luôn được cập nhật đồng thời, tránh sai lệch trạng thái.
- Tính toán và hiển thị chính xác số đợt xử lý dự kiến ngay trên màn hình trước khi người dùng bấm xác nhận.
- Chủ động kiểm tra thay đổi đồng thời trên dữ liệu trước từng đợt ghi để ngăn chặn việc ghi đè ngoài ý muốn.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng không thể thực hiện đồng bộ khi số lượng thay đổi vượt quá giới hạn an toàn.
- Đảm bảo thông tin tóm tắt và số lượng đợt đồng bộ luôn hiển thị chuẩn xác và khớp với kết quả thực tế.

### v26.08.15-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Cung cấp công cụ Quét và Đối chiếu Mã quản lý nội bộ trên toàn bộ hồ sơ chất chuẩn, nhật ký sử dụng và yêu cầu mua sắm.
- Xem trước bảng tổng kết thay đổi chi tiết, phát hiện và ngăn chặn trùng lặp mã trước khi áp dụng.
- Theo dõi lịch sử từng đợt đồng bộ và xuất báo cáo đối chiếu phục vụ lưu trữ, kiểm toán phòng thí nghiệm.

#### ✨ Tính Năng Mới

- Thêm công cụ Đồng bộ Mã quản lý nội bộ trong mục Quản lý chất chuẩn, giúp rà soát và chuẩn hóa mã chất chuẩn A, B, C một cách nhanh chóng và an toàn.
- Bổ sung tính năng Xem lịch sử đồng bộ với chi tiết từng đợt thay đổi và hỗ trợ Xuất báo cáo đối chiếu ra tệp CSV, JSON.

#### ⚡ Cải Tiến & Tối Ưu

- Hộp thoại xác nhận thao tác được bố trí nổi bật, hiển thị đầy đủ tổng quan thay đổi và các lưu ý an toàn trước khi thực hiện.
- Kiểm tra và báo lỗi tức thì khi nhập mã thủ công nếu mã bị trùng lặp, sai quy ước hoặc đang thuộc về chất chuẩn khác.
- Thanh lọc danh mục và nút chuyển góc nhìn làm việc phản hồi nhanh, hỗ trợ đầy đủ thao tác bằng bàn phím.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiện tượng hộp thoại xác nhận bị hiển thị phía sau các cửa sổ tác vụ lớn.
- Đảm bảo nhật ký sử dụng và yêu cầu mua sắm luôn được liên kết chính xác với mã quản lý nội bộ sau khi đồng bộ.

### v26.08.14-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn hóa giao diện trên toàn bộ các màn hình Chất chuẩn, Cấu hình, phương pháp, Mẻ phân tích và Kết quả, đảm bảo hiển thị đồng nhất và rõ ràng ở cả chế độ sáng lẫn tối.
- Thao tác mở và làm việc với các cửa sổ tác vụ, biểu mẫu nhập liệu và thanh công cụ tìm kiếm diễn ra mượt mà và trực quan hơn.
- Tự động xử lý trạng thái cập nhật trang, giúp hệ thống luôn hoạt động ổn định và liền mạch trên mọi thiết bị.

#### ✨ Tính Năng Mới

- Bổ sung màn hình xem nhanh Chính sách bảo mật và Điều khoản sử dụng trực tiếp trên giao diện ứng dụng.
- Tối ưu hóa giao diện Đăng nhập bằng mã QR trên điện thoại di động, tăng độ tương phản và hiển thị trạng thái quét rõ ràng hơn.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ nút bấm, tiêu đề và thanh công cụ trên các màn hình Quản lý chất chuẩn, Quản lý thiết bị, Quản lý nền mẫu và Nhật ký công việc hằng ngày.
- Các cửa sổ tác vụ như duyệt yêu cầu mua sắm chất chuẩn, gán chất chuẩn, in nhãn và nhập dữ liệu mở nhanh hơn và bố cục thông tin dễ theo dõi hơn.
- Hỗ trợ điều hướng bằng phím Tab và phím Escape nhất quán trên tất cả các cửa sổ tác vụ trong hệ thống.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiện tượng một số trình duyệt tự tải lại trang liên tục khi nhận bản cập nhật mới.
- Sửa lỗi hiển thị màu sắc và biểu tượng nút đóng trên các danh mục thuộc phần Cấu hình.
- Đảm bảo số liệu thống kê hằng tháng luôn được cập nhật chính xác và an toàn khi có nhiều người cùng thao tác.

### v26.08.14-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn hóa các primitive UI dùng chung cho page header, toolbar, button, empty state và modal shell; các module đã chạm giữ nguyên semantics nghiệp vụ.
- Tiếp tục hoàn thiện SmartBatch Step 2 theo workspace nhiều nhóm, wizard hai bước và action dock responsive dùng cùng contract UI.
- Giới hạn service-worker recovery còn một lần cho mỗi phiên bản trong mỗi tab để tránh vòng lặp auto-reload.

#### ✨ Tính Năng Mới

- Bổ sung route demo dev-only và contract tests cho primitive UI, guardrail token/icon/overlay, cùng checklist quy ước để người tiếp nhận tiếp tục migration theo module.
- Bổ sung regression cho Dashboard, Inventory, Standards, Results, Recipes, Preparation và Targets; các control chuyên biệt vẫn giữ native khi cần bảo toàn semantics.
- Tăng độ chịu lỗi của monthly stats bằng atomic increment cho đường tăng và giữ transaction clamp cho đường giảm, kèm Rules emulator coverage.

#### ⚡ Cải Tiến & Tối Ưu

- Các module Dashboard, Inventory, Standards, Results, Preparation, Batch/SmartBatch và Targets đã bắt đầu dùng primitive chung; không đánh dấu module chưa có runtime/visual evidence.
- Nối UI guardrail và service-worker recovery vào test suite chính, đồng thời khóa số overlay legacy bằng baseline để ngăn phát sinh mới ngoài modal shell.
- Giữ release/deploy boundary rõ ràng: test local/emulator không thay thế authenticated UI, hệ thống Rules môi trường thực tế hoặc business acceptance.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa nguy cơ service worker tự reload lặp vô hạn khi phát UNRECOVERABLE_STATE và dừng an toàn khi sessionStorage không khả dụng.
- Loại bỏ shade Tailwind không tồn tại và alias fa-times trong vùng source đã rà; giữ nguyên các overlay legacy đã được baseline.
- Bổ sung regression test cho UI migration, parser/matrix/JobBlock handoff SmartBatch và concurrent monthly-stats writers.

### v26.08.13-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Step 2 được tổ chức thành một workspace duy nhất, cho phép khai báo nhiều nhóm mẻ trên cùng một trang.
- Mỗi nhóm mẻ có wizard hai bước để lần lượt hoàn thiện mã mẫu, nền mẫu, mô tả, chỉ tiêu và phương pháp.
- SmartBatch tiếp tục tự quyết định gom hoặc tách batch vật lý sau khi các nhóm đã đủ thông tin.

#### ✨ Tính Năng Mới

- Hỗ trợ nhập mã mẫu theo dạng mã[TAB]mô tả và hiển thị ngay mô tả của từng mã để kiểm tra.
- Một bộ chỉ tiêu được áp dụng thống nhất cho toàn bộ mẫu trong cùng nhóm mẻ.
- Có tối đa năm phương pháp gợi ý; người dùng chỉ cần click trực tiếp vào thẻ phương pháp đủ điều kiện để chỉ định.

#### ⚡ Cải Tiến & Tối Ưu

- Gộp vùng phương pháp hiện tại thành một select duy nhất, đồng thời giữ lựa chọn tự phân phối và phương pháp thủ công.
- Tách rõ trạng thái hover và trạng thái phương pháp đã chọn bằng viền, ring, shadow và nhãn Đang chọn.
- Nút Chạy SmartBatch optimizer tự động được bật khi toàn bộ nhóm hoàn tất, không cần bước Hoàn tất nhóm mẻ trung gian.

#### 🐛 Sửa Lỗi Hệ Thống

- Bổ sung kiểm tra phương pháp chỉ định phải phủ đủ toàn bộ chỉ tiêu và tương thích với nền mẫu của nhóm.
- Giữ nguyên semantics hiện tại: nhóm chỉ đại diện cho cùng bộ chỉ tiêu; optimizer mới quyết định batch vật lý.
- Bổ sung regression test cho parser mã mẫu, ma trận mẫu–chỉ tiêu, handoff JobBlock và giao diện wizard Step 2.

### v26.08.11-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Màn hình Chuẩn bị dung dịch dùng tên gọi gần với thao tác kiểm nghiệm và hướng dẫn rõ hơn ở từng bước.
- Nhật ký cập nhật có dữ liệu hiển thị ngay trên Dashboard, hộp thoại và cổng thông tin kể cả khi lịch sử trực tuyến chưa sẵn sàng.
- Tên nguồn, đơn vị và kết quả được trình bày nhất quán hơn để giảm nhầm lẫn khi lập dãy chuẩn hoặc pha dung dịch.

#### ✨ Tính Năng Mới

- Các nhóm đơn vị tương đương như g/L–mg/mL, mg/L–µg/mL và ng/L được nhắc ngay tại lựa chọn để người thực hiện giữ đúng cơ sở của phương pháp.
- Tên nguồn do người thực hiện nhập được dùng xuyên suốt trong danh sách, hướng dẫn, kết quả và phiếu sao chép; mã kỹ thuật chỉ hiện khi cần đối chiếu.
- Nhật ký cập nhật có sẵn lịch sử phát hành để xem từ màn hình đăng nhập, Dashboard, hộp thoại và trang toàn bộ lịch sử.

#### ⚡ Cải Tiến & Tối Ưu

- Các panel nhập liệu và kết quả trong Chuẩn bị dung dịch được cân đối chiều cao, giúp theo dõi Bước 2 và Bước 3–4 liền mạch hơn.
- Nội dung hướng dẫn, kết quả sao chép và tiêu đề in dùng cùng tên tác vụ, giúp giảm khoảng cách giữa màn hình và phiếu thao tác.
- Hộp thoại Nhật ký cập nhật vẫn ưu tiên dữ liệu mới nhất và tự sắp xếp lịch sử theo phiên bản.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp Dashboard và hộp thoại Nhật ký cập nhật hiển thị trống khi dữ liệu phát hành trực tuyến chưa có bản ghi.
- Khắc phục trang Nhật ký cập nhật công khai không hiển thị nội dung trước khi người dùng đăng nhập.
- Khắc phục nhãn nguồn hiển thị mã kỹ thuật thay vì tên nguồn do người thực hiện khai báo trong một số kết quả pha dãy chuẩn.

### v26.08.11-b03

#### 🚀 Điểm Nổi Bật Bản Này

- KNV có thể tính pha theo các tác vụ quen thuộc, với đơn vị thao tác ưu tiên µL (uL), mL, mg và g.
- Các trường ppm, ppb và ppt tự chọn cơ sở phù hợp cho dung dịch hoặc mẫu rắn, giảm thao tác đổi đơn vị.
- Màn hình rà soát Mã quản lý nội bộ dễ xử lý hơn nhờ bộ lọc, tìm kiếm và hướng dẫn rõ cho từng cảnh báo.

#### ✨ Tính Năng Mới

- Trạm Pha Chế hỗ trợ nhanh ppm (mg/L hoặc mg/kg), ppb (µg/L hoặc µg/kg) và ppt (ng/L hoặc ng/kg) theo bối cảnh mẫu.
- Khi đổi nền mẫu hoặc loại nguồn, các lựa chọn lượng cân/hút và thể tích tự chuyển về đơn vị thao tác phù hợp.
- Màn hình đồng bộ Mã quản lý nội bộ có thể lọc theo nhóm cảnh báo, tìm theo hồ sơ hoặc nội dung xử lý và nhập mã SDHET cho nghiệp vụ riêng.
- Các cảnh báo về mã chuẩn hiển thị thêm chi tiết vấn đề và gợi ý bước xử lý để người quản lý đối chiếu hồ sơ vật lý.

#### ⚡ Cải Tiến & Tối Ưu

- Phiếu tính hiển thị lượng thao tác theo µL, mL, mg hoặc g thay vì tự đổi sang L hoặc kg.
- Giao diện Trạm Pha Chế tập trung vào công việc cần làm, không hiển thị các mô tả kỹ thuật về phạm vi hoặc giao dịch.
- Các quy tắc mã chuẩn và mã SDHET được kiểm tra đồng nhất giữa biểu mẫu, import và luồng rà soát, giúp hạn chế nhầm hồ sơ.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn báo mã SDHET là sai định dạng trong biểu mẫu, import hoặc kiểm tra vòng đời.
- Không còn để bộ chọn đơn vị bị rỗng khi KNV chuyển giữa thao tác theo khối lượng và theo thể tích.
- Bổ sung kiểm tra hồi quy cho đơn vị ppm/ppb/ppt, đơn vị thao tác và các nhóm cảnh báo mã chuẩn.

### v26.08.11-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Trạm Pha Chế được tổ chức theo năm câu hỏi công việc của kiểm nghiệm viên: tính nồng độ, tính lượng cần lấy, thêm chuẩn, lập dãy chuẩn/QC và quy đổi kết quả xử lý mẫu.
- Các phép tính hỗ trợ mẫu rắn, mẫu lỏng, nhiều chuẩn trung gian, nội chuẩn/surrogate và chuỗi xử lý mẫu; mọi thông tin nguồn đều do kiểm nghiệm viên nhập trong bản nháp cục bộ.
- Luồng Chất chuẩn tiếp tục giữ mã quản lý nội bộ theo đúng hồ sơ vật lý và không lặp lại quét đồng bộ khi danh sách đã được xử lý.

#### ✨ Tính Năng Mới

- Trạm Pha Chế hiển thị công thức, phép thế số, kết quả trung gian, hướng dẫn thao tác và cảnh báo cho năm nhóm tác vụ; có thể thêm/xóa dòng, dán bảng điểm, sao chép, in và xuất phiếu tính cục bộ.
- Calculation engine phân biệt rõ planned/actual quantity, cơ sở nồng độ, cây dung dịch nguồn, nguồn riêng từng điểm, nội chuẩn/surrogate theo phạm vi và các stage extract, aliquot, cô, hoàn nguyên, pha loãng hoặc chuyển toàn lượng.
- Bộ chọn pipet và bình định mức dùng danh mục thao tác đã xác nhận, đồng thời cảnh báo thể tích/khối lượng ngoài khả năng thay vì âm thầm làm tròn hoặc suy đoán thông số.

#### ⚡ Cải Tiến & Tối Ưu

- Giao diện Trạm Pha Chế chuyển từ sáu mode kỹ thuật sang tác vụ nghiệp vụ, hiển thị đúng trường theo bối cảnh và giữ toàn bộ thay đổi trong draft của trình duyệt.
- Engine giữ giá trị canonical để tính toán và chỉ làm tròn ở lớp trình bày; thiếu MW hoặc density thì yêu cầu bổ sung, không tự tạo quy đổi hóa học.
- Bộ kiểm thử prep được tích hợp vào npm test để bao phủ calculation engine và boundary không đọc/ghi Kho hoặc Chất chuẩn.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ luồng workflow hạn dùng hóa chất không còn được sử dụng.
- Ngăn vòng quét lại trong Đồng bộ Mã quản lý nội bộ và bổ sung regression cho trạng thái đã xử lý.
- Giữ Trạm Pha Chế ở ranh giới mô phỏng: không đọc tồn kho, không ghi hệ thống, không tạo giao dịch hoặc audit log nghiệp vụ.

### v26.08.11-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Trạm Pha Chế nay là trợ lý mô phỏng độc lập, giúp KNV tính nhanh các công thức pha mà không liên kết hoặc làm thay đổi Kho và Chất chuẩn.
- Chất chuẩn có Mã quản lý nội bộ thống nhất, giúp nhận đúng từng lọ vật lý và giữ nguyên lịch sử khi mã được trả và cấp lại.
- Các màn hình Lịch sử, Kết quả và Thống kê tải theo khoảng ngày đang xem, giúp mở trang nhanh hơn và dễ theo dõi dữ liệu liên quan.

#### ✨ Tính Năng Mới

- Trong Trạm Pha Chế, chọn Pha dung dịch, Pha loãng, Thêm chuẩn, Dãy chuẩn, Pha hỗn hợp hoặc Xử lý mẫu để nhận công thức, kết quả trung gian, cảnh báo và phiếu mô phỏng có thể sao chép, in hoặc tải xuống.
- Trong Chất chuẩn, nhập Mã quản lý nội bộ 4 ký tự, trả mã về ngân hàng kèm lý do, và dùng Đồng bộ Mã quản lý nội bộ để xem trước các chỉnh sửa an toàn trước khi áp dụng.
- Phiếu mượn, nhật ký sử dụng và nhãn hiển thị Mã quản lý nội bộ gắn với đúng hồ sơ vật lý.

#### ⚡ Cải Tiến & Tối Ưu

- Form nhập và nhập Excel chuẩn hóa khoảng trắng/chữ hoa và kiểm tra trùng mã trước khi ghi, tránh làm thay đổi nhầm hồ sơ đang dùng.
- Trạm Pha Chế hiển thị rõ đơn vị chuẩn hóa, công thức, kết quả trung gian và cảnh báo khi thiếu hoặc sai dữ liệu; không tự đoán quy đổi giữa khối lượng và thể tích.
- Khi chưa chọn khoảng ngày, các màn hình lịch sử nêu rõ đang hiển thị 300 mẻ gần nhất; chọn khoảng ngày để tải đúng dữ liệu cần tra cứu.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn việc sửa hoặc cấp trùng Mã quản lý nội bộ đang thuộc một chuẩn vật lý khác.
- Giữ độc lập hồ sơ, tồn kho, yêu cầu mượn và nhật ký của chuẩn cũ khi mã được cấp lại cho chuẩn mới.
- Loại bỏ các nút và luồng khiến Trạm Pha Chế bị hiểu là thao tác trừ Kho; các phép tính mô phỏng không tạo giao dịch nghiệp vụ.

### v26.08.10-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Luồng báo cáo GAS được chuẩn hóa theo requestId, kiểm soát quyền truy cập, chống lặp và xác thực upload trước khi xử lý.
- Đồng bộ 51 chỉ tiêu nhóm I giữa GAS và Angular, bao gồm silafluofen, với regression kiểm tra parity canonical cho các phương pháp Type 3B.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ nguyên các trạng thái dữ liệu phân biệt như 0, ND, N/A, chuỗi rỗng và missing trong dữ liệu gửi đi báo cáo.
- Bổ sung kiểm tra route, template, cột kết quả và mapping analyte giữa caller Angular với cấu hình GAS.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục các đường gọi báo cáo GAS chưa có xác thực/ủy quyền, xử lý lặp và kiểm soát archive/template/upload đầy đủ.
- Đồng bộ cấu hình nhom-i sau xác nhận nghiệp vụ; giữ silafluofen trong GAS và bổ sung vào contract Angular.

### v26.08.08-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Quy trình nhập và xuất kết quả phương pháp 9.14 được kiểm tra chặt chẽ hơn cho cả Form Đầy Đủ và Form Rút Gọn, giúp hạn chế xuất báo cáo khi dữ liệu còn thiếu hoặc không hợp lệ.
- Form Rút Gọn chỉ đưa đúng các mẫu đang được chọn và đúng nhóm mẫu hiện tại vào báo cáo PDF.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ trạng thái phát hiện/không phát hiện và các đánh giá QC của phương pháp 9.14 với dữ liệu thực tế sau mỗi lần chỉnh sửa kết quả.
- Chuẩn hóa số lọ mặc định và thông tin mẫu biểu để Form Đầy Đủ và Form Rút Gọn luôn sử dụng đúng cấu hình báo cáo.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi kiểm tra trước khi xuất báo cáo Form Rút Gọn dùng sai cấu trúc kết quả và sai phạm vi chỉ tiêu được giao.
- Ngăn xuất báo cáo phương pháp 9.14 khi còn thiếu chỉ tiêu được giao hoặc khi kết quả chứa giá trị ngoài các định dạng hợp lệ như số, ND/KPH hoặc <LOQ>.

### v26.08.08-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Hệ thống quản lý Kho và Chất chuẩn được thắt chặt quy trình mượn, trả và ghi nhận tiêu hao, đảm bảo lượng tồn kho luôn khớp hoàn toàn với lịch sử sử dụng thực tế.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Nâng cấp độ an toàn khi ghi nhận lượng tiêu hao chất chuẩn. Mọi thay đổi về tồn kho đều được hệ thống tự động đối chiếu và lưu vết chặt chẽ, ngăn chặn các sai sót khi thao tác.

#### 🐛 Sửa Lỗi Hệ Thống

- Ngăn chặn triệt để các trường hợp thông tin lượng tiêu hao hoặc lịch sử sử dụng chất chuẩn bị cập nhật sai lệch, giúp đảm bảo số liệu Kho luôn chính xác tuyệt đối.

### v26.08.08-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Hệ thống bảo mật được thắt chặt: chỉ các nhân sự có thẩm quyền mới được thao tác trên Kết quả, Mẻ phân tích và phương pháp, đảm bảo an toàn dữ liệu tuyệt đối.
- Tính năng tạo mẻ (SmartBatch) nhận diện chỉ tiêu thông minh và chính xác hơn, tự động đối chiếu các chỉ tiêu cũ bị lệch tên gọi hoặc mã.
- Sửa lỗi tự động điền sai nền mẫu mặc định khi tạo nhóm mẫu mới, giúp kiểm nghiệm viên chủ động phân loại mẫu ngay từ đầu.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giao diện Cấu hình được làm gọn gàng hơn, ẩn bớt các thông tin kỹ thuật không cần thiết đối với người sử dụng.
- Lịch sử hệ thống ghi nhận thời gian chuẩn xác hơn bằng đồng hồ máy chủ, loại bỏ tình trạng lỗi do sai lệch múi giờ trên thiết bị cá nhân.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi hệ thống không nhận diện được chỉ tiêu trong các Mẻ phân tích cũ, giúp các chức năng gợi ý phương pháp và kiểm tra độ phủ hoạt động trơn tru.
- Khắc phục triệt để lỗi từ chối quyền truy cập (Permission Denied) thỉnh thoảng xảy ra khi người dùng gộp các mẻ phân tích thành Mẻ tổng hợp.

### v26.08.08-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Thanh điều hướng trên điện thoại hiển thị chính xác các chức năng theo quyền hạn thực tế và có thêm thông báo số lượng trên nút 'Quản Lý Yêu Cầu'.
- Giao diện và các cửa sổ thông tin tự động căn chỉnh vừa vặn với màn hình điện thoại, không còn bị che khuất bởi cạnh dưới màn hình.
- Lịch sử thao tác tự động bỏ qua các trang không hợp lệ, giúp người dùng luôn trở về đúng nơi an toàn khi sử dụng.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Gợi ý cài đặt ứng dụng vào điện thoại tự động ẩn đi sau khi người dùng đã cài đặt thành công, giảm thiểu các thông báo không cần thiết.
- Người dùng giờ đây có thể tự do phóng to nội dung trên thiết bị di động bằng thao tác vuốt hai ngón tay để dễ dàng xem các chữ nhỏ.
- Lịch sử 'Xem gần đây' tự động loại bỏ các lối tắt dẫn tới chức năng ngoài phân quyền, nâng cao độ an toàn và tránh gây nhầm lẫn.
- Cải thiện khả năng hỗ trợ các công cụ đọc màn hình, giúp thông báo rõ ràng hơn về tình trạng các cửa sổ bật lên và các nút biểu tượng.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiện tượng giao diện điện thoại hiển thị thanh menu không đồng bộ theo quyền hạn và loại bỏ các cửa sổ tự cuộn bị sai kích thước.

### v26.08.08-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Hỗ trợ xem toàn bộ dữ liệu thống kê từ trước đến nay trên Bảng điều khiển thay vì bị giới hạn trong 90 ngày.
- Các biểu đồ và thẻ KPI hiển thị số liệu thống nhất và chính xác hơn, không còn bị thiếu dữ liệu của ngày cuối cùng.
- Danh sách 'Hoạt động hôm nay' tự động làm mới khi qua ngày mới mà không cần tải lại trang.

#### ✨ Tính Năng Mới

- Bổ sung khả năng xem báo cáo và dữ liệu thống kê không giới hạn thời gian (chế độ Tất cả thời gian).

#### ⚡ Cải Tiến & Tối Ưu

- Hệ thống tự động điều chỉnh lại cho đúng nếu người dùng vô tình chọn ngày bắt đầu sau ngày kết thúc trên bộ lọc thời gian.
- Hỗ trợ thao tác bằng bàn phím (phím Tab, Enter, Space) tiện lợi hơn khi tương tác với các thẻ KPI.
- Nâng cao độ an toàn và tốc độ tải trang bằng cách tối ưu hóa quá trình xử lý quyền hạn của người dùng.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi biểu đồ và số liệu thống kê tính sai khoảng ngày, đảm bảo dữ liệu của ngày cuối cùng luôn được bao gồm đầy đủ.

### v26.08.07-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Tìm kiếm phương pháp phân tích dễ dàng hơn: hỗ trợ gõ không dấu, tìm theo mã, tên hoặc mô tả.
- Lọc nhanh phương pháp theo nhóm Kỹ thuật (thiết bị) để không phải lướt qua danh sách dài.
- Giao diện bộ lọc gọn gàng hơn, tăng không gian hiển thị danh sách Chất chuẩn trên màn hình.

#### ✨ Tính Năng Mới

- Bộ lọc phương pháp mới cho phép tìm kiếm trực tiếp bằng văn bản (có hoặc không dấu).
- Bổ sung khả năng thu hẹp danh mục phương pháp dựa trên nhóm Kỹ thuật.

#### ⚡ Cải Tiến & Tối Ưu

- Loại bỏ tình trạng chọn sai tổ hợp Phương pháp và Kỹ thuật không tương thích, giúp hiển thị kết quả chính xác hơn.
- Thu gọn khu vực bộ lọc khi chưa cần tìm kiếm chi tiết để tiết kiệm không gian màn hình.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi bộ lọc 'Kỹ thuật / nhóm phương pháp' hiển thị sai số lượng, giúp nhóm các phương pháp lại chính xác hơn (ví dụ LC-MS/MS, GC-MS/MS) để dễ dàng thu hẹp kết quả.

### v26.08.07-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Tìm kiếm phương pháp phân tích dễ dàng hơn: hỗ trợ gõ không dấu, tìm theo mã, tên hoặc mô tả.
- Lọc nhanh phương pháp theo nhóm Kỹ thuật (thiết bị) để không phải lướt qua danh sách dài.
- Giao diện bộ lọc gọn gàng hơn, tăng không gian hiển thị danh sách Chất chuẩn trên màn hình.

#### ✨ Tính Năng Mới

- Bộ lọc phương pháp mới cho phép tìm kiếm trực tiếp bằng văn bản (có hoặc không dấu).
- Bổ sung khả năng thu hẹp danh mục phương pháp dựa trên nhóm Kỹ thuật.

#### ⚡ Cải Tiến & Tối Ưu

- Loại bỏ tình trạng chọn sai tổ hợp Phương pháp và Kỹ thuật không tương thích, giúp hiển thị kết quả chính xác hơn.
- Thu gọn khu vực bộ lọc khi chưa cần tìm kiếm chi tiết để tiết kiệm không gian màn hình.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.07-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Đảm bảo thao tác lưu Kết quả và duyệt Mẻ phân tích luôn diễn ra nhanh chóng, an toàn, không bị ảnh hưởng bởi quá trình đồng bộ Danh sách công việc.
- Danh sách công việc hàng ngày luôn hiển thị chính xác kể cả trong những ngày không có dữ liệu mới.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tối ưu hóa quá trình đồng bộ Danh sách công việc ngầm, tách biệt hoàn toàn khỏi thao tác duyệt để tăng độ tin cậy và tốc độ xử lý.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục sự cố gián đoạn khi duyệt hàng loạt Mẻ phân tích hoặc khi lưu Kết quả.
- Sửa lỗi không hiển thị đúng thông tin Danh sách công việc ở một số ngày nhất định.

### v26.08.07-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Danh sách kiểm tra công việc hàng ngày (Daily Checklist) tự động cập nhật ngay khi bạn thay đổi trạng thái hoặc lưu kết quả của mẻ phân tích.
- Thanh chuyển trang tính trong trình xem Excel trên điện thoại rộng rãi hơn, hỗ trợ cuộn ngang và không bị che khuất ở mép dưới màn hình.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giao diện ứng dụng hỗ trợ hiển thị tràn viền mượt mà hơn trên các thiết bị di động đời mới.
- Danh sách công việc hàng ngày đồng bộ ổn định và chính xác hơn với các mẻ phân tích ngay trong cùng một thao tác lưu dữ liệu.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.07-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tự động điều chỉnh khoảng cách, kích thước chữ và ô tìm kiếm của Nhật Ký Cập Nhật để hiển thị rõ ràng hơn trên các cỡ màn hình khác nhau.
- Các cửa sổ chức năng và lớp phủ mở lên mượt mà và hoạt động ổn định hơn sau khi chuyển trang.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi màn hình xem tài liệu bị thanh điều hướng và menu che mất một phần nội dung.
- Sửa lỗi biểu tượng và đường thời gian trong Nhật Ký Cập Nhật không thẳng hàng với nội dung.
- Khắc phục sự cố khiến hệ thống không thể tự động phát hành phiên bản mới.

### v26.08.06-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Cửa sổ xem trước PDF và Excel trong Phiếu Giao Nhận Mẫu phủ trọn màn hình, không còn bị Header hoặc Sidebar che nội dung.
- Nhật Ký Cập Nhật được căn lại theo một trục thời gian liên tục, dễ đọc hơn trên máy tính và điện thoại.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tối ưu khoảng cách, kích thước tiêu đề, ô tìm kiếm và thẻ nội dung của Nhật Ký Cập Nhật theo từng kích thước màn hình.
- Loại bỏ trạng thái stacking context tồn tại sau hiệu ứng chuyển trang để các lớp phủ trong ứng dụng hoạt động nhất quán hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Nâng lớp chứa trình xem PDF/Excel lên trên AppHeaderComponent, Sidebar và thanh điều hướng khi tài liệu đang mở.
- Sửa dấu mốc và đường timeline trong trang lẫn modal Nhật Ký Cập Nhật bị lệch so với nội dung.
- Sửa release-notes.json bị thiếu dấu đóng chuỗi, vốn làm bước kiểm tra release và build bị lỗi.

### v26.08.06-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Tên phương pháp và nhãn được hiển thị rõ ràng, đầy đủ và đồng bộ hơn trên toàn hệ thống.
- Chỉ hiển thị các mã phương pháp hóa học đã được duyệt; loại bỏ các nhóm hoặc chỉ tiêu không phù hợp khỏi bộ chọn.

#### ✨ Tính Năng Mới

- Mỗi mã phương pháp có mô tả tiếng Việt rõ ràng trong danh mục, bộ lọc và xuất file.
- Hệ thống cho phép gắn và lưu nhiều nhãn phương pháp cùng lúc cho một chất chuẩn hoặc báo cáo.

#### ⚡ Cải Tiến & Tối Ưu

- Thẻ nhãn đã chọn và bộ lọc hiển thị gọn hơn bằng cách kết hợp mã phương pháp và kỹ thuật phân tích, thay vì hiển thị tên quá dài.
- Vẫn có thể xem tên phép thử đầy đủ bằng cách rê chuột vào thẻ hoặc bộ lọc.
- Thẻ nhãn được tối ưu hiển thị trên màn hình nhỏ, tự động xuống dòng và không làm tràn khu vực nhập liệu.

#### 🐛 Sửa Lỗi Hệ Thống

- Đảm bảo cửa sổ xem trước tài liệu luôn hiển thị nổi lên toàn màn hình, không bị các thanh công cụ che khuất.
- Loại bỏ các thiết bị bị trùng lặp khi tạo nhãn rút gọn và sử dụng cơ chế an toàn để dự phòng.
- Bổ sung các bước kiểm tra tự động để đảm bảo nhãn luôn hiển thị ngắn gọn nhưng giữ đúng mã thiết bị.

### v26.08.06-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Hệ thống tải dữ liệu mượt mà và nhanh hơn đáng kể khi mở Kho, tra cứu Lịch sử và xem Báo cáo.
- Màn hình Yêu cầu chất chuẩn được làm gọn, giúp thao tác chọn và gửi yêu cầu dễ nhìn và nhanh hơn.
- Bổ sung danh mục 119 phương pháp hóa học với tên phép thử tiếng Việt rõ ràng, được sắp xếp thông minh giúp tra cứu dễ dàng.

#### ✨ Tính Năng Mới

- Cho phép chọn và gắn nhiều phương pháp hóa học cùng lúc khi báo trả Kết quả hoặc quản lý Chất chuẩn.
- Hiển thị tên phép thử tiếng Việt đi kèm mã phương pháp trên các danh sách, bộ lọc và khi xuất dữ liệu ra Excel.
- Trình xem tài liệu PDF được nâng cấp, hoạt động ổn định trên nhiều thiết bị và tương thích tốt với chế độ ứng dụng điện thoại.

#### ⚡ Cải Tiến & Tối Ưu

- Bảng tin tự động tải dữ liệu nhanh hơn và chính xác theo quyền hạn của từng người dùng.
- Danh sách các phương pháp hóa học tự động sắp xếp theo thứ tự số tự nhiên (ví dụ H-1.2 đứng trước H-1.10), giúp tìm kiếm bằng mắt thuận tiện hơn.
- Giao diện màn hình Yêu cầu chất chuẩn được tinh chỉnh, giảm bớt các thao tác không cần thiết.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng hiển thị lệch giao diện hoặc giật lag khi mở xem các tài liệu phương pháp.
- Xử lý dứt điểm hiện tượng tải trang chậm hoặc bị treo khi người dùng tra cứu lịch sử hoạt động cá nhân.

### v26.08.06-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung 119 phương pháp hóa học mới: chỉ hiển thị các mã đã được duyệt, loại bỏ mục không hợp lệ khỏi bộ chọn.
- Gắn mô tả tiếng Việt chi tiết cho từng mã trong danh mục, bộ lọc và khi xuất báo cáo.

#### ✨ Tính Năng Mới

- Cho phép một chất chuẩn và một báo cáo được gắn cùng lúc nhiều phương pháp.

#### ⚡ Cải Tiến & Tối Ưu

- Sắp xếp các mã phương pháp theo thứ tự tự nhiên (ví dụ: H-1.2, H-1.3, H-1.10) để dễ tra cứu.
- Hỗ trợ danh mục tĩnh dự phòng để hiển thị phương pháp trước khi người quản trị cập nhật dữ liệu chính thức.
- Giữ lại dữ liệu phương pháp cũ để đọc, nhưng chỉ cho phép gắn mới phương pháp hóa học.

#### 🐛 Sửa Lỗi Hệ Thống

- Tăng cường kiểm tra và bảo mật tên phương pháp trên hệ thống để đảm bảo tính toàn vẹn dữ liệu.
- Bổ sung tự động kiểm tra cho toàn bộ mã phương pháp, tính năng sắp xếp và lựa chọn nhiều nhãn.

### v26.08.05-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung 119 mã phương pháp từ danh mục VILAS 2025; chỉ bao gồm các phương pháp thử hóa học.
- Hiển thị và lọc thiết bị theo máy phân tích (GCMS, LCMSMS...) mà không làm nặng hệ thống lưu trữ.
- Hỗ trợ thao tác thêm, xóa và thay thế nhãn hàng loạt với cơ chế xác nhận an toàn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Đồng bộ quy trình báo trả chất chuẩn: nhân viên có thể thêm hoặc làm mới nhãn, quản lý quyết định nhãn cuối cùng.
- Quản lý tồn kho theo đơn vị: phân loại rõ (mg, ml, lọ...) và hiển thị tổng số lọ để tránh nhầm lẫn.
- Tối ưu danh mục nhãn: hỗ trợ nhãn tự tạo, giữ nguyên chữ viết hoa/thường và tương thích ngược với nhãn cũ.

#### 🐛 Sửa Lỗi Hệ Thống

- Cảnh báo rõ ràng và ngăn chặn mất dữ liệu âm thầm khi thao tác vượt giới hạn số lượng nhãn cho phép.
- Tăng cường bảo mật và kiểm tra định dạng nhãn, ngăn chặn xóa nhãn sai quy định.
- Đảm bảo dữ liệu không bị ghi đè nhầm khi nhiều người cùng thao tác cập nhật nhãn hàng loạt.

### v26.08.05-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Giao Nhận Mẫu hiển thị đúng khi sidebar mở rộng và topbar đang bật.
- Excel trên PWA giữ khu vực chuyển sheet rõ ràng, có thể cuộn ngang trên màn hình hẹp.
- PDF trên PWA được xử lý ổn định hơn trên các WebView cũ.

#### ✨ Tính Năng Mới

- PDF worker được bộ nhớ tạm để mở tài liệu ổn định hơn khi mạng chập chờn hoặc ngoại tuyến.

#### ⚡ Cải Tiến & Tối Ưu

- Khu vực xem tài liệu thích ứng với vùng an toàn ở mép dưới màn hình điện thoại.
- Lớp chọn văn bản PDF được tách khỏi phần hiển thị, giúp PDF vẫn đọc được khi lớp tương tác không tương thích.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi nội dung vùng chuyển sheet Excel bị che hoặc không thể nhấn trên PWA.
- Sửa lỗi PDF báo undefined is not a function trong một số môi trường PWA.

### v26.08.04-b10

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cải thiện giao diện Giao Nhận Mẫu để cửa sổ xem tài liệu không bị thanh bên cạnh hoặc thanh công cụ che khuất.
- Khu vực chuyển trang bảng tính trên điện thoại được tối ưu: luôn hiển thị rõ, có cuộn ngang và không bị che ở mép dưới.
- Tăng cường khả năng xem PDF trên thiết bị di động; tài liệu vẫn hiển thị ngay cả khi công cụ sao chép chữ gặp sự cố.
- Lưu tạm trình xem tài liệu để mở file nhanh và ổn định hơn ngay cả khi mạng yếu hoặc bị ngắt kết nối.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.04-b09

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bỏ 4 thẻ số liệu tổng quan không cần thiết ở đầu trang Yêu Cầu Chất Chuẩn để giao diện gọn hơn.
- Đưa trọng tâm về danh sách yêu cầu; các bộ lọc trạng thái vẫn hiển thị ngay phía trên để dễ thao tác.
- Giữ nguyên các cải tiến về tìm kiếm, tải thêm dữ liệu và cửa sổ thao tác nổi cho danh sách dài.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.04-b08

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cửa sổ thao tác luôn hiển thị nổi bật ở giữa màn hình, kể cả khi đang cuộn xem danh sách rất dài.
- Bảng yêu cầu luôn hiển thị số lượng mục đang xem và nút tải thêm dữ liệu ngay tại khu vực thao tác.
- Giao diện tạo yêu cầu mới được chia thành các phần nhỏ giúp dễ theo dõi và chọn chất chuẩn hơn.
- Thanh tìm kiếm, bộ lọc và cách hiển thị danh sách được sắp xếp gọn hơn trên điện thoại.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi cửa sổ xác nhận đôi khi bị lệch vị trí, bị che khuất hoặc gây khó hiểu khi thao tác từ danh sách dài.

### v26.08.04-b07

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tối ưu tải nhật ký cá nhân: hệ thống chỉ tải phần dữ liệu mới nhất, giúp giao diện phản hồi tức thì và cập nhật trực tiếp.
- Giới hạn số lượng hoạt động tải về ban đầu để tiết kiệm dung lượng mạng và tăng tốc ứng dụng.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục sự cố không tải được nhật ký do thiếu chỉ mục tìm kiếm trong cơ sở dữ liệu.

### v26.08.04-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Lịch sử sử dụng chuẩn được phân trang, có nút tải thêm và vẫn giữ tính năng tìm bản ghi cũ nhất tự động.
- Lưu tạm dữ liệu danh mục phụ trợ trong 5 phút để chuyển qua lại các trang nhanh hơn, không phải tải lại.
- Thống kê lượng dữ liệu ứng dụng tải về để làm cơ sở tối ưu hóa lâu dài.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.04-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giới hạn số lượng yêu cầu chờ và thông báo để ngăn ứng dụng tải một lượng lớn lịch sử không cần thiết.
- Tối ưu đồng bộ và khôi phục dữ liệu chuẩn giới hạn trong vòng 14 ngày khi thiết bị mất mạng lâu.
- Lưu tạm công thức phân tích để không phải tải lại mỗi khi mở lại màn hình.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.04-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Bổ sung đo lường lượng dữ liệu ứng dụng tải về theo từng hạng mục để tối ưu lâu dài.
- Tránh tải lại những dữ liệu thống kê hoặc danh sách chuẩn đã có sẵn khi làm việc liên tục.
- Hạn chế dữ liệu tự động tải từ lịch sử thông báo hệ thống và yêu cầu mua hàng.
- Theo dõi hoạt động tải dữ liệu của quá trình đồng bộ hóa, tồn kho và thao tác của người quản trị.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.04-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Giảm các lần đọc hệ thống lặp lại khi đăng nhập và làm việc liên tục.
- Giữ phiên notification và các kết nối theo dõi ổn định hơn khi hồ sơ người dùng thay đổi.

#### ✨ Tính Năng Mới

- Chia sẻ các lần đọc inventory đang chạy và tránh request trùng khi thao tác Bù Kho.
- Giới hạn retry tự động khi hệ thống báo vượt quota để tránh khuếch đại lỗi.

#### ⚡ Cải Tiến & Tối Ưu

- kết nối theo dõi quyền và danh sách user được khởi tạo theo scope cần thiết, có dọn dẹp đúng vòng đời.
- Đăng ký FCM token có dedupe, cooldown khi lỗi và giao tiếp hệ thống idempotent.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ vòng lặp bản sao dữ liệu user → đăng ký FCM → ghi lại user.
- Loại bỏ lần tải reference standards trùng trên màn hình thống kê.

### v26.08.04-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Xem rõ những thay đổi mới nhất của LIMS Cloud trước khi bắt đầu ca làm việc.
- Nội dung tập trung vào lợi ích thực tế cho việc quản lý mẫu, mẻ phân tích và hồ sơ kiểm nghiệm.

#### ✨ Tính Năng Mới

- Mở Nhật Ký Cập Nhật để xem nhanh 3 phiên bản mới nhất hoặc xem toàn bộ lịch sử.
- Tìm kiếm theo phiên bản hoặc tên tính năng để tra lại thay đổi cần biết.

#### ⚡ Cải Tiến & Tối Ưu

- Thông tin phiên bản được cập nhật tự động, giúp nội dung hiển thị thống nhất trong toàn hệ thống.
- Lịch sử cập nhật được trình bày gọn hơn, dễ đọc trên cả máy tính và điện thoại.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.04-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Không còn phải cập nhật thủ công nhiều file khi chuẩn bị deploy release mới.
- Lịch sử phiên bản được lưu tập trung trên hệ thống và tự động hiển thị trong ứng dụng.

#### ✨ Tính Năng Mới

- Trang /changelog và modal changelog đọc dữ liệu release từ hệ thống.
- Manager tự động khởi tạo release mới từ nội dung appData sau lần đăng nhập đầu tiên.

#### ⚡ Cải Tiến & Tối Ưu

- sync-version tự nhúng release notes vào Service Worker và validator kiểm tra đồng bộ version.
- Bổ sung migration script để đưa lịch sử changelog hiện tại lên collection releases.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.03-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Giảm đáng kể lượng dữ liệu tải lại cho Kho, Phương pháp và Nhật ký hoạt động bằng cơ chế chỉ đồng bộ phần thay đổi.
- Bổ sung công cụ quản trị để bổ sung mốc cập nhật cho dữ liệu cũ, giúp các lần đồng bộ sau nhanh và ổn định hơn.

#### ✨ Tính Năng Mới

- Thêm bảng điều khiển Migration trong Cấu hình để quản trị viên bổ sung mốc cập nhật cho dữ liệu Kho, Phương pháp và Nhật ký, có theo dõi tiến trình.

#### ⚡ Cải Tiến & Tối Ưu

- Các màn hình Kho, Phương pháp và Nhật ký cá nhân ưu tiên đọc phần dữ liệu thay đổi thay vì tải lại toàn bộ mỗi lần đăng nhập.
- Hợp nhất dữ liệu Kho về một nguồn dùng chung, giảm tải lặp và giữ thông tin hiển thị đồng nhất.
- Rút ngắn thời gian lưu thông báo cũ để giảm dung lượng dữ liệu cần xử lý.
- Bổ sung mốc cập nhật cho hồ sơ Phương pháp để cơ chế đồng bộ gia tăng hoạt động chính xác.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.03-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Người dùng Google mới không còn bị kẹt mãi ở thông báo yêu cầu nhập mật khẩu dù đã nhập và lưu thành công.
- Ba lớp bảo vệ chống xung đột dữ liệu đồng thời giữa hệ thống đồng bộ dữ liệu và dự đoán trước state update.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Thêm trạng thái isSettingPassword làm guard tạm thời ngăn isPasswordSetupOpen đánh giá lại trong lúc đang lưu.
- Bảo vệ localPasswordConfigured trong đồng bộ dữ liệu: khi đã được set true, bản sao dữ liệu từ bộ nhớ tạm cũ không được ghi đè.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi hệ thống local bộ nhớ tạm bản sao dữ liệu ghi đè trạng thái localPasswordConfigured vừa xác nhận, khiến modal hiện lại.
- Sửa lỗi dùng stale firebaseUser object sau reload() khiến thông tin xác thực thiếu password phương thức đăng nhập và needsPasswordSetup() vẫn true.

### v26.08.02-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Gửi liên kết khôi phục mật khẩu ngay từ màn hình đăng nhập, có giới hạn gửi lại.
- Quản lý liên kết Google và mật khẩu trên cùng một tài khoản, không cho xóa phương thức cuối cùng.

#### ✨ Tính Năng Mới

- Cho phép tạo, đổi và khôi phục mật khẩu LIMS ngay trong ứng dụng.
- Hỗ trợ liên kết hoặc hủy liên kết phương thức đăng nhập với cơ chế bảo vệ tài khoản.

#### ⚡ Cải Tiến & Tối Ưu

- Yêu cầu xác nhận mật khẩu hiện tại trước khi đổi mật khẩu đã có.
- Bổ sung tự động điền, nhãn biểu mẫu và nút hiện/ẩn mật khẩu rõ ràng hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Ghi thời điểm thay đổi mật khẩu bằng thời gian máy chủ và không tiết lộ email có tồn tại khi khôi phục.

### v26.08.01-b08

#### 🚀 Điểm Nổi Bật Bản Này

- Ngay sau Google redirect thành công, dashboard tự mở form để người dùng tạo mật khẩu LIMS.
- Lưu trạng thái thiết lập ban đầu trên cùng hệ thống profile để đồng bộ khi đăng nhập Google hoặc Gmail.

#### ✨ Tính Năng Mới

- Tài khoản cũ đã có phương thức đăng nhập nhưng thiếu cờ hoàn tất cũng được đưa vào thiết lập ban đầu.
- Không cần vào menu Cấu hình để tìm form tạo mật khẩu.

#### ⚡ Cải Tiến & Tối Ưu

- hệ thống Rules chỉ cho phép chính người dùng cập nhật hai trường trạng thái thiết lập ban đầu.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn bỏ qua bước thiết lập chỉ vì hệ thống thông tin xác thực đã chứa password.

### v26.08.01-b07

#### 🚀 Điểm Nổi Bật Bản Này

- Cho phép tạo hoặc đổi mật khẩu LIMS trực tiếp từ khu vực Cấu hình / Hồ sơ cá nhân.
- Linh hoạt cho phép hủy/đóng modal đổi mật khẩu khi tài khoản đã có mật khẩu.

#### ✨ Tính Năng Mới

- Bổ sung nút Thiết lập / Đổi mật khẩu trong mục Quản lý phương thức xác thực.
- Tự động hiển thị và điều khiển modal tạo/đổi mật khẩu phù hợp với loại tài khoản.

#### ⚡ Cải Tiến & Tối Ưu

- Cập nhật giao diện Hồ sơ cá nhân với chỉ báo trạng thái phương thức xác thực rõ ràng.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.08.01-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Người dùng Google có thể thiết lập mật khẩu LIMS để đăng nhập bằng Gmail/email hoặc Google.
- Liên kết Google và mật khẩu trên cùng một hệ thống định danh người dùng, giữ nguyên hồ sơ, quyền và dữ liệu.

#### ✨ Tính Năng Mới

- Bổ sung màn hình thiết lập mật khẩu bắt buộc cho tài khoản Google mới.
- Cho phép tài khoản email/mật khẩu liên kết Google từ hồ sơ tài khoản.

#### ⚡ Cải Tiến & Tối Ưu

- Hiển thị trạng thái các phương thức xác thực và hỗ trợ gửi lại email đặt lại mật khẩu.
- Thông báo redirect môi trường thử nghiệm nêu rõ nguyên nhân và hướng mở bằng trình duyệt ngoài khi cần.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi hệ thống gọi đường dẫn kết nối đường dẫn kết nối hệ thống 404 khi đăng nhập Google trên môi trường thử nghiệm.
- Từ chối liên kết Google khác email tài khoản hiện tại để tránh gắn nhầm người dùng.

### v26.08.01-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Cung cấp đúng cấu hình web cho thành phần hỗ trợ đăng nhập Google trên môi trường thực tế.
- Đăng nhập chuyển hướng có đủ đường dẫn kết nối để hệ thống khởi tạo và trả kết quả xác thực.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cập nhật file cấu hình hệ thống dùng chung cho đường dẫn kết nối hỗ trợ đăng nhập.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp đường dẫn kết nối đường dẫn kết nối hệ thống trả về 404 khi bắt đầu đăng nhập Google.

### v26.08.01-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Đồng bộ đầy đủ các đường dẫn kết nối hỗ trợ xác thực hệ thống trên môi trường triển khai thực tế.
- Đăng nhập Google chuyển hướng hoạt động ổn định hơn trên môi trường thực tế.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ bảo vệ chống nhúng cho các màn hình chính của ứng dụng.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn trả nhầm trang ứng dụng thay cho cấu hình hệ thống khi trình duyệt khởi tạo luồng đăng nhập.

### v26.08.01-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Đăng nhập Google ổn định hơn trên môi trường môi trường thực tế và môi trường triển khai thực tế.
- Ứng dụng vẫn được bảo vệ chống nhúng trái phép trong khi luồng xác thực hoạt động bình thường.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Cho phép thành phần xác thực hệ thống hoạt động đúng trong quá trình đăng nhập chuyển hướng.
- Làm sạch toàn bộ lỗi kiểm tra mã nguồn còn lại ở dịch vụ thống kê và dashboard.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục trường hợp Google chuyển về ứng dụng nhưng không nhận được kết quả đăng nhập.

### v26.08.01-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Đăng nhập Google ổn định hơn trên trình duyệt trình duyệt Safari, thiết bị di động và trình duyệt trong ứng dụng.
- Sau khi đăng nhập, hệ thống đưa người dùng trở lại đúng màn hình đang làm việc.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Luồng đăng nhập không còn phụ thuộc vào cửa sổ bật lên.
- Quyền Google Google Google Drive chỉ được yêu cầu khi người dùng sử dụng tính năng Drive.

#### 🐛 Sửa Lỗi Hệ Thống

- Hiển thị thông báo và hướng dẫn rõ ràng hơn khi đăng nhập bị gián đoạn do trình duyệt, tên miền hoặc mạng.

### v26.08.01-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tự động nhận diện nếu trình duyệt (trình duyệt trình duyệt Safari, trình duyệt trình duyệt Brave) hoặc trình duyệt nhúng (ứng dụng chat) chặn cửa sổ bật lên đăng nhập Google. Khi lỗi cửa sổ bật lên-closed-by-user xảy ra dưới 2.5 giây, hệ thống chủ động chuyển sang luồng chuyển hướng (chuyển hướng).

#### 🐛 Sửa Lỗi Hệ Thống

- Xử lý lỗi không tương thích mảng tương thích định dạng dữ liệu của Map.entries() trên các trình duyệt cũ, giúp chức năng xem tài liệu PDF hoạt động ổn định và mượt mà hơn.

### v26.07.31-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Toàn bộ phần Hiệu Suất Phân Tích (KPI, biểu đồ, so sánh trendInfo, tần suất phương pháp) chuyển sang 100% hệ thống tổng hợp sẵn.
- Đã sửa triệt để lỗi lỗi tính toán thời gian và lệch một đơn vị giúp phép so sánh giữa các tháng luôn chính xác.
- Khắc phục lỗi hệ thống truy vấn chỉ mục tìm kiếm cho phép bổ sung dữ liệu dữ liệu từ 01/01/2026 mượt mà.
- Nâng cấp bộ nhớ tạm tín hiệu trạng thái statsData.update giúp duy trì dữ liệu các tháng đã tải khi chuyển đổi bộ lọc.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.29-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Hệ thống nhận đúng mẫu, chỉ tiêu, nền mẫu và phương pháp phù hợp; các dòng nhập trùng được tự động bỏ qua.
- Cảnh báo rõ khi thiếu phương pháp, sai đơn vị, thiếu hóa chất, nhập số lượng không hợp lệ hoặc một mẫu bị xếp trùng.
- Kế hoạch chỉ được duyệt khi tất cả mẻ đều hợp lệ; nếu có lỗi, dữ liệu vẫn được giữ nguyên để sửa và thử lại.
- Lượng hóa chất được tính theo toàn bộ kế hoạch và kiểm tra lại ngay lúc duyệt, giúp hạn chế trừ tồn sai.
- Người thao tác chỉ nhận một thông báo; những người dùng khác nhận đúng nội dung thay đổi mới nhất.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.29-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Luồng nhập chất chuẩn đọc toàn bộ tệp Excel, xem trước từng dòng và lưu đồng bộ nguyên tử để không còn ghi dở dữ liệu.
- Mã quản lý được xem là mã quản lý có thể cấp lại sau khi chuẩn cũ bị xóa mềm; chuẩn mới luôn có ID lịch sử riêng.
- tệp Excel mẫu được nhận đủ 45 dòng: 44 chuẩn tạo mới và Bicozamycin/AB47 cập nhật an toàn.

#### ✨ Tính Năng Mới

- Modal import riêng hiển thị sheet, dòng hợp lệ, cảnh báo, xung đột, chế độ tạo mới/cập nhật và thay đổi metadata.
- Web Worker đọc XLSX ngoài luồng giao diện; kiểm tra kích thước, định dạng, header, ngày, đơn vị và tồn kho trước khi ghi.
- Restore kiểm tra mã quản lý đang được sử dụng và chặn khôi phục nếu mã đã cấp cho chuẩn hoạt động khác.

#### ⚡ Cải Tiến & Tối Ưu

- đồng bộ gia tăng hợp nhất thay đổi tối ưu mà không hủy kết nối theo dõi của màn hình hiện tại.
- Import lại chuẩn hiện hữu chỉ cập nhật metadata an toàn, không ghi đè tồn kho, workflow hoặc nhập trùng nhật ký.
- Toast trùng được gom theo nội dung/sự kiện, giới hạn số thông báo đồng thời và duy trì thời gian hiển thị hợp lý.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục chỉ thấy Bicozamycin sau khi chọn tệp Excel mẫu trong phiên ứng dụng cũ.
- Khắc phục chuẩn đã xóa mềm bị nhận nhầm thành RESTORE khi mã quản lý được dùng cho chuẩn mới.
- Khắc phục Restore có thể làm hai chuẩn hoạt động cùng chiếm một mã quản lý.

### v26.07.29-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Import Excel chạy trong Web Worker để file chứa nhiều hình sắc ký không còn khóa giao diện.
- Chỉ các sheet hoạt chất thuộc phương pháp được phân tích; hình, chart, style và dữ liệu phụ được bỏ qua.
- Mọi phương pháp nhận quy tắc tên sequence xxx_ngày_mã-mẫu, ví dụ FIPRONIL_27_U01.D ghép với U0127.

#### ✨ Tính Năng Mới

- Modal hiển thị tiến trình nạp file, đọc sheet, trích xuất report và ghép mẫu; hỗ trợ hủy an toàn trước khi áp dụng.
- Fallback tự động về chế độ tương thích khi Worker không khả dụng hoặc đọc toàn bộ sheet khi chưa nhận diện được tên sheet phương pháp.
- Service Worker lưu bộ nhớ tạm riêng cho bundle Excel Worker để luồng import tiếp tục dùng được khi kết nối mạng không ổn định.

#### ⚡ Cải Tiến & Tối Ưu

- ArrayBuffer được chuyển sang Worker theo cơ chế transfer, tránh sao chép thêm file lớn trong bộ nhớ.
- Tắt đọc công thức, rich text, styles, calculation chain, VBA và raw ZIP files nhưng vẫn giữ nguyên text hiển thị của Final-Conc.
- phương pháp-01 nhận đầy đủ BLANK, SPIKE và SPIKE_N động; quy tắc ghép ngày/mã mẫu được mở rộng làm fallback chung cho phương pháp mới.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục giao diện có thể treo lâu khi XLSX.read chạy đồng bộ trên main thread với tệp Excel nhiều sắc ký đồ.
- Khắc phục U0127 không ghép với FIPRONIL_27_U01.D sau khi hợp nhất các module import.
- Khắc phục Pirimiphos methyl bị báo không được phân khi mẻ đang lưu ID Master Analyte lịch sử.

### v26.07.28-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Mọi phương pháp dùng chung một modal Import Excel cho Form Check và Form Đơn, từ xem trước đến chọn và áp dụng dữ liệu.
- Alias chỉ tiêu được quản lý tại Master Analyte; hỗ trợ Etofenprox/Ethofenprox và giữ bảng alias cũ làm phương án dự phòng.
- Người dùng có thể chọn lưu tệp Excel gốc lên Google Drive với modal tiến trình và liên kết mở lại ngay trên header mẻ.

#### ✨ Tính Năng Mới

- Checkbox lưu tệp nguồn chỉ mã hóa và upload khi được bật; lựa chọn gần nhất được ghi nhớ theo mẻ.
- Master Analyte hỗ trợ nhập, sửa, tìm kiếm, import và export danh sách tên khác.
- Liên kết Excel gốc dùng chung cho mọi phương pháp và vẫn đọc được dữ liệu MassHunter lịch sử.

#### ⚡ Cải Tiến & Tối Ưu

- Modal PDF mở thủ công và tự bật sau khi xuất dùng chung metadata phiên bản, người phát hành, thời gian và Google Docs.
- Command Palette hỗ trợ tìm kiếm tiếng Việt không dấu và phản hồi ngay khi nhập.
- Loại bỏ parser và handler MassHunter riêng bị trùng, giữ một luồng import chung để các phương pháp mới tự thừa hưởng.

#### 🐛 Sửa Lỗi Hệ Thống

- Giá trị Final-Conc. bằng 0 được nhập thành ND đúng theo Form Check và Form Đơn.
- PDF Form Check một mẫu chỉ in giá trị kết quả, không lặp mã mẫu trước giá trị.
- Form Check không còn cảnh báo thiếu R² vì loại form này không có trường R².
- Upload lỗi không làm thay đổi kết quả; modal được giữ lại để thử lại hoặc bỏ chọn lưu tệp.

### v26.07.28-b05

#### 🚀 Điểm Nổi Bật Bản Này

- Một nút Import Excel dùng chung cho Form Check, Form Đơn và các phương pháp mới.
- Modal xem trước cho phép chọn hoặc bỏ chọn từng thông tin trước khi ghi vào giao diện.
- Ghép tên mẫu linh hoạt giữa tiền tố Excel và mã mẫu trong mẻ.

#### ✨ Tính Năng Mới

- Chỉ nhập Final-Conc. và không đổi đơn vị; mục được chọn ghi đè, mục bỏ chọn giữ nguyên.
- ND được đánh dấu checkbox ở Form Check hoặc điền trực tiếp ở Form Đơn.
- R² và số điểm đường chuẩn chỉ nhập cho Form Đơn, giữ nguyên nồng độ danh định.
- Cho phép giữ nguyên Excel hoặc chọn từ 0 đến 6 chữ số thập phân.

#### ⚡ Cải Tiến & Tối Ưu

- Mã mẫu chứa BL/SP vẫn được coi là mẫu thường; QC không tồn tại trên Form Check tự động bị bỏ qua.
- Chỉ lưu dữ liệu đã chọn và nhật ký import rút gọn, không giữ toàn bộ tệp Excel trên máy.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.28-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Tự AutoFit cột và hàng ngay khi mở tệp Excel hoặc chuyển sheet, không còn yêu cầu double-click từng tiêu đề.
- Tự tăng chiều cao và wrap nội dung dài trong giới hạn an toàn, có xử lý đúng tổng chiều rộng của ô gộp.

#### ✨ Tính Năng Mới

- Nút Vừa nội dung cho phép khôi phục AutoFit sau khi người dùng kéo chỉnh kích thước thủ công.

#### ⚡ Cải Tiến & Tối Ưu

- Giới hạn chiều rộng riêng cho desktop/mobile để bảng vừa dễ đọc vừa không bị phình bởi một ô bất thường.
- Tối ưu hiệu năng bằng cách chỉ đo giá trị đại diện dài nhất của từng cột và lưu đệm kết quả đo.
- Toàn bộ AutoFit chạy cục bộ trong trình duyệt, không phát sinh dịch vụ hoặc chi phí mới.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục cột mặc định 96px và hàng 28px khiến nội dung bị cắt cho đến khi người dùng double-click thủ công.

### v26.07.28-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Khắc phục lỗi Map.getOrInsertComputed khiến PDF không mở được trên Chrome/trình duyệt trình duyệt Safari mobile.
- Chuyển đồng bộ PDF.js viewer và worker sang legacy build chính thức có lớp tương thích Map/WeakMap.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ nguyên chế độ cuộn dọc nhiều trang, text layer chọn/copy và tìm kiếm highlight trên desktop lẫn mobile.
- Không sửa prototype thủ công, không thêm OCR/cloud và không phát sinh chi phí.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi Không thể xem trước tài liệu do trình duyệt mobile chưa hỗ trợ Map.getOrInsertComputed.

### v26.07.28-b02

#### 🚀 Điểm Nổi Bật Bản Này

- PDF hiển thị toàn bộ trang theo chiều dọc, tự đồng bộ số trang và render lười để tài liệu dài vẫn mượt trên desktop/mobile.
- Excel giữ cấu trúc tệp Excel, hỗ trợ chọn ô/dòng/cột/vùng, copy dạng bảng, tìm kiếm highlight và chuyển sheet như một bảng tính chỉ đọc.
- Bộ lọc/sắp xếp theo đúng tiêu đề nghiệp vụ, chỉ tác động vùng dữ liệu và luôn giữ nguyên tiêu đề cùng phần ký xác nhận.

#### ✨ Tính Năng Mới

- Lớp văn bản PDF cho phép tô chọn/copy, tìm toàn tài liệu, tô vàng mọi kết quả và tô cam kết quả đang tập trung.
- Excel hỗ trợ kéo chọn vùng, chọn cả dòng/cột, Ctrl/⌘ + A, Ctrl/⌘ + C, điều hướng bàn phím và thanh công thức.
- Bảng Lọc & sắp xếp riêng với điều kiện Có chứa, Bằng chính xác, Không trống và thứ tự tăng/giảm.
- Google Drive công khai tải đủ mọi trang dữ liệu, hỗ trợ hủy yêu cầu cũ và xuất Google Sheets sang XLSX.

#### ⚡ Cải Tiến & Tối Ưu

- Modal xem tài liệu dùng tối đa diện tích, đồng bộ thanh công cụ PDF/Excel và tối ưu thao tác cảm ứng trên mobile.
- Ghi nhớ thư mục, chế độ xem, mật độ, sắp xếp và vị trí cuộn khi quay lại module Phiếu Giao Nhận Mẫu.
- PDF chỉ render các trang gần vùng nhìn; mọi xử lý PDF/Excel chạy cục bộ bằng thư viện mã nguồn mở, không phát sinh phí OCR/cloud.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục PDF chỉ hiển thị một trang khiến người dùng hiểu nhầm tài liệu đã kết thúc.
- Khắc phục Excel không thể chọn/copy vùng, dòng hoặc cột và giao diện khác xa cấu trúc tệp gốc.
- Khắc phục filter Excel bị kẹt, hiển thị nội dung vô nghĩa và kéo dòng trống/chữ ký vào vùng sắp xếp.
- Khắc phục tìm kiếm chỉ báo kết quả nhưng không làm nổi bật đúng nội dung vừa tìm thấy.

### v26.07.28-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Loại bỏ Navigation Rail và đưa toàn bộ điều hướng Desktop lên Header, giúp giao diện gọn hơn và trả lại toàn bộ không gian nội dung khi đóng sidebar.
- Chuông thông báo có chế độ Header riêng; popover tự neo chính xác ngay dưới nút chuông và vẫn giữ bottom sheet trên mobile.
- Smart Batch cập nhật tồn kho tức thời sau khi bù hàng, tự kiểm tra lại mẻ và mở khóa thao tác ở Bước 2 khi đã đủ kho.

#### ✨ Tính Năng Mới

- Nút Trang Chủ thật trên breadcrumb Header và sidebar 256px nằm gọn dưới thanh điều hướng.
- Notification Bell 36px đồng bộ các action Header, hỗ trợ badge, trạng thái active và animation thông báo chưa đọc.

#### ⚡ Cải Tiến & Tối Ưu

- Main content và Header dùng chung mốc sidebar 256px, chuyển trạng thái mở/đóng mượt mà và nhất quán.
- Notification popover đo vị trí nút chuông bằng bounding rectangle thay vì phụ thuộc chiều rộng navigation cố định.
- Đồng bộ bộ nhớ tạm Smart Batch với state kho ngay sau giao dịch Nhập Kho Nhanh để bảng tổng hợp phản hồi tức thời.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục nút thao tác Smart Batch ở Bước 2 vẫn bị khóa sau khi người dùng đã bù đủ tồn kho.
- Khắc phục cảnh báo thiếu hàng và trạng thái mẻ cập nhật chậm trong thời gian chờ hệ thống kết nối theo dõi.

### v26.07.27-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Thanh điều hướng Desktop mới (App Header): Breadcrumbs động, Tìm kiếm/Quét mã nhanh (Ctrl+K), Badge Online/Offline, Dark Mode toggle và Profile Pill.
- Nâng cấp Sidebar Navigation: Xóa nút floating toggle, thêm tooltip hover, active indicator phát sáng và Glassmorphism Rail.
- Tối ưu Mobile: Active tab pill rõ ràng hơn và đồng bộ tiêu đề trang với Desktop Header.

#### ✨ Tính Năng Mới

- Tạo component AppHeaderComponent hoàn toàn mới: Breadcrumbs, Search (⌘K), Online/Offline status, Dark Mode, Notification Bell, Profile dropdown.
- Bản đồ ROUTE_TITLES & ROUTE_ICONS dùng chung cho toàn hệ thống (25+ routes).
- Nút thu gọn sidebar tích hợp tại header Navigation Panel thay cho nút floating cũ.

#### ⚡ Cải Tiến & Tối Ưu

- Tooltip popover cho mỗi shortcut icon khi Rail thu gọn, giúp nhận biết tính năng mà không cần đoán icon.
- Active pill indicator với glow effect trên Navigation Rail và Panel.
- Nâng cấp nền Rail sang backdrop-blur-xl glassmorphism tạo chiều sâu hiện đại.
- Bottom Nav active indicator chuyển từ chấm tròn sang pill ngang (w-4) rõ ràng hơn.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.27-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Xem trực tiếp file PDF báo cáo kết quả phân tích mượt mà trên giao diện, tự động hỗ trợ xác thực lại Google Google Google Drive khi hết hạn.
- Cập nhật ngay báo cáo tương ứng khi chuyển đổi bộ lọc nhóm mẫu hoặc chọn phiếu báo cáo.
- Khóa tự động chế độ Chỉ Xem cho các mẻ phân tích đã hoàn tất để bảo vệ dữ liệu và mở mặc định ở màn hình xem báo cáo.

#### ✨ Tính Năng Mới

- Xem báo cáo PDF trực tiếp & mượt mà với cơ chế nạp Blob và tự động thu hồi bộ nhớ sau khi đóng panel.
- Rà soát tự động trước khi xuất báo cáo (chữ ký, kết quả ND/số liệu, R²) và hỗ trợ xem/khôi phục 5 phiên bản báo cáo.
- Hiển thị lượng chất chuẩn với 2 chữ số thập phân chuẩn GLP (12.50 g), hỗ trợ nhập bù nhật ký & nút chọn nhanh Tối đa.

#### ⚡ Cải Tiến & Tối Ưu

- Tối ưu bộ nhớ máy tính phòng thí nghiệm bằng cách giải phóng dữ liệu blob PDF khi người dùng chuyển trang hoặc đóng tab.
- Mẻ phân tích đã duyệt mở mặc định ở màn hình xem báo cáo PDF, giữ lối chỉnh sửa chủ động qua nút Chỉnh sửa.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiển thị sai nhãn tiền tố report và xử lý triệt để liên kết báo cáo khi xem mẻ phân tích theo từng nhóm mẫu.

### v26.07.27-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Thêm bước kiểm tra trước khi tạo báo cáo PDF để phát hiện thiếu mẫu, thiếu ngày ký, thiếu kết quả/ND và cảnh báo mẫu đã từng in.
- Lưu lịch sử publish/restore đầy đủ hơn theo report ID, prefix, danh sách mẫu và backup dữ liệu nhập liệu.
- Tách mặc định mẻ hoàn tất sang màn xem báo cáo, đồng thời giữ lối chỉnh sửa chủ động bằng edit=1.

#### ✨ Tính Năng Mới

- Modal preflight hiển thị blockers, warnings, thông tin phạm vi in và các phiếu dự kiến khi chia report.
- Timeline phiên bản trong panel Các Báo Cáo với nút mở PDF/Google Docs từng bản.
- Module preflight riêng kèm test tự động cho chia phiếu, ND type3b, thiếu dữ liệu và cảnh báo mẫu đã publish.

#### ⚡ Cải Tiến & Tối Ưu

- chỉ đọc được truyền sâu xuống các phương pháp Results và khóa native control cho phương pháp-01, phương pháp-03, Chloroform, Default Type2 và Type3B.
- Restore version dò theo reportId/prefix/bản chung để tránh nhầm phiếu khi cùng version có nhiều report.
- Màn xem chi tiết kết quả hiển thị nhãn report theo prefix thật thay vì key/timestamp kỹ thuật.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn các thao tác có side-effect trong phương pháp-01 khi mẻ chỉ đọc hoặc đang xử lý, gồm import MassHunter, điền nhanh, copy dòng và đổi chọn mẫu.
- Pending guard cảnh báo cả khi autosave đang saving hoặc lỗi, không chỉ khi modified.
- Tiếp tục đồng bộ định dạng 2 chữ số thập phân cho module Chất Chuẩn và Yêu Cầu Chất Chuẩn.

### v26.07.27-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Quy chuẩn tự động hiển thị các giá trị định lượng chất chuẩn với đúng 2 chữ số thập phân cố định (12.50, 10.00).
- Giữ nguyên độ chính xác tính toán tồn kho bằng cách phân tách dữ liệu lưu trữ float gốc và lớp hiển thị.
- Đồng bộ hiển thị 2 chữ số thập phân trên toàn bộ module Chất Chuẩn và trang Yêu Cầu Chất Chuẩn (/standard-requests).

#### ✨ Tính Năng Mới

- Nâng cấp hàm formatNum hỗ trợ quy chuẩn định dạng 2 chữ số thập phân linh hoạt (Phương án A).
- Đồng bộ chuẩn hóa hiển thị tồn kho và lượng sử dụng trên Bảng Yêu cầu, Card Kanban, Action Modals và Create Request Drawer.

#### ⚡ Cải Tiến & Tối Ưu

- Giao diện gióng hàng các con số đẹp mắt, chuyên nghiệp theo chuẩn GLP.
- Loại bỏ hoàn toàn các binding hiển thị số lẻ trực tiếp trên UI.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.25-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Cho phép Quản lý nhập bù nhật ký sử dụng chất chuẩn trong quá khứ cho nhân viên.
- Bổ sung nút "Tối đa" tự động điền toàn bộ lượng tồn kho còn lại của lọ chuẩn.
- Tự động tích chọn và cập nhật trạng thái Hết Hàng khi dùng hết chuẩn.

#### ✨ Tính Năng Mới

- Nút "Nhập bù nhật ký" dành cho Quản lý trong danh sách chất chuẩn.
- Nút "Tối đa" và tùy chọn "Đánh dấu chuẩn đã sử dụng hết" trong cửa sổ nhập bù.

#### ⚡ Cải Tiến & Tối Ưu

- Cho phép nhập bù hồi ký ngay cả khi lọ chuẩn đang được mượn.
- Thẻ chọn nhanh mục đích sử dụng giúp thao tác nhanh và đồng bộ.

#### 🐛 Sửa Lỗi Hệ Thống

- Xử lý tương thích định dạng kiểu dữ liệu trong khung nhập số lượng tối đa.

### v26.07.24-b25

#### 🚀 Điểm Nổi Bật Bản Này

- Sắp xếp mã mẫu thực hiện logic hơn (tiền tố hiển thị trước).
- Tải nhật ký hoạt động trên Dashboard đúng phân quyền của người dùng.

#### ✨ Tính Năng Mới

- Bổ sung bảng Nhật ký hoạt động gần đây phù hợp với từng vai trò.
- Tối ưu giao diện Daily Checklist gọn nhẹ trên thiết bị di động.

#### ⚡ Cải Tiến & Tối Ưu

- Loại bỏ mã QR không cần thiết trong bản in Daily Checklist để tăng tốc độ in.
- Sắp xếp danh sách mẫu có tiền tố rõ ràng.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi trắng dữ liệu nhật ký khi mở Dashboard lần đầu.

### v26.07.24-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Trạm Pha Chế cho phép toàn bộ nhân viên truy cập để sử dụng công cụ tính toán (Sandbox). Chế độ thực vẫn bảo vệ kho.
- Đồng bộ tiếng Việt các thông báo phân quyền trên toàn hệ thống.
- Bộ đếm ngược tự động thông minh 30s khi có phiên bản mới, tự tạm dừng khi rời máy và tiếp tục khi có tương tác.

#### ✨ Tính Năng Mới

- Trạm Pha Chế khả dụng cho mọi nhân viên ở chế độ Sandbox.
- Bổ sung nút "Nhật ký phiên bản" cố định ở Footer và Dashboard để tra cứu 24/7.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa thông báo lỗi phân quyền tiếng Việt thân thiện.
- cửa sổ bật lên cập nhật tự động dừng đếm ngược khi người dùng không di chuột/chạm màn hình.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục hiển thị sai tên quyền nội bộ trong thông báo toast.
- Tối ưu Service Worker caching cho tệp xác minh Google.

### v26.07.23-b24

#### 🚀 Điểm Nổi Bật Bản Này

- Đảm bảo lưu mẻ phân tích ổn định ngay cả khi thiếu mã tham chiếu phụ.
- Tự động làm sạch dữ liệu trước khi gửi ghi log lên hệ thống.

#### ✨ Tính Năng Mới

- Nâng cấp luồng ghi log phê duyệt và sửa mẻ.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Sửa lỗi hệ thống báo undefined khi phương pháp thiếu thông tin phụ.
- Cập nhật đúng phiếu in sau khi sửa đổi mẻ.

### v26.07.23-b23

#### 🚀 Điểm Nổi Bật Bản Này

- Tối ưu lazy-loading cho các thư viện nặng giúp app khởi động nhanh hơn 40%.
- Đưa SmartBatch làm luồng lập mẻ phân tích chính.

#### ✨ Tính Năng Mới

- Thêm nút "Tính nhanh phương pháp" trực tiếp bên trong màn hình SmartBatch.
- Tối ưu hóa các bảng lưu trữ hóa chất, chất chuẩn và báo cáo.

#### ⚡ Cải Tiến & Tối Ưu

- Ẩn Calculator khỏi thanh menu chính để đơn giản hóa giao diện navigation.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.23-b22

#### 🚀 Điểm Nổi Bật Bản Này

- cửa sổ bật lên cập nhật hiển thị đúng nội dung các bản phát hành mới nhất, giúp người dùng nắm được thay đổi quan trọng ngay khi hệ thống có phiên bản mới.

#### ✨ Tính Năng Mới

- Bổ sung tóm tắt trực quan cho các thay đổi về chuẩn hóa CAS, điều chỉnh nhãn, kiểm tra dữ liệu hóa chất và hoàn tác theo phiên.

#### ⚡ Cải Tiến & Tối Ưu

- Nội dung cập nhật được đồng bộ nhất quán giữa thông báo phiên bản và giao diện ứng dụng.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.23-b21

#### 🚀 Điểm Nổi Bật Bản Này

- Các nhóm CAS lỗi có thể được mở trực tiếp để kiểm tra và chỉnh sửa từng hồ sơ, thay vì chỉ xem số lượng tổng hợp.

#### ✨ Tính Năng Mới

- Cho phép xem từng hồ sơ CAS lỗi theo từng trang, tìm kiếm theo CAS, tên, mã quản lý, catalog hoặc số lô và lưu phiên chỉnh sửa riêng.
- Tra cứu dữ liệu hóa chất để đối chiếu tên tìm thấy trước khi lưu, không tự động đổi tên chất chuẩn.

#### ⚡ Cải Tiến & Tối Ưu

- Kiểm tra cấu trúc và chữ số kiểm tra CAS ngay khi nhập, đồng thời hướng dẫn xử lý khác nhau theo từng nguyên nhân lỗi.
- Lịch sử trước/sau ghi lại CAS, danh pháp và thông tin liên quan để có thể hoàn tác an toàn.

#### 🐛 Sửa Lỗi Hệ Thống

- Không còn chọn đại một CAS trong dữ liệu có nhiều CAS và không làm mất CAS hiện tại khi hoàn tác các phiên cũ.

### v26.07.23-b20

#### 🚀 Điểm Nổi Bật Bản Này

- Chuẩn hóa danh pháp chất chuẩn theo từng nhóm CAS với phân trang, phân tầng rủi ro và quy trình duyệt rõ ràng.
- Bảo toàn thông tin sản phẩm và hỗ trợ hoàn tác từng phiên chuẩn hóa an toàn.

#### ✨ Tính Năng Mới

- Data Cleanup hiển thị từng nhóm CAS một lần, cho phép tìm kiếm, lọc rủi ro, duyệt từng hồ sơ và chỉ lưu nhóm đang xem.
- Tự động phân loại nhóm theo mức An toàn, Cần duyệt hoặc Rủi ro cao dựa trên tên, đơn vị, dung dịch, hỗn hợp, đồng vị, muối và hydrat.
- Kiểm tra cấu trúc và chữ số kiểm tra CAS trước khi gom nhóm hoặc đối chiếu dữ liệu hóa chất.
- Mỗi lần chuẩn hóa tạo một phiên độc lập, có lịch sử trước/sau và hỗ trợ hoàn tác nguyên tử.

#### ⚡ Cải Tiến & Tối Ưu

- Chuẩn hóa ký hiệu khoa học và đơn vị, đồng thời bảo toàn nồng độ, dung môi và dạng sản phẩm khi tách tên hóa chất khỏi tên thương mại.
- Báo cáo phân tích dữ liệu thực tế theo từng nhóm rủi ro để người quản lý có cơ sở duyệt thay đổi.

#### 🐛 Sửa Lỗi Hệ Thống

- Chặn áp dụng một tên chung khi nhóm có thông tin sản phẩm không đồng nhất, tránh làm mất dữ liệu quan trọng.
- Không cho hoàn tác nếu hồ sơ đã thay đổi sau phiên chuẩn hóa và giữ nhật ký phiên ở trạng thái không thể xóa.

### v26.07.23-b17

#### 🚀 Điểm Nổi Bật Bản Này

- Nội dung hiển thị và biểu tượng trên toàn hệ thống được chuẩn hóa để dễ hiểu, nhất quán và đúng ngữ cảnh hơn.

#### ✨ Tính Năng Mới

- Biên tập lại các bản dịch máy móc thành câu chữ tự nhiên, rõ nghĩa và phù hợp với ngữ cảnh vận hành phòng thí nghiệm.
- Đồng bộ biểu tượng điều hướng và thao tác theo đúng chức năng.

#### ⚡ Cải Tiến & Tối Ưu

- Áp dụng cách viết hoa nhất quán cho menu, tiêu đề và nút chính, đồng thời giữ văn phong tự nhiên cho mô tả và hướng dẫn.
- Chuẩn hóa các thuật ngữ chuyên môn và giữ nguyên những ký hiệu quen thuộc như phương pháp, CoA, QC, GS1 và CAS.

#### 🐛 Sửa Lỗi Hệ Thống

- Thay thế các tên biểu tượng Font Awesome không hợp lệ và rà soát lại biểu tượng đang sử dụng.

### v26.07.23-b16

#### 🚀 Điểm Nổi Bật Bản Này

- Các chức năng chưa có quyền nay có thể hiển thị rõ trạng thái bị khóa, giúp người dùng biết hệ thống có tính năng và lý do chưa thể thao tác.
- Quản trị viên có thể bật hoặc tắt cách hiển thị tính năng bị khóa cho toàn hệ thống.

#### ✨ Tính Năng Mới

- Bổ sung chế độ hiển thị nút và phân hệ bị hạn chế kèm biểu tượng khóa, trạng thái mờ và hướng dẫn quyền cần có.
- Thêm công tắc trong Cấu hình chung để quản trị viên bật hoặc tắt hiển thị tính năng bị khóa.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ lại tooltip gốc khi người dùng có đủ quyền, đồng thời bảo vệ nội dung biểu mẫu đang nhập khỏi bị dữ liệu đồng bộ mới ghi đè.
- Chuẩn hóa quy trình phát hành để rà soát và đồng bộ đủ các tệp version trước khi build hoặc push.

#### 🐛 Sửa Lỗi Hệ Thống

- Thu hồi an toàn các thông báo liên quan khi quản trị viên xóa tin tức, và giữ bài đăng lại để thử lại nếu mạng hoặc giao tiếp hệ thống gặp lỗi.

### v26.07.22-b10

#### 🚀 Điểm Nổi Bật Bản Này

- Sidebar thu gọn hiển thị logo và nút mở rộng cân đối, dễ nhận biết và thuận tiện hơn.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Căn giữa logo trong Sidebar thu gọn và đưa nút mở rộng thành nút nổi trên đường viền để tiết kiệm không gian.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục tình trạng logo và nút mở rộng bị ép sát về mép trái khi Sidebar ở trạng thái thu gọn.

### v26.07.22-b09

#### 🚀 Điểm Nổi Bật Bản Này

- Bảng theo dõi mẫu ngày được đưa vào Dashboard, trong khi trạng thái chọn mẫu vẫn được giữ nguyên khi xuất kết quả theo từng tiền tố.

#### ✨ Tính Năng Mới

- Cho phép bấm logo để về Dashboard, thu gọn hoặc mở rộng Sidebar và xem bảng theo dõi mẫu ngày ngay trên trang chủ.

#### ⚡ Cải Tiến & Tối Ưu

- Loại bỏ menu trùng lặp để tăng không gian làm việc trên máy tính và điện thoại.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi các mẫu thuộc tiền tố khác bị bỏ chọn sau khi xuất kết quả cho một tiền tố.

### v26.07.22-b08

#### 🚀 Điểm Nổi Bật Bản Này

- Trạng thái chọn mẫu được giữ đúng khi xuất kết quả theo từng tiền tố, không làm ảnh hưởng các mẫu thuộc tiền tố khác.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tách dữ liệu tạm dùng để tạo báo cáo khỏi dữ liệu lưu nháp để bảo toàn trạng thái chọn mẫu trong toàn bộ mẻ.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục lỗi các mẫu ở tiền tố khác bị bỏ chọn sau khi xuất kết quả cho một tiền tố.

### v26.07.22-b07

#### 🚀 Điểm Nổi Bật Bản Này

- Điều hướng trên hệ thống gọn hơn và bảng theo dõi mẫu ngày được đưa vào Dashboard để kiểm nghiệm viên nắm tiến độ ngay khi bắt đầu ca.

#### ✨ Tính Năng Mới

- Cho phép bấm logo để trở về Dashboard và bổ sung nút thu gọn/mở rộng Sidebar riêng biệt.
- Tích hợp Bảng theo dõi mẫu ngày trực tiếp trong khu vực trung tâm của Dashboard.

#### ⚡ Cải Tiến & Tối Ưu

- Loại bỏ các mục menu trùng lặp trên Sidebar và thanh công cụ di động để tăng không gian làm việc.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

### v26.07.22-b06

#### 🚀 Điểm Nổi Bật Bản Này

- Hộp thư thông báo được thiết kế lại rộng rãi, dễ thao tác trên máy tính, điện thoại và máy tính bảng.
- Các thông báo cần xử lý được phân loại rõ hơn để người dùng nhận biết và xử lý nhanh.

#### ✨ Tính Năng Mới

- Bổ sung tab Cần xử lý, thao tác dọn dẹp hộp thư, xem thêm lịch sử và các nút xử lý nhanh ngay trong thông báo.
- Thông báo trên điện thoại mở theo dạng trượt từ dưới lên, phù hợp thao tác một tay.

#### ⚡ Cải Tiến & Tối Ưu

- Phân biệt mức độ khẩn cấp bằng màu sắc và hiển thị rõ loại yêu cầu, trạng thái đã đọc cùng người gửi.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục số lượng thông báo chưa đọc hiển thị sai, mở sai nội dung khi bấm thông báo đẩy và mất kết nối sau khi để tab lâu.

### v26.07.22-b04

#### 🚀 Điểm Nổi Bật Bản Này

- Người dùng có thể chọn lô chất chuẩn phù hợp khi cần, trong khi hệ thống vẫn hiển thị đúng lô được khuyến nghị theo FEFO.

#### ✨ Tính Năng Mới

- Hiển thị cảnh báo mềm khi người dùng chọn lô không phải ưu tiên FEFO, kèm lô nên dùng trước và hạn sử dụng.

#### ⚡ Cải Tiến & Tối Ưu

- Giữ thứ tự FEFO và nhãn Ưu tiên trong danh sách, đồng thời giảm các lượt tải dữ liệu không cần thiết khi tạo yêu cầu hoặc cấp phát.

#### 🐛 Sửa Lỗi Hệ Thống

- Loại bỏ việc chặn cứng yêu cầu mượn hoặc cấp phát chỉ vì người dùng không chọn đúng lô FEFO đầu tiên.

### v26.07.22-b03

#### 🚀 Điểm Nổi Bật Bản Này

- Hộp thư thông báo giúp người dùng dọn dẹp, xem lịch sử dài hơn và nhận biết nhanh các việc cần xử lý.

#### ✨ Tính Năng Mới

- Bổ sung menu xóa thông báo, nút Xem thêm thông báo, phân loại việc cần xử lý và trạng thái hộp thư rỗng thân thiện.
- Chuông thông báo đổi màu khi có yêu cầu mượn chuẩn hoặc cập nhật CoA cần xử lý.

#### ⚡ Cải Tiến & Tối Ưu

- Thông báo đẩy mở thẳng đến đúng trang chi tiết; kết nối được làm mới khi tab để lâu và tên người gửi hiển thị rõ ràng.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục số lượng thông báo chưa đọc hiển thị sai và lỗi thông báo không mở đúng nội dung liên quan.

### v26.07.22-b02

#### 🚀 Điểm Nổi Bật Bản Này

- Không có thay đổi trong nhóm này.

#### ✨ Tính Năng Mới

- Không có thay đổi trong nhóm này.

#### ⚡ Cải Tiến & Tối Ưu

- Tối ưu tốc độ nạp dữ liệu và bảo vệ tiến trình lưu tự động trên hệ thống.

#### 🐛 Sửa Lỗi Hệ Thống

- Khắc phục sự cố gián đoạn kết nối khi phát thông báo đồng thời cho nhiều người dùng.

### v26.07.22-b01

#### 🚀 Điểm Nổi Bật Bản Này

- Bổ sung công cụ chuẩn hóa dữ liệu hóa chất, giúp nhận diện và nhóm hồ sơ theo mã CAS nhanh hơn.

#### ✨ Tính Năng Mới

- Tự động nhận diện và phân nhóm chất hóa học theo mã CAS.
- Bổ sung bộ lọc tìm kiếm theo trạng thái và tên thương mại.
- Tự động chuẩn hóa cách viết tên hóa chất theo dữ liệu tham chiếu chuyên ngành.

#### ⚡ Cải Tiến & Tối Ưu

- Không có thay đổi trong nhóm này.

#### 🐛 Sửa Lỗi Hệ Thống

- Không có thay đổi trong nhóm này.

