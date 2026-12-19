export const RAW_PRODUCE_IDS = [
  'banana',
  'tomato',
  'onion',
  'potato',
  'apple',
  'mango',
  'spinach_greens',
  'okra',
  'brinjal',
  'cucumber',
  'lemon',
  'ginger',
  'coriander',
  'grapes',
  'pomegranate',
] as const;

export type RawProduceId = (typeof RAW_PRODUCE_IDS)[number];

export type ProduceDefectProfile = 'light_flesh' | 'red_orange' | 'green_leafy' | 'dark_skin';

export interface RawProduceSensoryGuide {
  id: RawProduceId;
  name: string;
  regional: string;
  sensory_cues: readonly [string, string, string];
  discard_trigger: string;
  defect_profile: ProduceDefectProfile;
}

/**
 * 15 common Indian raw produce items (PRD §4.4).
 * Sensory checklist + strict allowlist for Experimental visual defect hints.
 * Never includes cooked foods, gravies, dairy, meat, or fish.
 */
export const RAW_PRODUCE_GUIDES: readonly RawProduceSensoryGuide[] = [
  {
    id: 'banana',
    name: 'Banana',
    regional: 'Kela',
    sensory_cues: [
      'Touch: Firm flesh under skin (light freckles are normal ripening).',
      'Visual: Check stem crown for white/grey fuzzy mould or leaking liquid.',
      'Smell: Sweet aroma — discard if fermented, vinegary, or alcoholic.',
    ],
    discard_trigger: 'Discard if oozing liquid, fermented-smelling, or showing fuzzy stem mould.',
    defect_profile: 'light_flesh',
  },
  {
    id: 'tomato',
    name: 'Tomato',
    regional: 'Tamatar',
    sensory_cues: [
      'Touch: Plump and taut — avoid mushy, collapsed, or leaking spots.',
      'Visual: Inspect stem scar for dark sunken lesions or white fuzz.',
      'Smell: Fresh earthy scent — sour or musty odour signals spoilage.',
    ],
    discard_trigger: 'Discard if skin splits with sour smell, oozing pulp, or visible mould.',
    defect_profile: 'red_orange',
  },
  {
    id: 'onion',
    name: 'Onion',
    regional: 'Pyaaz · Kanda',
    sensory_cues: [
      'Touch: Dry papery outer layers and firm neck (not soft or spongy).',
      'Visual: Check root/neck for black powdery soot or wet brown rot.',
      'Smell: Sharp pungent smell only when cut — foul/ammonia smell means rot.',
    ],
    discard_trigger: 'Discard if neck is mushy, slimy inside, or smells sour/rotten.',
    defect_profile: 'light_flesh',
  },
  {
    id: 'potato',
    name: 'Potato',
    regional: 'Aloo · Batata',
    sensory_cues: [
      'Touch: Firm and heavy — avoid shrivelled, spongy, or wet tubers.',
      'Visual: Check for green skin patches or deep sprouts (solanine risk).',
      'Smell: Mild earthy smell — musty or foul odour indicates internal rot.',
    ],
    discard_trigger: 'Discard if green-skinned, heavily sprouted, wet-rotted, or foul-smelling.',
    defect_profile: 'light_flesh',
  },
  {
    id: 'apple',
    name: 'Apple',
    regional: 'Seb',
    sensory_cues: [
      'Touch: Crisp and firm — press gently around stem for soft brown pockets.',
      'Visual: Watch for sunken dark rot rings or oozing punctures.',
      'Smell: Clean fruity scent — sour/fermented odour indicates core decay.',
    ],
    discard_trigger: 'Discard if soft rot spreads deep, smells fermented, or has visible mould.',
    defect_profile: 'red_orange',
  },
  {
    id: 'mango',
    name: 'Mango',
    regional: 'Aam',
    sensory_cues: [
      'Touch: Slight gentle give when ripe — avoid mushy or collapsing patches.',
      'Visual: Check stem end for dark oozing sap, wrinkling, or grey fuzz.',
      'Smell: Fragrant sweet stem — sour, vinegary, or alcoholic smell means over-fermented.',
    ],
    discard_trigger: 'Discard if sour/fermented odour, oozing dark lesions, or fuzzy mould appear.',
    defect_profile: 'red_orange',
  },
  {
    id: 'spinach_greens',
    name: 'Spinach & Greens',
    regional: 'Palak · Methi · Saag',
    sensory_cues: [
      'Touch: Crisp dry leaves — reject slimy, wet, or melted-feeling bunches.',
      'Visual: Check inner folds for yellowing, dark water-soaked mush, or rot.',
      'Smell: Clean grassy scent — ammonia or swampy odour means bacterial breakdown.',
    ],
    discard_trigger: 'Discard slimy, water-soaked, or foul-smelling leaves immediately.',
    defect_profile: 'green_leafy',
  },
  {
    id: 'okra',
    name: 'Okra',
    regional: 'Bhindi',
    sensory_cues: [
      'Touch: Firm pods that snap cleanly — avoid rubbery, limp, or slimy exterior.',
      'Visual: Watch for dark blackening streaks, pitted spots, or white fuzz.',
      'Smell: Neutral fresh scent — sour odour indicates inner spoilage.',
    ],
    discard_trigger: 'Discard if pods feel slimy outside, turn blackened/mushy, or smell sour.',
    defect_profile: 'green_leafy',
  },
  {
    id: 'brinjal',
    name: 'Brinjal',
    regional: 'Baingan · Vangi',
    sensory_cues: [
      'Touch: Smooth, taut glossy skin that springs back lightly when pressed.',
      'Visual: Inspect green calyx cap for browning, mould, or borer holes.',
      'Smell: Mild clean scent — bitter/sour odour when cut signals internal decay.',
    ],
    discard_trigger: 'Discard if skin is wrinkled/spongy, calyx is mouldy, or flesh is brown/slimy.',
    defect_profile: 'dark_skin',
  },
  {
    id: 'cucumber',
    name: 'Cucumber',
    regional: 'Kakdi · Kheera',
    sensory_cues: [
      'Touch: Hard and crisp end-to-end — check tips for softness or slime.',
      'Visual: Avoid shrivelled skin, sunken water-soaked dents, or yellowing.',
      'Smell: Fresh watery aroma — sour or stale smell means spoilage.',
    ],
    discard_trigger: 'Discard if ends are soft/slimy, leaking liquid, or smelling sour.',
    defect_profile: 'green_leafy',
  },
  {
    id: 'lemon',
    name: 'Lemon',
    regional: 'Nimbu',
    sensory_cues: [
      'Touch: Heavy and firm — avoid rock-hard dried rind or spongy soft spots.',
      'Visual: Check dimples for blue-green or white powdery mould patches.',
      'Smell: Bright citrus scent — musty or damp mould odour means discard.',
    ],
    discard_trigger: 'Discard immediately if blue-green/white mould or soft rot spots appear.',
    defect_profile: 'light_flesh',
  },
  {
    id: 'ginger',
    name: 'Ginger',
    regional: 'Adrak · Aale',
    sensory_cues: [
      'Touch: Heavy, firm rhizome — reject soft, hollow, or damp wrinkled pieces.',
      'Visual: Check cut ends for fuzzy white/blue mould or dark slimy rings.',
      'Smell: Spicy fresh aroma — musty or sour smell signals internal rot.',
    ],
    discard_trigger: 'Discard if spongy/wet inside, slimy on cut ends, or showing mould.',
    defect_profile: 'light_flesh',
  },
  {
    id: 'coriander',
    name: 'Coriander',
    regional: 'Dhania · Kothimbir',
    sensory_cues: [
      'Touch: Perky stems and dry leaves — reject wet, matted, or slimy clusters.',
      'Visual: Look for blackened/melted stems near the tie band.',
      'Smell: Bright herbal aroma — sour or rotten smell means discard.',
    ],
    discard_trigger: 'Discard blackened, slimy, or sour-smelling stems and leaves.',
    defect_profile: 'green_leafy',
  },
  {
    id: 'grapes',
    name: 'Grapes',
    regional: 'Angoor',
    sensory_cues: [
      'Touch: Plump, firm berries attached to pliable green stems.',
      'Visual: Inspect inner bunch for cracked leaking berries or grey fuzzy mould.',
      'Smell: Sweet mild aroma — vinegary or wine-like smell means fermentation.',
    ],
    discard_trigger: 'Discard clusters with fuzzy grey mould, leaking pulp, or vinegary odour.',
    defect_profile: 'dark_skin',
  },
  {
    id: 'pomegranate',
    name: 'Pomegranate',
    regional: 'Anar · Dalimb',
    sensory_cues: [
      'Touch: Heavy for size with firm leathery rind — avoid soft bruised sides.',
      'Visual: Check crown and skin cracks for dark mould; arils should look glossy.',
      'Smell: Neutral outer rind — sour/fermented smell in cut arils means spoilage.',
    ],
    discard_trigger: 'Discard if rind is soft/cracked with mould or arils smell sour/fermented.',
    defect_profile: 'dark_skin',
  },
] as const;

export function isAllowedRawProduceId(id: string): id is RawProduceId {
  return (RAW_PRODUCE_IDS as readonly string[]).includes(id);
}

export function getRawProduceGuide(id: RawProduceId): RawProduceSensoryGuide {
  const found = RAW_PRODUCE_GUIDES.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Unsupported raw produce ID: "${id}"`);
  }
  return found;
}
