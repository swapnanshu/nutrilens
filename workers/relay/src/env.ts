/**
 * Minimal structural interfaces matching Cloudflare Workers runtime bindings
 * (KVNamespace & Workers AI) so workers/relay typechecks and unit-tests cleanly
 * offline without requiring runtime global mocks.
 */

export interface RelayKVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface WorkersAiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

export interface WorkersAiRunInput {
  messages: WorkersAiChatMessage[];
  max_tokens?: number;
  temperature?: number;
  chat_template_kwargs?: { enable_thinking?: boolean };
}

export interface WorkersAiRunOutput {
  response?: string | Record<string, unknown>;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    neurons?: number;
  };
}

export interface RelayAiBinding {
  run(model: string, input: WorkersAiRunInput): Promise<WorkersAiRunOutput>;
}

export interface RelayEnv {
  AI: RelayAiBinding;
  QUOTA_KV: RelayKVNamespace;
  DAILY_NEURON_LIMIT?: string;
  DEFAULT_TOKEN_DAILY_LIMIT?: string;
  VLM_MODEL_ID?: string;
  ESTIMATED_NEURONS_PER_CALL?: string;
}
