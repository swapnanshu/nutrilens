import { normalizeSearchTerm } from '@nutrilens/shared';

export interface RegionalAliasEntry {
  canonicalKey: string;
  canonicalNameEn: string;
  aliases: string[];
  cuisineTags: string[];
}

/**
 * Curated regional transliteration alias dictionary covering Maharashtrian,
 * North Indian, and South Indian (Hindi, Marathi, Tamil, Kannada, Telugu, Malayalam)
 * everyday home-cooked staples and raw ingredients.
 */
export const REGIONAL_ALIAS_DICTIONARY: readonly RegionalAliasEntry[] = [
  {
    canonicalKey: 'wheat_chapati',
    canonicalNameEn: 'Wheat Chapati',
    aliases: ['roti', 'poli', 'chapati', 'phulka', 'fulka', 'chappathi', 'chapathi', 'godhuma roti'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'jowar_bhakri',
    canonicalNameEn: 'Jowar Bhakri',
    aliases: ['bhakri', 'jowar roti', 'jwari chi bhakri', 'jolada rotti', 'jonna rotte'],
    cuisineTags: ['maharashtrian', 'south_indian'],
  },
  {
    canonicalKey: 'bajra_bhakri',
    canonicalNameEn: 'Bajra Bhakri',
    aliases: ['bajrichi bhakri', 'bajra roti', 'sajje rotti', 'kambu roti'],
    cuisineTags: ['maharashtrian', 'north_indian'],
  },
  {
    canonicalKey: 'steamed_rice',
    canonicalNameEn: 'Steamed White Rice',
    aliases: ['bhaat', 'bhat', 'chawal', 'saadam', 'sadam', 'annam', 'anna', 'choru', 'plain rice'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'toor_dal_amti',
    canonicalNameEn: 'Toor Dal Amti',
    aliases: ['amti', 'varan', 'toor dal', 'tuvar dal', 'arhar dal', 'pappu', 'paruppu', 'dal tadka'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'sambar',
    canonicalNameEn: 'South Indian Sambar',
    aliases: ['sambar', 'sambhar', 'huli', 'kuzhambu'],
    cuisineTags: ['south_indian'],
  },
  {
    canonicalKey: 'rasam',
    canonicalNameEn: 'Tomato Pepper Rasam',
    aliases: ['rasam', 'saaru', 'charu', 'saar'],
    cuisineTags: ['south_indian', 'maharashtrian'],
  },
  {
    canonicalKey: 'kanda_poha',
    canonicalNameEn: 'Kanda Poha',
    aliases: ['poha', 'pohe', 'kanda pohe', 'avalakki', 'aval upma', 'atukulu'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'rava_upma',
    canonicalNameEn: 'Rava Upma',
    aliases: ['upma', 'uppittu', 'uppit', 'sanja', 'uppuma', 'suji upma'],
    cuisineTags: ['maharashtrian', 'south_indian', 'north_indian'],
  },
  {
    canonicalKey: 'idli',
    canonicalNameEn: 'Steamed Rice Idli',
    aliases: ['idli', 'idly', 'iddali'],
    cuisineTags: ['south_indian'],
  },
  {
    canonicalKey: 'plain_dosa',
    canonicalNameEn: 'Plain Rice Dosa',
    aliases: ['dosa', 'dosai', 'dose', 'dosha', 'masala dosa'],
    cuisineTags: ['south_indian'],
  },
  {
    canonicalKey: 'moong_dal_khichdi',
    canonicalNameEn: 'Moong Dal Khichdi',
    aliases: ['khichdi', 'khichadi', 'pongal', 'ven pongal', 'huggi'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'curd_dahi',
    canonicalNameEn: 'Plain Curd',
    aliases: ['curd', 'dahi', 'thayir', 'mosaru', 'perugu', 'thair'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'buttermilk_chaas',
    canonicalNameEn: 'Spiced Buttermilk',
    aliases: ['chaas', 'taak', 'tak', 'mor', 'moru', 'majjige', 'majjiga', 'mattha'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'bhindi_sabzi',
    canonicalNameEn: 'Okra Stir Fry',
    aliases: ['bhindi', 'bhendi', 'bhendi bhaji', 'vendakkai poriyal', 'bendakaya fry', 'bendekayi palya'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'aloo_sabzi',
    canonicalNameEn: 'Potato Stir Fry',
    aliases: ['aloo sabzi', 'batata bhaji', 'urulaikizhangu poriyal', 'alugadde palya', 'bangaladumpa fry'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'palak_sabzi',
    canonicalNameEn: 'Spinach Stir Fry',
    aliases: ['palak', 'palak bhaji', 'keerai', 'soppu palya', 'palakura'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'baingan_bharta',
    canonicalNameEn: 'Roasted Eggplant Mash',
    aliases: ['baingan bharta', 'vangyache bharit', 'bharit', 'kathirikkai', 'vankaya'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
  {
    canonicalKey: 'rajma_curry',
    canonicalNameEn: 'Kidney Bean Curry',
    aliases: ['rajma', 'rajma masala'],
    cuisineTags: ['north_indian'],
  },
  {
    canonicalKey: 'chole_curry',
    canonicalNameEn: 'Chickpea Curry',
    aliases: ['chole', 'chana masala', 'chhole', 'chana usal'],
    cuisineTags: ['north_indian', 'maharashtrian'],
  },
  {
    canonicalKey: 'paneer_bhurji',
    canonicalNameEn: 'Scrambled Paneer',
    aliases: ['paneer bhurji', 'paneer sabzi', 'matar paneer', 'palak paneer'],
    cuisineTags: ['north_indian'],
  },
  {
    canonicalKey: 'sabudana_khichdi',
    canonicalNameEn: 'Sabudana Khichdi',
    aliases: ['sabudana khichdi', 'sago khichdi', 'shabudana'],
    cuisineTags: ['maharashtrian', 'north_indian'],
  },
  {
    canonicalKey: 'thalipeeth',
    canonicalNameEn: 'Multigrain Thalipeeth',
    aliases: ['thalipeeth', 'thalipith', 'bhajani thalipeeth'],
    cuisineTags: ['maharashtrian'],
  },
  {
    canonicalKey: 'zunka',
    canonicalNameEn: 'Besan Zunka',
    aliases: ['zunka', 'jhunka', 'pithla', 'pitla'],
    cuisineTags: ['maharashtrian'],
  },
  {
    canonicalKey: 'boiled_egg',
    canonicalNameEn: 'Boiled Egg',
    aliases: ['anda', 'boiled egg', 'muttai', 'motte', 'guddu'],
    cuisineTags: ['maharashtrian', 'north_indian', 'south_indian'],
  },
];

/**
 * Resolves additional regional aliases for a food name by matching against the curated dictionary.
 */
export function lookupRegionalAliases(nameEn: string, existingAliases: string[] = []): string[] {
  const normalizedName = normalizeSearchTerm(nameEn);
  const existingSet = new Set(
    existingAliases.map((a) => normalizeSearchTerm(a)).filter((a) => a.length > 0),
  );

  for (const entry of REGIONAL_ALIAS_DICTIONARY) {
    const entryNorm = normalizeSearchTerm(entry.canonicalNameEn);
    const matchesCanonical =
      normalizedName === entryNorm ||
      normalizedName.includes(entryNorm) ||
      entry.aliases.some((alias) => {
        const normAlias = normalizeSearchTerm(alias);
        return normalizedName === normAlias || existingSet.has(normAlias);
      });

    if (matchesCanonical) {
      for (const alias of entry.aliases) {
        const norm = normalizeSearchTerm(alias);
        if (norm) existingSet.add(norm);
      }
    }
  }

  return Array.from(existingSet).sort();
}
