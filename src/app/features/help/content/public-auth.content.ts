import type { HelpContentBlock } from '../models/help-content-block.model';

export const PUBLIC_AUTH_ARTICLE_BODIES: Readonly<Record<string, readonly HelpContentBlock[]>> = {
  'AUTH-001': [
    {
      type: 'paragraph',
      text: 'Bạn có thể đăng nhập bằng Google, bằng tài khoản LIMS hoặc bằng cách quét mã QR trên điện thoại đã đăng nhập LIMS.',
    },
    {
      type: 'image',
      src: '/assets/help/help-hero-lims.jpg',
      alt: 'Minh họa không gian làm việc số của phòng thí nghiệm trên máy tính và điện thoại',
      caption: 'LIMS NAFIQPM6 hỗ trợ truy cập thống nhất trên cả máy tính phòng thí nghiệm và điện thoại.',
    },
    {
      type: 'heading',
      id: 'chon-thiet-bi',
      text: '1. Chọn thiết bị đăng nhập',
      level: 2,
    },
    {
      type: 'paragraph',
      text: 'Bên dưới nút đăng nhập, chọn Máy dùng chung hoặc Máy cá nhân. Lựa chọn này áp dụng cho cả ba cách đăng nhập.',
    },
    {
      type: 'table',
      headers: ['Chế độ thiết bị', 'Khi nào nên chọn', 'Sau khi đăng nhập'],
      rows: [
        [
          'Máy dùng chung (mặc định)',
          'Máy tính tại phòng thí nghiệm, khu vực nhận mẫu hoặc máy nhiều người cùng sử dụng.',
          'Trên máy tính, LIMS tự đăng xuất sau 30 phút không hoạt động.',
        ],
        [
          'Máy cá nhân',
          'Máy tính hoặc điện thoại cá nhân có mật khẩu khóa màn hình.',
          'Bạn có thể tiếp tục làm việc khi mở lại trình duyệt. Quy tắc tự đăng xuất sau 30 phút không áp dụng.',
        ],
      ],
    },
    {
      type: 'heading',
      id: 'ba-phuong-thuc',
      text: '2. Chọn một trong ba cách đăng nhập',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Google — Chọn Đăng nhập bằng Google rồi chọn tài khoản đã đăng ký với LIMS.',
        'Tài khoản — Nhập email hoặc tên đăng nhập và mật khẩu LIMS, sau đó chọn Đăng nhập.',
        'Mã QR — Chọn Hiển thị mã QR. Dùng điện thoại đã đăng nhập LIMS để quét mã và xác nhận.',
      ],
    },
    {
      type: 'warning',
      title: 'Lưu ý trên máy dùng chung',
      text: 'Khi làm xong, hãy mở trình đơn tài khoản và chọn Đăng xuất. Chỉ đóng thẻ trình duyệt có thể vẫn để tài khoản của bạn mở trên máy.',
    },
    {
      type: 'action',
      label: 'Về trang đăng nhập',
      description: 'Chọn cách đăng nhập phù hợp với bạn.',
      route: '/',
      icon: 'fa-right-to-bracket',
    },
  ],

  'AUTH-002': [
    {
      type: 'paragraph',
      text: 'Dùng tài khoản Google đã đăng ký với LIMS để đăng nhập.',
    },
    {
      type: 'heading',
      id: 'cac-buoc-google',
      text: 'Các bước thực hiện',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Mở trang đăng nhập LIMS NAFIQPM6 và đảm bảo đang ở thẻ Google.',
        'Trong mục Thiết bị đăng nhập, chọn Máy dùng chung nếu bạn sử dụng máy tại phòng thí nghiệm.',
        'Nhấn nút Đăng nhập bằng Google.',
        'Chọn tài khoản Google bạn dùng để làm việc.',
      ],
    },
    {
      type: 'note',
      title: 'Nếu LIMS yêu cầu liên kết tài khoản',
      text: 'Nhập mật khẩu LIMS hiện tại rồi chọn Xác nhận liên kết. Sau khi liên kết, bạn có thể đăng nhập bằng Google hoặc bằng mật khẩu LIMS.',
    },
    {
      type: 'warning',
      title: 'Khi dùng máy chung',
      text: 'Sau khi đăng xuất khỏi LIMS, kiểm tra xem tài khoản Google của bạn còn mở trên máy không. Nếu còn, hãy đăng xuất khỏi Google.',
    },
  ],

  'AUTH-003': [
    {
      type: 'paragraph',
      text: 'Chọn thẻ Tài khoản nếu bạn đã có mật khẩu LIMS.',
    },
    {
      type: 'image',
      src: '/assets/help/help-device-security.jpg',
      alt: 'Minh họa lựa chọn chế độ bảo mật thiết bị khi đăng nhập bằng tài khoản LIMS',
      caption: 'Chọn đúng Máy dùng chung hoặc Máy cá nhân ngay bên dưới nút Đăng nhập.',
    },
    {
      type: 'heading',
      id: 'cac-buoc-tai-khoan',
      text: 'Các bước thực hiện',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Trên màn hình đăng nhập, chuyển từ thẻ Google sang thẻ Tài khoản.',
        'Nhập địa chỉ email đầy đủ hoặc tên đăng nhập nội bộ. Với tên đăng nhập nội bộ, bạn không cần nhập phần @lims.com.',
        'Nhập mật khẩu LIMS của bạn. Có thể nhấn biểu tượng con mắt ở cuối ô để kiểm tra ký tự đã nhập.',
        'Kiểm tra lựa chọn Máy dùng chung hoặc Máy cá nhân phía dưới, sau đó nhấn Đăng nhập hoặc phím Enter.',
      ],
    },
    {
      type: 'tip',
      text: 'Nếu quên mật khẩu LIMS, chọn “Quên mật khẩu?” phía trên ô mật khẩu.',
    },
  ],

  'AUTH-004': [
    {
      type: 'paragraph',
      text: 'Đăng nhập bằng mã QR giúp bạn vào LIMS trên máy tính phòng thí nghiệm nhanh chóng mà không cần nhập mật khẩu trực tiếp trên bàn phím dùng chung.',
    },
    {
      type: 'image',
      src: '/assets/help/help-qr-login.jpg',
      alt: 'Minh họa quét mã QR trên màn hình máy tính bằng điện thoại đã đăng nhập LIMS',
      caption: 'Mở mã QR trên máy tính, quét bằng điện thoại đã đăng nhập LIMS rồi chọn “Đồng ý và đăng nhập”.',
    },
    {
      type: 'heading',
      id: 'dieu-kien-qr',
      text: 'Điều kiện sử dụng',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Điện thoại của bạn đã đăng nhập sẵn vào tài khoản LIMS NAFIQPM6.',
        'Điện thoại đã cấp quyền camera cho trình duyệt hoặc ứng dụng LIMS.',
      ],
    },
    {
      type: 'heading',
      id: 'cac-buoc-qr',
      text: 'Các bước thực hiện',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Trên máy tính, mở trang đăng nhập LIMS. Chọn Máy dùng chung nếu có nhiều người sử dụng máy.',
        'Ở khung Đăng nhập bằng mã QR, nhấn Hiển thị mã QR.',
        'Trên điện thoại đã đăng nhập LIMS, vào Trang Chủ, chọn Quét mã và hướng camera vào mã QR trên máy tính.',
        'Trên điện thoại, kiểm tra tên và email trong mục “Đăng nhập máy tính?”. Nếu đúng tài khoản, chọn “Đồng ý và đăng nhập”.',
      ],
    },
    {
      type: 'note',
      title: 'Thời hạn mã QR',
      text: 'Mã QR có hiệu lực tối đa 5 phút. Khi mã hết hạn, chọn Tạo mã mới trên máy tính rồi quét lại.',
    },
    {
      type: 'warning',
      title: 'Cảnh báo an toàn',
      text: 'Chỉ xác nhận khi bạn đang đăng nhập trên chính máy tính trước mặt. Bỏ qua mã do người khác gửi.',
    },
  ],

  'AUTH-005': [
    {
      type: 'paragraph',
      text: 'Lựa chọn đúng loại thiết bị giúp bảo vệ dữ liệu kiểm nghiệm và ngăn nguy cơ người dùng ca sau mở nhầm tài khoản của bạn.',
    },
    {
      type: 'image',
      src: '/assets/help/help-device-security.jpg',
      alt: 'Minh họa so sánh chế độ Máy dùng chung có tự đăng xuất sau 30 phút và Máy cá nhân duy trì đăng nhập',
      caption: 'Trái: Máy dùng chung tại phòng thí nghiệm (tự đăng xuất sau 30 phút). Phải: Máy cá nhân được bảo vệ bằng mật khẩu riêng.',
    },
    {
      type: 'heading',
      id: 'so-sanh-hai-che-do',
      text: 'So sánh Máy dùng chung và Máy cá nhân',
      level: 2,
    },
    {
      type: 'table',
      headers: ['Tiêu chí', 'Máy dùng chung', 'Máy cá nhân'],
      rows: [
        ['Mặc định hệ thống', 'Có (được chọn sẵn)', 'Không'],
        ['Đóng và mở lại trình duyệt', 'Cần đăng nhập lại', 'Duy trì phiên đăng nhập'],
        ['Tự đăng xuất sau 30 phút không thao tác (máy tính)', 'Có áp dụng', 'Không áp dụng'],
        ['Trên điện thoại hoặc màn hình nhỏ', 'Chủ động đăng xuất sau khi sử dụng', 'Duy trì đăng nhập'],
        ['Khi nào nên chọn?', 'Khi có nhiều người dùng cùng thiết bị', 'Khi chỉ bạn sử dụng thiết bị'],
      ],
    },
    {
      type: 'heading',
      id: 'khi-chuyen-the-dang-nhap',
      text: 'Khi đổi cách đăng nhập',
      level: 2,
    },
    {
      type: 'paragraph',
      text: 'LIMS giữ nguyên lựa chọn thiết bị khi bạn chuyển giữa Google, Tài khoản và Mã QR.',
    },
    {
      type: 'tip',
      text: 'Chọn biểu tượng thông tin bên cạnh mục Thiết bị đăng nhập để xem lại hướng dẫn.',
    },
  ],

  'AUTH-006': [
    {
      type: 'paragraph',
      text: 'Nếu có thể truy cập hộp thư đã đăng ký, bạn có thể đặt lại mật khẩu LIMS qua email.',
    },
    {
      type: 'image',
      src: '/assets/help/help-password-recovery.jpg',
      alt: 'Minh họa quy trình khôi phục mật khẩu từ yêu cầu đặt lại, nhận thư điện tử đến xác nhận hoàn tất',
      caption: 'Gửi yêu cầu đặt lại mật khẩu, mở liên kết trong hộp thư đã đăng ký và tạo mật khẩu mới.',
    },
    {
      type: 'heading',
      id: 'cac-buoc-khoi-phuc',
      text: 'Các bước đặt lại mật khẩu',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Trên màn hình đăng nhập, chọn thẻ Tài khoản.',
        'Chọn “Quên mật khẩu?” phía trên ô mật khẩu.',
        'Nhập email đã đăng ký với LIMS rồi chọn Gửi liên kết đặt lại.',
        'Kiểm tra hộp thư đến và thư rác. Mở liên kết trong email để tạo mật khẩu mới.',
        'Quay lại trang đăng nhập LIMS và đăng nhập bằng mật khẩu mới.',
      ],
    },
    {
      type: 'note',
      title: 'Nếu không nhận được email',
      text: 'Nếu tên đăng nhập nội bộ không có hộp thư hoặc bạn không còn truy cập được email đã đăng ký, hãy liên hệ quản trị viên LIMS.',
    },
  ],

  'AUTH-007': [
    {
      type: 'paragraph',
      text: 'Khi bạn đăng nhập bằng Google với email đã đăng ký trên LIMS, hệ thống có thể yêu cầu xác nhận liên kết.',
    },
    {
      type: 'heading',
      id: 'cac-buoc-lien-ket',
      text: 'Các bước xác nhận liên kết',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Trong thẻ Google, kiểm tra địa chỉ email ở mục Liên kết tài khoản Google.',
        'Nhập mật khẩu LIMS của tài khoản có địa chỉ email đó.',
        'Nhấn Xác nhận liên kết.',
      ],
    },
    {
      type: 'tip',
      text: 'Sau khi liên kết, bạn có thể dùng Google hoặc mật khẩu LIMS để truy cập cùng một hồ sơ.',
    },
  ],
};
