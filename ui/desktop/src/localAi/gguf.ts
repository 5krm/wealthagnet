/**
 * Minimal GGUF header reader (v2/v3). Reads only the key/value metadata block and skips
 * large arrays (tokenizer vocabularies) without loading the model weights.
 * Spec: https://github.com/ggml-org/ggml/blob/master/docs/gguf.md
 */
import { promises as fs } from 'node:fs';

export interface GgufInfo {
  version: number;
  tensorCount: number;
  architecture?: string;
  name?: string;
  sizeLabel?: string;
  fileType?: number;
  contextLength?: number;
  blockCount?: number;
  parameterCount?: number;
  hasChatTemplate: boolean;
  /** True when the chat template mentions tools, so native tool calling is likely. */
  templateSupportsTools: boolean;
}

const enum T {
  U8 = 0,
  I8 = 1,
  U16 = 2,
  I16 = 3,
  U32 = 4,
  I32 = 5,
  F32 = 6,
  BOOL = 7,
  STRING = 8,
  ARRAY = 9,
  U64 = 10,
  I64 = 11,
  F64 = 12,
}

const FIXED_SIZE: Record<number, number> = {
  [T.U8]: 1,
  [T.I8]: 1,
  [T.U16]: 2,
  [T.I16]: 2,
  [T.U32]: 4,
  [T.I32]: 4,
  [T.F32]: 4,
  [T.BOOL]: 1,
  [T.U64]: 8,
  [T.I64]: 8,
  [T.F64]: 8,
};

const CHUNK = 1 << 20;
const MAX_HEADER_BYTES = 256 * CHUNK; // safety cap: never read more than 256 MB of header

class Reader {
  private buf = Buffer.alloc(0);
  private bufStart = 0; // file offset of buf[0]
  pos = 0; // absolute file offset

  constructor(private readonly fh: fs.FileHandle) {}

  private async ensure(n: number): Promise<void> {
    const have = this.bufStart + this.buf.length - this.pos;
    if (have >= n) return;
    if (this.pos + n > MAX_HEADER_BYTES) throw new Error('GGUF header too large');
    const keepFrom = this.pos - this.bufStart;
    const want = Math.max(CHUNK, n);
    const next = Buffer.alloc(want);
    const { bytesRead } = await this.fh.read(next, 0, want, this.bufStart + this.buf.length);
    this.buf = Buffer.concat([this.buf.subarray(keepFrom), next.subarray(0, bytesRead)]);
    this.bufStart = this.pos;
    if (this.bufStart + this.buf.length - this.pos < n)
      throw new Error('Unexpected end of GGUF file');
  }

  private off(): number {
    return this.pos - this.bufStart;
  }

  async u32(): Promise<number> {
    await this.ensure(4);
    const v = this.buf.readUInt32LE(this.off());
    this.pos += 4;
    return v;
  }

  async u64(): Promise<number> {
    await this.ensure(8);
    const v = this.buf.readBigUInt64LE(this.off());
    this.pos += 8;
    return Number(v);
  }

  async str(maxKeep = 1 << 16): Promise<string> {
    const len = await this.u64();
    if (len > MAX_HEADER_BYTES) throw new Error('Corrupt GGUF string length');
    if (len > maxKeep) {
      await this.skip(len);
      return '';
    }
    await this.ensure(len);
    const v = this.buf.toString('utf8', this.off(), this.off() + len);
    this.pos += len;
    return v;
  }

  async skip(n: number): Promise<void> {
    // skip without buffering huge spans
    const have = this.bufStart + this.buf.length - this.pos;
    if (n <= have) {
      this.pos += n;
      return;
    }
    this.pos += n;
    if (this.pos > MAX_HEADER_BYTES) throw new Error('GGUF header too large');
    this.buf = Buffer.alloc(0);
    this.bufStart = this.pos;
  }

  async scalar(type: number): Promise<number | boolean> {
    const size = FIXED_SIZE[type];
    await this.ensure(size);
    const o = this.off();
    let v: number | boolean;
    switch (type) {
      case T.U8:
        v = this.buf.readUInt8(o);
        break;
      case T.I8:
        v = this.buf.readInt8(o);
        break;
      case T.U16:
        v = this.buf.readUInt16LE(o);
        break;
      case T.I16:
        v = this.buf.readInt16LE(o);
        break;
      case T.U32:
        v = this.buf.readUInt32LE(o);
        break;
      case T.I32:
        v = this.buf.readInt32LE(o);
        break;
      case T.F32:
        v = this.buf.readFloatLE(o);
        break;
      case T.BOOL:
        v = this.buf.readUInt8(o) !== 0;
        break;
      case T.U64:
        v = Number(this.buf.readBigUInt64LE(o));
        break;
      case T.I64:
        v = Number(this.buf.readBigInt64LE(o));
        break;
      case T.F64:
        v = this.buf.readDoubleLE(o);
        break;
      default:
        throw new Error(`Unknown GGUF scalar type ${type}`);
    }
    this.pos += size;
    return v;
  }
}

async function readValue(r: Reader, type: number, keepString: boolean): Promise<unknown> {
  if (type === T.STRING) return r.str(keepString ? 1 << 20 : 0);
  if (type === T.ARRAY) {
    const itemType = await r.u32();
    const count = await r.u64();
    if (itemType === T.STRING) {
      for (let i = 0; i < count; i++) await r.str(0);
    } else if (itemType === T.ARRAY) {
      for (let i = 0; i < count; i++) await readValue(r, T.ARRAY, false);
    } else {
      const size = FIXED_SIZE[itemType];
      if (!size) throw new Error(`Unknown GGUF array type ${itemType}`);
      await r.skip(size * count);
    }
    return undefined;
  }
  if (FIXED_SIZE[type] === undefined) throw new Error(`Unknown GGUF type ${type}`);
  return r.scalar(type);
}

export async function readGgufInfo(filePath: string): Promise<GgufInfo> {
  const fh = await fs.open(filePath, 'r');
  try {
    const r = new Reader(fh);
    const magic = await r.u32();
    if (magic !== 0x46554747) throw new Error('Not a GGUF file'); // "GGUF" little-endian
    const version = await r.u32();
    if (version < 2 || version > 3) throw new Error(`Unsupported GGUF version ${version}`);
    const tensorCount = await r.u64();
    const kvCount = await r.u64();
    const kv: Record<string, unknown> = {};
    for (let i = 0; i < kvCount; i++) {
      const key = await r.str();
      const type = await r.u32();
      const keep = key.startsWith('general.') || key === 'tokenizer.chat_template';
      kv[key] = await readValue(r, type, keep);
    }
    const arch =
      typeof kv['general.architecture'] === 'string'
        ? (kv['general.architecture'] as string)
        : undefined;
    const num = (k: string) => (typeof kv[k] === 'number' ? (kv[k] as number) : undefined);
    const template =
      typeof kv['tokenizer.chat_template'] === 'string'
        ? (kv['tokenizer.chat_template'] as string)
        : '';
    return {
      version,
      tensorCount,
      architecture: arch,
      name: (kv['general.name'] as string) || undefined,
      sizeLabel: (kv['general.size_label'] as string) || undefined,
      fileType: num('general.file_type'),
      contextLength: arch ? num(`${arch}.context_length`) : undefined,
      blockCount: arch ? num(`${arch}.block_count`) : undefined,
      parameterCount: num('general.parameter_count'),
      hasChatTemplate: template.length > 0,
      templateSupportsTools: /\btools?\b/.test(template),
    };
  } finally {
    await fh.close();
  }
}
