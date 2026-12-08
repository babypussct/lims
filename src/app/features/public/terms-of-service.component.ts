import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AppButtonComponent } from '../../shared/components/ui/button/button.component';
import { AppPageHeaderComponent } from '../../shared/components/ui/page-header/page-header.component';

@Component({
  selector: 'app-terms-of-service',
  standalone: true,
  imports: [CommonModule, RouterLink, AppButtonComponent, AppPageHeaderComponent],
  template: `
    <div class="min-h-screen w-full bg-slate-50 dark:bg-slate-900 p-4 md:p-6 transition-colors duration-300">
      <div class="relative mx-auto w-full max-w-5xl">
        <app-page-header
          class="mb-6 block shrink-0"
          title="Điều khoản sử dụng"
          subtitle="LIMS Cloud · Cổng thông tin công khai"
          icon="fa-file-contract">
          <app-button pageHeaderActions variant="secondary" size="sm" (click)="goBack()">
            <i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Quay lại
          </app-button>
        </app-page-header>

        <!-- Terms Card -->
        <div class="bg-white dark:bg-slate-800 shadow-soft-xl border border-slate-100 dark:border-slate-700/50 rounded-2xl p-4 sm:p-8 lg:p-10 transition-all duration-300">
          <div class="border-b border-slate-100 dark:border-slate-700/80 pb-5 sm:pb-6 mb-6 sm:mb-8">
            <h2 class="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mb-2 leading-tight">Điều khoản sử dụng</h2>
            <div class="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 font-semibold">
              <i class="fa-regular fa-clock"></i>
              <span>Cập nhật lần cuối: 08/12/2026</span>
            </div>
          </div>

          <div class="prose prose-slate dark:prose-invert max-w-none text-slate-600 dark:text-slate-300 space-y-6 text-sm sm:text-base leading-relaxed">
            <p class="mb-3"><strong>NAFIQPM6 LIMS Cloud</strong> phục vụ quản lý thông tin phòng thí nghiệm nội bộ của NAFIQPM6. Người sử dụng cần tuân thủ điều khoản này, quy trình chuyên môn, quy định bảo mật của đơn vị và pháp luật áp dụng. Cổng truy xuất công khai và tài liệu được công bố chỉ được sử dụng đúng mục đích cho phép.</p>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-user-shield text-blue-600" aria-hidden="true"></i> 1. Tài khoản, phân quyền và bảo mật
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li>Tài khoản nghiệp vụ cần được quản trị viên phê duyệt và cấp quyền phù hợp vai trò. Người dùng chỉ được thực hiện công việc trong phạm vi được giao.</li>
                <li>Hệ thống hỗ trợ đăng nhập Google, email/tên đăng nhập nội bộ với mật khẩu LIMS và đăng nhập QR. Tài khoản Google có thể phải thiết lập mật khẩu LIMS riêng theo yêu cầu hệ thống.</li>
                <li>Bảo vệ mật khẩu, mã QR và phiên đăng nhập; không chia sẻ tài khoản. Chọn Máy dùng chung khi sử dụng máy phòng thí nghiệm dùng chung, đăng xuất khi rời máy và chỉ chọn Duy trì đăng nhập trên thiết bị cá nhân được bảo vệ.</li>
                <li>Hoạt động được ghi nhận theo tài khoản thực hiện để phục vụ kiểm toán. Báo ngay cho quản trị viên nếu nghi ngờ tài khoản bị sử dụng trái phép.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-cloud-arrow-up text-blue-600" aria-hidden="true"></i> 2. Sử dụng Google Drive và các dịch vụ liên kết
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li>Luồng thông thường yêu cầu quyền <code>drive.file</code> đối với tệp được cấp quyền cho ứng dụng. Luồng sao lưu quản trị yêu cầu xác thực quyền sao lưu hợp lệ và quyền <code>drive</code> rộng hơn cùng các quyền Apps Script chỉ đọc <code>script.projects.readonly</code> và <code>script.deployments.readonly</code> để phục vụ sao lưu và khôi phục.</li>
                <li>Khi tải CoA hoặc tệp qua chức năng tải lên Drive (mặc định chia sẻ liên kết trừ khi tắt trong cấu hình), hệ thống thử cấp quyền xem cho bất kỳ ai có liên kết mà không bật tìm kiếm công khai. Chỉ tải lên tài liệu được phép chia sẻ theo cơ chế này; không chuyển tiếp liên kết hoặc mã truy xuất cho người không được phép.</li>
                <li>Không tự ý di chuyển, xóa, thay đổi nội dung hoặc quyền chia sẻ tệp phục vụ lưu trữ hồ sơ. Có thể thu hồi quyền OAuth trong tài khoản Google; việc thu hồi có thể làm gián đoạn tính năng tương ứng.</li>
                <li>Hệ thống sử dụng Firebase, Google Drive, Google Apps Script, Vercel và NCBI PubChem. Phạm vi xử lý dữ liệu được mô tả trong Chính sách bảo mật và quyền riêng tư.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-clipboard-check text-blue-600" aria-hidden="true"></i> 3. Tính toàn vẹn dữ liệu và trách nhiệm nghiệp vụ
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li>Nhập và kiểm tra dữ liệu trung thực, chính xác; tuân thủ SOP, quy trình thẩm tra, phê duyệt và phát hành báo cáo. Người được phân quyền chịu trách nhiệm kiểm tra kết quả trước khi xác nhận hoặc xuất báo cáo PDF.</li>
                <li>Không sửa, xóa hoặc che giấu hồ sơ, kết quả hoặc nhật ký kiểm toán trái với quy trình quản lý hồ sơ của đơn vị. Mọi điều chỉnh cần thực hiện qua chức năng và thẩm quyền phù hợp.</li>
                <li>Bảo mật dữ liệu mẫu, khách hàng, nhân sự và tài liệu nội bộ. Không đưa dữ liệu sang công cụ AI bên ngoài (bao gồm Gemini) nếu chưa được phép; kiểm tra nội dung AI hoặc TSV trước khi nhập và không sử dụng nội dung chưa kiểm chứng làm căn cứ phát hành kết quả.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-ban text-blue-600" aria-hidden="true"></i> 4. Hành vi bị cấm
              </h3>
              <ul class="list-disc pl-5 space-y-2">
                <li>Tải tệp chứa mã độc, gây gián đoạn hệ thống hoặc lạm dụng chức năng truy xuất công khai.</li>
                <li>Truy cập trái phép, vượt quyền, giả mạo người dùng hoặc can thiệp vào dữ liệu và cơ chế kiểm toán.</li>
                <li>Sử dụng hoặc tiết lộ dữ liệu sai mục đích, trái quy định nội bộ hoặc pháp luật.</li>
              </ul>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-triangle-exclamation text-blue-600" aria-hidden="true"></i> 5. Gián đoạn dịch vụ và xử lý sự cố
              </h3>
              <p class="mb-0">Hệ thống phụ thuộc vào kết nối mạng và dịch vụ đám mây. Sự cố nhà cung cấp, thay đổi quyền truy cập hoặc thao tác tệp ngoài LIMS có thể ảnh hưởng đến khả năng truy cập, đồng bộ và phát hành báo cáo. Khi phát hiện sai lệch, mất dữ liệu hoặc sự cố bảo mật, người dùng cần báo quản trị viên để xác minh và xử lý. Trách nhiệm của các bên được xác định theo quy định nội bộ và pháp luật áp dụng.</p>
            </div>

            <div class="bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 my-6">
              <h3 class="text-lg font-extrabold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                <i class="fa-solid fa-envelope-open-text text-blue-600" aria-hidden="true"></i> 6. Quyền riêng tư, thay đổi điều khoản và liên hệ
              </h3>
              <p class="mb-3">Người dùng có thể xem Chính sách bảo mật và quyền riêng tư, quản lý quyền Google và thực hiện ẩn danh hóa tài khoản tại Cài đặt tài khoản → Quyền riêng tư. Thao tác ẩn danh hóa vô hiệu hóa tài khoản, loại bỏ quyền nghiệp vụ và thực hiện thu hồi phiên, gỡ liên kết đăng nhập. Người dùng cần liên hệ quản trị viên nếu ứng dụng thông báo các bước bổ sung chưa hoàn tất. Mã tài khoản, tên hiển thị và nhật ký nghiệp vụ được giữ để phục vụ truy vết.</p>
              <p class="mb-0">Điều khoản được cập nhật khi cần thiết để phù hợp với thay đổi chức năng, quy trình hoặc pháp luật. Mọi thắc mắc về việc sử dụng hệ thống có thể gửi đến quản trị viên qua <a href="mailto:chuannafi6@gmail.com" class="text-blue-600 dark:text-blue-400 font-bold hover:underline">chuannafi6&#64;gmail.com</a>.</p>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="text-center mt-8 text-xs text-slate-400 dark:text-slate-500">
          <a routerLink="/privacy-policy" class="block mb-3 font-bold text-blue-600 dark:text-blue-400 hover:underline">Chính sách bảo mật và quyền riêng tư</a>
          &copy; {{year}} NAFIQPM6 LIMS Cloud. Bảo lưu mọi quyền.
        </div>
      </div>
    </div>
  `
})
export class TermsOfServiceComponent {
  router = inject(Router);
  year = new Date().getFullYear();

  goBack() {
    this.router.navigate(['/']);
  }
}
