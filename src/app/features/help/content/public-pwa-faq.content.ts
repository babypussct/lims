import type { HelpContentBlock } from '../models/help-content-block.model';

export const PUBLIC_PWA_FAQ_ARTICLE_BODIES: Readonly<Record<string, readonly HelpContentBlock[]>> = {
  'PWA-001': [
    {
      type: 'paragraph',
      text: 'Sau khi cài đặt, bạn có thể mở LIMS trong cửa sổ riêng trên máy tính Windows.',
    },
    {
      type: 'image',
      src: '/assets/help/help-pwa-devices.jpg',
      alt: 'Minh họa cài đặt ứng dụng LIMS lên máy tính, máy tính bảng và điện thoại',
      caption: 'Cài đặt ứng dụng để mở LIMS trong cửa sổ riêng gọn gàng trên máy tính Windows.',
    },
    {
      type: 'heading',
      id: 'cai-windows',
      text: 'Các bước cài đặt bằng Chrome hoặc Edge',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Mở trang LIMS NAFIQPM6 bằng trình duyệt Google Chrome hoặc Microsoft Edge.',
        'Nếu thấy Cài đặt ứng dụng trong mục Thông tin hệ thống, hãy chọn nút này. Bạn cũng có thể chọn biểu tượng cài đặt trên thanh địa chỉ của Chrome hoặc Edge.',
        'Nếu Chrome không hiện biểu tượng, mở trình đơn ba chấm → Truyền, lưu và chia sẻ → Cài đặt trang dưới dạng ứng dụng.',
        'Xác nhận cài đặt theo hướng dẫn trên màn hình.',
      ],
    },
    {
      type: 'note',
      text: 'Nếu không thấy tùy chọn cài đặt, bạn vẫn có thể mở LIMS trong trình duyệt.',
    },
  ],

  'PWA-002': [
    {
      type: 'paragraph',
      text: 'Bạn có thể thêm LIMS vào màn hình chính để mở nhanh trên điện thoại Android.',
    },
    {
      type: 'image',
      src: '/assets/help/help-pwa-devices.jpg',
      alt: 'Minh họa thêm biểu tượng ứng dụng LIMS lên màn hình chính điện thoại Android',
      caption: 'Thêm LIMS vào màn hình chính Android để mở nhanh khi cần quét mã hoặc tra cứu.',
    },
    {
      type: 'heading',
      id: 'cai-android',
      text: 'Các bước cài đặt trên Chrome (Android)',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Mở trang LIMS NAFIQPM6 bằng trình duyệt Google Chrome.',
        'Nếu thấy nút Cài đặt ứng dụng trong mục Thông tin hệ thống, chọn nút này và xác nhận. Nếu đã cài xong, bạn có thể mở LIMS ngay.',
        'Nếu không thấy nút này, mở trình đơn ba chấm của Chrome.',
        'Chọn Cài đặt và tạo lối tắt → Cài đặt. Một số phiên bản hiển thị mục Thêm vào màn hình chính.',
        'Xác nhận theo hướng dẫn trên màn hình để hoàn tất.',
      ],
    },
    {
      type: 'tip',
      text: 'Sau khi cài đặt, chạm vào biểu tượng LIMS để mở ứng dụng.',
    },
  ],

  'PWA-003': [
    {
      type: 'paragraph',
      text: 'Bạn có thể thêm LIMS vào màn hình chính của iPhone hoặc iPad bằng Safari.',
    },
    {
      type: 'image',
      src: '/assets/help/help-pwa-devices.jpg',
      alt: 'Minh họa thêm biểu tượng ứng dụng LIMS lên màn hình chính iPhone và iPad',
      caption: 'Mở LIMS bằng Safari và thêm vào Màn hình chính để dùng thuận tiện trên iPhone và iPad.',
    },
    {
      type: 'heading',
      id: 'cai-ios',
      text: 'Các bước cài đặt trên Safari (iPhone / iPad)',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Mở trang đăng nhập LIMS trong Safari.',
        'Chọn Chia sẻ. Tùy bố cục Safari, nút này nằm trên thanh công cụ hoặc trong trình đơn.',
        'Cuộn xuống rồi chọn Thêm vào Màn hình chính. Nếu không thấy, chọn Sửa tác vụ để thêm tùy chọn này.',
        'Bật Mở dưới dạng ứng dụng web nếu có, rồi chọn Thêm.',
      ],
    },
    {
      type: 'note',
      title: 'Quyền camera trên iPhone/iPad',
      text: 'Khi quét mã QR lần đầu, chọn Cho phép nếu thiết bị hỏi quyền sử dụng camera.',
    },
  ],

  'PWA-004': [
    {
      type: 'paragraph',
      text: 'Trên máy Mac, bạn có thể ghim LIMS NAFIQPM6 vào thanh Dock bằng Safari hoặc cài ứng dụng bằng Chrome/Edge.',
    },
    {
      type: 'image',
      src: '/assets/help/help-pwa-devices.jpg',
      alt: 'Minh họa cài đặt ứng dụng LIMS lên máy tính Mac',
      caption: 'Ghim LIMS vào thanh Dock bằng Safari hoặc cài đặt qua Chrome, Edge trên macOS.',
    },
    {
      type: 'heading',
      id: 'cai-safari-mac',
      text: 'Cài bằng Safari (macOS Sonoma trở lên)',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Mở trang LIMS NAFIQPM6 trong trình duyệt Safari.',
        'Chọn Chia sẻ trên thanh công cụ, sau đó chọn Thêm vào Dock.',
        'Kiểm tra lại tên ứng dụng và chọn Thêm.',
      ],
    },
    {
      type: 'heading',
      id: 'cai-chrome-mac',
      text: 'Cài bằng Chrome hoặc Edge trên macOS',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Mở trang LIMS NAFIQPM6 bằng Chrome hoặc Edge.',
        'Nếu thấy biểu tượng cài đặt trên thanh địa chỉ, chọn biểu tượng đó rồi xác nhận cài đặt.',
      ],
    },
  ],

  'PWA-005': [
    {
      type: 'paragraph',
      text: 'Hãy lưu công việc đang làm trước khi cập nhật vì LIMS sẽ tải lại trang.',
    },
    {
      type: 'heading',
      id: 'co-che-cap-nhat',
      text: 'Khi có phiên bản mới',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Khi thấy thông báo cập nhật, kiểm tra số phiên bản và nội dung thay đổi.',
        'Nếu đang nhập dữ liệu, chọn Để sau và lưu công việc. Sau đó chọn Cập nhật trên thanh nhắc.',
        'Nếu đã lưu xong, chọn Áp Dụng Cập Nhật. Nếu nút hiển thị “Cập nhật ngay khi lưu xong”, hãy lưu dữ liệu trước.',
      ],
    },
    {
      type: 'tip',
      text: 'Xem số phiên bản ở cuối trang đăng nhập. Để xem các thay đổi của từng phiên bản, chọn Nhật ký cập nhật.',
    },
  ],

  'FAQ-001': [
    {
      type: 'paragraph',
      text: 'Chọn câu hỏi phù hợp với tình huống của bạn.',
    },
    {
      type: 'image',
      src: '/assets/help/help-account-approval.jpg',
      alt: 'Minh họa trạng thái tài khoản chờ phê duyệt và được cấp quyền truy cập LIMS',
      caption: 'Tài khoản mới cần được quản trị viên phê duyệt và gán quyền phù hợp trước khi truy cập.',
    },
    {
      type: 'faq',
      items: [
        {
          question: 'Máy dùng chung và Máy cá nhân khác nhau như thế nào?',
          answer: 'Trên máy tính dùng chung, LIMS tự đăng xuất sau 30 phút không hoạt động. Chế độ Máy cá nhân cho phép duy trì đăng nhập khi mở lại trình duyệt.',
        },
        {
          question: 'Vì sao tôi thấy thông báo chờ phê duyệt sau khi đăng nhập?',
          answer: 'Tài khoản mới tạo cần quản trị viên phê duyệt và gán vai trò phù hợp trước khi truy cập dữ liệu phòng thí nghiệm. Hãy gửi tên hiển thị và email tài khoản của bạn cho quản trị viên để được duyệt.',
        },
        {
          question: 'Tôi dùng điện thoại thì có bị tự đăng xuất sau 30 phút không?',
          answer: 'Trên điện thoại và màn hình nhỏ, LIMS không tự đăng xuất sau 30 phút. Hãy chủ động đăng xuất sau khi dùng thiết bị mượn.',
        },
        {
          question: 'Tôi có thể dùng cả Google và mật khẩu cho cùng một tài khoản không?',
          answer: 'Có. Nếu thấy mục Liên kết tài khoản Google, nhập mật khẩu LIMS và chọn Xác nhận liên kết.',
        },
        {
          question: 'Mật khẩu LIMS có giống mật khẩu Gmail của tôi không?',
          answer: 'LIMS và Google quản lý mật khẩu riêng. Khi chọn thẻ Tài khoản, hãy nhập mật khẩu LIMS.',
        },
      ],
    },
  ],

  'FAQ-002': [
    {
      type: 'paragraph',
      text: 'Tìm thông báo bạn gặp trong bảng dưới đây và làm theo hướng dẫn tương ứng.',
    },
    {
      type: 'image',
      src: '/assets/help/help-account-approval.jpg',
      alt: 'Minh họa kiểm tra trạng thái tài khoản và quyền truy cập khi gặp lỗi đăng nhập',
      caption: 'Đối chiếu tình huống gặp phải để kiểm tra đúng tài khoản, kết nối và quyền truy cập.',
    },
    {
      type: 'heading',
      id: 'cac-loi-thuong-gap',
      text: 'Cách xử lý lỗi đăng nhập',
      level: 2,
    },
    {
      type: 'table',
      headers: ['Tình huống gặp phải', 'Nguyên nhân thường gặp', 'Cách xử lý'],
      rows: [
        [
          'Báo sai email hoặc mật khẩu',
          'Nhập nhầm mật khẩu Gmail thay vì mật khẩu LIMS, hoặc bật phím Caps Lock.',
          'Kiểm tra phím Caps Lock và mật khẩu LIMS. Nếu cần đặt lại mật khẩu, chọn “Quên mật khẩu?”.',
        ],
        [
          'Không có quyền truy cập',
          'Tài khoản của bạn chưa được cấp quyền sử dụng chức năng này.',
          'Kiểm tra xem bạn đã đăng nhập đúng tài khoản chưa. Nếu cần thêm quyền, hãy liên hệ quản trị viên.',
        ],
        [
          'Mã QR báo hết hạn hoặc không tạo được',
          'Quá 5 phút chưa quét, hoặc kết nối mạng tạm thời gián đoạn.',
          'Chọn Tạo mã mới nếu mã hết hạn. Nếu không tạo được mã, kiểm tra kết nối mạng rồi chọn Thử lại.',
        ],
        [
          'Phiên đăng nhập đã hết hạn',
          'Bạn đang dùng chế độ Máy dùng chung trên máy tính và không thao tác trong 30 phút.',
          'Đăng nhập lại để tiếp tục làm việc.',
        ],
        [
          'Hệ thống đang bảo trì',
          'Quản trị viên đang tạm khóa hệ thống để cập nhật hoặc bảo trì dữ liệu.',
          'Đọc thông báo thời gian dự kiến trên màn hình và quay lại sau khi hoàn tất bảo trì.',
        ],
      ],
    },
    {
      type: 'note',
      title: 'Cần hỗ trợ thêm từ quản trị viên',
      text: 'Khi liên hệ quản trị viên, hãy cho biết email đăng nhập, thời điểm gặp lỗi và số phiên bản ở cuối trang đăng nhập. Không gửi mật khẩu hoặc mã QR đăng nhập.',
    },
  ],
};
