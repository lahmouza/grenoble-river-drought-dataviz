import * as d3 from "d3";
import { readFile, writeFile } from "node:fs/promises";

// Les 16 sites retenus (1 par rivière)
const SITES_RETENUS = [
  "W1410010", // L'Isère (Grenoble)
  "W2832011", // Le Drac
  "W2767211", // La Romanche
  "W3340001", // La Bourne
  "W2750002", // L'Eau d'Olle
  "V1315020", // La Leysse
  "V1504010", // Le Guiers
  "V1515010", // Le Guiers Vif
  "W2314010", // La Bonne
  "W2335210", // La Roizonne
  "V1316440", // L'Hyère
  "W3335212", // La Vernaisson
  "W1105010", // Le Gélon
  "V1318210", // L'Albanne
  "W2405010", // La Jonche
  "W2804020"  // La Gresse
];

// Paramètres conformes à ton objet DATA.meta
const ANNEE_MIN = 1996;
const ANNEE_MAX = 2025;
const PERIODE_QMNA = [1, 12]; // [1, 12] = année entière, [6, 10] = juin-octobre
const MIN_MOIS_PAR_AN = 10;   // Au moins 10 mois valides sur 12 pour valider le QMNA annuel

// 1. Chargement des fichiers existants
const sitesCandidats = JSON.parse(await readFile("data/sites_candidats.json", "utf8"));
const qmmBrut = JSON.parse(await readFile("data/qmm_brut.json", "utf8"));

const infoSites = d3.index(sitesCandidats, d => d.code_site);

// 2. Nettoyage et agrégation par (code_site, annee, mois)
const observationsPropres = [];

for (const codeSite of SITES_RETENUS) {
  // Extraction adaptée que qmmBrut soit un objet { codeSite: [...] } ou un tableau plat [...]
  const brutSite = Array.isArray(qmmBrut)
    ? qmmBrut.filter(d => d.station?.startsWith(codeSite))
    : (qmmBrut[codeSite] ?? []);

  const lignesSite = brutSite.filter(d => d.q != null && d.q > 0);

  // Regroupement par mois ('YYYY-MM') pour fusionner d'éventuelles sous-stations multiples
  const parMois = d3.rollup(
    lignesSite,
    v => {
      // On privilégie les données validées (qualif === 20) si disponibles
      const valides = v.filter(d => d.qualif === 20);
      const source = valides.length > 0 ? valides : v;
      // Conversion l/s -> m³/s + médiane si plusieurs sous-stations le même mois
      return d3.median(source, d => d.q / 1000);
    },
    d => d.date.slice(0, 7)
  );

  for (const [ym, qM3s] of parMois) {
    const annee = +ym.slice(0, 4);
    const mois = +ym.slice(5, 7);
    if (annee >= ANNEE_MIN && annee <= ANNEE_MAX) {
      observationsPropres.push({ code_site: codeSite, annee, mois, q: qM3s });
    }
  }
}

// 3. Calcul du QMNA et du mois d'étiage par (code_site, annee)
const qmnaAnnuels = [];

const groupeSiteAnnee = d3.groups(
  observationsPropres,
  d => d.code_site,
  d => d.annee
);

for (const [codeSite, anneesData] of groupeSiteAnnee) {
  for (const [annee, moisData] of anneesData) {
    // Vérifier que l'année n'est pas trop lacunaire
    if (moisData.length < MIN_MOIS_PAR_AN) continue;

    // Filtrer sur la fenêtre choisie (periodeQmna)
    const fenetre = moisData.filter(d => d.mois >= PERIODE_QMNA[0] && d.mois <= PERIODE_QMNA[1]);
    if (fenetre.length === 0) continue;

    // d3.least trouve l'objet { mois, q } ayant le plus petit débit q
    const minMois = d3.least(fenetre, d => d.q);

    qmnaAnnuels.push({
      station: codeSite,
      annee,
      qmna: Math.round(minMois.q * 1000) / 1000, // arrondi au litre/s près (3 décimales en m³/s)
      moisEtiage: minMois.mois,
      nbMoisValides: moisData.length
    });
  }
}

// 4. Contrôle qualité (diagnostic console)
const bilan = SITES_RETENUS.map(code => {
  const info = infoSites.get(code);
  const series = qmnaAnnuels.filter(d => d.station === code);
  const anneesRef = series.filter(d => d.annee >= 1996 && d.annee <= 2005);
  return {
    station: code,
    riviere: info?.riviere ?? "?",
    lieu: info?.commune ?? "?",
    nbAnneesOK: series.length,
    nbAnneesRef: anneesRef.length, // Idéalement 10 (1996-2005)
    minQmna: d3.min(series, d => d.qmna),
    maxQmna: d3.max(series, d => d.qmna)
  };
});

console.table(bilan);

await writeFile("data/qmna_annuels.json", JSON.stringify(qmnaAnnuels, null, 2));
console.log(`→ data/qmna_annuels.json écrit (${qmnaAnnuels.length} lignes station-année)`);