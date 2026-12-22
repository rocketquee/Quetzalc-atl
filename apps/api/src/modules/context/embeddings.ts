import type { ContextSourceType } from '@quetzalcoatl/contracts';

export const EMBEDDING_DIMENSIONS = 1536;

export interface TextChunk {
  sourcePath: string;
  sourceType: ContextSourceType;
  chunkIndex: number;
  content: string;
}

function normalizeTokenText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_.\-/]+/g, ' ')
    .trim();
}

function fnv1aHash(token: string, seed = 2166136261): number {
  let hash = seed >>> 0;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Deterministic L2-normalized 1536-dim embedding based on unigram + bigram
 * signed feature hashing. Enables repeatable pgvector storage and semantic
 * cosine search offline/without external embedding keys.
 */
export function embedTextDeterministic(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  const normalized = normalizeTokenText(text);
  if (!normalized) return vec;

  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2);
  const features: Array<{ key: string; weight: number }> = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;
    features.push({ key: `u:${tok}`, weight: 1.0 });
    const next = tokens[i + 1];
    if (next) {
      features.push({ key: `b:${tok}_${next}`, weight: 0.7 });
    }
  }

  for (const feat of features) {
    const idx = fnv1aHash(feat.key) % EMBEDDING_DIMENSIONS;
    const sign = (fnv1aHash(feat.key, 3331) & 1) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + sign * feat.weight;
  }

  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
    const val = vec[i] ?? 0;
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
      vec[i] = Number(((vec[i] ?? 0) / norm).toFixed(6));
    }
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export function chunkMarkdown(
  sourcePath: string,
  sourceType: ContextSourceType,
  content: string,
  maxChars = 650,
): TextChunk[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  const sections = trimmed.split(/(?=^#{1,3}\s+)/m);
  const chunks: TextChunk[] = [];
  let buffer = '';

  const flush = () => {
    const cleaned = buffer.trim();
    if (!cleaned) return;
    chunks.push({
      sourcePath,
      sourceType,
      chunkIndex: chunks.length,
      content: cleaned,
    });
    buffer = '';
  };

  for (const section of sections) {
    const paragraphs = section.split(/\n{2,}/);
    for (const para of paragraphs) {
      const candidate = para.trim();
      if (!candidate) continue;
      if (buffer.length > 0 && buffer.length + candidate.length + 2 > maxChars) {
        flush();
      }
      if (candidate.length > maxChars) {
        for (let offset = 0; offset < candidate.length; offset += maxChars) {
          if (buffer.length > 0) flush();
          buffer = candidate.slice(offset, offset + maxChars);
          flush();
        }
      } else {
        buffer = buffer.length > 0 ? `${buffer}\n\n${candidate}` : candidate;
      }
    }
    flush();
  }

  return chunks;
}

export async function generateEmbedding(
  text: string,
  options?: { openAiApiKey?: string; fetchImpl?: typeof fetch },
): Promise<number[]> {
  if (!options?.openAiApiKey) {
    return embedTextDeterministic(text);
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.openAiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'text-embedding-3-small',
        input: text.slice(0, 8000),
      }),
    });
    if (!res.ok) {
      return embedTextDeterministic(text);
    }
    const data = (await res.json()) as {
      data?: Array<{ embedding?: number[] }>;
    };
    const embedding = data.data?.[0]?.embedding;
    if (!embedding || embedding.length !== EMBEDDING_DIMENSIONS) {
      return embedTextDeterministic(text);
    }
    return embedding;
  } catch {
    return embedTextDeterministic(text);
  }
}
