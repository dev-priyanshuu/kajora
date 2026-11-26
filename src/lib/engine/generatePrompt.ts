export interface PromptOptions {
  instruction: string;
  /** seedance: refer to inputs as [Video 1]/[Image N] (BytePlus syntax). generic: plain wording. */
  style?: 'seedance' | 'generic';
  /** Number of reference images of the same product (different angles). Default 1. */
  imageCount?: number;
}

/**
 * Builds the editing prompt. The reference photos are product shots that usually contain a showroom
 * background; the model tends to copy that scene into the video, so the prompt states explicitly that the
 * images are product-only references and that the room must come exclusively from the input video.
 * It cannot guarantee exact product identity or dimensions.
 */
export function generatePrompt({ instruction, style = 'seedance', imageCount = 1 }: PromptOptions): string {
  const seed = style === 'seedance';
  const multi = imageCount > 1;
  const vid = seed ? '[Video 1]' : 'the input video';
  const imgs = seed
    ? (multi ? `[Image 1] to [Image ${imageCount}]` : '[Image 1]')
    : (multi ? 'the reference images' : 'the reference image');
  const imgNoun = multi ? 'are product photos of the same furniture from different angles' : 'is a product photo of the furniture';
  const text = instruction.trim().replace(/\s+/g, ' ');

  return [
    `Edit ${vid}: add exactly one new object to it, the furniture from ${imgs}, and change nothing else.`,
    `${imgs} ${imgNoun}. Use them ONLY to learn what the furniture itself looks like (shape, colour, fabric, tufting, cushions, legs, proportions). IGNORE everything else in those photos: any backdrop (plain white or a room), walls, floor, carpet, stairs, windows, curtains, lamps, ceiling, decor and lighting must NOT appear anywhere in the output.`,
    `The room is exactly the room in ${vid}, in every frame from the first to the last. Keep every wall, door, window, ceiling, fan, light fixture, floor tile, crack, stain, switch, cable, clutter and every other object exactly as it is in ${vid}, with the same colours, lighting and original camera movement and framing. Do not redesign, relight, clean, repair, restyle, extend or replace any part of the room. Do not invent new rooms or areas; wherever the camera looks, show what ${vid} shows.`,
    `Placement: ${text}`,
    'Put the furniture on the floor at realistic real-world size with correct perspective and orientation for the camera. Add soft contact shadows on the floor that match the room\'s own lighting. Keep it fixed in place as the camera moves, so it never drifts, floats, morphs or flickers between frames. If a person or object passes in front of it, they must correctly hide part of it.',
    `The result must look like ${vid} with only the furniture added.`,
  ].join('\n');
}
