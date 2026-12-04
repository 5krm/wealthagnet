/**
 * Registers the embedded llama.cpp server as the "WealthAgent Local" provider in the agent
 * backend, so every agent can use the running local model. The port can change between
 * launches, so the provider is updated each time the server becomes ready.
 */
import {
  acpCreateCustomProviderFromRequest,
  acpListProviderDetails,
  acpUpdateCustomProviderFromRequest,
} from '../acp/providers';
import type { UpdateCustomProviderRequest } from '../types/providers';
import { LOCAL_AI_PROVIDER_DISPLAY_NAME } from './types';

export const LOCAL_AI_PROVIDER_ID = 'custom_wealthagent_local';

export interface LocalConnection {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export function buildProviderRequest(conn: LocalConnection): UpdateCustomProviderRequest {
  return {
    engine: 'openai',
    display_name: LOCAL_AI_PROVIDER_DISPLAY_NAME,
    api_url: `${conn.baseUrl.replace(/\/+$/, '')}/v1`,
    api_key: conn.apiKey,
    requires_auth: true,
    models: [conn.model],
    supports_streaming: true,
    toolshim: false,
    headers: {},
  };
}

/** Creates or updates the provider and returns its id. */
export async function registerLocalProvider(conn: LocalConnection): Promise<string> {
  const request = buildProviderRequest(conn);
  const providers = await acpListProviderDetails();
  const existing =
    providers.find((p) => p.name === LOCAL_AI_PROVIDER_ID) ??
    providers.find((p) => p.metadata?.display_name === LOCAL_AI_PROVIDER_DISPLAY_NAME);
  if (existing) {
    await acpUpdateCustomProviderFromRequest(existing.name, request);
    return existing.name;
  }
  const { provider_name } = await acpCreateCustomProviderFromRequest(request);
  return provider_name;
}
