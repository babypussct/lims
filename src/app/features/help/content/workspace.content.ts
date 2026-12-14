import type { HelpContentBlock } from '../models/help-content-block.model';

export const WORKSPACE_ARTICLE_BODIES: Readonly<Record<string, readonly HelpContentBlock[]>> = {
  'HOME-001': [
    {
      type: 'paragraph',
      text: 'Trang Chủ tập hợp việc cần xử lý, mẻ đang thực hiện và lối tắt đến các chức năng bạn thường dùng.',
    },
    {
      type: 'image',
      src: '/assets/help/help-hero-lims.jpg',
      alt: 'Minh họa không gian làm việc trung tâm trên Trang Chủ LIMS',
      caption: 'Trang Chủ gom việc cần xử lý, mẻ đang dở và các lối tắt thường dùng về một màn hình.',
    },
    {
      type: 'heading',
      id: 'cac-khu-vuc-trang-chu',
      text: 'Các mục trên trang chủ',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Việc cần xử lý — Xem cảnh báo liên quan đến công việc của bạn, chẳng hạn hóa chất dưới định mức tồn kho.',
        'Tiếp tục công việc — Chọn mẻ gần đây hoặc bản nháp để xem lại và tiếp tục nhập kết quả.',
        'Lối tắt — Mở nhanh các chức năng thường dùng như lập mẻ, nhập kết quả hoặc tra cứu kho.',
        'Quét mã — Mở camera để đọc mã hóa chất, chất chuẩn hoặc mã truy xuất.',
      ],
    },
    {
      type: 'tip',
      text: 'Trong mục Lối tắt, chọn Tùy chỉnh để thêm hoặc bỏ các chức năng theo nhu cầu.',
    },
  ],

  'HOME-002': [
    {
      type: 'paragraph',
      text: 'Trên máy tính, thanh điều hướng bên trái chia các chức năng thành bốn nhóm. Một số mục chỉ mở khi bạn có quyền truy cập.',
    },
    {
      type: 'heading',
      id: 'bon-nhom-menu',
      text: 'Các nhóm chức năng',
      level: 2,
    },
    {
      type: 'table',
      headers: ['Nhóm', 'Các mục chính'],
      rows: [
        ['Tổng quan', 'Trang Chủ, Tổng Quan, Báo Cáo, Tra cứu kết quả, Lịch Trực, Phiếu Giao Nhận Mẫu.'],
        ['Vận hành', 'Lập Mẻ Phân Tích, Chuẩn bị dung dịch, Kết Quả Phân Tích.'],
        ['Lưu trữ', 'Kho Hóa Chất, Chất Chuẩn Đối Chiếu, Yêu Cầu Chất Chuẩn, Nhật ký dùng chuẩn.'],
        ['Quản trị', 'Quản Lý Yêu Cầu và Trình Soạn SOP.'],
      ],
    },
    {
      type: 'heading',
      id: 'thu-gon-va-mobile',
      text: 'Mở và thu gọn thanh điều hướng',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Trên máy tính, chọn biểu tượng ba gạch trên thanh tiêu đề để thu gọn hoặc mở rộng thanh điều hướng.',
        'Trên điện thoại, chạm vào biểu tượng ba gạch để chọn chức năng.',
      ],
    },
  ],

  'HOME-003': [
    {
      type: 'paragraph',
      text: 'Dùng ô tìm kiếm trên thanh tiêu đề để tìm chức năng hoặc dữ liệu mà bạn được phép xem.',
    },
    {
      type: 'image',
      src: '/assets/help/help-global-search.jpg',
      alt: 'Minh họa tìm kiếm nhanh hóa chất, chất chuẩn, tài liệu SOP, hồ sơ mẫu và báo cáo trong LIMS',
      caption: 'Tìm nhanh chức năng, hóa chất, chất chuẩn, quy trình phân tích (SOP) và mã truy xuất từ một ô tìm kiếm duy nhất.',
    },
    {
      type: 'heading',
      id: 'tim-gi-trong-ctrl-k',
      text: 'Những gì bạn có thể tìm bằng Ctrl+K',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Tên chức năng, có dấu hoặc không dấu.',
        'Tên SOP để mở mục Vận Hành SOP.',
        'Tên hóa chất hoặc chất chuẩn. Nếu có quyền xem chất chuẩn, bạn có thể chọn thẻ Chất chuẩn để thu hẹp kết quả.',
        'Mã truy xuất nguồn gốc để mở thẳng hồ sơ truy vết.',
      ],
    },
    {
      type: 'steps',
      title: 'Thao tác bằng bàn phím',
      items: [
        'Khi đang làm việc trong LIMS, nhấn Ctrl+K trên Windows hoặc Linux, hoặc ⌘K trên máy Mac.',
        'Gõ từ khóa cần tìm (ví dụ: "ket qua", "chat chuan", tên SOP hoặc mã truy xuất).',
        'Dùng phím mũi tên Lên/Xuống để chọn kết quả và nhấn Enter để mở, hoặc Esc để đóng.',
      ],
    },
  ],

  'HOME-004': [
    {
      type: 'paragraph',
      text: 'Biểu tượng chiếc chuông trên thanh tiêu đề hiển thị số lượng thông báo chưa đọc liên quan tới công việc, phê duyệt, lịch trực và hệ thống.',
    },
    {
      type: 'heading',
      id: 'thao-tac-trung-tam-thong-bao',
      text: 'Thao tác trong bảng Thông báo',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Chạm biểu tượng chuông để mở bảng Thông báo, lọc theo Tất cả, Chưa đọc, Cần xử lý, Lịch trực hoặc Hệ thống.',
        'Chọn thông báo để xem nội dung hoặc mở công việc liên quan nếu có.',
        'Chọn Đánh dấu tất cả đã đọc nếu đã xem xong các thông báo.',
      ],
    },
    {
      type: 'note',
      text: 'Để thay đổi cách nhận thông báo trên thiết bị này, mở trình đơn tài khoản → Cài Đặt Tài Khoản → Thông báo.',
    },
    {
      type: 'action',
      label: 'Mở cài đặt thông báo',
      description: 'Quản lý quyền nhận thông báo đẩy trên thiết bị hiện tại.',
      route: '/settings/account/notifications',
      icon: 'fa-bell',
    },
  ],

  'HOME-005': [
    {
      type: 'paragraph',
      text: 'Bạn có thể đổi giao diện trên thanh tiêu đề và quản lý thông tin cá nhân trong phần cài đặt tài khoản.',
    },
    {
      type: 'heading',
      id: 'doi-giao-dien',
      text: 'Chuyển giữa giao diện sáng và tối',
      level: 2,
    },
    {
      type: 'paragraph',
      text: 'Trên máy tính, chọn biểu tượng mặt trăng hoặc mặt trời trên thanh tiêu đề. Trình duyệt sẽ ghi nhớ lựa chọn của bạn.',
    },
    {
      type: 'heading',
      id: 'cai-dat-tai-khoan',
      text: 'Các mục trong Cài Đặt Tài Khoản',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Hồ sơ — Kiểm tra tên hiển thị và ảnh đại diện.',
        'Bảo mật — Xem các tùy chọn đăng nhập và đổi mật khẩu LIMS nếu tài khoản hỗ trợ.',
        'Thông báo — Bật hoặc tắt thông báo trên thiết bị đang dùng.',
        'Quyền riêng tư — Xem các lựa chọn liên quan đến dữ liệu cá nhân.',
      ],
    },
    {
      type: 'action',
      label: 'Mở cài đặt tài khoản',
      description: 'Chỉnh sửa hồ sơ, bảo mật và thông báo của bạn.',
      route: '/settings/account/profile',
      icon: 'fa-user-gear',
    },
  ],

  'HOME-006': [
    {
      type: 'paragraph',
      text: 'Nhật ký cập nhật liệt kê tính năng mới, cải tiến và lỗi đã sửa theo từng phiên bản LIMS.',
    },
    {
      type: 'heading',
      id: 'cach-mo-nhat-ky',
      text: 'Cách xem Nhật ký cập nhật',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Khi đã đăng nhập, chọn biểu tượng chữ i trên thanh tiêu đề để xem Thông tin hệ thống.',
        'Trên trang đăng nhập, chọn Nhật ký cập nhật trong mục Thông tin hệ thống.',
        'Để xem các phiên bản trước, chọn nút mở nhật ký bên dưới.',
      ],
    },
    {
      type: 'action',
      label: 'Mở trang Nhật ký cập nhật',
      description: 'Xem đầy đủ lịch sử các bản phát hành LIMS.',
      route: '/changelog',
      icon: 'fa-scroll',
    },
  ],

  'HOME-007': [
    {
      type: 'paragraph',
      text: 'Đăng xuất khi kết thúc ca để người dùng máy sau bạn không thể tiếp tục làm việc bằng tài khoản của bạn.',
    },
    {
      type: 'image',
      src: '/assets/help/help-device-security.jpg',
      alt: 'Minh họa bảo vệ tài khoản giữa máy dùng chung và thiết bị cá nhân',
      caption: 'Luôn đăng xuất khi kết thúc ca trên máy dùng chung để bảo vệ tài khoản và dữ liệu kiểm nghiệm.',
    },
    {
      type: 'heading',
      id: 'cach-dang-xuat',
      text: 'Các bước đăng xuất an toàn',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Lưu lại toàn bộ dữ liệu hoặc phiếu kết quả bạn đang nhập.',
        'Chọn ảnh đại diện để mở trình đơn tài khoản.',
        'Chọn Đăng xuất.',
        'Chờ trang đăng nhập xuất hiện trước khi rời máy.',
      ],
    },
    {
      type: 'warning',
      title: 'Nếu còn dữ liệu chưa lưu',
      text: 'Khi thấy cảnh báo về dữ liệu chưa lưu, hãy quay lại biểu mẫu và lưu công việc trước khi đăng xuất.',
    },
  ],
};
