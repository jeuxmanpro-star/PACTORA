import { afterEach, describe, expect, it, vi } from "vitest";
import { connectThermalSerialPort, connectThermalUsbDevice, encodeThermalRaster, findThermalUsbEndpoint, listAuthorizedThermalSerialPorts, listAuthorizedThermalUsbDevices, requestThermalSerialPrinter, requestThermalUsbPrinter, sendThermalBytes, wrapThermalText, type ConnectedThermalPrinter } from "./thermal-printer";

afterEach(() => vi.unstubAllGlobals());

describe("wrapThermalText", () => {
  const measure = (value: string) => Array.from(value).length;
  it("wraps ordinary words to the printable width", () => {
    expect(wrapThermalText("PACTORA facture client", 10, measure)).toEqual(["PACTORA", "facture", "client"]);
  });
  it("splits long unbroken references without losing characters", () => {
    expect(wrapThermalText("FACTURE202612270000123456", 8, measure)).toEqual(["FACTURE2", "02612270", "00012345", "6"]);
  });
  it("rejects an invalid printable width", () => {
    expect(() => wrapThermalText("test", 0, measure)).toThrow("Largeur");
  });
});

describe("findThermalUsbEndpoint", () => {
  it("prefers a standard printer-class bulk output endpoint", () => {
    const result = findThermalUsbEndpoint({ interfaces: [
      { interfaceNumber: 4, alternates: [{ interfaceClass: 255, endpoints: [{ endpointNumber: 2, direction: "out", type: "bulk" }] }] },
      { interfaceNumber: 7, alternates: [{ interfaceClass: 7, endpoints: [{ endpointNumber: 5, direction: "out", type: "bulk" }] }] },
    ] });
    expect(result).toEqual({ interfaceNumber: 7, endpointNumber: 5 });
  });

  it("supports vendor-specific printer interfaces when the printer class is absent", () => {
    const result = findThermalUsbEndpoint({ interfaces: [
      { interfaceNumber: 3, alternates: [{ interfaceClass: 255, endpoints: [{ endpointNumber: 6, direction: "in", type: "bulk" }, { endpointNumber: 7, direction: "out", type: "bulk" }] }] },
    ] });
    expect(result).toEqual({ interfaceNumber: 3, endpointNumber: 7 });
  });

  it("returns null when no bulk output endpoint is available", () => {
    expect(findThermalUsbEndpoint({ interfaces: [
      { interfaceNumber: 1, alternates: [{ interfaceClass: 7, endpoints: [{ endpointNumber: 1, direction: "in", type: "bulk" }] }] },
    ] })).toBeNull();
    expect(findThermalUsbEndpoint(undefined)).toBeNull();
  });
});

describe("encodeThermalRaster", () => {
  it("encodes black and white pixels in ESC/POS raster order", () => {
    const data = new Uint8ClampedArray([
      0, 0, 0, 255, 255, 255, 255, 255,
      255, 255, 255, 255, 0, 0, 0, 255,
    ]);
    const bytes = encodeThermalRaster({ width: 2, height: 2, data }, { cut: false, feedLines: 0 });
    expect(Array.from(bytes.slice(0, 10))).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 1, 0, 2, 0]);
    expect(Array.from(bytes.slice(10, 12))).toEqual([0x80, 0x40]);
    expect(Array.from(bytes.slice(-3))).toEqual([0x1b, 0x64, 0]);
  });

  it("can encode continuation stripes without resetting or cutting between them", () => {
    const data = new Uint8ClampedArray(8 * 2 * 4);
    const bytes = encodeThermalRaster({ width: 8, height: 2, data }, { initialize: false, cut: false, feedLines: 0 });
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x1d, 0x76, 0x30, 0, 1, 0, 2, 0]);
    expect(Array.from(bytes.slice(-3))).toEqual([0x1b, 0x64, 0]);
    expect(Array.from(bytes)).not.toContain(0x40);
  });

  it("composites transparent pixels onto white paper", () => {
    const data = new Uint8ClampedArray([0, 0, 0, 0]);
    const bytes = encodeThermalRaster({ width: 1, height: 1, data }, { cut: false, feedLines: 0 });
    expect(bytes[10]).toBe(0);
  });

  it("adds feed and partial-cut commands by default", () => {
    const data = new Uint8ClampedArray(8 * 4);
    const bytes = encodeThermalRaster({ width: 8, height: 1, data });
    expect(Array.from(bytes.slice(-7))).toEqual([0x1b, 0x64, 3, 0x1d, 0x56, 0x42, 0]);
  });

  it("rejects invalid image dimensions and incomplete pixel data", () => {
    expect(() => encodeThermalRaster({ width: 0, height: 1, data: new Uint8ClampedArray(0) })).toThrow();
    expect(() => encodeThermalRaster({ width: 8, height: 1, data: new Uint8ClampedArray(4) })).toThrow();
  });
});

describe("sendThermalBytes", () => {
  it("sends a receipt in ordered USB bulk chunks", async () => {
    const chunks: number[] = [];
    const printer = {
      endpointNumber: 2,
      device: {
        transferOut: async (_endpoint: number, data: BufferSource) => {
          chunks.push(data instanceof Uint8Array ? data.byteLength : 0);
          return { status: "ok" };
        },
      },
    } as unknown as ConnectedThermalPrinter;
    await sendThermalBytes(printer, new Uint8Array(16_385));
    expect(chunks).toEqual([16_384, 1]);
  });

  it("streams serial receipt bytes in ordered chunks and releases the writer", async () => {
    const chunks: number[] = [];
    let released = false;
    const printer = {
      transport: "serial",
      port: {
        writable: {
          getWriter: () => ({
            write: async (data: Uint8Array) => { chunks.push(data.byteLength); },
            releaseLock: () => { released = true; },
          }),
        },
      },
    } as unknown as ConnectedThermalPrinter;
    await sendThermalBytes(printer, new Uint8Array(16_385));
    expect(chunks).toEqual([16_384, 1]);
    expect(released).toBe(true);
  });

  it("stops and reports a failed printer transfer", async () => {
    const printer = {
      endpointNumber: 1,
      device: { transferOut: async () => ({ status: "stall" }) },
    } as unknown as ConnectedThermalPrinter;
    await expect(sendThermalBytes(printer, new Uint8Array([1, 2, 3]))).rejects.toThrow("interrompu");
  });

  it("rejects a successful USB status when the printer writes only part of a chunk", async () => {
    const printer = {
      endpointNumber: 1,
      device: { transferOut: async () => ({ status: "ok", bytesWritten: 2 }) },
    } as unknown as ConnectedThermalPrinter;
    await expect(sendThermalBytes(printer, new Uint8Array([1, 2, 3]))).rejects.toThrow("tronqué");
  });
});


describe("requestThermalUsbPrinter", () => {
  it("uses the standards-compliant all-devices chooser and claims a writable endpoint", async () => {
    const device = {
      opened: false,
      configuration: {
        interfaces: [
          { interfaceNumber: 2, alternates: [{ interfaceClass: 255, endpoints: [{ endpointNumber: 4, direction: "out", type: "bulk" }] }] },
        ],
      },
      manufacturerName: "Generic",
      productName: "Receipt Printer",
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      releaseInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => { device.opened = false; }),
      transferOut: vi.fn(async () => ({ status: "ok" })),
    };
    const requestDevice = vi.fn(async (options: { filters: Array<{ classCode?: number }> }) => {
      expect(options).toEqual({ filters: [{ classCode: 7 }, {}] });
      return device;
    });
    vi.stubGlobal("navigator", { usb: { requestDevice } });

    const printer = await requestThermalUsbPrinter();

    expect(requestDevice).toHaveBeenCalledOnce();
    expect(device.open).toHaveBeenCalledOnce();
    expect(device.claimInterface).toHaveBeenCalledWith(2);
    expect(printer).toMatchObject({
      transport: "usb",
      interfaceNumber: 2,
      endpointNumber: 4,
      name: "Generic Receipt Printer",
    });
  });
});

describe("authorized thermal printer reconnection", () => {
  it("lists only devices already authorized by the browser origin", async () => {
    const device = { productName: "Saved printer" };
    const getDevices = vi.fn(async () => [device]);
    vi.stubGlobal("navigator", { usb: { getDevices } });
    await expect(listAuthorizedThermalUsbDevices()).resolves.toEqual([device]);
    expect(getDevices).toHaveBeenCalledOnce();
  });

  it("reopens an authorized printer and claims its output endpoint", async () => {
    const device = {
      opened: false,
      configuration: { interfaces: [
        { interfaceNumber: 1, alternates: [{ interfaceClass: 7, endpoints: [{ endpointNumber: 3, direction: "out", type: "bulk" }] }] },
      ] },
      productName: "Saved receipt printer",
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      releaseInterface: vi.fn(async () => undefined),
      transferOut: vi.fn(async () => ({ status: "ok" })),
    };
    const printer = await connectThermalUsbDevice(device);
    expect(device.open).toHaveBeenCalledOnce();
    expect(device.claimInterface).toHaveBeenCalledWith(1);
    expect(printer).toMatchObject({ transport: "usb", endpointNumber: 3, name: "Saved receipt printer" });
  });

  it("opens a serial printer with the selected supported baud rate", async () => {
    const port = {
      open: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x5678 }),
    };
    vi.stubGlobal("navigator", { serial: { requestPort: vi.fn(async () => port) } });
    const printer = await requestThermalSerialPrinter(115200);
    expect(port.open).toHaveBeenCalledWith({ baudRate: 115200 });
    expect(printer.transport).toBe("serial");
  });

  it("rejects unsupported serial speeds before requesting a port", async () => {
    const requestPort = vi.fn();
    vi.stubGlobal("navigator", { serial: { requestPort } });
    await expect(requestThermalSerialPrinter(12345)).rejects.toThrow("Débit série");
    expect(requestPort).not.toHaveBeenCalled();
  });
});

describe("authorized serial printer reconnection", () => {
  it("lists only serial ports already authorized by the browser origin", async () => {
    const port = { getInfo: () => ({ usbVendorId: 0x1234 }) };
    const getPorts = vi.fn(async () => [port]);
    vi.stubGlobal("navigator", { serial: { getPorts } });
    await expect(listAuthorizedThermalSerialPorts()).resolves.toEqual([port]);
    expect(getPorts).toHaveBeenCalledOnce();
  });

  it("reopens a previously authorized serial printer at the selected speed", async () => {
    const port = {
      open: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x5678 }),
    };
    const printer = await connectThermalSerialPort(port, 38400);
    expect(port.open).toHaveBeenCalledWith({ baudRate: 38400 });
    expect(printer).toMatchObject({ transport: "serial", name: "Imprimante série (USB 1234:5678)" });
  });

  it("rejects invalid baud rates before opening an authorized serial port", async () => {
    const port = { open: vi.fn(async () => undefined), close: vi.fn(async () => undefined) };
    await expect(connectThermalSerialPort(port, 12345)).rejects.toThrow("Débit série");
    expect(port.open).not.toHaveBeenCalled();
  });
});


describe("thermal printer browser permissions policy", () => {
  it("allows same-origin WebUSB and Web Serial used by the receipt printer", async () => {
    const { readFile } = await import("node:fs/promises");
    const config = await readFile(new URL("../../next.config.ts", import.meta.url), "utf8");
    expect(config).toContain("usb=(self)");
    expect(config).toContain("serial=(self)");
    expect(config).not.toMatch(/usb=\(\)|serial=\(\)/);
  });
});
