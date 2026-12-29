import { Injectable, inject, signal } from '@angular/core';
import type { DriveItem } from './document-viewer.models';
import { createFolderZip, folderZipFileName } from './folder-download';
import { PublicDriveService } from './public-drive.service';

/** Progress and cancellation of one ZIP download at a time. Provided per page. */
@Injectable()
export class FolderDownloadStore {
  private readonly drive = inject(PublicDriveService);
  private controller?: AbortController;

  readonly active = signal(false);
  readonly status = signal('');
  readonly failed = signal(false);

  async start(folder: Pick<DriveItem, 'id' | 'name'>): Promise<void> {
    if (this.active()) return;
    const controller = new AbortController();
    this.controller = controller;
    this.active.set(true);
    this.failed.set(false);
    this.status.set(`Đang chuẩn bị tải thư mục ${folder.name}...`);
    try {
      const blob = await createFolderZip(folder, this.drive, controller.signal, message => this.status.set(message));
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = folderZipFileName(folder.name);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      this.status.set(`Đã tải ${link.download}`);
    } catch (error) {
      if (controller.signal.aborted) {
        this.status.set('Đã hủy tải thư mục.');
      } else {
        this.failed.set(true);
        this.status.set(error instanceof Error ? error.message : 'Không thể tải thư mục. Vui lòng thử lại.');
      }
    } finally {
      this.active.set(false);
    }
  }

  cancel(): void {
    this.controller?.abort();
  }
}
