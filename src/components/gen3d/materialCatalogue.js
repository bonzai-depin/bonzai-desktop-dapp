import catalogue from '../../assets/materials/catalogue.json' with { type: 'json' };

export const materialCatalogue = catalogue;
export const materialFamilies = [...new Set(catalogue.map(item => item.family))].sort();
const byId = new Map(catalogue.map(item => [item.id, item]));

// How deep each kind of surface really is, in metres. A scan carries no height
// map, so one is worked out from its normals and traced at this depth: joints
// sink behind bricks and cobbles stand out of their bed. Smooth or woven
// families are left flat; a few millimetres of weave is not worth the trace.
export const RELIEF_DEPTH = Object.freeze({
  brick: .014, cobblestone: .03, stone: .035, gravel: .02, roofing: .02, bark: .012, earth: .014, forest: .018,
  alien: .02, sand: .008, snow: .01, tiles: .004, 'wood-floor': .004, concrete: .004, plaster: .003, asphalt: .004, marble: .003,
});
const defaults = { brick: 'red_brick', concrete: 'brushed_concrete', grass: 'leafy_grass',
  wood: 'american_walnut_veneer', metal: 'metal_plate', stone: 'dark_rock',
  fabric: 'rough_linen', leather: 'brown_leather', ground: 'brown_mud', sand: 'sand_01' };
const synonyms = {
  wood: 'wooden timber furniture chair table cabinet bois meuble chaise table',
  brick: 'masonry brique briques', concrete: 'cement beton brutalist bunker',
  plaster: 'stucco enduit platre', metal: 'steel iron industrial machine robot spaceship metal acier fer vaisseau',
  fabric: 'cloth textile clothing upholstery curtain cotton tissu vetement rideau', leather: 'cuir saddle upholstery',
  stone: 'rock stone cliff castle medieval dungeon roche pierre falaise chateau donjon',
  tiles: 'ceramic bathroom kitchen tile carrelage ceramique cuisine', roofing: 'roof rooftop toiture toit',
  asphalt: 'road street racing route rue course', cobblestone: 'cobbles pavement plaza village paves place',
  gravel: 'gravel pebbles scree gravier galets', sand: 'sand desert beach dune sable desert plage',
  snow: 'snow winter arctic mountain neige hiver montagne', grass: 'grass lawn meadow field garden herbe prairie jardin',
  earth: 'soil dirt mud terrain terre boue sol', forest: 'forest woodland leaves jungle foret feuilles',
  bark: 'tree trunk bark arbre tronc ecorce', marble: 'marble granite palace temple marbre palais',
  alien: 'moon lunar planet alien space lune lunaire planete espace', 'wood-floor': 'parquet floor flooring plancher',
};
const words = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]+/g) || [];

export function resolveMaterial(id, variant = 0) {
  if (!Number.isInteger(variant) || variant < 0) throw new Error('Material variant must be a non-negative integer');
  if (byId.has(id) && !materialFamilies.includes(id)) return byId.get(id);
  const family = id === 'ground' ? 'earth' : id;
  const choices = catalogue.filter(item => item.family === family);
  if (!choices.length) {
    // A name that is neither a scan nor a family is read as a brief is: a word for a kind of surface is that kind
    // ('dirt' is earth, 'rock' is stone, with its variants), and the name of a scan said in words is that scan. A
    // level written for minutes is not lost to a word the catalogue files under another. A tag alone is too little
    // to go by: what nothing here is called still fails, and says so.
    const spelled = words(id).join('_');
    if (spelled !== id && (byId.has(spelled) || materialFamilies.includes(spelled))) return resolveMaterial(spelled, variant);
    // Of the scans that answer to it equally, the one with the shortest name is the one that was meant.
    const hits = scored(id), best = hits.filter(hit => hit.score === hits[0].score).sort((a, b) => a.words - b.words)[0];
    if (!best || best.score < 3) throw new Error(`Unknown scanned material: ${id}. Use MAT.catalogue(query) to find available IDs.`);
    return best.kin && best.named < 2 ? resolveMaterial(best.item.family, variant) : best.item;
  }
  choices.sort((a,b) => (b.id === defaults[id] ? 1 : 0) - (a.id === defaults[id] ? 1 : 0));
  return choices[variant % choices.length];
}

// Deterministic bounded retrieval: never send the full asset database to the LLM.
// Every scan the words of `query` say something of, best first: `named` is how many of them are in the scan's own
// name, `kin` whether one of them is a word for its kind of surface.
function scored(query) {
  const terms = new Set(words(query));
  return catalogue.map(item => {
    const identity = new Set(words(`${item.id} ${item.name}`));
    const tags = new Set(words(item.tags.join(' ')));
    const family = new Set(words(`${item.family} ${synonyms[item.family] || ''}`));
    let score = 0, named = 0, kin = false;
    for (const term of terms) { score += (identity.has(term) ? 5 : 0) + (tags.has(term) ? 1 : 0) + (family.has(term) ? 3 : 0); if (identity.has(term)) named++; kin ||= family.has(term); }
    return {item,score,named,kin,words:identity.size};
  }).filter(({score}) => score > 0).sort((a,b) => b.score-a.score || a.item.id.localeCompare(b.item.id));
}

export function findMaterials(query, limit = 12) {
  const scores = scored(query);
  const counts = new Map(), selected = [];
  for (const {item} of scores) {
    if ((counts.get(item.family) || 0) >= 3) continue;
    selected.push(item); counts.set(item.family,(counts.get(item.family)||0)+1);
    if (selected.length >= Math.max(1,Math.min(24,limit))) break;
  }
  return selected;
}

export function materialContext(brief) {
  const matches = findMaterials(brief);
  if (!matches.length) return '';
  return `LOCAL MATERIAL SHORTLIST (use only where it suits the design; no downloads):\n${matches.map(m => `${m.id}: ${m.name} (${m.family})`).join('\n')}\nUse await MAT.scanned(exact_id). Share materials and use metre-scaled UVs; maps do not replace silhouette geometry.`;
}
