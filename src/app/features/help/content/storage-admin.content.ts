import type { HelpContentBlock } from '../models/help-content-block.model';

export const STORAGE_ADMIN_ARTICLE_BODIES: Readonly<Record<string, readonly HelpContentBlock[]>> = {
  'INV-001': [
    {
      type: 'paragraph',
      text: 'Trong Kho Hóa Chất, bạn có thể kiểm tra số lượng còn lại, mức cảnh báo và lịch sử nhập, xuất kho.',
    },
    {
      type: 'image',
      src: '/assets/help/help-inventory-standards.jpg',
      alt: 'Minh họa chai hóa chất, lọ chuẩn có tem mã vạch và kính lúp tra cứu kho',
      caption: 'Tra cứu tồn kho, kiểm tra định mức cảnh báo và quét mã trên nhãn lọ hóa chất.',
    },
    {
      type: 'heading',
      id: 'tra-cuu-va-nhap-xuat',
      text: 'Tra cứu hóa chất trong kho',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Vào Lưu trữ → Kho Hóa Chất.',
        'Nhập tên hoặc mã hóa chất vào ô tìm kiếm. Chọn nhóm hóa chất để thu hẹp danh sách.',
        'Nếu được cấp quyền chỉnh sửa, bạn có thể thêm hóa chất và cập nhật thông tin kho.',
        'Để quét nhãn lọ, về Trang Chủ, chọn Quét mã rồi hướng camera vào mã trên nhãn.',
      ],
    },
    {
      type: 'heading',
      id: 'in-tem-nhan',
      text: 'In tem hóa chất',
      level: 2,
    },
    {
      type: 'paragraph',
      text: 'Trong mục In Tem Nhãn, chọn khổ giấy và kiểm tra nội dung trên bản xem trước rồi mới in.',
    },
    {
      type: 'action',
      label: 'Mở Kho Hóa Chất',
      description: 'Tra cứu tồn kho, lịch sử nhập xuất và định mức hóa chất.',
      route: '/inventory',
      icon: 'fa-boxes-stacked',
    },
  ],

  'STD-001': [
    {
      type: 'paragraph',
      text: 'Tra cứu từng lô chất chuẩn để kiểm tra hạn sử dụng, vị trí bảo quản và giấy chứng nhận phân tích (CoA).',
    },
    {
      type: 'image',
      src: '/assets/help/help-inventory-standards.jpg',
      alt: 'Minh họa lọ chất chuẩn đối chiếu gắn mã vạch cùng giấy chứng nhận phân tích CoA',
      caption: 'Tra cứu thông tin lô chất chuẩn, hạn dùng và mở giấy chứng nhận phân tích (CoA) khi có đính kèm.',
    },
    {
      type: 'heading',
      id: 'tra-cuu-chuan',
      text: 'Tra cứu và xem chi tiết chất chuẩn',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Trong menu, chọn Chất Chuẩn Đối Chiếu.',
        'Nhập tên chất chuẩn, số CAS hoặc số lô. Để tìm theo nhiều thông tin, đặt dấu + giữa các từ khóa.',
        'Chọn chất chuẩn cần xem, kiểm tra thông tin lô và hạn dùng. Nếu có giấy chứng nhận đính kèm, chọn liên kết để mở.',
      ],
    },
    {
      type: 'note',
      title: 'Khi bạn chỉ có quyền xem thông tin phục vụ đánh giá',
      text: 'Bạn chỉ thấy những thông tin được phép xem. Các mục Yêu Cầu Chất Chuẩn và Nhật ký dùng chuẩn không hiển thị trong chế độ này.',
    },
    {
      type: 'action',
      label: 'Mở Chất Chuẩn Đối Chiếu',
      description: 'Tra cứu danh mục chất chuẩn, hạn dùng và CoA.',
      route: '/standards',
      icon: 'fa-vial-circle-check',
    },
  ],

  'STD-002': [
    {
      type: 'paragraph',
      text: 'Tùy quyền được cấp, bạn có thể tạo yêu cầu mượn chất chuẩn, duyệt yêu cầu hoặc xem nhật ký sử dụng.',
    },
    {
      type: 'image',
      src: '/assets/help/help-inventory-standards.jpg',
      alt: 'Minh họa quy trình quản lý, mượn và theo dõi nhật ký sử dụng chất chuẩn',
      caption: 'Theo dõi rõ ràng yêu cầu mượn chất chuẩn, bước phê duyệt và lịch sử sử dụng.',
    },
    {
      type: 'heading',
      id: 'muon-va-duyet-chuan',
      text: 'Quy trình mượn và phê duyệt chất chuẩn',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Để mượn chất chuẩn, chọn Yêu Cầu Chất Chuẩn trong menu. Tạo yêu cầu và theo dõi trạng thái tại đây.',
        'Nếu phụ trách phê duyệt, mở yêu cầu đang chờ và kiểm tra thông tin trước khi xác nhận.',
        'Để xem lịch sử sử dụng, chọn Nhật ký dùng chuẩn trong menu. Mục này cần quyền xem nhật ký riêng.',
      ],
    },
    {
      type: 'heading',
      id: 'duyet-nhan-tra-nhieu-lo',
      text: 'Duyệt và nhận trả nhiều lọ',
      level: 2,
    },
    {
      type: 'paragraph',
      text: 'Khi có từ hai yêu cầu đang chờ, trang Yêu Cầu Chất Chuẩn hiện nút Duyệt nhiều lọ hoặc Nhận trả nhiều lọ. Chọn các lọ, sửa lượng nếu cần rồi xác nhận một lần. Lọ nào chưa xử lý được sẽ hiện lý do ở dòng của lọ đó.',
    },
    {
      type: 'heading',
      id: 'kiem-ke-chuan',
      text: 'Kiểm kê chất chuẩn',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Mở Chất Chuẩn Đối Chiếu, bấm Kiểm kê. Đặt tên phiên và chọn vị trí cần kiểm.',
        'Quét mã trên lọ hoặc tìm trong danh sách, rồi nhập lượng thực tế. Nhiều người có thể đếm cùng một phiên.',
        'Người có quyền Duyệt chất chuẩn xem các lọ lệch và duyệt. Hệ thống đổi tồn theo số thực tế và lưu biên bản để in hoặc xuất Excel.',
      ],
    },
  ],

  'STD-003': [
    {
      type: 'paragraph',
      text: 'Tài khoản Chỉ chất chuẩn mở thẳng danh mục chất chuẩn và không có các phần khác của LIMS. Quản trị viên chọn mức sử dụng cho từng người.',
    },
    {
      type: 'heading',
      id: 'bon-muc-su-dung',
      text: 'Bốn mức sử dụng',
      level: 2,
    },
    {
      type: 'table',
      headers: ['Mức', 'Việc làm được'],
      rows: [
        ['Tra cứu', 'Xem danh mục, hạn dùng và CoA.'],
        ['Người dùng', 'Tra cứu, tạo yêu cầu mượn và báo trả.'],
        ['Thủ kho', 'Nhập và sửa chuẩn, nhận trả, đếm kiểm kê, xem nhật ký. Không duyệt và không giao chuẩn.'],
        ['Người duyệt', 'Duyệt và giao chuẩn, nhận trả, duyệt chênh lệch kiểm kê, xem nhật ký. Không duyệt yêu cầu của chính mình.'],
      ],
    },
    {
      type: 'heading',
      id: 'tim-va-quet-ma',
      text: 'Tìm và quét mã',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Nhấn Ctrl+K hoặc biểu tượng kính lúp, rồi nhập tên chuẩn, mã nội bộ hoặc số lô.',
        'Quét mã QR trên nhãn để mở đúng lọ chuẩn. Trên điện thoại, nút Quét Mã nằm trong menu.',
        'Trong màn hình quét, bạn cũng có thể nhập tay mã nội bộ hoặc số lô.',
      ],
    },
    {
      type: 'note',
      text: 'Nếu cần làm thêm việc khác, hãy nhờ quản trị viên đổi mức sử dụng.',
    },
  ],

  'DOC-001': [
    {
      type: 'paragraph',
      text: 'Bạn có thể xem phiếu giao nhận mẫu và lịch trực trong nhóm Tổng quan. Mục Quản Lý Yêu Cầu nằm trong nhóm Quản trị.',
    },
    {
      type: 'image',
      src: '/assets/help/help-sample-handover.jpg',
      alt: 'Minh họa khay mẫu, phiếu giao nhận mẫu và thư mục hồ sơ được xác nhận',
      caption: 'Quản lý tập trung phiếu giao nhận mẫu, hồ sơ yêu cầu và lịch trực phòng thí nghiệm.',
    },
    {
      type: 'heading',
      id: 'phieu-giao-nhan',
      text: 'Phiếu giao nhận mẫu',
      level: 2,
    },
    {
      type: 'paragraph',
      text: 'Vào Tổng quan → Phiếu Giao Nhận Mẫu. Chọn thư mục, tìm theo tên tệp rồi mở tài liệu cần xem.',
    },
    {
      type: 'list',
      items: [
        'PDF, Excel và ảnh mở bằng trình xem của LIMS. Word mở bằng trình xem của Google.',
        'Bấm Xem bằng Google hoặc Xem bằng LIMS để đổi trình xem. LIMS nhớ lựa chọn này cho từng loại tệp trên máy đang dùng.',
        'Để chép nội dung, bôi đen rồi nhấn Ctrl+C. Trong PDF, bảng được chép theo cột nhưng bỏ qua ô trống, nên dấu X có thể lệch cột khi dán. Nếu có tệp Excel của phiếu, hãy chép bảng từ tệp đó.',
        'PDF là ảnh scan: bấm Nhận dạng chữ ở cuối trình xem, chờ vài giây rồi bôi đen để chép hoặc bấm Chép cả trang. Việc nhận dạng chạy ngay trên máy đang dùng, không gửi tệp đi đâu; lần đầu cần tải khoảng 3 MB.',
        'Chữ nhận dạng có thể sai hoặc thiếu, kể cả một chữ số trong mã mẫu. Luôn đối chiếu với ảnh, nhất là chỗ tô vàng. Chữ viết tay, dấu tích, con dấu và tiêu đề cột viết dọc thường không đọc được.',
        'Bấm Tải thư mục này để tải cả thư mục thành một tệp ZIP, tối đa 250 MB.',
      ],
    },
    {
      type: 'heading',
      id: 'yeu-cau-va-lich-truc',
      text: 'Yêu cầu và lịch trực',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Nếu có quyền truy cập, vào Quản trị → Quản Lý Yêu Cầu để theo dõi trạng thái và xem mẻ liên quan.',
        'Vào Tổng quan → Lịch Trực để xem lịch phân công. Nếu phụ trách quản lý lịch trực, bạn có thể cập nhật ca trực tại đây.',
      ],
    },
    {
      type: 'action',
      label: 'Mở Phiếu Giao Nhận Mẫu',
      description: 'Tra cứu và mở hồ sơ giao nhận mẫu phòng thí nghiệm.',
      route: '/documents',
      icon: 'fa-file-signature',
    },
  ],

  'RPT-001': [
    {
      type: 'paragraph',
      text: 'Mở Tổng Quan để xem tình hình hoạt động của phòng thí nghiệm. Dùng Báo Cáo để xem số liệu theo khoảng thời gian.',
    },
    {
      type: 'image',
      src: '/assets/help/help-reports-analytics.jpg',
      alt: 'Minh họa màn hình báo cáo tổng hợp với biểu đồ cột, đường xu hướng, lịch chọn ngày và phiếu xác nhận',
      caption: 'Chọn khoảng thời gian phù hợp để theo dõi biểu đồ và số liệu tổng hợp của phòng thí nghiệm.',
    },
    {
      type: 'heading',
      id: 'loc-khoang-ngay',
      text: 'Sử dụng bộ lọc khoảng ngày',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Trong nhóm Tổng quan, chọn Báo Cáo. Nếu không mở được, hãy kiểm tra quyền xem báo cáo với quản trị viên.',
        'Chọn ngày bắt đầu và ngày kết thúc, sau đó kiểm tra khoảng thời gian trên báo cáo.',
        'Đối chiếu số liệu theo nhóm chỉ tiêu, hoạt động hoặc khoảng ngày để phục vụ tổng hợp định kỳ.',
      ],
    },
    {
      type: 'action',
      label: 'Mở Báo Cáo',
      description: 'Xem thống kê và báo cáo tổng hợp hệ thống.',
      route: '/stats',
      icon: 'fa-chart-pie',
    },
  ],

  'ADM-001': [
    {
      type: 'paragraph',
      text: 'Trong phần cài đặt, chọn nhóm phù hợp với công việc cần thực hiện. Các mục có thể khác nhau tùy quyền của bạn.',
    },
    {
      type: 'image',
      src: '/assets/help/help-account-approval.jpg',
      alt: 'Minh họa quản lý phê duyệt tài khoản, phân quyền và cấu hình hệ thống LIMS',
      caption: 'Khu vực cài đặt chỉ hiển thị những nhóm quản trị phù hợp với quyền tài khoản của bạn.',
    },
    {
      type: 'heading',
      id: 'cac-nhom-cau-hinh',
      text: 'Chọn nhóm cài đặt',
      level: 2,
    },
    {
      type: 'table',
      headers: ['Khu vực', 'Mục đích chính'],
      rows: [
        ['Quản lý chung', 'Tìm các mục cài đặt bạn được phép sử dụng.'],
        ['Người dùng và vai trò', 'Duyệt tài khoản, gán vai trò và kiểm tra quyền truy cập.'],
        ['Dữ liệu nền', 'Quản lý chỉ tiêu, nhóm chỉ tiêu, nền mẫu, mô tả mẫu và thiết bị.'],
        ['Thư viện công thức', 'Quản lý danh mục công thức dùng trong pha chế dung dịch.'],
        ['Chính sách hao hụt', 'Xem các quy tắc tính hao hụt.'],
        ['Cấu hình hệ thống và sao lưu', 'Xem thiết lập vận hành, bảo trì và các bản sao lưu.'],
      ],
    },
    {
      type: 'warning',
      title: 'Thay đổi có phạm vi toàn hệ thống',
      text: 'Trước khi thay đổi quyền truy cập, bật bảo trì hoặc khôi phục dữ liệu, hãy kiểm tra những tài khoản và dữ liệu nào sẽ bị ảnh hưởng.',
    },
  ],
};
