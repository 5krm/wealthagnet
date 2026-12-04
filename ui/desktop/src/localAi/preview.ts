/** Demo data for the browser preview, where there is no Electron main process and no llama-server. */
import { DEFAULT_LOCAL_AI_SETTINGS, type LocalAiState, type LocalModel } from './types';

const GB = 1024 ** 3;
const DIR = 'D:\\AI\\models';

export const PREVIEW_MODELS: LocalModel[] = [
  {
    path: `${DIR}\\Qwen3-8B-Q4_K_M.gguf`,
    fileName: 'Qwen3-8B-Q4_K_M.gguf',
    alias: 'Qwen3-8B-Q4_K_M',
    displayName: 'Qwen3 8B · Q4_K_M',
    quant: 'Q4_K_M',
    sizeBytes: 5.03 * GB,
    parts: 1,
    architecture: 'qwen3',
    contextLength: 40960,
    parameterCount: 8.2e9,
    sizeLabel: '8B',
    supportsTools: true,
  },
  {
    path: `${DIR}\\gemma-3-12b-it-Q4_K_M.gguf`,
    fileName: 'gemma-3-12b-it-Q4_K_M.gguf',
    alias: 'gemma-3-12b-it-Q4_K_M',
    displayName: 'Gemma 3 12B It · Q4_K_M',
    quant: 'Q4_K_M',
    sizeBytes: 7.3 * GB,
    parts: 1,
    architecture: 'gemma3',
    contextLength: 131072,
    parameterCount: 11.8e9,
    sizeLabel: '12B',
    supportsTools: true,
    projectorPath: `${DIR}\\mmproj-gemma-3-12b-f16.gguf`,
  },
  {
    path: `${DIR}\\Llama-3.2-3B-Instruct-Q8_0.gguf`,
    fileName: 'Llama-3.2-3B-Instruct-Q8_0.gguf',
    alias: 'Llama-3.2-3B-Instruct-Q8_0',
    displayName: 'Llama 3.2 3B Instruct · Q8_0',
    quant: 'Q8_0',
    sizeBytes: 3.42 * GB,
    parts: 1,
    architecture: 'llama',
    contextLength: 131072,
    parameterCount: 3.2e9,
    sizeLabel: '3B',
    supportsTools: true,
  },
  {
    path: `${DIR}\\gpt-oss-20b-MXFP4.gguf`,
    fileName: 'gpt-oss-20b-MXFP4.gguf',
    alias: 'gpt-oss-20b-MXFP4',
    displayName: 'Gpt Oss 20b · MXFP4',
    quant: 'MXFP4',
    sizeBytes: 12.1 * GB,
    parts: 1,
    architecture: 'gpt-oss',
    contextLength: 131072,
    parameterCount: 20.9e9,
    sizeLabel: '20B',
    supportsTools: true,
  },
];

export const PREVIEW_LOCAL_AI_STATE: LocalAiState = {
  settings: { ...DEFAULT_LOCAL_AI_SETTINGS, modelsDir: DIR, lastModelPath: PREVIEW_MODELS[0].path },
  status: { phase: 'stopped' },
  runtime: {
    platform: 'win32',
    arch: 'x64',
    totalMemBytes: 32 * GB,
    freeMemBytes: 19.4 * GB,
    cpuCount: 16,
    bundled: { gpu: 'llama/gpu/llama-server.exe', cpu: 'llama/cpu/llama-server.exe' },
    version: 'b12995',
  },
};
