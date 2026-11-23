// Génère une fausse base de données pour les pages 1 et 2,
// au format exact de data/page1_format.txt et data/page2_format.txt.
//
// Usage : node data/fake/generate_fake_db.js [seed]
// Sortie (dans data/fake/) : page1.js, page1.json, page2.js, page2.json
//
// Les valeurs sont INVENTÉES (plausibles, pas mesurées). Elles servent à développer
// la visualisation en attendant le nettoyage des vraies données. meta.fake = true.

const fs = require("fs");
const path = require("path");

const SEED = Number(process.argv[2] || 42);
const OUT = __dirname;
const ANNEE_MIN = 1996, ANNEE_MAX = 2025;
const REF = [1996, 2005];
const PREV = [2026, 2030];

// ---------- aléatoire reproductible ----------
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r) => r() + r() + r() - 1.5; // ~ N(0, 0.5)

// ---------- stats ----------
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const quantile = (a, p) => { const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const round = (x, d = 1) => { const f = 10 ** d; return Math.round(x * f) / f; };
const roundDebit = (x) => round(x, x < 10 ? 2 : 1);

// ---------- rivières (codes FAKE, ne pas confondre avec les codes Hub'Eau) ----------
// [code, rivière, lieu, débit moyen m³/s, pente %/an, sensibilité aux sécheresses, régime glaciaire]
const RIVIERES = [
  ["FAKE0001", "Isère", "Grenoble", 180, -0.8, 1.0, false],
  ["FAKE0002", "Drac", "Fontaine", 100, -0.6, 0.9, false],
  ["FAKE0003", "Arc", "Aiton", 60, -0.2, 0.6, true],
  ["FAKE0004", "Romanche", "Vizille", 45, -0.1, 0.5, true],
  ["FAKE0005", "Guiers", "Les Échelles", 15, -1.0, 1.1, false],
  ["FAKE0006", "Bourne", "Choranche", 10, -0.9, 1.2, false],
  ["FAKE0007", "Eau d'Olle", "Allemond", 8, -0.5, 0.6, true],
  ["FAKE0008", "Bréda", "Pontcharra", 6, -0.9, 1.1, false],
  ["FAKE0009", "Gresse", "Vif", 4, -1.2, 1.3, false],
  ["FAKE0010", "Ebron", "Saint-Martin-de-la-Cluze", 3, -1.3, 1.3, false],
  ["FAKE0011", "Vence", "Saint-Égrève", 1.5, -1.5, 1.4, false],
  ["FAKE0012", "Fure", "Tullins", 1, -1.4, 1.4, false],
];

// chocs climatiques communs (fraction du débit) : < 0 année sèche, > 0 année humide
const CHOCS = {
  1999: 0.08, 2001: 0.06, 2003: -0.22, 2005: -0.08, 2008: 0.05, 2009: -0.06, 2011: -0.14,
  2013: 0.10, 2014: 0.06, 2015: -0.12, 2017: -0.15, 2018: -0.06, 2019: -0.17, 2020: -0.08,
  2022: -0.25, 2023: -0.13, 2024: 0.12,
};

const annees = [];
for (let y = ANNEE_MIN; y <= ANNEE_MAX; y++) annees.push(y);

// ---------- climat (commun à toutes les stations, comme une seule station Météo-France) ----------
const rc = mulberry32(SEED);
const climat = {};
for (const y of annees) {
  const c = CHOCS[y] || 0, dt = y - ANNEE_MIN;
  climat[y] = {
    tMoy: round(12.4 + 0.05 * dt - 4 * c + 0.3 * gauss(rc)),
    tMax: round(33.5 + 0.07 * dt - 12 * c + 1.0 * gauss(rc)),
    tMin: round(-9 + 2.2 * gauss(rc)),
    tMoyEte: round(20.3 + 0.06 * dt - 8 * c + 0.4 * gauss(rc)),
    precipCumul: Math.round(930 * (1 + 1.2 * c) + 50 * gauss(rc)),
    joursSansPluie: Math.max(5, Math.round(22 - 60 * c + 4 * gauss(rc))),
  };
}

function niveauVigiEau(secheresse) {
  if (secheresse >= 30) return "crise";
  if (secheresse >= 20) return "alerte renforcée";
  if (secheresse >= 12) return "alerte";
  if (secheresse >= 5) return "vigilance";
  return null;
}

// ---------- génération ----------
const page1 = {
  meta: {
    fake: true,
    seed: SEED,
    anneeMin: ANNEE_MIN,
    anneeMax: ANNEE_MAX,
    reference: REF,
    statReference: "mediane",
    periodeQmna: [1, 12],
    sources: ["Hub'Eau hydrométrie", "Météo-France", "VigiEau"],
  },
  stations: [],
  annees: [],
};

const page2 = {
  meta: {
    fake: true,
    seed: SEED,
    anneesHistorique: [ANNEE_MIN, ANNEE_MAX],
    anneesPrevision: PREV,
    nbBarresMax: null,
    unite: "%",
    sources: ["Hub'Eau hydrométrie", "Météo-France", "VigiEau"],
  },
  rivieres: {},
};

RIVIERES.forEach(([station, riviere, lieu, debitMoyen, pente, sens, glacier], i) => {
  const r = mulberry32(SEED * 1000 + i + 1);
  const base = debitMoyen * 0.4; // QMNA ≈ 40 % du module

  // QMNA par année
  const qmna = {};
  for (const y of annees) {
    const q = base * (1 + (pente / 100) * (y - ANNEE_MIN) + (CHOCS[y] || 0) * sens + 0.045 * gauss(r));
    qmna[y] = roundDebit(Math.max(base * 0.1, q));
  }

  const qmnaRef = roundDebit(median(annees.filter((y) => y >= REF[0] && y <= REF[1]).map((y) => qmna[y])));
  const qmna5 = roundDebit(quantile(annees.map((y) => qmna[y]), 0.2)); // calculé sur 1996-2025
  const ecart = {};
  for (const y of annees) ecart[y] = round(((qmna[y] - qmnaRef) / qmnaRef) * 100);

  // tendance Theil-Sen sur ecart, en points par an ; valeurDebut = ecart ajusté en 1996
  const pentes = [];
  for (let a = 0; a < annees.length; a++)
    for (let b = a + 1; b < annees.length; b++)
      pentes.push((ecart[annees[b]] - ecart[annees[a]]) / (annees[b] - annees[a]));
  const tsPente = round(median(pentes), 2);
  const tsDebut = round(median(annees.map((y) => ecart[y] - tsPente * (y - ANNEE_MIN))));

  page1.stations.push({
    station, riviere, lieu,
    debitMoyen,
    qmnaRef,
    qmna5,
    tendance: { pente: tsPente, valeurDebut: tsDebut },
  });

  const anneesP2 = [];
  for (const y of annees) {
    const c = climat[y];
    const secheresse = round(-ecart[y]);
    const avantVigiEau = y < 2012;
    // quelques valeurs manquantes, pour que la visu gère les null
    const manque = r() < 0.04;
    const moisEtiage = glacier ? 1 + Math.floor(r() * 3) : 8 + Math.floor(r() * 2);
    const niveauAlerte = avantVigiEau ? null : niveauVigiEau(secheresse);
    const joursRestriction = avantVigiEau ? null
      : secheresse >= 12 ? Math.round(20 + secheresse * 2.2)
      : secheresse >= 5 ? Math.round(secheresse * 1.5) : 0;

    page1.annees.push({
      station,
      annee: y,
      qmna: qmna[y],
      ecart: ecart[y],
      moisEtiage,
      tMoyEte: manque ? null : c.tMoyEte,
      precipCumul: manque ? null : c.precipCumul,
      niveauAlerte,
    });

    anneesP2.push({
      annee: y,
      secheresse,
      details: {
        qmna: qmna[y],
        ecart: ecart[y],
        moisEtiage,
        tMoy: manque ? null : c.tMoy,
        tMax: manque ? null : c.tMax,
        tMin: manque ? null : c.tMin,
        tMoyEte: manque ? null : c.tMoyEte,
        precipCumul: manque ? null : c.precipCumul,
        joursSansPluie: manque ? null : c.joursSansPluie,
        niveauAlerte,
        joursRestriction,
      },
    });
  }
  anneesP2.sort((a, b) => b.secheresse - a.secheresse || a.annee - b.annee);

  // prévisions : ecart(annee) = valeurDebut + pente × (annee - 1996)
  const residus = annees.map((y) => ecart[y] - (tsDebut + tsPente * (y - ANNEE_MIN)));
  const r10 = quantile(residus, 0.1), r90 = quantile(residus, 0.9);
  const prev = [];
  for (let y = PREV[0]; y <= PREV[1]; y++) {
    const e = tsDebut + tsPente * (y - ANNEE_MIN);
    const secheresse = round(-e);
    prev.push({
      annee: y,
      secheresse,
      intervalle: [round(-(e + r90)), round(-(e + r10))],
      qmnaPrevu: roundDebit(qmnaRef * (1 - secheresse / 100)),
    });
  }

  page2.rivieres[station] = {
    riviere, lieu,
    seuil: { valeur: round(((qmnaRef - qmna5) / qmnaRef) * 100), base: "qmna5" },
    annees: anneesP2,
    previsions: { methode: "theil-sen", annees: prev },
  };
});

// ---------- écriture ----------
const entete = "// FAUSSES DONNÉES générées par generate_fake_db.js (seed " + SEED + "). Ne pas utiliser pour l'analyse.\n";
fs.writeFileSync(path.join(OUT, "page1.json"), JSON.stringify(page1, null, 2) + "\n");
fs.writeFileSync(path.join(OUT, "page2.json"), JSON.stringify(page2, null, 2) + "\n");
fs.writeFileSync(path.join(OUT, "page1.js"), entete + "const DATA = " + JSON.stringify(page1, null, 2) + ";\n");
fs.writeFileSync(path.join(OUT, "page2.js"), entete + "const DATA_PAGE2 = " + JSON.stringify(page2, null, 2) + ";\n");

console.log(`OK : ${page1.stations.length} stations, ${page1.annees.length} lignes annees, seed ${SEED}`);
