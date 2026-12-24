export interface LabelCodeSpec {
  format: string;
  width: number;
  height: number;
  gs1Domain: string;
  gs1Gtin: string;
}

/**
 * Bar/QR code images shared by the preview and every copy of a print run. The
 * settings are passed in with the text, so an image is always stored under the
 * settings it was drawn with, even when they change while it is being drawn.
 */
export class LabelCodeImages {
  private readonly images = new Map<string, string>();
  private readonly pending = new Map<string, Promise<string>>();

  constructor(
    private readonly draw: (text: string, spec: LabelCodeSpec) => Promise<string>,
    private readonly onReady: () => void = () => undefined,
    private readonly maxImages = 300,
  ) {}

  private key(text: string, spec: LabelCodeSpec): string {
    return JSON.stringify([text, spec.format, spec.width, spec.height, spec.gs1Domain, spec.gs1Gtin]);
  }

  cached(text: string, spec: LabelCodeSpec): string | undefined {
    return this.images.get(this.key(text, spec));
  }

  load(text: string, spec: LabelCodeSpec): Promise<string> {
    const key = this.key(text, spec);
    const ready = this.images.get(key);
    if (ready) return Promise.resolve(ready);
    let work = this.pending.get(key);
    if (!work) {
      work = this.draw(text, { ...spec }).then(image => {
        if (!image) throw new Error(`Không tạo được mã cho nhãn "${text}".`);
        this.images.set(key, image);
        if (this.images.size > this.maxImages) this.images.delete(this.images.keys().next().value!);
        this.onReady();
        return image;
      }).finally(() => this.pending.delete(key));
      this.pending.set(key, work);
    }
    return work;
  }
}
