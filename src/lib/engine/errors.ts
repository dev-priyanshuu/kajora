export type ErrorCode =
  | 'CONFIG_MISSING_KEY' | 'CONFIG_INVALID' | 'INPUT_INVALID' | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT' | 'MODEL_NOT_FOUND' | 'MODEL_NOT_V2V' | 'MODEL_UNVERIFIED'
  | 'UPLOAD_BLOCKED' | 'AUTH_INVALID_KEY' | 'INSUFFICIENT_CREDITS' | 'ACCESS_DENIED'
  | 'BAD_REQUEST' | 'PAYLOAD_TOO_LARGE' | 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE'
  | 'TIMEOUT' | 'GENERATION_FAILED' | 'OUTPUT_URL_MISSING' | 'DOWNLOAD_FAILED'
  | 'OUTPUT_INVALID' | 'FFMPEG_MISSING' | 'NETWORK';

export class PipelineError extends Error {
  constructor(public code: ErrorCode, message: string, public hint?: string) {
    super(message);
    this.name = 'PipelineError';
  }
}

/** Remove any occurrence of the secret (and bearer tokens) from text. */
export function redact(text: string, secret?: string): string {
  let out = text;
  if (secret && secret.length >= 6) out = out.split(secret).join('***');
  return out.replace(/Bearer\s+[A-Za-z0-9._-]{8,}/g, 'Bearer ***').replace(/sk-or-[A-Za-z0-9_-]+/g, 'sk-or-***');
}

/** Map an OpenRouter HTTP error to an actionable PipelineError. */
export function fromHttpStatus(status: number, body: string, secret?: string): PipelineError {
  const detail = redact(body.slice(0, 600), secret);
  const bodyLc = body.toLowerCase();
  switch (status) {
    case 400:
      if (/video|reference|input_references/.test(bodyLc) && /(unsupported|not support|invalid|face|moderat|format|codec|duration|resolution)/.test(bodyLc))
        return new PipelineError('BAD_REQUEST', `Provider rejected the input (400): ${detail}`,
          'Check video format/codec/duration/resolution, the reference image, and that the clip has no real human faces (Seedance 2.0 restriction).');
      return new PipelineError('BAD_REQUEST', `Bad request (400): ${detail}`, 'Check model id, duration, resolution and aspect ratio against GET /api/v1/videos/models.');
    case 401:
      return new PipelineError('AUTH_INVALID_KEY', 'OpenRouter rejected the API key (401).', 'Check OPENROUTER_API_KEY in .env (create a key at https://openrouter.ai/keys).');
    case 402:
      return new PipelineError('INSUFFICIENT_CREDITS', 'Insufficient OpenRouter credits (402).', 'Add credits at https://openrouter.ai/credits and retry.');
    case 403:
      return new PipelineError('ACCESS_DENIED', `Access to this model/request was denied (403): ${detail}`, 'Check model access, provider/data-policy settings, content moderation, and key restrictions.');
    case 404:
      return new PipelineError('MODEL_NOT_FOUND', `Not found (404): ${detail}`, 'Check OPENROUTER_MODEL or the job id.');
    case 413:
      return new PipelineError('PAYLOAD_TOO_LARGE', 'Request too large (413).', 'Use a public URL (VIDEO_PUBLIC_URL) instead of inline data, or lower MAX_VIDEO_MB so the clip is compressed.');
    case 429:
      return new PipelineError('RATE_LIMITED', 'Rate limited by OpenRouter (429).', 'Wait and retry; reduce request frequency.');
    default:
      if (status >= 500) return new PipelineError('PROVIDER_UNAVAILABLE', `Provider/OpenRouter unavailable (${status}): ${detail}`, 'Transient; retry later or set provider.order/only to another endpoint.');
      return new PipelineError('BAD_REQUEST', `Unexpected HTTP ${status}: ${detail}`);
  }
}
