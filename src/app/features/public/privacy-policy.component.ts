import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AppButtonComponent } from '../../shared/components/ui/button/button.component';
import { AppPageHeaderComponent } from '../../shared/components/ui/page-header/page-header.component';

@Component({
  selector: 'app-privacy-policy',
  standalone: true,
  imports: [CommonModule, RouterLink, AppButtonComponent, AppPageHeaderComponent],
  template: `
    <div class="min-h-screen w-full bg-slate-50 dark:bg-slate-900 p-4 md:p-6 transition-colors duration-300">
      <div class="relative mx-auto w-full max-w-5xl">
        <app-page-header
          class="mb-6 block shrink-0"
          title="Chính sách bảo mật và quyền riêng tư"
          subtitle="LIMS Cloud · Cổng thông tin công khai"
          icon="fa-shield-halved">
          <app-button pageHeaderActions variant="secondary" size="sm" (click)="goBack()">
            <i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Quay lại
          </app-button>
        </app-page-header>

        <!-- Privacy Card -->
        <div class="bg-white dark:bg-slate-800 shadow-soft-xl border border-slate-100 dark:border-slate-700/50 rounded-2xl p-4 sm:p-8 lg:p-10 transition-all duration-300">
          <div class="border-b border-slate-100 dark:border-slate-700/80 pb-5 sm:pb-6 mb-6 sm:mb-8">
            <h2 class="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mb-2 leading-tight">Chính sách bảo mật và quyền riêng tư</h2>
            <div class="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 font-semibold">
              <i class="fa-regular fa-clock"></i>
              <span>Cập nhật lần cuối: 08/12/2026</span>
            </div>
          </div>

          <div class="prose prose-slate dark:prose-invert max-w-none text-slate-600 dark:text-slate-300 space-y-6 text-sm sm:text-base leading-relaxed">
            <p class="mb-3"><strong>NAFIQPM6 LIMS Cloud</strong> là hệ thống quản lý thông tin phòng thí nghiệm phục vụ hoạt động nội bộ của NAFIQPM6. Chính sách này công bố các dữ liệu hệ thống xử lý, mục đích sử dụng, nơi lưu trữ, phạm vi chia sẻ và cách thực hiện quyền của người có dữ liệu cá nhân.</p>

            <div class="bg-blue-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-blue-200 dark:border-blue-800 my-6">
              <h3 class="text-base font-extrabold text-blue-950 dark:text-blue-200 mb-3">Tóm tắt quyền truy cập Google</h3>
              <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                <div><strong>Nghiệp vụ thường ngày</strong><p class="mt-1 mb-0"><code>drive.file</code> cho các tệp được cấp quyền.</p></div>
                <div><strong>Sao lưu quản trị</strong><p class="mt-1 mb-0"><code>drive</code> và quyền chỉ đọc Apps Script.</p></div>
                <div><strong>Chia sẻ tài liệu</strong><p class="mt-1 mb-0">Tệp tải lên có thể được xem bởi người có liên kết. Xem mục 3.</p></div>
              </div>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-folder-open text-blue-600" aria-hidden="true"></i> 1. Dữ liệu thu thập và mục đích xử lý
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li><strong>Tài khoản và phân quyền:</strong> mã tài khoản (UID), email hoặc tên đăng nhập nội bộ, tên hiển thị, ảnh đại diện, vai trò, quyền truy cập, thông tin xác thực và thời điểm hoạt động được dùng để đăng nhập, phê duyệt tài khoản, quản lý quyền và nhận diện người thao tác. Firebase Authentication quản lý thông tin xác thực và mật khẩu LIMS; mật khẩu này độc lập với mật khẩu Google.</li>
                <li><strong>Dữ liệu nghiệp vụ:</strong> hồ sơ mẫu, yêu cầu phân tích, kết quả kiểm nghiệm, báo cáo, hóa chất, chất chuẩn, SOP, lịch trực, thông báo và nhật ký kiểm toán được xử lý để quản lý công việc, kiểm soát chất lượng, lập báo cáo, truy vết và khôi phục dữ liệu.</li>
                <li><strong>Dữ liệu thiết bị và bảo mật:</strong> thông tin phiên đăng nhập, mã nhận thông báo đẩy, tùy chọn thiết bị và giao diện, địa chỉ IP và thông tin trình duyệt có thể được xử lý để duy trì phiên, vận hành hệ thống, phòng chống lạm dụng và hỗ trợ kỹ thuật.</li>
                <li><strong>Đăng nhập QR:</strong> phiên chờ xác thực có thời hạn 5 phút; cơ chế giới hạn tần suất sử dụng giá trị băm SHA-256 từ địa chỉ IP.</li>
                <li><strong>Camera:</strong> khi người dùng cho phép, trình quét mã sử dụng camera để giải mã QR/GS1 trên thiết bị. Chức năng quét không tải luồng ảnh hoặc video camera lên máy chủ.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-cloud-arrow-up text-blue-600" aria-hidden="true"></i> 2. Quyền truy cập và sử dụng dữ liệu Google
              </h3>
              <p class="mb-3">Tích hợp Google phục vụ lưu trữ và xem hồ sơ, tạo báo cáo và sao lưu theo chức năng người dùng lựa chọn. Các phạm vi quyền OAuth được yêu cầu gồm:</p>
              <ul class="list-disc pl-5 space-y-2">
                <li><strong>Luồng thông thường:</strong> <code>drive.file</code>, cho phép xem, tạo, sửa hoặc xóa những tệp cụ thể được cấp quyền cho ứng dụng. Phạm vi này không cấp quyền truy cập toàn bộ Drive.</li>
                <li><strong>Luồng sao lưu quản trị:</strong> <code>drive</code> cấp quyền rộng đối với Drive của tài khoản Google đã cấp phép; <code>script.projects.readonly</code> và <code>script.deployments.readonly</code> cho phép đọc mã nguồn, cấu hình dự án và thông tin triển khai Apps Script. Việc khởi tạo luồng này yêu cầu xác thực tài khoản và quyền sao lưu quản trị hợp lệ trên máy chủ, đồng thời gắn phiên trình duyệt với đúng tài khoản đã khởi tạo để kiểm kê, sao lưu, kiểm tra và khôi phục tài sản hệ thống.</li>
                <li><strong>Tài liệu công khai:</strong> ứng dụng có thể sử dụng Drive API với API key để đọc thư mục, tải hoặc xuất tài liệu Google Docs/Sheets đã được công khai.</li>
                <li><strong>Tạo báo cáo:</strong> Google Apps Script nhận dữ liệu phục vụ tạo báo cáo, thông tin người thực hiện/thẩm tra và Firebase ID Token để xác thực, truy xuất dữ liệu, điền biểu mẫu Google Docs và tạo PDF trên Google Drive.</li>
              </ul>
              <p class="mt-3 mb-0">Việc sử dụng thông tin nhận từ Google API phải tuân theo <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" class="text-blue-600 dark:text-blue-400 font-bold hover:underline">Google API Services User Data Policy</a>, bao gồm các yêu cầu Limited Use (giới hạn sử dụng). Dữ liệu Google được sử dụng cho các chức năng đã công bố; không sử dụng để quảng cáo cá nhân hóa hoặc bán dữ liệu.</p>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-users text-blue-600" aria-hidden="true"></i> 3. Phạm vi truy cập và chia sẻ dữ liệu
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li><strong>Nội bộ:</strong> dữ liệu nghiệp vụ được truy cập theo quy tắc phân quyền của hệ thống. Hồ sơ người dùng trong Firestore chỉ có thể được đọc bởi chính chủ tài khoản hoặc các tài khoản đã đăng nhập và được phê duyệt (không áp dụng cho tài khoản đang chờ duyệt) để phục vụ danh bạ, nhận diện và quản lý công việc; hồ sơ có thể gồm thông tin liên hệ, vai trò và dữ liệu kỹ thuật của tài khoản.</li>
                <li><strong>CoA và tệp tải qua chức năng Drive:</strong> trừ khi cấu hình tắt chia sẻ công khai hoặc tùy chọn tải lên chỉ định riêng tư, sau khi tải tệp lên thư mục cấu hình, ứng dụng thử cấp quyền xem cho bất kỳ ai có liên kết (không bật tìm kiếm công khai). Khi cấp quyền thành công, người có liên kết có thể xem tệp mà không cần đăng nhập LIMS, tùy chính sách Google Workspace. Không tải lên tệp không được phép chia sẻ theo hình thức này.</li>
                <li><strong>Truy xuất công khai:</strong> người biết mã truy xuất có thể mở hồ sơ nghiệp vụ đã được đưa vào tập dữ liệu truy xuất công khai, bao gồm thông tin truy vết và tên người thực hiện nếu được ghi nhận. Hệ thống chặn truy vấn liệt kê tập dữ liệu này.</li>
                <li><strong>Nhà cung cấp hạ tầng:</strong> Google (Firebase, Drive, Apps Script) và Vercel xử lý dữ liệu cần thiết để cung cấp dịch vụ. NCBI PubChem nhận tên hóa chất hoặc số CAS khi người dùng tra cứu từ trình duyệt. Các nhà cung cấp có thể xử lý thông tin kỹ thuật kết nối theo chính sách của họ.</li>
                <li>Dữ liệu chỉ được cung cấp cho bên có thẩm quyền, nhà cung cấp phục vụ chức năng đã công bố hoặc theo yêu cầu pháp luật. Các dịch vụ đám mây có thể xử lý dữ liệu ngoài Việt Nam tùy cấu hình và hạ tầng của nhà cung cấp.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-lock text-blue-600" aria-hidden="true"></i> 4. Lưu trữ, bảo mật và sao lưu
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li><strong>Firebase:</strong> Authentication lưu thông tin xác thực, Firestore lưu hồ sơ tài khoản và nghiệp vụ; Firebase Cloud Messaging sử dụng mã thiết bị để gửi thông báo.</li>
                <li><strong>Google OAuth:</strong> API backend trên Vercel trao đổi và làm mới mã truy cập với Google, có thể tải/xuất tệp theo yêu cầu. Phiên Drive thông thường và phiên sao lưu sử dụng cookie riêng, mã hóa AES-256-GCM, HttpOnly, Secure, SameSite=Lax với thời hạn tối đa 30 ngày; cookie trạng thái xác thực có thời hạn 10 phút. Luồng OAuth dự phòng có thể lưu mã truy cập và thời hạn trong sessionStorage. Sao lưu tự động có thể dùng mã làm mới được cấu hình bảo mật trên máy chủ.</li>
                <li><strong>Vercel:</strong> vận hành giao diện và API backend, có thể ghi nhật ký kỹ thuật và truy cập. Thời gian lưu phụ thuộc cấu hình dịch vụ và chính sách của nhà cung cấp.</li>
                <li><strong>Sao lưu quản trị:</strong> dữ liệu Firestore, hồ sơ Firebase Auth (có thể gồm giá trị băm và salt mật khẩu khi được cung cấp), tệp Drive và mã nguồn/thông tin triển khai Apps Script được sao lưu theo cấu hình. Các gói dữ liệu khôi phục được mã hóa AES-256-GCM; bản sao Google Workspace nguyên bản phục vụ khôi phục có thể được lưu riêng với quyền truy cập hạn chế. Sao lưu có thể chứa dữ liệu lịch sử trước thời điểm cập nhật hoặc ẩn danh hóa.</li>
                <li>Hệ thống sử dụng xác thực, phân quyền, kết nối bảo mật và cơ chế sao lưu để giảm rủi ro truy cập trái phép, mất mát hoặc sửa đổi dữ liệu.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-mobile-screen text-blue-600" aria-hidden="true"></i> 5. Cookie, bộ nhớ thiết bị và thông báo
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li>Cookie kỹ thuật phục vụ phiên Google OAuth và chống giả mạo yêu cầu xác thực.</li>
                <li>localStorage, sessionStorage và IndexedDB lưu tùy chọn giao diện, chế độ thiết bị, thông tin phiên và bộ nhớ đệm đồng bộ theo tài khoản. Service Worker hỗ trợ bộ nhớ đệm tài nguyên ứng dụng và nhận thông báo nền.</li>
                <li>Chế độ Máy dùng chung sử dụng phiên tạm và dọn dữ liệu phiên/cache theo cơ chế đăng xuất; trên máy tính, kể cả PWA trên máy tính, bộ đếm không hoạt động 30 phút có thể tự đăng xuất. Bộ đếm được tắt khi duy trì đăng nhập, trên thiết bị di động hoặc cửa sổ rộng không quá 768px. Chế độ Duy trì đăng nhập dành cho thiết bị cá nhân được bảo vệ.</li>
                <li>Người dùng có thể quản lý thông báo trên từng thiết bị trong Cài đặt tài khoản → Thông báo hoặc thu hồi quyền thông báo/camera trong trình duyệt. Thông báo nội bộ quá 7 ngày thuộc diện dọn dẹp định kỳ; thời điểm xóa thực tế phụ thuộc lần chạy tác vụ.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-user-shield text-blue-600" aria-hidden="true"></i> 6. Lưu giữ dữ liệu và quyền của người dùng
              </h3>
              <p class="mb-3">Dữ liệu được lưu giữ theo mục đích nghiệp vụ, yêu cầu truy vết, quy định lưu trữ hồ sơ và cấu hình sao lưu. Bạn có thể liên hệ quản trị viên để yêu cầu cung cấp thông tin, truy cập, chỉnh sửa, xóa, hạn chế xử lý, phản đối xử lý hoặc rút lại sự đồng ý trong trường hợp áp dụng. Các yêu cầu được xem xét theo căn cứ xử lý và nghĩa vụ lưu giữ hồ sơ theo pháp luật.</p>
              <ul class="list-disc pl-5 space-y-2">
                <li><strong>Ẩn danh hóa tài khoản:</strong> vào <strong>Cài đặt tài khoản → Quyền riêng tư</strong>, chọn <strong>Ẩn danh hóa tài khoản</strong> và xác nhận. Sau khi API báo thành công, ứng dụng xóa mã thông báo đẩy cục bộ và thực hiện đăng xuất.</li>
                <li>Email chính trong Firebase Auth và hồ sơ LIMS được thay bằng địa chỉ kỹ thuật; ảnh đại diện, cấu hình ảnh đại diện, danh sách mã nhận thông báo đẩy và quyền nghiệp vụ được loại bỏ. Tài khoản Firebase Auth bị vô hiệu hóa để chặn đăng nhập lại; hệ thống tiếp tục thu hồi phiên và gỡ phương thức đăng nhập liên kết. Nếu các bước bổ sung này thất bại, ứng dụng thông báo người dùng liên hệ quản trị viên. UID và tên hiển thị vẫn được giữ để phục vụ truy vết.</li>
                <li>Thao tác này không tự động xóa nhật ký nghiệp vụ đã ghi nhận trước đó và dữ liệu trong các bản sao lưu lịch sử đã tạo.</li>
                <li>Nếu cần xóa dữ liệu còn lưu hoặc hỗ trợ xử lý khác, hãy liên hệ quản trị viên qua email bên dưới.</li>
                <li><strong>Thu hồi quyền Google:</strong> truy cập <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" class="text-blue-600 dark:text-blue-400 font-bold hover:underline">trang quản lý quyền tài khoản Google</a>, chọn ứng dụng LIMS và thu hồi quyền truy cập. Việc thu hồi không tự xóa tài liệu đã tạo, quyền chia sẻ tệp hoặc bản sao lưu hiện có.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-file-lines text-blue-600" aria-hidden="true"></i> 7. Dữ liệu khi sử dụng công cụ AI bên ngoài
              </h3>
              <p class="mb-0">LIMS hỗ trợ tạo nội dung hướng dẫn và nhập kết quả TSV/Gemini hoặc nhận xét lịch trực do người dùng sao chép, dán. Nội dung có thể chứa tên, mã nhân sự và thống kê phân công. Khi người dùng chủ động đưa nội dung hoặc ảnh lịch trực sang công cụ AI ngoài LIMS, nhà cung cấp AI xử lý dữ liệu theo chính sách riêng. Chỉ sử dụng dữ liệu được phép chuyển giao và kiểm tra kết quả trước khi lưu vào LIMS.</p>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-envelope-open-text text-blue-600" aria-hidden="true"></i> 8. Cập nhật chính sách và liên hệ
              </h3>
              <p class="mb-0">Chính sách được cập nhật khi thay đổi tính năng hoặc yêu cầu pháp luật. Việc thực hiện quyền và nghĩa vụ bảo vệ dữ liệu cá nhân được xem xét theo pháp luật Việt Nam áp dụng, trong đó có Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15. Mọi yêu cầu về quyền riêng tư, sự cố bảo mật hoặc thông tin lưu giữ có thể gửi đến quản trị viên qua <a href="mailto:chuannafi6@gmail.com" class="text-blue-600 dark:text-blue-400 font-bold hover:underline">chuannafi6&#64;gmail.com</a>.</p>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="text-center mt-8 text-xs text-slate-400 dark:text-slate-500">
          <a routerLink="/terms-of-service" class="block mb-3 font-bold text-blue-600 dark:text-blue-400 hover:underline">Điều khoản sử dụng</a>
          &copy; {{year}} NAFIQPM6 LIMS Cloud. Bảo lưu mọi quyền.
        </div>
      </div>
    </div>
  `
})
export class PrivacyPolicyComponent {
  router = inject(Router);
  year = new Date().getFullYear();

  goBack() {
    this.router.navigate(['/']);
  }
}
