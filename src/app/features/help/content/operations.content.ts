import type { HelpContentBlock } from '../models/help-content-block.model';

export const OPERATIONS_ARTICLE_BODIES: Readonly<Record<string, readonly HelpContentBlock[]>> = {
  'OPS-001': [
    {
      type: 'paragraph',
      text: 'Khi lập mẻ phân tích, bạn có thể xem lượng hóa chất và vật tư dự kiến cần dùng theo số mẫu và quy trình phân tích (SOP).',
    },
    {
      type: 'image',
      src: '/assets/help/help-lab-results-sop.jpg',
      alt: 'Minh họa chuẩn bị mẫu, lập mẻ phân tích và kiểm tra vật tư theo quy trình SOP',
      caption: 'Lập mẻ phân tích giúp đối chiếu nhanh số lượng mẫu và dự toán vật tư trước khi thực hiện.',
    },
    {
      type: 'note',
      title: 'Quyền truy cập',
      text: 'Bạn cần được cấp quyền vận hành mẻ. Trước khi xác nhận, hãy kiểm tra số lượng vì thao tác chạy mẻ có thể làm thay đổi tồn kho.',
    },
    {
      type: 'heading',
      id: 'quy-trinh-lap-me',
      text: 'Các bước lập mẻ cơ bản',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Vào Vận hành → Lập Mẻ Phân Tích.',
        'Chọn SOP phân tích phù hợp và nhập thông tin mẻ (nhóm mẫu, số lượng mẫu và các tùy chọn theo SOP).',
        'Kiểm tra bảng dự toán hóa chất, vật tư và trạng thái tồn kho hiển thị trên màn hình.',
        'Rà soát lại số lượng mẫu và thông tin cần in phiếu trước khi xác nhận lập mẻ.',
      ],
    },
    {
      type: 'tip',
      text: 'Để ước tính vật tư mà chưa lập mẻ, nhấn Ctrl+K rồi tìm SOP cần xem.',
    },
    {
      type: 'action',
      label: 'Mở màn hình lập mẻ',
      description: 'Đi tới màn hình lập mẻ mới.',
      route: '/smart-batch',
      icon: 'fa-layer-group',
    },
  ],

  'OPS-002': [
    {
      type: 'paragraph',
      text: 'Trong mục Kết Quả Phân Tích, bạn có thể tìm mẻ đang thực hiện, nhập số liệu và kiểm tra kết quả.',
    },
    {
      type: 'image',
      src: '/assets/help/help-lab-results-sop.jpg',
      alt: 'Minh họa nhập kết quả phân tích và kiểm soát chất lượng trên biểu mẫu SOP',
      caption: 'Nhập số liệu theo mẫu và chỉ tiêu, kiểm tra cảnh báo kiểm soát chất lượng (QC) rồi lưu nháp hoặc hoàn tất mẻ.',
    },
    {
      type: 'note',
      title: 'Khi cần tra cứu quy trình chuyên môn',
      text: 'Bài này hướng dẫn cách nhập dữ liệu trên LIMS. Hãy xem bản SOP đang có hiệu lực của phòng thí nghiệm để biết yêu cầu chuyên môn.',
    },
    {
      type: 'heading',
      id: 'quy-trinh-nhap-ket-qua',
      text: 'Quy trình thao tác nhập kết quả',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Vào Vận hành → Kết Quả Phân Tích. Chọn ngày hoặc tìm theo mã mẻ.',
        'Chọn mẻ cần nhập kết quả.',
        'Chọn mẫu và chỉ tiêu, sau đó nhập số liệu vào các ô tương ứng.',
        'Kiểm tra các cảnh báo kiểm soát dữ liệu và thông tin kiểm soát chất lượng (QC) trước khi lưu.',
        'Chọn Lưu nháp nếu cần tiếp tục nhập sau. Kiểm tra lại số liệu trước khi hoàn tất mẻ.',
      ],
    },
    {
      type: 'warning',
      title: 'Tránh mất dữ liệu',
      text: 'Bạn có thể chọn dấu hỏi trên thanh tiêu đề để đọc hướng dẫn ngay bên cạnh biểu mẫu. Hãy lưu nháp trước khi chuyển sang màn hình khác.',
    },
    {
      type: 'faq',
      items: [
        {
          question: 'Vì sao tôi mở mẻ nhưng không thể chỉnh sửa hoặc lưu?',
          answer: 'Kiểm tra xem mẻ đã hoàn thành hay đang có người khác chỉnh sửa. Nếu bạn chỉ có quyền xem, hãy liên hệ người quản lý.',
        },
        {
          question: 'Vì sao không thấy mẻ tôi cần tìm trong danh sách?',
          answer: 'Kiểm tra bộ lọc khoảng ngày hoặc thẻ trạng thái ở đầu trang Kết Quả Phân Tích, sau đó mở rộng khoảng ngày tìm kiếm.',
        },
      ],
    },
    {
      type: 'action',
      label: 'Mở danh sách mẻ',
      description: 'Chọn mẻ cần nhập kết quả.',
      route: '/results',
      icon: 'fa-square-poll-vertical',
    },
  ],

  'OPS-003': [
    {
      type: 'paragraph',
      text: 'Dùng mục Tra cứu kết quả để xem lại mẻ đã hoàn thành và phiếu đã phát hành. Bạn không thể sửa số liệu tại đây.',
    },
    {
      type: 'image',
      src: '/assets/help/help-results-entry-vs-view.jpg',
      alt: 'Biểu mẫu đang nhập số liệu bên trái và phiếu kết quả đã hoàn thành kèm kính lúp bên phải',
      caption: 'Bạn có thể nhập và lưu số liệu tại Kết Quả Phân Tích. Để xem lại các mẻ đã hoàn thành, hãy sử dụng Tra cứu kết quả.',
    },
    {
      type: 'heading',
      id: 'cach-tra-cuu',
      text: 'Cách lọc và mở phiếu kết quả',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Vào Tổng quan → Tra cứu kết quả.',
        'Chọn khoảng ngày phù hợp và nhập từ khóa (mã mẫu, mã mẻ, chỉ tiêu hoặc SOP) để thu hẹp danh sách.',
        'Chọn mẻ để xem chi tiết. Nếu đã có phiếu phát hành, chọn liên kết đến phiếu.',
      ],
    },
    {
      type: 'action',
      label: 'Mở Tra cứu kết quả',
      description: 'Tìm kiếm mẻ hoàn thành và phiếu kết quả đã phát hành.',
      route: '/result-explorer',
      icon: 'fa-magnifying-glass',
    },
  ],

  'OPS-004': [
    {
      type: 'paragraph',
      text: 'Dùng mã truy xuất để xem lịch sử và các thông tin liên quan đến hồ sơ.',
    },
    {
      type: 'image',
      src: '/assets/help/help-traceability.jpg',
      alt: 'Minh họa chuỗi truy xuất nguồn gốc từ mẫu tiếp nhận, hồ sơ, mẻ phân tích đến báo cáo hoàn chỉnh',
      caption: 'Tra cứu mã truy xuất để theo dõi lịch sử hoạt động và mối liên kết xuyên suốt hồ sơ LIMS.',
    },
    {
      type: 'heading',
      id: 'cach-truy-xuat',
      text: 'Hai cách mở hồ sơ truy xuất',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Nhấn Ctrl+K, nhập mã truy xuất rồi chọn hồ sơ tương ứng.',
        'Nếu đã thêm lối tắt Truy Xuất Nguồn Gốc trên Trang Chủ, chọn lối tắt đó và nhập mã cần tra cứu.',
      ],
    },
    {
      type: 'action',
      label: 'Mở Truy Xuất Nguồn Gốc',
      description: 'Tra cứu mã truy xuất hồ sơ LIMS.',
      route: '/traceability',
      icon: 'fa-route',
    },
  ],

  'OPS-005': [
    {
      type: 'paragraph',
      text: 'Dùng mục Chuẩn bị dung dịch để xem kết quả tính theo thông tin bạn nhập.',
    },
    {
      type: 'heading',
      id: 'cac-buoc-pha-che',
      text: 'Thao tác tính pha chế nhanh',
      level: 2,
    },
    {
      type: 'steps',
      items: [
        'Vào Vận hành → Chuẩn bị dung dịch.',
        'Tìm tên chất hoặc chọn chế độ tính pha chế phù hợp (pha từ chất rắn, pha loãng dung dịch gốc hoặc chọn công thức có sẵn).',
        'Nhập nồng độ mong muốn, thể tích cần pha và các thông số độ tinh khiết/khối lượng riêng nếu có.',
        'Đọc kết quả khối lượng cần cân hoặc thể tích cần hút hiển thị trực tiếp và kiểm tra lại đơn vị trước khi thao tác thực tế.',
      ],
    },
    {
      type: 'note',
      text: 'Nếu có quyền xem công thức, mở Thư Viện Công Thức trong phần cài đặt để tra cứu. Quyền chỉnh sửa được cấp riêng.',
    },
    {
      type: 'action',
      label: 'Mở Chuẩn bị dung dịch',
      description: 'Tính nhanh lượng cần cân hoặc hút khi pha dung dịch.',
      route: '/prep',
      icon: 'fa-flask-vial',
    },
  ],

  'OPS-006': [
    {
      type: 'paragraph',
      text: 'Chọn chức năng phù hợp với công việc của bạn. Các mục có thể khác nhau tùy quyền được cấp.',
    },
    {
      type: 'image',
      src: '/assets/help/help-document-sop.jpg',
      alt: 'Minh họa thư viện tài liệu SOP có phiên bản được phê duyệt và lịch sử cập nhật',
      caption: 'Hướng dẫn trên LIMS hỗ trợ thao tác phần mềm; yêu cầu kỹ thuật luôn tuân theo bản SOP đang có hiệu lực.',
    },
    {
      type: 'heading',
      id: 'phan-biet-tai-lieu',
      text: 'Khi nào cần xem tài liệu SOP?',
      level: 2,
    },
    {
      type: 'table',
      headers: ['Loại tài liệu', 'Mục đích', 'Nơi quản lý'],
      rows: [
        ['Hướng dẫn sử dụng phần mềm', 'Cách tìm và sử dụng các chức năng của LIMS.', 'Trung tâm hướng dẫn.'],
        ['Tài liệu SOP được kiểm soát', 'Quy trình và yêu cầu chuyên môn của phòng thí nghiệm.', 'Nơi lưu bản SOP đã được phòng thí nghiệm phê duyệt.'],
      ],
    },
    {
      type: 'heading',
      id: 'theo-doi-mau-ngay',
      text: 'Chọn chức năng cần dùng',
      level: 2,
    },
    {
      type: 'list',
      items: [
        'Vận Hành SOP — Nhấn Ctrl+K rồi tìm tên SOP để xem thông tin tính toán vật tư.',
        'Theo Dõi Mẫu Ngày — Chọn ngày để xem danh sách mẻ và kiểm tra phiếu theo dõi trước khi in.',
        'Trình Soạn SOP — Nếu được cấp quyền biên soạn, vào Quản trị → Trình Soạn SOP.',
      ],
    },
  ],
};
