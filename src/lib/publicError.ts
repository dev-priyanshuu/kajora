/**
 * Turns an internal failure (provider errors, hints) into a short message that is safe and useful for customers.
 * Never leaks provider names, ids, or raw error bodies.
 */
export function publicError(raw: string | null | undefined): string {
  const e = raw ?? '';
  if (/pixel count|too small|resolution/i.test(e) && /pixel|small|width|height/i.test(e))
    return 'Your video is too small (low resolution). Please record it again at 720p or higher (at least about 640×640 pixels) and upload it again.';
  if (/face|moderat|safety|policy|blocked/i.test(e))
    return 'We could not use this video because it may contain people or content that is not allowed. Please try a clip of the empty room without people.';
  if (/at most \d+(\.\d+)?s|too long|duration/i.test(e))
    return 'Your video is too long. Please upload a shorter clip (15 seconds or less) and try again.';
  if (/unsupported|codec|format|not a readable video|could not read/i.test(e))
    return 'We could not read this video file. Please upload an MP4 (H.264) video and try again.';
  if (/timed out|timeout/i.test(e))
    return 'This is taking longer than expected. Please try again in a few minutes.';
  return 'We could not process this video. Please try again with a different clip, or contact us.';
}
