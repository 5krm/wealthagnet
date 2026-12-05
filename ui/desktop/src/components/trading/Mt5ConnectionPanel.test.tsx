import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { Mt5Bridge, Mt5LinkState } from '../../mt5/types';
import { DEFAULT_MT5_LINK_SETTINGS } from '../../mt5/types';
import { __resetMt5LinkStore } from '../../trading/market/useMt5Link';

const addExtension = vi.fn(async () => undefined);
vi.mock('../ConfigContext', () => ({
  useConfig: () => ({ addExtension, extensionsList: [] }),
}));
vi.mock('../../acp/config', () => ({
  acpReadConfig: vi.fn(async () => null),
  acpUpsertConfig: vi.fn(async () => undefined),
  hasConfiguredSecret: () => false,
}));
vi.mock('./LabConnectionCard', () => ({ LabConnectionCard: () => null }));

import { Mt5ConnectionPanel } from './Mt5ConnectionPanel';
import Mt5ConsoleView from '../dashboard/Mt5ConsoleView';

const baseState = (patch: Partial<Mt5LinkState> = {}): Mt5LinkState => ({
  settings: { ...DEFAULT_MT5_LINK_SETTINGS },
  status: {
    phase: 'error',
    detail: 'Connection failed',
    error: 'Could not start "uv": the program was not found.',
    serverName: '',
    serverVersion: '',
    commandLine: '',
    toolCount: 0,
    connectedAt: null,
    hasPassword: false,
  },
  tools: [],
  canEncrypt: true,
  uvCommand: 'uv',
  ...patch,
});

function installApi(state: Mt5LinkState) {
  const api: Mt5Bridge = {
    getState: vi.fn(async () => state),
    saveSettings: vi.fn(async (patch) => ({ ...state, settings: { ...state.settings, ...patch } })),
    connect: vi.fn(async () => state),
    disconnect: vi.fn(async () => state),
    call: vi.fn(async () => ({ ok: true, data: { connected: true }, text: '', durationMs: 3 })),
    diagnose: vi.fn(async () => ({ ok: false, steps: [], stderr: [] })),
    getLogs: vi.fn(async () => []),
    chooseProjectDir: vi.fn(async () => 'C:\\Users\\msi\\Documents\\ChatGPT\\MCP for M5T'),
    chooseFile: vi.fn(async () => null),
    onStatus: vi.fn(() => () => undefined),
  };
  (window as unknown as { electron: Record<string, unknown> }).electron = {
    ...((window as unknown as { electron?: Record<string, unknown> }).electron ?? {}),
    mt5: api,
  };
  return api;
}

describe('Mt5ConnectionPanel', () => {
  beforeEach(() => __resetMt5LinkStore());

  it('shows the real link error and the uv command it will run', async () => {
    const api = installApi(baseState());
    render(<Mt5ConnectionPanel />);
    expect(await screen.findByText(/the program was not found/)).toBeInTheDocument();
    fireEvent.click(
      screen.getAllByRole('button').find((b) => b.querySelector('svg.lucide-folder-open'))!
    );
    await waitFor(() => expect(api.chooseProjectDir).toHaveBeenCalled());
    expect(
      await screen.findByText(
        'uv --directory "C:\\Users\\msi\\Documents\\ChatGPT\\MCP for M5T" run --locked mt5-mcp'
      )
    ).toBeInTheDocument();
  });

  it('saves, registers the agent extension and connects', async () => {
    const state = baseState({
      settings: { ...DEFAULT_MT5_LINK_SETTINGS, projectDir: 'C:\\mcp' },
    });
    const api = installApi(state);
    render(<Mt5ConnectionPanel />);
    fireEvent.click(await screen.findByText('Save & connect'));
    await waitFor(() => expect(api.connect).toHaveBeenCalled());
    expect(api.saveSettings).toHaveBeenCalled();
    expect(addExtension).toHaveBeenCalledWith(
      'metatrader5',
      expect.objectContaining({
        type: 'stdio',
        cmd: 'uv',
        args: ['--directory', 'C:\\mcp', 'run', '--locked', 'mt5-mcp'],
        timeout: 120,
      }),
      true
    );
  });
});

describe('Mt5ConsoleView', () => {
  beforeEach(() => __resetMt5LinkStore());

  it('lists server tools and runs a read tool directly', async () => {
    const api = installApi(
      baseState({
        status: { ...baseState().status, phase: 'ready', error: null, toolCount: 1 },
        tools: [
          {
            name: 'mt5_status',
            description: 'Account status',
            inputSchema: { type: 'object', properties: {} },
            params: [],
            required: [],
          },
        ],
      })
    );
    render(
      <MemoryRouter>
        <Mt5ConsoleView />
      </MemoryRouter>
    );
    expect(await screen.findByText('Account status')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Run'));
    await waitFor(() => expect(api.call).toHaveBeenCalledWith('mt5_status', {}));
  });
});
