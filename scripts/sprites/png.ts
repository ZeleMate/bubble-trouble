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

/** PNG colour types with the bytes each pixel takes. */
const RGB = { type: 2, channels: 3 };
const RGBA = { type: 6, channels: 4 };

/**
 * Encode 8-bit pixels as a PNG. The same pixels always give the same bytes.
 * `opaque` leaves the alpha channel out of the file.
 */
export function encodePng(image: RgbaImage, { opaque = false } = {}): Buffer {
  const { type, channels } = opaque ? RGB : RGBA;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header.set([8, type, 0, 0, 0], 8);
  const stride = image.width * channels;
  const rows = Buffer.alloc((stride + 1) * image.height);
  for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
    const row = Math.floor(pixel / image.width);
    rows.set(
      image.data.subarray(pixel * 4, pixel * 4 + channels),
      pixel * channels + row + 1,
    );
  }
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", new Uint8Array()),
  ]);
}

/** Undo one PNG row filter. `left` and `up` are 0 outside the picture. */
function predict(
  filter: number,
  left: number,
  up: number,
  upLeft: number,
): number {
  switch (filter) {
    case 0:
      return 0;
    case 1:
      return left;
    case 2:
      return up;
    case 3:
      return (left + up) >> 1;
    case 4: {
      const guess = left + up - upLeft;
      const byLeft = Math.abs(guess - left);
      const byUp = Math.abs(guess - up);
      const byUpLeft = Math.abs(guess - upLeft);
      if (byLeft <= byUp && byLeft <= byUpLeft) return left;
      return byUp <= byUpLeft ? up : upLeft;
    }
    default:
      throw new Error(`Unknown PNG row filter ${String(filter)}.`);
  }
}

/** Decode an 8-bit RGB or RGBA PNG that is not interlaced. */
export function decodePng(bytes: Buffer): RgbaImage {
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error("Not a PNG file.");
  }
  let width = 0;
  let height = 0;
  let channels = 4;
  const data: Buffer[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const format = [RGB, RGBA].find((known) =>
        body.subarray(8).equals(Buffer.from([8, known.type, 0, 0, 0])),
      );
      if (format === undefined) {
        throw new Error(
          "Only 8-bit, non-interlaced RGB and RGBA PNGs are supported.",
        );
      }
      channels = format.channels;
    } else if (type === "IDAT") {
      data.push(body);
    }
    at += 12 + length;
  }
  const rows = inflateSync(Buffer.concat(data));
  const image = createImage(width, height);
  const stride = width * channels;
  let above: Uint8Array = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const from = y * (stride + 1);
    const filter = rows[from] ?? 0;
    const row = rows.subarray(from + 1, from + 1 + stride);
    for (let i = 0; i < stride; i += 1) {
      const inner = i >= channels;
      row[i] =
        (row[i] ?? 0) +
        predict(
          filter,
          inner ? (row[i - channels] ?? 0) : 0,
          above[i] ?? 0,
          inner ? (above[i - channels] ?? 0) : 0,
        );
    }
    for (let x = 0; x < width; x += 1) {
      const to = (y * width + x) * 4;
      image.data.set(row.subarray(x * channels, (x + 1) * channels), to);
      if (channels === 3) image.data[to + 3] = 255;
    }
    above = row;
  }
  return image;
}
