import * as d3 from "d3";
import { readFile, writeFile } from "node:fs/promises";

const BASE = "https://hubeau.eaufrance.fr/api/v2/hydrometrie";
const [AN_MIN, AN_MAX] = [1996, 2025];
const REF = [1996, 2005];      // période de référence
const SEUIL = 0.85;            // part minimale de mois présents pour dire "OK"
const LOT = 5;                 // requêtes en parallèle

// ---------- 1. sites à interroger ----------
const sites = JSON.parse(await readFile("data/raw/hubeau/sites_candidats.json", "utf8"));
const BRUIT = /source|résurgence|captée|canal/i;   // pas de vraie rivière
const retenus = sites.filter(s => s.riviere && !BRUIT.test(s.libelle));
console.log(`${retenus.length} sites interrogés (sur ${sites.length})`);

// ---------- 2. téléchargement des débits moyens mensuels ----------
async function telecharger(code) {
  const p = new URLSearchParams({
    code_entite: code,
    grandeur_hydro_elab: "QmM",
    date_debut_obs_elab: `${AN_MIN}-01-01`,
    size: 1000
  });
  try {
    const r = await d3.json(`${BASE}/obs_elab?${p}`);
    if (r.data.length < r.count) console.warn(`\n⚠ ${code} : ${r.data.length}/${r.count} lignes`);
    return r.data.map(d => ({
      station: d.code_station,
      date: d.date_obs_elab,
      q: d.resultat_obs_elab,        // brut (l/s d'après Hub'Eau), converti plus bas
      statut: d.code_statut,
      qualif: d.code_qualification
    }));
  } catch (e) {
    console.warn(`\n✗ ${code} : ${e.message}`);
    return [];
  }
}

const brut = {};
for (let i = 0; i < retenus.length; i += LOT) {
  const lot = retenus.slice(i, i + LOT);
  const reponses = await Promise.all(lot.map(s => telecharger(s.code_site)));
  lot.forEach((s, k) => (brut[s.code_site] = reponses[k]));
  process.stdout.write(`\r${Math.min(i + LOT, retenus.length)}/${retenus.length}`);
}
console.log();

const premier = Object.keys(brut).find(c => brut[c].length);
if (premier) console.log("Exemple de lignes brutes :", brut[premier].slice(0, 3));

// ---------- 3. couverture réelle de chaque site ----------
const idx = d => d.annee * 12 + d.mois;                       // indice de mois
const fmt = m => (m == null ? null : `${Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, "0")}`);
const versIdx = s => { const [y, m] = s.split("-").map(Number); return y * 12 + m; };

const resume = retenus.map(s => {
  const lignes = brut[s.code_site]
    .filter(d => d.q != null)
    .map(d => {
      const t = new Date(d.date);
      return { annee: t.getUTCFullYear(), mois: t.getUTCMonth() + 1, q: d.q / 1000, station: d.station };
    })
    .filter(d => d.annee >= AN_MIN && d.annee <= AN_MAX);

  const parAn = d3.rollup(lignes, v => v.length, d => d.annee);
  const moisRef = lignes.filter(d => d.annee >= REF[0] && d.annee <= REF[1]).length;
  const totalMois = (AN_MAX - AN_MIN + 1) * 12;
  const totalRef = (REF[1] - REF[0] + 1) * 12;
  const stations = d3.groups(lignes, d => d.station).map(([code, v]) =>
    `${code} : ${fmt(d3.min(v, idx))} → ${fmt(d3.max(v, idx))}`);

  const statut = lignes.length === 0 ? "VIDE"
    : lignes.length / totalMois >= SEUIL && moisRef / totalRef >= SEUIL ? "OK" : "PARTIEL";

  return {
    code_site: s.code_site,
    riviere: s.riviere,
    commune: s.commune,
    bv_km2: s.bv_km2,
    influence: s.influence,
    statut,
    nbMois: lignes.length,
    debut: fmt(d3.min(lignes, idx)),
    fin: fmt(d3.max(lignes, idx)),
    moisRef,
    anneesCompletes: [...parAn.values()].filter(n => n === 12).length,
    medQ_m3s: lignes.length ? Math.round(d3.median(lignes, d => d.q) * 100) / 100 : null,
    nbStations: stations.length,
    stations
  };
});

// ---------- 4. relais possibles : même rivière, un site s'arrête, un autre démarre ----------
const relais = [];
for (const [riviere, g] of d3.group(resume.filter(r => r.nbMois > 0), r => r.riviere)) {
  for (const a of g) for (const b of g) {
    if (a === b || !(a.fin < "2025-06") || !(b.debut > a.debut)) continue;
    const ecartMois = versIdx(b.debut) - versIdx(a.fin);     // < 0 : les deux séries se recouvrent
    if (ecartMois > -36 && ecartMois < 36) {
      relais.push({
        riviere, ancien: a.code_site, nouveau: b.code_site,
        finAncien: a.fin, debutNouveau: b.debut, ecartMois,
        ratioBV: a.bv_km2 && b.bv_km2 ? Math.round((b.bv_km2 / a.bv_km2) * 100) / 100 : null
      });
    }
  }
}

// ---------- 5. affichage et sauvegarde ----------
const ordre = { OK: 0, PARTIEL: 1, VIDE: 2 };
resume.sort((a, b) => ordre[a.statut] - ordre[b.statut] || d3.descending(a.nbMois, b.nbMois));

console.table(resume.map(({ stations, commune, ...r }) => r));
console.log("\nRelais possibles :");
console.table(relais);
console.log("\n" + ["OK", "PARTIEL", "VIDE"].map(k => `${k} : ${resume.filter(r => r.statut === k).length}`).join("   "));

await writeFile("data/raw/hubeau/couverture_sites.json", JSON.stringify({ resume, relais }, null, 2));
await writeFile("data/raw/hubeau/qmm_brut.json", JSON.stringify(brut));
console.log("→ data/raw/hubeau/couverture_sites.json et qmm_brut.json écrits");