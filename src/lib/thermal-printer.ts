
/** Wrap text to a measured printable width, including identifiers with no spaces. */
export function wrapThermalText(value: string, maxWidth: number, measureText: (text: string) => number): string[] {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) throw new Error("Largeur d’impression invalide.");
  const lines: string[] = [];
  let line = "";
  const pushWord = (word: string) => {
    let remaining = Array.from(word);
    while (remaining.length) {
      const candidate = line ? `${line} ${remaining.join("")}` : remaining.join("");
      if (measureText(candidate) <= maxWidth) {
        line = candidate;
        return;
      }
      if (line) {
        lines.push(line);
        line = "";
        continue;
      }
      let chunk = "";
      while (remaining.length) {
        const next = chunk + remaining[0];
        if (chunk && measureText(next) > maxWidth) break;
        chunk = next;
        remaining = remaining.slice(1);
      }
      if (!chunk) chunk = remaining.shift() ?? "";
      lines.push(chunk);
    }
  };
  for (const word of value.trim().split(/\s+/).filter(Boolean)) {
    if (!line) {
      pushWord(word);
      continue;
    }
    if (measureText(`${line} ${word}`) <= maxWidth) {
      line = `${line} ${word}`;
    } else {
      lines.push(line);
      line = "";
      pushWord(word);
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export interface ThermalRasterFrame {
  width: number;
  height: number;
  /** RGBA pixels, row-major, four bytes per pixel. */
  data: Uint8ClampedArray;
}

export interface ThermalPrintOptions {
  cut?: boolean;
  feedLines?: number;
  threshold?: number;
  initialize?: boolean;
}

/** Convert a rendered page to the ESC/POS GS v 0 monochrome raster command. */
export function encodeThermalRaster(frame: ThermalRasterFrame, options: ThermalPrintOptions = {}): Uint8Array {
  const { width, height, data } = frame;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 832 || height > 65535) {
    throw new Error("Dimensions d’image incompatibles avec l’impression thermique.");
  }
  if (data.length !== width * height * 4) throw new Error("Données de pixels incomplètes.");
  const widthBytes = Math.ceil(width / 8);
  const raster = new Uint8Array(widthBytes * height);
  const threshold = options.threshold ?? 170;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const alpha = data[offset + 3] / 255;
      const luminance = (data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114) * alpha + 255 * (1 - alpha);
      if (luminance < threshold) raster[y * widthBytes + Math.floor(x / 8)] |= 0x80 >> (x % 8);
    }
  }
  const header = new Uint8Array([
    ...(options.initialize === false ? [] : [0x1b, 0x40]), // ESC @: initialise once per receipt
    0x1d, 0x76, 0x30, 0x00, // GS v 0: raster bit image
    widthBytes & 0xff, (widthBytes >> 8) & 0xff,
    height & 0xff, (height >> 8) & 0xff,
  ]);
  const feed = new Uint8Array([0x1b, 0x64, Math.min(10, Math.max(0, options.feedLines ?? 3))]);
  const cut = options.cut === false ? new Uint8Array() : new Uint8Array([0x1d, 0x56, 0x42, 0x00]);
  const result = new Uint8Array(header.length + raster.length + feed.length + cut.length);
  result.set(header, 0);
  result.set(raster, header.length);
  result.set(feed, header.length + raster.length);
  result.set(cut, header.length + raster.length + feed.length);
  return result;
}

interface UsbEndpointLike { endpointNumber: number; direction: string; type: string }
interface UsbAlternateLike { interfaceClass: number; endpoints: UsbEndpointLike[] }
interface UsbInterfaceLike { interfaceNumber: number; alternates: UsbAlternateLike[] }
interface UsbConfigurationLike { interfaces: UsbInterfaceLike[] }

/** Select a writable bulk endpoint, preferring the standard USB printer class. */
export function findThermalUsbEndpoint(configuration: UsbConfigurationLike | undefined): { interfaceNumber: number; endpointNumber: number } | null {
  if (!configuration) return null;
  const candidates = configuration.interfaces.flatMap((item) => item.alternates.map((alternate) => ({ item, alternate })));
  candidates.sort((a, b) => Number(b.alternate.interfaceClass === 7) - Number(a.alternate.interfaceClass === 7));
  for (const candidate of candidates) {
    const endpoint = candidate.alternate.endpoints.find((entry) => entry.direction === "out" && entry.type === "bulk");
    if (endpoint) return { interfaceNumber: candidate.item.interfaceNumber, endpointNumber: endpoint.endpointNumber };
  }
  return null;
}

export interface ThermalUsbDevice {
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration?: UsbConfigurationLike;
  open(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  close(): Promise<void>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<{ status: string; bytesWritten?: number }>;
}

interface UsbApiLike {
  requestDevice(options: { filters: Array<{ classCode?: number }> }): Promise<ThermalUsbDevice>;
  getDevices?(): Promise<ThermalUsbDevice[]>;
}

export interface ConnectedThermalUsbPrinter {
  transport: "usb";
  device: ThermalUsbDevice;
  interfaceNumber: number;
  endpointNumber: number;
  name: string;
}

interface ThermalSerialWriterLike {
  write(data: Uint8Array): Promise<void>;
  releaseLock(): void;
}
export interface ThermalSerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable?: { getWriter(): ThermalSerialWriterLike };
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}
interface SerialApiLike {
  requestPort(): Promise<ThermalSerialPortLike>;
  getPorts?(): Promise<ThermalSerialPortLike[]>;
}
export interface ConnectedThermalSerialPrinter {
  transport: "serial";
  port: ThermalSerialPortLike;
  name: string;
}
export type ConnectedThermalPrinter = ConnectedThermalUsbPrinter | ConnectedThermalSerialPrinter;

/** List only USB devices that the user has already authorized for this origin. */
export async function listAuthorizedThermalUsbDevices(): Promise<ThermalUsbDevice[]> {
  const usb = (navigator as Navigator & { usb?: UsbApiLike }).usb;
  if (!usb?.getDevices) {
    throw new Error("La recherche des imprimantes déjà autorisées n’est pas disponible dans ce navigateur.");
  }
  return usb.getDevices();
}

/** Open and claim a previously authorized USB device selected by the user. */
export async function connectThermalUsbDevice(device: ThermalUsbDevice): Promise<ConnectedThermalUsbPrinter> {
  try {
    if (!device.opened) await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    const endpoint = findThermalUsbEndpoint(device.configuration);
    if (!endpoint) {
      throw new Error("Cette imprimante n’expose pas de sortie USB bulk compatible. Essayez l’impression système ou un port série pris en charge.");
    }
    await device.claimInterface(endpoint.interfaceNumber);
    return {
      transport: "usb",
      device,
      interfaceNumber: endpoint.interfaceNumber,
      endpointNumber: endpoint.endpointNumber,
      name: [device.manufacturerName, device.productName].filter(Boolean).join(" ") || "Imprimante USB",
    };
  } catch (error) {
    if (device.opened) await device.close().catch(() => undefined);
    throw error;
  }
}

/** Pair a new USB printer after an explicit click; WebUSB requires HTTPS and Chromium. */
export async function requestThermalUsbPrinter(): Promise<ConnectedThermalPrinter> {
  const usb = (navigator as Navigator & { usb?: UsbApiLike }).usb;
  if (!usb) throw new Error("Cette connexion directe nécessite Chrome ou Edge sur une page HTTPS. Utilisez l’impression PDF sur les autres navigateurs.");
  const device = await usb.requestDevice({ filters: [{ classCode: 7 }, {}] });
  return connectThermalUsbDevice(device);
}

function validateThermalSerialBaudRate(baudRate: number): void {
  if (![9600, 19200, 38400, 57600, 115200].includes(baudRate)) {
    throw new Error("Débit série non pris en charge par PACTORA.");
  }
}

function getThermalSerialPortName(port: ThermalSerialPortLike): string {
  const info = port.getInfo?.();
  const id = info?.usbVendorId
    ? `USB ${info.usbVendorId.toString(16).padStart(4, "0")}:${(info.usbProductId ?? 0).toString(16).padStart(4, "0")}`
    : "";
  return id ? `Imprimante série (${id})` : "Imprimante série";
}

/** List serial ports that the user has already authorized for this origin. */
export async function listAuthorizedThermalSerialPorts(): Promise<ThermalSerialPortLike[]> {
  const serial = (navigator as Navigator & { serial?: SerialApiLike }).serial;
  if (!serial?.getPorts) {
    throw new Error("La recherche des ports série déjà autorisés n’est pas disponible dans ce navigateur.");
  }
  return serial.getPorts();
}

/** Open a previously authorized serial port selected explicitly by the user. */
export async function connectThermalSerialPort(
  port: ThermalSerialPortLike,
  baudRate = 9600,
): Promise<ConnectedThermalSerialPrinter> {
  validateThermalSerialBaudRate(baudRate);
  await port.open({ baudRate });
  return { transport: "serial", port, name: getThermalSerialPortName(port) };
}

/** Pair a new USB-to-serial printer exposed as a virtual COM port by its OS driver. */
export async function requestThermalSerialPrinter(baudRate = 9600): Promise<ConnectedThermalSerialPrinter> {
  validateThermalSerialBaudRate(baudRate);
  const serial = (navigator as Navigator & { serial?: SerialApiLike }).serial;
  if (!serial) throw new Error("La connexion série nécessite Chrome ou Edge sur une page HTTPS. Utilisez l’impression système sur les autres navigateurs.");
  const port = await serial.requestPort();
  try {
    return await connectThermalSerialPort(port, baudRate);
  } catch (error) {
    await port.close().catch(() => undefined);
    throw error;
  }
}

export async function sendThermalBytes(printer: ConnectedThermalPrinter, bytes: Uint8Array): Promise<void> {
  const chunkSize = 16 * 1024;
  if (printer.transport === "serial") {
    const writer = printer.port.writable?.getWriter();
    if (!writer) throw new Error("Le port série ne permet pas l’écriture. Vérifiez le pilote de l’imprimante.");
    try {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        await writer.write(bytes.slice(offset, Math.min(bytes.length, offset + chunkSize)));
      }
    } finally {
      writer.releaseLock();
    }
    return;
  }
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.slice(offset, Math.min(bytes.length, offset + chunkSize));
    const result = await printer.device.transferOut(printer.endpointNumber, chunk);
    if (result.status !== "ok" || (result.bytesWritten !== undefined && result.bytesWritten !== chunk.byteLength)) {
      throw new Error("L’imprimante a interrompu ou tronqué le transfert USB. Vérifiez le papier et la connexion.");
    }
  }
}

export async function disconnectThermalPrinter(printer: ConnectedThermalPrinter): Promise<void> {
  if (printer.transport === "serial") {
    await printer.port.close();
    return;
  }
  try { await printer.device.releaseInterface(printer.interfaceNumber); } finally {
    if (printer.device.opened) await printer.device.close();
  }
}
