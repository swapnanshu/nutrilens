/**
 * 50 regional transliteration test terms (PRD.md M0 exit criterion:
 * "alias search maps 50 test regional terms accurately") spanning
 * Hindi, Marathi, Tamil, Kannada, Telugu, and Malayalam.
 */
export interface RegionalAliasTestCase {
  term: string;
  language: 'marathi' | 'hindi' | 'tamil' | 'kannada' | 'telugu' | 'malayalam';
  expectedFoodId: string;
}

export const FIFTY_REGIONAL_ALIAS_TEST_CASES: readonly RegionalAliasTestCase[] = [
  // Marathi (12)
  { term: 'poli', language: 'marathi', expectedFoodId: 'indb:wheat_chapati' },
  { term: 'bhakri', language: 'marathi', expectedFoodId: 'indb:jowar_bhakri' },
  { term: 'jwari chi bhakri', language: 'marathi', expectedFoodId: 'indb:jowar_bhakri' },
  { term: 'bajrichi bhakri', language: 'marathi', expectedFoodId: 'indb:bajra_bhakri' },
  { term: 'bhaat', language: 'marathi', expectedFoodId: 'indb:steamed_rice' },
  { term: 'amti', language: 'marathi', expectedFoodId: 'indb:toor_dal_amti' },
  { term: 'varan', language: 'marathi', expectedFoodId: 'indb:toor_dal_amti' },
  { term: 'pohe', language: 'marathi', expectedFoodId: 'indb:kanda_poha' },
  { term: 'uppit', language: 'marathi', expectedFoodId: 'indb:rava_upma' },
  { term: 'taak', language: 'marathi', expectedFoodId: 'indb:buttermilk_chaas' },
  { term: 'bhendi bhaji', language: 'marathi', expectedFoodId: 'indb:bhindi_sabzi' },
  { term: 'pithla', language: 'marathi', expectedFoodId: 'indb:zunka' },

  // Hindi / North Indian (12)
  { term: 'roti', language: 'hindi', expectedFoodId: 'indb:wheat_chapati' },
  { term: 'phulka', language: 'hindi', expectedFoodId: 'indb:wheat_chapati' },
  { term: 'chawal', language: 'hindi', expectedFoodId: 'indb:steamed_rice' },
  { term: 'arhar dal', language: 'hindi', expectedFoodId: 'indb:toor_dal_amti' },
  { term: 'dal tadka', language: 'hindi', expectedFoodId: 'indb:toor_dal_amti' },
  { term: 'poha', language: 'hindi', expectedFoodId: 'indb:kanda_poha' },
  { term: 'suji upma', language: 'hindi', expectedFoodId: 'indb:rava_upma' },
  { term: 'khichdi', language: 'hindi', expectedFoodId: 'indb:moong_dal_khichdi' },
  { term: 'dahi', language: 'hindi', expectedFoodId: 'indb:curd_dahi' },
  { term: 'chaas', language: 'hindi', expectedFoodId: 'indb:buttermilk_chaas' },
  { term: 'bhindi', language: 'hindi', expectedFoodId: 'indb:bhindi_sabzi' },
  { term: 'rajma', language: 'hindi', expectedFoodId: 'indb:rajma_curry' },

  // Tamil (8)
  { term: 'saadam', language: 'tamil', expectedFoodId: 'indb:steamed_rice' },
  { term: 'paruppu', language: 'tamil', expectedFoodId: 'indb:toor_dal_amti' },
  { term: 'sambhar', language: 'tamil', expectedFoodId: 'indb:sambar' },
  { term: 'rasam', language: 'tamil', expectedFoodId: 'indb:rasam' },
  { term: 'dosai', language: 'tamil', expectedFoodId: 'indb:plain_dosa' },
  { term: 'thayir', language: 'tamil', expectedFoodId: 'indb:curd_dahi' },
  { term: 'vendakkai poriyal', language: 'tamil', expectedFoodId: 'indb:bhindi_sabzi' },
  { term: 'muttai', language: 'tamil', expectedFoodId: 'indb:boiled_egg' },

  // Kannada (7)
  { term: 'jolada rotti', language: 'kannada', expectedFoodId: 'indb:jowar_bhakri' },
  { term: 'anna', language: 'kannada', expectedFoodId: 'indb:steamed_rice' },
  { term: 'huli', language: 'kannada', expectedFoodId: 'indb:sambar' },
  { term: 'saaru', language: 'kannada', expectedFoodId: 'indb:rasam' },
  { term: 'avalakki', language: 'kannada', expectedFoodId: 'indb:kanda_poha' },
  { term: 'uppittu', language: 'kannada', expectedFoodId: 'indb:rava_upma' },
  { term: 'mosaru', language: 'kannada', expectedFoodId: 'indb:curd_dahi' },

  // Telugu (6)
  { term: 'jonna rotte', language: 'telugu', expectedFoodId: 'indb:jowar_bhakri' },
  { term: 'annam', language: 'telugu', expectedFoodId: 'indb:steamed_rice' },
  { term: 'pappu', language: 'telugu', expectedFoodId: 'indb:toor_dal_amti' },
  { term: 'atukulu', language: 'telugu', expectedFoodId: 'indb:kanda_poha' },
  { term: 'perugu', language: 'telugu', expectedFoodId: 'indb:curd_dahi' },
  { term: 'majjiga', language: 'telugu', expectedFoodId: 'indb:buttermilk_chaas' },

  // Malayalam (5)
  { term: 'choru', language: 'malayalam', expectedFoodId: 'indb:steamed_rice' },
  { term: 'moru', language: 'malayalam', expectedFoodId: 'indb:buttermilk_chaas' },
  { term: 'thair', language: 'malayalam', expectedFoodId: 'indb:curd_dahi' },
  { term: 'idly', language: 'malayalam', expectedFoodId: 'indb:idli' },
  { term: 'dosha', language: 'malayalam', expectedFoodId: 'indb:plain_dosa' },
];
