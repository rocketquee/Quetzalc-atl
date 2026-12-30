import type { ModelDescriptor } from './types.js';

type RankableModel = Pick<ModelDescriptor, 'id' | 'label' | 'modality'>;

const NON_CHAT_ID_PATTERNS: ReadonlyArray<RegExp> = [
  // Embeddings & retrieval
  /(?:^|[-_/:])embed(?:ding|dings|qa)?(?:$|[-_/:])/i,
  /\bbge-/i,
  /\be5-/i,
  /snowflake-arctic-embed/i,
  /nv-embed/i,
  /nemoretriever/i,
  /\bretriever\b/i,
  // Rerankers
  /rerank/i,
  // Moderation / safety / guard / reward
  /moderation/i,
  /llama-guard/i,
  /shieldgemma/i,
  /(?:^|[-_/:])guard(?:$|[-_/:])/i,
  /(?:^|[-_/:])reward(?:$|[-_/:])/i,
  /content-safety/i,
  /\baegis\b/i,
  // Audio / speech / TTS / ASR
  /\btts\b/i,
  /tts-/i,
  /whisper/i,
  /transcribe/i,
  /realtime/i,
  /audio-preview/i,
  /(?:^|[-_/:])speech(?:$|[-_/:])/i,
  /\briva\b/i,
  /parakeet/i,
  /\bcanary\b/i,
  /fastpitch/i,
  /hifigan/i,
  /magpie/i,
  // Image / video / 3D / diffusion / OCR / science utilities
  /dall-e/i,
  /gpt-image/i,
  /\bimagen\b/i,
  /(?:^|[-_/:])flux(?:$|[-_/:])/i,
  /stable-diffusion/i,
  /\bsdxl\b/i,
  /\bsd3\b/i,
  /\bcosmos\b/i,
  /\bedify\b/i,
  /\bfuyu\b/i,
  /neva-parse/i,
  /\bdeplot\b/i,
  /paligemma/i,
  /paddleocr/i,
  /ocdrnet/i,
  /grounding-dino/i,
  /segment-anything/i,
  /vista3d/i,
  /corrdiff/i,
  /fourcastnet/i,
  /alphafold/i,
  /esmfold/i,
  /diffdock/i,
  /molmim/i,
  /bionemo/i,
  /genmol/i,
  /\bprotein\b/i,
  /\bevo2\b/i,
  /(?:^|[-_/:])rna(?:$|[-_/:])/i,
  /(?:^|[-_/:])sora(?:$|[-_/:])/i,
  /(?:^|[-_/:])veo(?:$|[-_/:])/i,
  /\blyria\b/i,
  /\bchirp\b/i,
  // Retired / non-chat NVIDIA NIM models often returned by GET /v1/models
  /llama-3\.1-nemotron-70b-instruct/i,
  /nemotron-4-340b/i,
  /(?:^|[-_/:])(?:base|steerlm|deprecated|retired|legacy)(?:$|[-_/:])/i,
  /nv-embedqa/i,
  /nemotron-content-safety/i,
  /-parse\b/i,
  /-rag\b/i,
  /chatqa/i,
  /usdcode/i,
  /dracarys/i,
  // Non-chat / unsupported Google Gemini models
  /(?:^|[-_/:])live(?:$|[-_/:])/i,
  /native-audio/i,
  /(?:^|[-_/:])audio(?:$|[-_/:])/i,
  /(?:^|[-_/:])aqa(?:$|[-_/:])/i,
  /gemini-1\.0/i,
  /gemini-pro-vision/i,
  /computer-use/i,
  /\brobotics\b/i,
  /learnlm/i,
  /embedding-gecko/i,
  /gemini-exp-1114/i,
  /gemini-exp-1121/i,
  // Legacy non-chat completion models
  /^(?:openai\/)?(?:babbage|davinci|ada|curie|text-davinci|text-curie|text-babbage|text-ada|gpt-3\.5-turbo-instruct)/i,
];

export function isChatUsableModel(model: RankableModel): boolean {
  if (model.modality === 'image') return false;
  const id = model.id.trim().toLowerCase();
  if (!id) return false;
  return !NON_CHAT_ID_PATTERNS.some((re) => re.test(id));
}

export function extractParamSizeBillions(modelId: string): number {
  const lower = modelId.toLowerCase();
  const moeMatch = /(?:^|[-_/:])(\d+)x(\d+(?:\.\d+)?)b(?=$|[-_/:])/i.exec(lower);
  if (moeMatch?.[1] && moeMatch[2]) {
    const experts = Number.parseFloat(moeMatch[1]);
    const size = Number.parseFloat(moeMatch[2]);
    if (Number.isFinite(experts) && Number.isFinite(size)) {
      return experts * size;
    }
  }
  let maxSize = 0;
  for (const match of lower.matchAll(
    /(?:^|[-_/:])(\d+(?:\.\d+)?)b(?=$|[-_/:])/gi,
  )) {
    const val = Number.parseFloat(match[1] ?? '0');
    if (Number.isFinite(val) && val > maxSize && val <= 2000) {
      maxSize = val;
    }
  }
  return maxSize;
}

export function extractVersionScore(modelId: string): number {
  const lower = modelId.toLowerCase();
  const specialModel = /(?:^|[-_/:])(gpt-5|grok-4|o4|o3|o1)(?=$|[-_/:])/i.exec(
    lower,
  );
  if (specialModel?.[1]) {
    const token = specialModel[1];
    if (token === 'gpt-5') return 50;
    if (token === 'grok-4' || token === 'o4') return 40;
    if (token === 'o3') return 35;
    if (token === 'o1') return 25;
  }

  const semver = /(?:^|[-_/:v])(\d+)\.(\d+)(?=$|[-_/:.])/i.exec(lower);
  if (semver?.[1] && semver[2]) {
    const major = Number.parseInt(semver[1], 10);
    const minor = Number.parseInt(semver[2], 10);
    if (Number.isFinite(major) && Number.isFinite(minor) && major <= 20) {
      return major * 10 + Math.min(9, minor);
    }
  }

  const claudeDashed = /claude-(\d+)-(\d+)/i.exec(lower);
  if (claudeDashed?.[1] && claudeDashed[2]) {
    return (
      Number.parseInt(claudeDashed[1], 10) * 10 +
      Math.min(9, Number.parseInt(claudeDashed[2], 10))
    );
  }

  const singleMajor =
    /(?:gpt|gemini|claude|grok|llama|qwen|mistral|deepseek|kimi|command|r|v)-?(\d{1,2})(?=$|[-_/:])/i.exec(
      lower,
    );
  if (singleMajor?.[1]) {
    const major = Number.parseInt(singleMajor[1], 10);
    if (Number.isFinite(major) && major <= 20) {
      return major * 10;
    }
  }

  return 0;
}

export interface ModelCapabilityScore {
  tier: 1 | 2 | 3;
  score: number;
  paramSizeB: number;
  versionScore: number;
}

export function scoreModelCapability(
  model: RankableModel,
): ModelCapabilityScore {
  const id = model.id.toLowerCase();
  const paramSizeB = extractParamSizeBillions(id);
  const versionScore = extractVersionScore(id);

  const isMini = /(?:^|[-_/:])mini(?=$|[-_/:])/i.test(id);
  const isNano = /(?:^|[-_/:])nano(?=$|[-_/:])/i.test(id);
  const isLite = /(?:^|[-_/:])lite(?=$|[-_/:])/i.test(id);
  const isHaiku = /haiku/i.test(id);
  const isSmall = /(?:^|[-_/:])small(?=$|[-_/:])/i.test(id);
  const isInstant = /(?:^|[-_/:])instant(?=$|[-_/:])/i.test(id);
  const isTiny = /(?:^|[-_/:])(?:tiny|micro)(?=$|[-_/:])/i.test(id);
  const isSmallDistill =
    /distill/i.test(id) && paramSizeB > 0 && paramSizeB <= 14;
  const isLight =
    isMini || isNano || isLite || isHaiku || isSmall || isInstant || isTiny;

  let tier: 1 | 2 | 3 = 2;
  let score = 220;

  // Gemini family: always prioritize newest numeric version (3.x > 2.5 > 2.0)
  // before generic light/lite guards so e.g. gemini-3.5-flash-lite beats retired gemini-2.5-pro.
  const geminiMatch = /gemini-(\d+)(?:\.(\d+))?/i.exec(id);
  if (geminiMatch?.[1]) {
    const major = Number.parseInt(geminiMatch[1], 10);
    const minor = Number.parseInt(geminiMatch[2] ?? '0', 10);
    const isPro = /(?:^|[-_/:])(?:pro|ultra)(?=$|[-_/:])/i.test(id);
    const isFlash = /flash/i.test(id);
    const isFlashLite = /flash-lite|(?:^|[-_/:])lite(?=$|[-_/:])/i.test(id);

    if (major >= 3) {
      const bump = Math.min(8, minor);
      tier = 1;
      if (isPro) score = 392 + bump;
      else if (isFlashLite) score = 368 + bump;
      else if (isFlash) score = 380 + bump;
      else score = 376 + bump;
    } else if (major === 2 && minor >= 5) {
      if (isFlashLite) {
        tier = 3;
        score = 185;
      } else if (isPro) {
        tier = 2;
        score = 285;
      } else if (isFlash) {
        tier = 2;
        score = 275;
      } else {
        tier = 2;
        score = 270;
      }
    } else if (major === 2) {
      if (isFlashLite) {
        tier = 3;
        score = 162;
      } else if (isPro) {
        tier = 2;
        score = 260;
      } else if (isFlash) {
        tier = 2;
        score = 250;
      } else {
        tier = 2;
        score = 245;
      }
    } else {
      tier = 3;
      score = isPro ? 175 : 150;
    }
  }
  // Guard small / distilled / light models first so they never outrank flagships
  else if (/(?:^|[-_/:])o4-mini(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 348;
  } else if (/(?:^|[-_/:])o3-mini(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 345;
  } else if (/gpt-4\.1-mini/i.test(id)) {
    tier = 3;
    score = 192;
  } else if (/gpt-4o-mini/i.test(id)) {
    tier = 3;
    score = 186;
  } else if (isHaiku) {
    tier = 3;
    score = /claude-3[.-]5-haiku/i.test(id) ? 184 : 180;
  } else if (/grok-3-mini/i.test(id)) {
    tier = 3;
    score = 182;
  } else if (/gpt-5-mini/i.test(id)) {
    tier = 3;
    score = 196;
  } else if (/gpt-4\.1-nano|gpt-5-nano/i.test(id) || isNano) {
    tier = 3;
    score = 148;
  } else if (/mistral-small/i.test(id) || isSmall) {
    tier = 3;
    score = 174;
  } else if (/flash-lite/i.test(id) || isLite) {
    tier = 3;
    score = /2\.5/.test(id) ? 168 : 162;
  } else if (isTiny || (paramSizeB > 0 && paramSizeB <= 4)) {
    tier = 3;
    score = 130;
  } else if (
    isInstant ||
    isSmallDistill ||
    (paramSizeB > 0 && paramSizeB <= 12)
  ) {
    tier = 3;
    score = 160;
  } else if (isLight) {
    tier = 3;
    score = 172;
  }
  // Tier 1: Flagship / Reasoning / Top capacity
  else if (/(?:^|[-_/:])gpt-5(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 396;
  } else if (/(?:^|[-_/:])(?:o3-pro|o4)(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 394;
  } else if (/claude-opus-4|opus-4/i.test(id)) {
    tier = 1;
    score = 392;
  } else if (/(?:^|[-_/:])o3(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 390;
  } else if (/gemini-3.*pro|gemini-2\.5-pro/i.test(id)) {
    tier = 1;
    score = 388;
  } else if (/llama-4-maverick/i.test(id)) {
    tier = 1;
    score = 386;
  } else if (/deepseek-v3\.2|deepseek-r1|deepseek-reasoner/i.test(id)) {
    tier = 1;
    score = 384;
  } else if (/(?:^|[-_/:])grok-4(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 384;
  } else if (/gpt-4\.5|gpt-4\.1/i.test(id)) {
    tier = 1;
    score = 382;
  } else if (/claude-sonnet-4|sonnet-4/i.test(id)) {
    tier = 1;
    score = 380;
  } else if (/llama-3\.3-nemotron-super|nemotron-super/i.test(id)) {
    tier = 1;
    score = 382;
  } else if (/llama-3\.1-405b/i.test(id) || paramSizeB >= 400) {
    tier = 1;
    score = 378;
  } else if (/qwen3-235b|qwen3/i.test(id)) {
    tier = 1;
    score = 378;
  } else if (/sonar-deep-research|sonar-reasoning-pro/i.test(id)) {
    tier = 1;
    score = 377;
  } else if (/claude-3[.-]7-sonnet|claude-3-opus|(?:^|[-_/:])opus(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 376;
  } else if (/llama-4-scout/i.test(id)) {
    tier = 1;
    score = 376;
  } else if (/kimi-k2|gpt-oss-120b/i.test(id)) {
    tier = 1;
    score = 374;
  } else if (/(?:^|[-_/:])grok-3(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 372;
  } else if (/qwq-32b|qwen-?2\.5-72b/i.test(id)) {
    tier = 1;
    score = 372;
  } else if (/nemotron-ultra|nemotron-253b|llama-3\.1-nemotron-ultra/i.test(id)) {
    tier = 1;
    score = 370;
  } else if (/claude-3[.-]5-sonnet|(?:^|[-_/:])sonnet(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 368;
  } else if (/sonar-pro/i.test(id)) {
    tier = 1;
    score = 366;
  } else if (/mistral-large/i.test(id)) {
    tier = 1;
    score = 364;
  } else if (/command-a/i.test(id)) {
    tier = 1;
    score = 362;
  } else if (/(?:^|[-_/:])o1(?=$|[-_/:])/i.test(id)) {
    tier = 1;
    score = 360;
  } else if (paramSizeB >= 100) {
    tier = 1;
    score = 355;
  }
  // Tier 2: Balanced / General use
  else if (/(?:^|[-_/:])gpt-4o(?=$|[-_/:])/i.test(id)) {
    tier = 2;
    score = 292;
  } else if (/nemotron-super|nemotron-70b|llama-3\.1-nemotron-70b/i.test(id)) {
    tier = 2;
    score = 286;
  } else if (/deepseek-v3|deepseek-chat/i.test(id)) {
    tier = 2;
    score = 284;
  } else if (/llama-3\.3-70b/i.test(id)) {
    // Demoted because meta/llama-3.3-70b-instruct returned HTTP 410 on live NVIDIA NIM
    tier = 2;
    score = 276;
  } else if (/llama-3\.1-70b|llama-3-70b/i.test(id) || paramSizeB >= 70) {
    tier = 2;
    score = 274;
  } else if (/codestral|devstral|mistral-medium/i.test(id)) {
    tier = 2;
    score = 268;
  } else if (/sonar-reasoning/i.test(id)) {
    tier = 2;
    score = 266;
  } else if (/(?:^|[-_/:])grok-2(?=$|[-_/:])/i.test(id)) {
    tier = 2;
    score = 260;
  } else if (/(?:^|[-_/:])sonar(?=$|[-_/:])/i.test(id)) {
    tier = 2;
    score = 256;
  } else if (/gemini-1\.5-flash/i.test(id)) {
    tier = 2;
    score = 250;
  } else if (paramSizeB >= 30) {
    tier = 2;
    score = 264;
  } else if (paramSizeB >= 20) {
    tier = 2;
    score = 255;
  } else if (paramSizeB >= 14) {
    tier = 2;
    score = 235;
  }

  // Prefer stable production models over preview/experimental/deprecated releases
  if (/(?:^|[-_/:])(?:exp|experimental|deprecated|legacy|preview)(?=$|[-_/:])/i.test(id)) {
    score -= 12;
  }

  return { tier, score, paramSizeB, versionScore };
}

export interface RankedModelsResult<T extends RankableModel> {
  models: T[];
  totalCount: number;
  filteredOutCount: number;
  recommendedModelId: string | null;
}

export function rankAndFilterModels<T extends RankableModel>(
  models: readonly T[],
  options?: { includeAll?: boolean },
): RankedModelsResult<T> {
  const seen = new Set<string>();
  const deduped: T[] = [];
  for (const model of models) {
    const key = model.id.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(model);
  }

  const totalCount = deduped.length;
  const filtered = options?.includeAll
    ? deduped
    : deduped.filter((m) => isChatUsableModel(m));
  const filteredOutCount = totalCount - filtered.length;

  const scored = filtered.map((model) => ({
    model,
    rank: scoreModelCapability(model),
  }));

  scored.sort((a, b) => {
    if (a.rank.tier !== b.rank.tier) return a.rank.tier - b.rank.tier;
    if (b.rank.score !== a.rank.score) return b.rank.score - a.rank.score;
    if (b.rank.versionScore !== a.rank.versionScore) {
      return b.rank.versionScore - a.rank.versionScore;
    }
    if (b.rank.paramSizeB !== a.rank.paramSizeB) {
      return b.rank.paramSizeB - a.rank.paramSizeB;
    }
    return a.model.id.localeCompare(b.model.id);
  });

  const sortedModels = scored.map((entry) => entry.model);
  const firstUsable = sortedModels.find((m) => isChatUsableModel(m));

  return {
    models: sortedModels,
    totalCount,
    filteredOutCount,
    recommendedModelId: firstUsable?.id ?? sortedModels[0]?.id ?? null,
  };
}
