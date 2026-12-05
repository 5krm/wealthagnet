import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readGgufInfo } from './gguf';
import { isProjectorFile, modelAlias, parseQuant, scanModels } from './scan';
import { buildServerArgs, LlamaServerManager, splitArgs } from './llamaServer';
import { DEFAULT_LOCAL_AI_SETTINGS } from './types';
import { buildProviderRequest } from './provider';

// ---------------------------------------------------------------- synthetic GGUF writer
type KV = [string, 'str' | 'u32' | 'u64' | 'strarr' | 'f32arr', unknown];

function ggufBuffer(kvs: KV[], tensorCount = 3): Buffer {
  const parts: Buffer[] = [];
  const u32 = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v);
    parts.push(b);
  };
  const u64 = (v: number) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(v));
    parts.push(b);
  };
  const str = (s: string) => {
    const b = Buffer.from(s, 'utf8');
    u64(b.length);
    parts.push(b);
  };
  u32(0x46554747);
  u32(3);
  u64(tensorCount);
  u64(kvs.length);
  for (const [k, t, v] of kvs) {
    str(k);
    if (t === 'str') {
      u32(8);
      str(v as string);
    } else if (t === 'u32') {
      u32(4);
      u32(v as number);
    } else if (t === 'u64') {
      u32(10);
      u64(v as number);
    } else if (t === 'strarr') {
      u32(9);
      u32(8);
      const arr = v as string[];
      u64(arr.length);
      arr.forEach(str);
    } else if (t === 'f32arr') {
      u32(9);
      u32(6);
      const n = v as number;
      u64(n);
      parts.push(Buffer.alloc(n * 4));
    }
  }
  parts.push(Buffer.alloc(64)); // pretend tensor data
  return Buffer.concat(parts);
}

const QWEN_KV: KV[] = [
  ['general.architecture', 'str', 'qwen3'],
  ['general.name', 'str', 'Qwen3 8B'],
  ['general.size_label', 'str', '8B'],
  ['general.file_type', 'u32', 15],
  ['qwen3.context_length', 'u32', 40960],
  ['qwen3.block_count', 'u32', 36],
  ['tokenizer.ggml.tokens', 'strarr', Array.from({ length: 5000 }, (_, i) => `tok${i}`)],
  ['tokenizer.ggml.scores', 'f32arr', 300_000], // 1.2 MB: crosses the 1 MB read chunk
  ['tokenizer.chat_template', 'str', '{% if tools %}{{ tools | tojson }}{% endif %}{{ messages }}'],
];

let dir: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wa-localai-'));
  await fs.mkdir(path.join(dir, 'lmstudio', 'Qwen'), { recursive: true });
  await fs.mkdir(path.join(dir, 'big'), { recursive: true });
  await fs.mkdir(path.join(dir, 'vision'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'lmstudio', 'Qwen', 'Qwen3-8B-Q4_K_M.gguf'),
    ggufBuffer(QWEN_KV)
  );
  const plain: KV[] = [
    ['general.architecture', 'str', 'llama'],
    ['llama.context_length', 'u32', 131072],
  ];
  await fs.writeFile(
    path.join(dir, 'big', 'Llama-70B-Q4_K_M-00001-of-00002.gguf'),
    ggufBuffer(plain)
  );
  await fs.writeFile(
    path.join(dir, 'big', 'Llama-70B-Q4_K_M-00002-of-00002.gguf'),
    Buffer.alloc(128)
  );
  await fs.writeFile(path.join(dir, 'big', 'Broken-00001-of-00003.gguf'), ggufBuffer(plain));
  await fs.writeFile(path.join(dir, 'vision', 'gemma-3-4b-it-Q8_0.gguf'), ggufBuffer(plain));
  await fs.writeFile(path.join(dir, 'vision', 'mmproj-gemma-3-4b-f16.gguf'), ggufBuffer(plain));
  await fs.writeFile(path.join(dir, 'notes.txt'), 'hello');
  await fs.writeFile(path.join(dir, 'fake.gguf'), 'not a gguf at all');
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('gguf reader', () => {
  it('reads metadata and skips big arrays', async () => {
    const info = await readGgufInfo(path.join(dir, 'lmstudio', 'Qwen', 'Qwen3-8B-Q4_K_M.gguf'));
    expect(info.version).toBe(3);
    expect(info.tensorCount).toBe(3);
    expect(info.architecture).toBe('qwen3');
    expect(info.name).toBe('Qwen3 8B');
    expect(info.contextLength).toBe(40960);
    expect(info.blockCount).toBe(36);
    expect(info.fileType).toBe(15);
    expect(info.hasChatTemplate).toBe(true);
    expect(info.templateSupportsTools).toBe(true);
  });

  it('rejects non-gguf files', async () => {
    await expect(readGgufInfo(path.join(dir, 'fake.gguf'))).rejects.toThrow(/GGUF/);
  });
});

describe('model scanning', () => {
  it('parses quant labels and aliases', () => {
    expect(parseQuant('Qwen3-8B-Q4_K_M.gguf')).toBe('Q4_K_M');
    expect(parseQuant('Llama-3.2-3B-Instruct-Q8_0.gguf')).toBe('Q8_0');
    expect(parseQuant('model.IQ3_XXS.gguf')).toBe('IQ3_XXS');
    expect(parseQuant('gpt-oss-20b-MXFP4.gguf')).toBe('MXFP4');
    expect(parseQuant('phi-4-f16.gguf')).toBe('F16');
    expect(parseQuant('Llama-70B-Q4_K_M-00001-of-00002.gguf')).toBe('Q4_K_M');
    expect(parseQuant('mystery.gguf')).toBe('');
    expect(modelAlias('Llama-70B-Q4_K_M-00001-of-00002.gguf')).toBe('Llama-70B-Q4_K_M');
    expect(modelAlias('my model (v2).gguf')).toBe('my-model-v2-');
    expect(isProjectorFile('mmproj-gemma-3-4b-f16.gguf')).toBe(true);
    expect(isProjectorFile('Qwen3-8B-Q4_K_M.gguf')).toBe(false);
  });

  it('finds models recursively, groups shards, attaches projectors', async () => {
    const models = await scanModels(dir);
    const byFile = Object.fromEntries(models.map((m) => [m.fileName, m]));
    expect(Object.keys(byFile).sort()).toEqual(
      [
        'Broken-00001-of-00003.gguf',
        'Llama-70B-Q4_K_M-00001-of-00002.gguf',
        'Qwen3-8B-Q4_K_M.gguf',
        'fake.gguf',
        'gemma-3-4b-it-Q8_0.gguf',
      ].sort()
    );
    const qwen = byFile['Qwen3-8B-Q4_K_M.gguf'];
    expect(qwen.displayName).toBe('Qwen3 8B · Q4_K_M');
    expect(qwen.supportsTools).toBe(true);
    expect(qwen.contextLength).toBe(40960);
    const shard = byFile['Llama-70B-Q4_K_M-00001-of-00002.gguf'];
    expect(shard.parts).toBe(2);
    expect(shard.error).toBeUndefined();
    expect(byFile['Broken-00001-of-00003.gguf'].error).toMatch(/Incomplete/);
    expect(byFile['gemma-3-4b-it-Q8_0.gguf'].projectorPath).toMatch(/mmproj/);
    expect(byFile['fake.gguf'].error).toMatch(/GGUF/);
  });
});

describe('llama-server arguments', () => {
  const settings = { ...DEFAULT_LOCAL_AI_SETTINGS, apiKey: 'k', contextSize: 16384, threads: 6 };
  it('builds a localhost-only, authenticated command line', () => {
    const args = buildServerArgs({
      modelPath: '/m/Qwen3-8B-Q4_K_M.gguf',
      port: 4000,
      settings,
      variant: 'gpu',
    });
    const at = (flag: string) => args[args.indexOf(flag) + 1];
    expect(at('--host')).toBe('127.0.0.1');
    expect(at('--port')).toBe('4000');
    expect(at('-c')).toBe('16384');
    expect(at('-ngl')).toBe('999');
    expect(at('--api-key')).toBe('k');
    expect(at('-t')).toBe('6');
    expect(at('--alias')).toBe('Qwen3-8B-Q4_K_M');
    expect(args).toContain('--jinja');
  });
  it('forces 0 GPU layers on the CPU build and adds vision + extra args', () => {
    const args = buildServerArgs({
      modelPath: '/m/x.gguf',
      port: 1,
      settings: {
        ...settings,
        vision: true,
        extraArgs: '--flash-attn on --chat-template-file "/a b/t.jinja"',
      },
      variant: 'cpu',
      projectorPath: '/m/mmproj.gguf',
    });
    expect(args[args.indexOf('-ngl') + 1]).toBe('0');
    expect(args[args.indexOf('--mmproj') + 1]).toBe('/m/mmproj.gguf');
    expect(args.slice(-4)).toEqual(['--flash-attn', 'on', '--chat-template-file', '/a b/t.jinja']);
    expect(splitArgs(`a 'b c' "d"`)).toEqual(['a', 'b c', 'd']);
  });
  it('maps the server to an OpenAI-compatible provider request', () => {
    const req = buildProviderRequest({
      baseUrl: 'http://127.0.0.1:4000/',
      model: 'Qwen3-8B',
      apiKey: 'k',
    });
    expect(req.api_url).toBe('http://127.0.0.1:4000/v1');
    expect(req.engine).toBe('openai');
    expect(req.display_name).toBe('WealthAgent Local');
    expect(req.requires_auth).toBe(true);
    expect(req.models).toEqual(['Qwen3-8B']);
  });
});

// ---------------------------------------------------------------- process lifecycle with a fake server
const FAKE_SERVER = `#!/usr/bin/env node
const http = require('http');
const a = process.argv.slice(2);
const get = (f) => a[a.indexOf(f) + 1];
if (process.env.FAKE_FAIL_GPU === '1' && get('-ngl') !== '0') { console.error('vulkan: no device'); process.exit(3); }
const key = get('--api-key');
let ready = false;
setTimeout(() => (ready = true), 600);
console.log('main: loading model ' + get('-m'));
http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer ' + key) { res.writeHead(401); return res.end(); }
  if (req.url === '/health') { res.writeHead(ready ? 200 : 503); return res.end(ready ? '{"status":"ok"}' : '{"status":"loading"}'); }
  res.writeHead(404); res.end();
}).listen(Number(get('--port')), get('--host'), () => console.log('server listening'));
`;

describe.skipIf(process.platform === 'win32')('LlamaServerManager', () => {
  let root: string;
  let modelPath: string;

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'wa-llama-'));
    for (const v of ['gpu', 'cpu']) {
      const d = path.join(root, 'src', 'llama', v);
      await fs.mkdir(d, { recursive: true });
      await fs.writeFile(path.join(d, 'llama-server'), FAKE_SERVER, { mode: 0o755 });
    }
    await fs.writeFile(path.join(root, 'src', 'llama', 'VERSION'), 'b12995\n');
    modelPath = path.join(root, 'models', 'tiny-Q4_K_M.gguf');
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, ggufBuffer([['general.architecture', 'str', 'llama']]));
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const make = () =>
    new LlamaServerManager({
      resourcesPath: path.join(root, 'nope'),
      isPackaged: false,
      appRoot: root,
      userDataDir: path.join(root, 'user'),
    });

  it('starts, reports loading → ready, and stops', async () => {
    const m = make();
    const phases: string[] = [];
    m.on('status', (s) => phases.push(s.phase));
    expect(m.runtimeInfo().bundled.gpu).toMatch(/gpu/);
    expect(m.runtimeInfo().version).toBe('b12995');
    expect(m.getSettings().apiKey).toHaveLength(48);
    const st = await m.start(modelPath);
    expect(st.phase).toBe('ready');
    expect(st.backendUsed).toBe('gpu');
    expect(st.modelAlias).toBe('tiny-Q4_K_M');
    expect(phases).toContain('loading');
    const res = await fetch(`${st.baseUrl}/health`, {
      headers: { Authorization: `Bearer ${m.getSettings().apiKey}` },
    });
    expect(res.status).toBe(200);
    expect((await fetch(`${st.baseUrl}/health`)).status).toBe(401);
    expect(m.getLogs().join('\n')).toMatch(/server listening/);
    expect(m.getLogs().join('\n')).not.toContain(m.getSettings().apiKey);
    await m.stop();
    expect(m.getStatus().phase).toBe('stopped');
    await expect(fetch(`${st.baseUrl}/health`)).rejects.toThrow();
    // settings persisted (incl. last model + same key on reload)
    const again = make();
    expect(again.getSettings().lastModelPath).toBe(modelPath);
    expect(again.getSettings().apiKey).toBe(m.getSettings().apiKey);
  }, 20_000);

  it('falls back to the CPU build when the GPU build fails', async () => {
    process.env.FAKE_FAIL_GPU = '1';
    try {
      const m = make();
      const st = await m.start(modelPath);
      expect(st.phase).toBe('ready');
      expect(st.backendUsed).toBe('cpu');
      expect(m.getLogs().join('\n')).toMatch(/gpu backend failed/);
      await m.stop();
    } finally {
      delete process.env.FAKE_FAIL_GPU;
    }
  }, 20_000);

  it('reports an error for a missing model and when GPU-only fails', async () => {
    const m = make();
    await expect(m.start(path.join(root, 'missing.gguf'))).rejects.toThrow(/not found/);
    process.env.FAKE_FAIL_GPU = '1';
    try {
      await m.saveSettings({ backend: 'gpu' });
      await expect(m.start(modelPath)).rejects.toThrow(/exited/);
      expect(m.getStatus().phase).toBe('error');
    } finally {
      delete process.env.FAKE_FAIL_GPU;
      await m.saveSettings({ backend: 'auto' });
    }
  }, 20_000);
});
