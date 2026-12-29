/**
 * Pure, zero-dependency Phase 20/23 catalog:
 * 20 Built-In Cold-Start Armory Visual Style Presets paired 1-to-1 with
 * the 20 optical CSS + FFmpeg LUT grades in finishing-look-engine.ts.
 */
import type { LookPresetSlug } from '@/lib/types/phase8-finishing-nle.types';

export type ArmoryStyleGroup = '2d_anime' | '2_5d' | 'cinema' | 'genre';

export interface ArmoryStylePreset {
  id: string;
  name: string;
  group: ArmoryStyleGroup;
  groupLabel: string;
  shortTag: string;
  promptSnippet: string;
  negativeHint: string;
  recommendedLutPreset: LookPresetSlug;
  recommendedGrainEnabled: boolean;
}

export const ARMORY_STYLE_GROUPS: ReadonlyArray<{
  key: 'all' | ArmoryStyleGroup;
  label: string;
}> = [
  { key: 'all', label: 'All (20)' },
  { key: '2d_anime', label: '2D Anime' },
  { key: '2_5d', label: '2.5D' },
  { key: 'cinema', label: 'Cinema' },
  { key: 'genre', label: 'Genre' },
];

export const BUILTIN_ARMORY_STYLE_GALLERY: ReadonlyArray<ArmoryStylePreset> = [
  {
    id: 'style-modern-tv-sakuga',
    name: 'Modern TV Sakuga Broadcast',
    group: '2d_anime',
    groupLabel: '2D Anime',
    shortTag: 'Clean Cel',
    promptSnippet:
      'modern Japanese 2D TV broadcast anime cel shading, crisp variable-weight ink linework, vivid flat color planes, clean painted gouache backgrounds, sharp character separation, zero film grain',
    negativeHint: '3D CGI plastic, live action skin pores, film grain, halation blur',
    recommendedLutPreset: 'anime_cel_broadcast',
    recommendedGrainEnabled: false,
  },
  {
    id: 'style-90s-hand-inked-ova',
    name: '90s Hand-Inked OVA Cel',
    group: '2d_anime',
    groupLabel: '2D Anime',
    shortTag: 'OVA Retro',
    promptSnippet:
      '1990s hand-inked Japanese OVA acetate cel animation, crisp dark india-ink outlines, painted airbrush sky gradients, subtle warm backlit optical sheen, deep hand-painted shadow blocks',
    negativeHint: 'glossy 3D render, sterile neon gradients, modern vector smoothness',
    recommendedLutPreset: 'ova_90s_cel',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-shonen-impact-mono',
    name: 'Shonen Impact Monochrome Accent',
    group: '2d_anime',
    groupLabel: '2D Anime',
    shortTag: 'High-Contrast',
    promptSnippet:
      'dynamic shonen key-animation aesthetic, stark ink-black shadows, desaturated slate backdrop with single high-chroma terracotta accent glow, razor-sharp kinetic speedlines',
    negativeHint: 'pastel wash, low contrast fog, soft blurry edges, photoreal skin',
    recommendedLutPreset: 'shonen_impact_mono',
    recommendedGrainEnabled: false,
  },
  {
    id: 'style-cozy-watercolor-anime',
    name: 'Cozy Watercolor Anime',
    group: '2d_anime',
    groupLabel: '2D Anime',
    shortTag: 'Pastoral',
    promptSnippet:
      'warm hand-painted watercolor anime background art, soft golden afternoon bounce light, gentle colored-pencil contours, airy breathable foliage, calm nostalgic color harmony',
    negativeHint: 'harsh black ink shadows, neon cyberpunk, metallic CGI sheen',
    recommendedLutPreset: 'cozy_watercolor_anime',
    recommendedGrainEnabled: false,
  },
  {
    id: 'style-woodblock-gouache-25d',
    name: 'Woodblock Gouache 2.5D',
    group: '2_5d',
    groupLabel: '2.5D Illustrated',
    shortTag: 'Painterly',
    promptSnippet:
      '2.5D layered woodblock gouache illustration, visible dry-brush paper texture, bold flat ukiyo-e framing planes, warm vermilion and indigo pigments, crisp cutout depth parallax',
    negativeHint: 'smooth 3D Pixar render, glossy skin reflections, sterile lens blur',
    recommendedLutPreset: 'woodblock_gouache_25d',
    recommendedGrainEnabled: false,
  },
  {
    id: 'style-graphic-novel-chiaroscuro',
    name: 'Graphic Novel Chiaroscuro',
    group: '2_5d',
    groupLabel: '2.5D Illustrated',
    shortTag: 'Ink Noir',
    promptSnippet:
      'stylized 2.5D graphic novel chiaroscuro, heavy spot-black ink silhouettes, dramatic single-source rim light, angular comic hatching shadows, restrained muted palette',
    negativeHint: 'flat even lighting, overly saturated cartoon rainbows, fuzzy focus',
    recommendedLutPreset: 'graphic_novel_chiaroscuro',
    recommendedGrainEnabled: false,
  },
  {
    id: 'style-kodak-2383-print',
    name: 'Kodak 2383 Print',
    group: 'cinema',
    groupLabel: 'Live-Action Cinema',
    shortTag: '35mm Print',
    promptSnippet:
      'shot on 35mm Kodak Vision3 negative printed to 2383 D60, rich rolled highlights, flattering warm skin tones, gentle halation around practical lamps, authentic fine halide grain',
    negativeHint: 'plastic AI skin, sterile digital HDR, oversaturated cyan grass',
    recommendedLutPreset: 'kodak_2383_print',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-anamorphic-teal-amber',
    name: 'Anamorphic Teal & Amber',
    group: 'cinema',
    groupLabel: 'Live-Action Cinema',
    shortTag: 'Anamorphic',
    promptSnippet:
      '2.35:1 anamorphic cinema prime lens, deep cool teal shadow density balanced against warm amber practical tungsten key light, subtle horizontal streak flares, sculpted depth',
    negativeHint: 'flat overhead office light, harsh digital clipping, fisheye curve',
    recommendedLutPreset: 'anamorphic_teal_warm',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-imax-70mm-desert',
    name: '70mm IMAX Desert',
    group: 'cinema',
    groupLabel: 'Live-Action Cinema',
    shortTag: 'Large Format',
    promptSnippet:
      'monumental 70mm IMAX large-format daylight photography, sun-bleached ochre highlights, deep crisp canyon shadows, towering vertical scale, virtually grainless tack-sharp optics',
    negativeHint: 'muddy shadows, artificial green cast, miniature tilt-shift blur',
    recommendedLutPreset: 'imax_70mm_desert',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-fincher-cold-amber',
    name: 'Fincher Cold Amber Thriller',
    group: 'cinema',
    groupLabel: 'Live-Action Cinema',
    shortTag: 'Cold Thriller',
    promptSnippet:
      'clinical locked-off thriller cinematography, cool desaturated steel-slate shadows paired with muted sodium-amber practical pools, crisp architectural symmetry, controlled low-key contrast',
    negativeHint: 'warm nostalgic glow, shaky handheld chaos, sugary bright colors',
    recommendedLutPreset: 'fincher_cold_amber',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-wkw-step-print-neon',
    name: 'Wong Kar-wai Step-Print Neon',
    group: 'cinema',
    groupLabel: 'Live-Action Cinema',
    shortTag: 'Step-Print',
    promptSnippet:
      'dreamlike 1990s Hong Kong step-printed 35mm cinema, lush emerald and crimson tungsten neon reflections, soft motion-trail shimmer, humid glass diffusion, emotional shallow focus',
    negativeHint: 'dry sterile studio white, ultra-crisp 60fps video look, flat daylight',
    recommendedLutPreset: 'wkw_step_print_neon',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-bleach-bypass-noir',
    name: 'Bleach-Bypass Trench Noir',
    group: 'cinema',
    groupLabel: 'Live-Action Cinema',
    shortTag: 'Silver Noir',
    promptSnippet:
      'silver-retention bleach-bypass 35mm film aesthetic, stark high-acutance contrast, gritty wet raincoats and cobblestones, heavily desaturated charcoal shadows, sharp specular rim highlights',
    negativeHint: 'cheerful pastel colors, low-contrast milky fog, glossy digital skin',
    recommendedLutPreset: 'bleach_bypass_noir',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-archival-16mm-doc',
    name: '16mm Archival Documentary',
    group: 'cinema',
    groupLabel: 'Live-Action Cinema',
    shortTag: 'Super 16mm',
    promptSnippet:
      'intimate Super 16mm archival documentary stock, Cooke Speed Panchro glass, lifted warm shadow toe, tactile silver halide grain, subtle mechanical gate weave, candid daylight realism',
    negativeHint: 'CGI glossy sheen, ultra-smooth gimbal polish, artificial studio lighting',
    recommendedLutPreset: 'archival_16mm_doc',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-cyberpunk-rain-halation',
    name: 'Cyberpunk Rain Halation',
    group: 'genre',
    groupLabel: 'Genre & Commercial',
    shortTag: 'Neon Rain',
    promptSnippet:
      'rain-slicked nocturnal street cinematography, intense crimson-amber red halation bloom on wet glass and neon signs, deep indigo shadows, reflective asphalt mirrors, 35mm lens fog',
    negativeHint: 'dry sunny sky, flat sterile lighting, washed-out grey blacks',
    recommendedLutPreset: 'cyberpunk_rain_halation',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-a24-naturalist-daylight',
    name: 'A24 Naturalist Daylight',
    group: 'genre',
    groupLabel: 'Genre & Commercial',
    shortTag: 'Naturalist',
    promptSnippet:
      'quiet large-format 65mm gallery naturalism, diffused overcast north-window daylight, muted warm alabaster interiors, gentle tonal shoulder roll-off, honest skin texture, unhurried framing',
    negativeHint: 'heavy artificial orange-teal grade, exaggerated lens flares, HDR crunch',
    recommendedLutPreset: 'naturalist_65mm',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-swiss-commercial-macro',
    name: 'Swiss Commercial Studio Macro',
    group: 'genre',
    groupLabel: 'Genre & Commercial',
    shortTag: 'Product Macro',
    promptSnippet:
      'ultra-clean Swiss luxury commercial macro studio cinematography, razor-sharp specular edge reflections, seamless matte alabaster cyclorama, disciplined minimal lighting ratios, zero grain',
    negativeHint: 'gritty dust, film scratches, chaotic shadows, heavy colored vignette',
    recommendedLutPreset: 'swiss_commercial_macro',
    recommendedGrainEnabled: false,
  },
  {
    id: 'style-lean-muted-adult-cel',
    name: 'Lean Muted Adult Cel',
    group: '2d_anime',
    groupLabel: '2D Anime',
    shortTag: 'Adult Cel',
    promptSnippet:
      'lean matte-ink 2D adult animation cel shading, angular economical anatomy, muted slate and olive color palette, dry charcoal shadow shapes, flat minimalist backgrounds, zero glossy bloom',
    negativeHint: 'chibi proportions, glossy 3D CGI, neon gradients, soft airbrush skin',
    recommendedLutPreset: 'lean_muted_adult_cel',
    recommendedGrainEnabled: false,
  },
  {
    id: 'style-vintage-rubberhose-ink-comic',
    name: 'Vintage Rubberhose Ink Comic',
    group: '2_5d',
    groupLabel: '2.5D Illustrated',
    shortTag: 'Rubberhose Ink',
    promptSnippet:
      '1930s hand-inked rubberhose elastic cartoon comic aesthetic, expressive curved noodle limbs, pie-cut eyes, thick sumi ink line weight on aged cold-press cream paper, limited sepia and vermilion washes',
    negativeHint: '3D CGI render, photorealistic skin pores, rigid anatomical stiffness, glossy airbrush',
    recommendedLutPreset: 'vintage_rubberhose_ink_comic',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-vintage-arena-color-pop',
    name: 'Vintage Arena Color Pop',
    group: '2_5d',
    groupLabel: '2.5D Illustrated',
    shortTag: 'Arena Pop',
    promptSnippet:
      'classic mid-century hand-painted ringside arena cel aesthetic, faded cream canvas and warm tungsten crowd wash punching vivid crimson gloves and teal corner ropes, crisp graphic silhouette framing',
    negativeHint: 'muddy flat grey, modern glossy CGI, sterile LED stadium wash, photoreal skin',
    recommendedLutPreset: 'vintage_arena_color_pop',
    recommendedGrainEnabled: true,
  },
  {
    id: 'style-monochrome-manga-impact',
    name: 'Monochrome Manga Impact',
    group: '2d_anime',
    groupLabel: '2D Anime',
    shortTag: 'Manga Impact',
    promptSnippet:
      'stark black-and-white Japanese gekiga manga impact frame aesthetic, pure white speed-line burst negatives, heavy dry-brush sumi blacks, zero grey midtone mush, crisp screen-tone hatching tension',
    negativeHint: 'pastel color wash, soft blurry edges, 3D CGI lighting, low contrast fog',
    recommendedLutPreset: 'monochrome_manga_impact',
    recommendedGrainEnabled: false,
  },
];
