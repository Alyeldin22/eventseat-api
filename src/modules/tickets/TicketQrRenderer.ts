import QRCode from 'qrcode';

/** Turns a ticket's QR payload into an image the client can show as-is. */
export interface TicketQrRenderer {
  toDataUrl(payload: string): Promise<string>;
}

/**
 * PNG data URL via `qrcode`. Error correction level M survives a cracked
 * phone screen or a smudged print-out, while keeping the code small.
 */
export class QrCodeRenderer implements TicketQrRenderer {
  constructor(private readonly widthPx = 320) {}

  toDataUrl(payload: string): Promise<string> {
    return QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: this.widthPx,
      type: 'image/png',
    });
  }
}
