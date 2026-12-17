// Minimal single-entry zip reader for the msedgedriver archive.
//
// The E2E used to shell out to PowerShell's Expand-Archive, which on the CI
// runner reported success but left no msedgedriver.exe behind. Reading the
// central directory here keeps the extraction in-process and verifiable.
import { inflateRawSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Extracts the first archive entry whose base name matches `wantedName`
 * (case-insensitive, any folder) to `destination`. Returns false when the
 * archive does not contain it.
 */
export function extractFromZip(zipPath, wantedName, destination) {
  const buffer = fs.readFileSync(zipPath);

  // End of central directory: scan backwards for its signature.
  let end = -1;
  for (let offset = buffer.length - 22; offset >= 0; offset--) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      end = offset;
      break;
    }
  }
  if (end < 0) throw new Error(`not a zip archive: ${zipPath}`);

  const entries = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  for (let entry = 0; entry < entries; entry++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error(`corrupt central directory in ${zipPath}`);

    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);

    if (path.basename(name).toLowerCase() === wantedName.toLowerCase()) {
      // The local header repeats the name and extra fields with its own lengths.
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const raw = buffer.subarray(start, start + compressedSize);
      const content = method === 0 ? raw : inflateRawSync(raw);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, content);
      return true;
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }
  return false;
}
