import fs from 'fs';
import os from 'os';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * Convert old-format 'dylink' WASM custom section to 'dylink.0' format.
 *
 * tree-sitter-wasms 0.1.x ships grammars with the legacy `dylink` section,
 * but web-tree-sitter >=0.24 requires `dylink.0`. This function converts
 * the binary in-memory.
 */
function convertDylinkToV0(wasmBuf: Buffer): Buffer {
  const buf = Buffer.from(wasmBuf);

  // Must start with WASM magic + custom section (id=0) at offset 8
  let offset = 8;
  if (buf[offset] !== 0) return buf;
  offset++;

  // Read section_size (LEB128)
  let sectionSize = 0;
  let shift = 0;
  let byte: number;
  do {
    byte = buf[offset++];
    sectionSize |= (byte & 0x7f) << shift;
    shift += 7;
  } while (byte & 0x80);

  // Read name_len (LEB128) + name
  let nameLen = 0;
  shift = 0;
  do {
    byte = buf[offset++];
    nameLen |= (byte & 0x7f) << shift;
    shift += 7;
  } while (byte & 0x80);

  const name = buf.toString('utf8', offset, offset + nameLen);
  if (name !== 'dylink') return buf; // already new format or unknown
  offset += nameLen;

  // Read old-format fields
  function readULEB128(): number {
    let r = 0;
    let s = 0;
    let b: number;
    do {
      b = buf[offset++];
      r |= (b & 0x7f) << s;
      s += 7;
    } while (b & 0x80);
    return r;
  }

  const memSize = readULEB128();
  const memAlign = readULEB128();
  const tableSize = readULEB128();
  const tableAlign = readULEB128();
  const neededCount = readULEB128();
  const neededLibs: string[] = [];
  for (let i = 0; i < neededCount; i++) {
    const len = readULEB128();
    neededLibs.push(buf.toString('utf8', offset, offset + len));
    offset += len;
  }

  // Encode helpers
  function encodeLEB128(value: number): Buffer {
    const bytes: number[] = [];
    do {
      let b = value & 0x7f;
      value >>= 7;
      if (value !== 0) b |= 0x80;
      bytes.push(b);
    } while (value !== 0);
    return Buffer.from(bytes);
  }

  // Build WASM_DYLINK_MEM_INFO subsection (type 1)
  const memInfo = Buffer.concat([
    encodeLEB128(memSize),
    encodeLEB128(memAlign),
    encodeLEB128(tableSize),
    encodeLEB128(tableAlign),
  ]);
  const memInfoSub = Buffer.concat([
    Buffer.from([1]), // WASM_DYLINK_MEM_INFO
    encodeLEB128(memInfo.length),
    memInfo,
  ]);

  // Build WASM_DYLINK_NEEDED subsection (type 2)
  let neededSub = Buffer.alloc(0);
  if (neededCount > 0) {
    const parts: Buffer[] = [encodeLEB128(neededCount)];
    for (const lib of neededLibs) {
      const libBuf = Buffer.from(lib, 'utf8');
      parts.push(encodeLEB128(libBuf.length), libBuf);
    }
    const neededData = Buffer.concat(parts);
    neededSub = Buffer.concat([
      Buffer.from([2]), // WASM_DYLINK_NEEDED
      encodeLEB128(neededData.length),
      neededData,
    ]);
  }

  // Build new section
  const newName = Buffer.from('dylink.0', 'utf8');
  const newNameWithLen = Buffer.concat([encodeLEB128(newName.length), newName]);
  const sectionContent = Buffer.concat([newNameWithLen, memInfoSub, neededSub]);
  const newSection = Buffer.concat([
    Buffer.from([0]), // custom section id
    encodeLEB128(sectionContent.length),
    sectionContent,
  ]);

  // Find end of old section
  let tempOffset = 9;
  do {
    byte = buf[tempOffset++];
  } while (byte & 0x80);
  const oldSectionEnd = tempOffset + sectionSize;

  return Buffer.concat([buf.subarray(0, 8), newSection, buf.subarray(oldSectionEnd)]);
}

// Lazy-created temp directory for converted WASM files
let wasmTmpDir: string | null = null;

function getWasmTmpDir(): string {
  if (!wasmTmpDir) {
    wasmTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-wasm-'));
    log.debug('Created WASM temp directory', { path: wasmTmpDir });
  }
  return wasmTmpDir;
}

/**
 * Ensure a WASM grammar file has the `dylink.0` format required by
 * web-tree-sitter >=0.24. Returns the path to a usable WASM file —
 * either the original (if already compatible) or a converted temp copy.
 */
export function ensureDylinkCompat(origPath: string): string {
  const buf = fs.readFileSync(origPath);

  // Quick check: byte 11 should start the name; 'dylink.0' has length 8
  // New format: offset 10 = 0x08, then 'd','y','l','i','n','k','.','0'
  if (buf.length > 20 && buf[10] === 8 && buf.toString('utf8', 11, 19) === 'dylink.0') {
    return origPath; // already compatible
  }

  const converted = convertDylinkToV0(buf);
  const basename = path.basename(origPath);
  const tmpPath = path.join(getWasmTmpDir(), basename);
  fs.writeFileSync(tmpPath, converted);
  log.info('Converted WASM dylink → dylink.0', { file: basename });
  return tmpPath;
}
