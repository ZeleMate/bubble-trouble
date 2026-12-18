import { crc32, deflateSync, inflateSync } from "node:zlib";
import { createImage, type RgbaImage } from "./pixels.js";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** Encode 8-bit RGBA as a PNG. The same pixels always give the same bytes. */
export function encodePng(image: RgbaImage): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const stride = image.width * 4;
  const rows = Buffer.alloc((stride + 1) * image.height);
  for (let y = 0; y < image.height; y += 1) {
    rows.set(
      image.data.subarray(y * stride, (y + 1) * stride),
      y * (stride + 1) + 1,
    );
  }
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", new Uint8Array()),
  ]);
}

/** Decode a PNG written by `encodePng`. Other PNG variants are rejected. */
export function decodePng(bytes: Buffer): RgbaImage {
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error("Not a PNG file.");
  }
  let width = 0;
  let height = 0;
  const data: Buffer[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (!body.subarray(8).equals(Buffer.from([8, 6, 0, 0, 0]))) {
        throw new Error("Only 8-bit, non-interlaced RGBA PNGs are supported.");
      }
    } else if (type === "IDAT") {
      data.push(body);
    }
    at += 12 + length;
  }
  const rows = inflateSync(Buffer.concat(data));
  const image = createImage(width, height);
  const stride = width * 4;
  for (let y = 0; y < height; y += 1) {
    const from = y * (stride + 1);
    if (rows[from] !== 0) {
      throw new Error("Filtered PNG rows are not supported.");
    }
    image.data.set(rows.subarray(from + 1, from + 1 + stride), y * stride);
  }
  return image;
}
