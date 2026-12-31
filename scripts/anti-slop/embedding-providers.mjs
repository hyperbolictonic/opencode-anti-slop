/**
 * embedding-providers.mjs — the embedding providers setup can offer, and what
 * each one needs that the OpenAI request shape does not carry.
 *
 * Pure data and string building: detection and writing live in
 * setup-embeddings.mjs, transport in embeddings.mjs.
 *
 * Zero dependencies (Node >= 18, ESM).
 */

/**
 * Provider presets, in the order setup lists them. `paid` providers are only
 * ever chosen by a person. `models: null` means ask the server what it has.
 */
export const EMBEDDING_PROVIDERS = {
  'opencode-go': {
    label: 'OpenCode Go',
    endpoint: 'https://opencode.ai/inference/go/openai/v1/embeddings',
    models: ['qwen3-embedding-8b'],
    keyEnv: 'OPENCODE_API_KEY',
    paid: true,
  },
  openrouter: {
    label: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1/embeddings',
    models: ['qwen/qwen3-embedding-8b'],
    keyEnv: 'OPENROUTER_API_KEY',
    paid: true,
  },
  voyage: {
    label: 'Voyage AI',
    endpoint: 'https://ai.mongodb.com/v1/embeddings',
    models: ['voyage-code-4'],
    keyEnv: 'VOYAGE_API_KEY',
    paid: true,
  },
  ollama: {
    label: 'Ollama (local)',
    endpoint: 'http://localhost:11434/v1/embeddings',
    models: null,
    suggest: 'ollama pull embeddinggemma-2:270m',
    paid: false,
  },
  lmstudio: {
    label: 'LM Studio (local)',
    endpoint: 'http://localhost:1234/v1/embeddings',
    models: null,
    suggest: 'download an EmbeddingGemma 2 text model in LM Studio and start its server',
    paid: false,
  },
};

/** Local models setup prefers when a server has several, best small code model first. */
const LOCAL_PREFERENCE = [/embeddinggemma-2/i, /qwen3-embedding/i, /embeddinggemma/i, /embed/i];

/** The embedding model to use from a local server's list, or null when it has none. */
export function pickLocalModel(ids) {
  for (const pattern of LOCAL_PREFERENCE) {
    const hit = ids.find((id) => pattern.test(id));
    if (hit) return hit;
  }
  return null;
}

const TASK = 'Given a job a developer describes, retrieve the component or function that already does it';

/**
 * Whether text sent to `model` is labelled as a query or a document. Gemma is
 * trained to need it. Qwen recommends it for queries, but the shipped numbers
 * were measured without it, so there it is opt-in (`prompts: true`).
 */
export function usesPrompts(model, prompts) {
  return prompts ?? /embeddinggemma/i.test(model);
}

/** `text` as `model` expects it for `role` ('query' | 'document'); unknown models get it unchanged. */
export function promptedText(text, model, role) {
  if (/embeddinggemma/i.test(model)) {
    return role === 'query' ? `task: code retrieval | query: ${text}` : `title: none | text: ${text}`;
  }
  if (/qwen3-embedding/i.test(model) && role === 'query') return `Instruct: ${TASK}\nQuery:${text}`;
  return text;
}

/** Request body for one batch. Voyage names the role and the dimension its own way. */
export function embeddingBody({ endpoint, model, input, role, dim }) {
  if (/^https:\/\/(ai\.mongodb\.com|api\.voyageai\.com)\//.test(endpoint)) {
    return { model, input, input_type: role, ...(dim ? { output_dimension: dim } : {}) };
  }
  return { model, input, ...(dim ? { dimensions: dim } : {}) };
}
