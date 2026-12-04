/** Finds runnable GGUF models in a user-chosen folder (LM Studio, Hugging Face cache, plain files). */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { readGgufInfo } from './gguf';
import type { LocalModel } from './types';

const MAX_DEPTH = 6;
const MAX_FILES = 3000;
const SKIP_DIRS = new Set(['blobs', '.git', 'node_modules', '.locks', '$RECYCLE.BIN']);
const SHARD_RE = /-(\d{5})-of-(\d{5})\.gguf$/i;
const QUANT_TOKEN = /^(I?Q\d(_[A-Z0-9]+)*|BF16|F16|F32|FP16|MXFP4(_MOE)?|TQ\d_\d)$/i;

export function isProjectorFile(name: string): boolean {
  return /mmproj|projector|clip[-_.]?model|vision[-_]?encoder/i.test(name);
}

export function parseQuant(fileName: string): string {
  const base = fileName.replace(SHARD_RE, '').replace(/\.gguf$/i, '');
  const parts = base.split(/[-_.]/).filter(Boolean);
  // quant labels are usually the trailing tokens ("...-Q4_K_M"); fall back to any window
  for (let end = parts.length; end > 0; end--) {
    for (let start = 0; start < end; start++) {
      const joined = parts.slice(start, end).join('_');
      if (QUANT_TOKEN.test(joined)) return joined.toUpperCase();
    }
  }
  return '';
}

/** Model id used as the OpenAI `model` alias: file name without extension, quant kept. */
export function modelAlias(fileName: string): string {
  return fileName
    .replace(SHARD_RE, '.gguf')
    .replace(/\.gguf$/i, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .slice(0, 96);
}

async function walk(dir: string, depth: number, out: string[], seen: Set<string>): Promise<void> {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let real: string;
  try {
    real = await fs.realpath(dir);
  } catch {
    return;
  }
  if (seen.has(real)) return;
  seen.add(real);
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    const full = path.join(dir, e.name);
    let isDir = e.isDirectory();
    let isFile = e.isFile();
    if (e.isSymbolicLink()) {
      try {
        const st = await fs.stat(full);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue;
      }
    }
    if (isDir) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) await walk(full, depth + 1, out, seen);
    } else if (isFile && e.name.toLowerCase().endsWith('.gguf')) {
      out.push(full);
    }
  }
}

export async function scanModels(dir: string): Promise<LocalModel[]> {
  const files: string[] = [];
  await walk(dir, 0, files, new Set());
  const byDir = new Map<string, string[]>();
  for (const f of files) {
    const d = path.dirname(f);
    byDir.set(d, [...(byDir.get(d) ?? []), f]);
  }

  const models: LocalModel[] = [];
  for (const list of byDir.values()) {
    const projectors = list.filter((f) => isProjectorFile(path.basename(f)));
    const shardGroups = new Map<string, string[]>();
    for (const f of list) {
      const name = path.basename(f);
      if (isProjectorFile(name)) continue;
      const m = name.match(SHARD_RE);
      if (m) {
        const key = name.replace(SHARD_RE, '');
        shardGroups.set(key, [...(shardGroups.get(key) ?? []), f]);
        continue;
      }
      models.push(await describe(f, [f], projectors[0]));
    }
    for (const shards of shardGroups.values()) {
      shards.sort();
      const first = shards[0];
      const total = Number(path.basename(first).match(SHARD_RE)?.[2] ?? shards.length);
      if (!/-00001-of-/i.test(first)) continue;
      const model = await describe(first, shards, projectors[0]);
      if (shards.length !== total)
        model.error = `Incomplete: ${shards.length}/${total} parts found`;
      models.push(model);
    }
  }
  models.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return models;
}

async function describe(file: string, parts: string[], projector?: string): Promise<LocalModel> {
  const name = path.basename(file);
  let sizeBytes = 0;
  for (const p of parts) {
    try {
      sizeBytes += (await fs.stat(p)).size;
    } catch {
      /* ignore */
    }
  }
  const model: LocalModel = {
    path: file,
    fileName: name,
    alias: modelAlias(name),
    displayName: name.replace(SHARD_RE, '').replace(/\.gguf$/i, ''),
    quant: parseQuant(name),
    sizeBytes,
    parts: parts.length,
    projectorPath: projector,
  };
  try {
    const info = await readGgufInfo(file);
    model.architecture = info.architecture;
    model.contextLength = info.contextLength;
    model.parameterCount = info.parameterCount;
    model.sizeLabel = info.sizeLabel;
    model.supportsTools = info.templateSupportsTools;
    if (info.name) model.displayName = `${info.name}${model.quant ? ` · ${model.quant}` : ''}`;
  } catch (e) {
    model.error = e instanceof Error ? e.message : String(e);
  }
  return model;
}
