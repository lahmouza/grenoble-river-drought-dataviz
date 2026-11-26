import * as d3 from "d3";
import { readFile, writeFile } from "node:fs/promises";

const META = {
  anneeMin: 1996,
  anneeMax: 2025,
  reference: [1996, 2005],
  statReference: "mediane",
  periodeQmna: [1, 12],
  sources: ["Hub'Eau hydrométrie"]
};

// 1. Chargement des données intermédiaires
const sitesCandidats = JSON.parse(await readFile("data/raw/hubeau/sites_candidats.json", "utf8"));
const qmmBrut = JSON.parse(await readFile("data/raw/hubeau/qmm_brut.json", "utf8"));
const qmnaAnnuels = JSON.parse(await readFile("data/raw/hubeau/qmna_annuels.json", "utf8"));

const infoSites = d3.index(sitesCandidats, d => d.code_site);

// 2. Régression de Theil-Sen sur une série [{ annee, ecart }]
function calculerTheilSen(serie) {
  const triee = d3.sort(serie, d => d.annee);
  const pentes = [];

  for (let i = 0; i < triee.length; i++) {
    for (let j = i + 1; j < triee.length; j++) {
      const dx = triee[j].annee - triee[i].annee;
      if (dx > 0) {
        pentes.push((triee[j].ecart - triee[i].ecart) / dx);
      }
    }
  }

  const pente = d3.median(pentes) ?? 0;
  // Ordonnée choisie pour que la droite passe par la médiane des résidus à anneeMin
  const intercepts = triee.map(d => d.ecart - pente * (d.annee - META.anneeMin));
  const valeurDebut = d3.median(intercepts) ?? 0;

  return {
    pente: Math.round(pente * 100) / 100,
    valeurDebut: Math.round(valeurDebut * 10) / 10
  };
}

// 3. Construction de stations[] et annees[]
const stations = [];
const annees = [];

const parStation = d3.groups(qmnaAnnuels, d => d.station);

for (const [codeSite, rows] of parStation) {
  const info = infoSites.get(codeSite);

  // Calcul du débit moyen interannuel (m³/s) à partir des débits mensuels bruts
  const brutSite = Array.isArray(qmmBrut)
    ? qmmBrut.filter(d => d.station?.startsWith(codeSite))
    : (qmmBrut[codeSite] ?? []);
  const qValides = brutSite.filter(d => d.q != null && d.q > 0).map(d => d.q / 1000);
  const debitMoyen = d3.mean(qValides) ?? 0;

  // Médiane de référence 1996-2005 (qmnaRef)
  const rowsRef = rows.filter(
    d => d.annee >= META.reference[0] && d.annee <= META.reference[1]
  );
  const qmnaRef = d3.median(rowsRef, d => d.qmna);

  // Seuil quinquennal sec : quantile 20% des QMNA observés (qmna5)
  const qmna5 = d3.quantile(rows, 0.2, d => d.qmna);

  // Calcul des écarts (%) pour chaque année
  const serieStation = d3.sort(rows, d => d.annee).map(d => {
    const ecart = ((d.qmna - qmnaRef) / qmnaRef) * 100;
    return {
      station: codeSite,
      annee: d.annee,
      // 3 décimales = précision au litre/s : nécessaire pour les petits cours d'eau
      // (avec 2 décimales, 15 l/s et 24 l/s donnaient tous les deux 0.02)
      qmna: Math.round(d.qmna * 1000) / 1000,
      ecart: Math.round(ecart * 10) / 10,
      moisEtiage: d.moisEtiage,
      tMoyEte: null,
      precipCumul: null,
      niveauAlerte: null
    };
  });

  // Tendance Theil-Sen sur les écarts (%)
  const tendance = calculerTheilSen(serieStation);

  // Nettoyage léger du nom de la rivière (ex: "L'Isère" -> "Isère" si souhaité, ou tel quel)
  const nomRiviere = (info?.riviere ?? codeSite).replace(/^L'/, "");

  stations.push({
    station: codeSite,
    riviere: nomRiviere,
    lieu: info?.commune ?? null,
    debitMoyen: Math.round(debitMoyen * 100) / 100,
    qmnaRef: Math.round(qmnaRef * 100) / 100,
    qmna5: Math.round(qmna5 * 100) / 100,
    tendance
  });

  annees.push(...serieStation);
}

// Tri des stations par débit moyen décroissant (du plus gros fleuve au plus petit ruisseau)
const stationsTriees = d3.sort(stations, d => -d.debitMoyen);

const DATA = {
  meta: META,
  stations: stationsTriees,
  annees
};

// 4. Contrôle final dans le terminal
console.table(
  stationsTriees.map(s => ({
    station: s.station,
    riviere: s.riviere,
    lieu: s.lieu,
    debitMoyen: s.debitMoyen,
    qmnaRef: s.qmnaRef,
    qmna5: s.qmna5,
    pente_an: `${s.tendance.pente}%/an`
  }))
);

// 5. Export JSON et JS
await writeFile("data/data_page1.json", JSON.stringify(DATA, null, 2));
await writeFile(
  "data/data_page1.js",
  `// Généré automatiquement par scripts/04_assembler_data.js\nconst DATA = ${JSON.stringify(DATA, null, 2)};\n`
);

console.log(`→ data/data_page1.json et data/data_page1.js générés (${stationsTriees.length} stations, ${annees.length} années)`);