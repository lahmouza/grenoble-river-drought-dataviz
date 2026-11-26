import * as d3 from "d3";
import { readFile, writeFile } from "node:fs/promises";

// 1. Chargement des données réelles Hub'Eau déjà traitées à l'étape 4
const dataPage1 = JSON.parse(await readFile("data/data_page1.json", "utf8"));

// coordonnées des sites, enregistrées par l'étape 01
const sitesCandidats = JSON.parse(await readFile("data/raw/hubeau/sites_candidats.json", "utf8"));
const infoSites = d3.index(sitesCandidats, d => d.code_site);

// un point météo par station : la météo est prise exactement là où le débit est mesuré
const POINTS_METEO = dataPage1.stations.map(st => {
  const site = infoSites.get(st.station);

  if (!site || site.lat == null || site.lon == null) {
    throw new Error(`Coordonnées introuvables pour ${st.station} dans sites_candidats.json`);
  }

  return {
    station: st.station,
    riviere: st.riviere,
    lat: site.lat,
    lon: site.lon
  };
});

const POINTS_PAR_REQUETE = 4;   // Open-Meteo : on envoie les points par petits lots
const PAUSE_ENTRE_LOTS = 2000;  // ms, pour éviter l'erreur 429 (trop de requêtes)

const ANNEES_PREVISION = [2026, 2027, 2028, 2029, 2030];
const attendre = ms => new Promise(r => setTimeout(r, ms));

async function fetchRobuste(url, essaisMax = 6) {
  for (let tentative = 1; tentative <= essaisMax; tentative++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
      if (res.status === 429) {
        const pause = tentative * 20;
        process.stdout.write(`(429, pause ${pause}s...) `);
        await attendre(pause * 1000);
        continue;
      }
      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (tentative === essaisMax) throw err;
      const pause = tentative * 10;
      process.stdout.write(`(timeout réseau, nouvel essai dans ${pause}s...) `);
      await attendre(pause * 1000);
    }
  }
}

// Plus longue séquence consécutive sans pluie significative (< 1 mm) sur l'année
function maxJoursSansPluie(jours) {
  let maxSeq = 0;
  let seq = 0;
  for (const j of jours) {
    if ((j.precip ?? 0) < 1) {
      seq++;
      if (seq > maxSeq) maxSeq = seq;
    } else {
      seq = 0;
    }
  }
  return maxSeq;
}

// Agrégation météo réelle 1996-2025 par année
function agregerDailyParAnnee(daily) {
  const { time, temperature_2m_mean, temperature_2m_max, temperature_2m_min, precipitation_sum } = daily;

  const jours = time.map((dateStr, i) => ({
    annee: +dateStr.slice(0, 4),
    mois: +dateStr.slice(5, 7),
    tMean: temperature_2m_mean[i],
    tMax: temperature_2m_max[i],
    tMin: temperature_2m_min[i],
    precip: precipitation_sum[i]
  }));

  return d3.rollup(
    jours,
    v => {
      const joursEte = v.filter(d => d.mois >= 6 && d.mois <= 8);
      return {
        tMoy: Math.round((d3.mean(v, d => d.tMean) ?? 0) * 10) / 10,
        tMax: Math.round((d3.max(v, d => d.tMax) ?? 0) * 10) / 10,
        tMin: Math.round((d3.min(v, d => d.tMin) ?? 0) * 10) / 10,
        tMoyEte: Math.round((d3.mean(joursEte, d => d.tMean) ?? 0) * 10) / 10,
        precipCumul: Math.round(d3.sum(v, d => d.precip) ?? 0),
        joursSansPluie: maxJoursSansPluie(v)
      };
    },
    d => d.annee
  );
}

// Régression robuste Theil-Sen + intervalle de confiance (quantiles 20%-80% des résidus)
function calculerPrevisionsTheilSen(anneesChrono, qmnaRef) {
  const n = anneesChrono.length;
  const pentes = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = anneesChrono[j].annee - anneesChrono[i].annee;
      if (dx !== 0) {
        pentes.push((anneesChrono[j].secheresse - anneesChrono[i].secheresse) / dx);
      }
    }
  }
  const pente = d3.median(pentes) ?? 0;
  const ordonnee = d3.median(anneesChrono.map(d => d.secheresse - pente * d.annee)) ?? 0;

  // Résidus historiques pour estimer l'intervalle d'incertitude
  const residus = d3.sort(anneesChrono.map(d => d.secheresse - (ordonnee + pente * d.annee)));
  const qBas = d3.quantile(residus, 0.2) ?? -5;
  const qHaut = d3.quantile(residus, 0.8) ?? 5;

  const precisionQmna = qmnaRef < 10 ? 100 : 10;

  return ANNEES_PREVISION.map(annee => {
    const sechPred = Math.round((ordonnee + pente * annee) * 10) / 10;
    const minInt = Math.round((sechPred + qBas) * 10) / 10;
    const maxInt = Math.round((sechPred + qHaut) * 10) / 10;
    const qmnaPrevu = Math.max(
      0,
      Math.round(qmnaRef * (1 - sechPred / 100) * precisionQmna) / precisionQmna
    );

    return {
      annee,
      secheresse: sechPred,
      intervalle: [minInt, maxInt],
      qmnaPrevu
    };
  });
}

// 2. Interrogation de l'API météo Open-Meteo Archive (données réelles)
//    une série 1996-2025 par station, aux coordonnées du site hydrométrique
async function telechargerMeteo(points) {
  const params = new URLSearchParams({
    latitude: points.map(p => p.lat).join(","),
    longitude: points.map(p => p.lon).join(","),
    start_date: "1996-01-01",
    end_date: "2025-12-31",
    daily: "temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum",
    timezone: "Europe/Paris"
  });

  const reponse = await fetchRobuste(`https://archive-api.open-meteo.com/v1/archive?${params}`);

  // un seul point : Open-Meteo renvoie un objet ; plusieurs points : un tableau, dans le même ordre
  return Array.isArray(reponse) ? reponse : [reponse];
}

process.stdout.write(`Interrogation API météo (1996-2025, ${POINTS_METEO.length} stations)... `);

const meteoParStation = new Map();   // code station -> Map(annee -> météo de l'année)
const altitudeParStation = new Map(); // code station -> altitude utilisée par Open-Meteo

for (let i = 0; i < POINTS_METEO.length; i += POINTS_PAR_REQUETE) {
  const lot = POINTS_METEO.slice(i, i + POINTS_PAR_REQUETE);
  const resultats = await telechargerMeteo(lot);

  lot.forEach((point, k) => {
    meteoParStation.set(point.station, agregerDailyParAnnee(resultats[k].daily));
    altitudeParStation.set(point.station, resultats[k].elevation);
  });

  process.stdout.write(`${Math.min(i + POINTS_PAR_REQUETE, POINTS_METEO.length)}/${POINTS_METEO.length} `);

  if (i + POINTS_PAR_REQUETE < POINTS_METEO.length) {
    await attendre(PAUSE_ENTRE_LOTS);
  }
}

console.log("OK");

// Contrôle : altitude et climat moyen retenus pour chaque station
console.table(POINTS_METEO.map(p => {
  const meteo = [...meteoParStation.get(p.station).values()];

  return {
    station: p.station,
    riviere: p.riviere,
    lat: p.lat,
    lon: p.lon,
    altitude_m: altitudeParStation.get(p.station),
    tMoy_1996_2025: Math.round(d3.mean(meteo, d => d.tMoy) * 10) / 10,
    precip_moy_mm: Math.round(d3.mean(meteo, d => d.precipCumul))
  };
}));

// 3. Construction du JSON réel pour les 16 rivières
const rivieres = {};

for (const st of dataPage1.stations) {
  const meteoParAnnee = meteoParStation.get(st.station);

  const seuilPourcent = Math.round(((st.qmnaRef - st.qmna5) / st.qmnaRef) * 1000) / 10;
  const anneesStation = dataPage1.annees.filter(a => a.station === st.station);

  // Tri de la plus sèche à la plus humide :
  // écart le plus négatif d'abord (= secheresse la plus forte),
  // puis qmna en cas d'égalité sur l'écart arrondi
  const anneesTriees = d3.sort(anneesStation, (a, b) => {
    const parEcart = a.ecart - b.ecart;

    if (parEcart !== 0) {
      return parEcart;
    }

    return a.qmna - b.qmna;
  });

  const annees = anneesTriees.map(d => {
    const m = meteoParAnnee?.get(d.annee) ?? {};
    const secheresse = Math.round(-d.ecart * 10) / 10;

    return {
      annee: d.annee,
      secheresse,
      details: {
        qmna: d.qmna,
        ecart: d.ecart,
        moisEtiage: d.moisEtiage,
        tMoy: m.tMoy ?? null,
        tMax: m.tMax ?? null,
        tMin: m.tMin ?? null,
        tMoyEte: m.tMoyEte ?? null,
        precipCumul: m.precipCumul ?? null,
        joursSansPluie: m.joursSansPluie ?? null,
        niveauAlerte: null,
        joursRestriction: null
      }
    };
  });

  // Calcul des prévisions 2026-2030 sur l'ordre chronologique
  const anneesChrono = d3.sort(annees, d => d.annee);
  const previsionsAnnees = calculerPrevisionsTheilSen(anneesChrono, st.qmnaRef);

  rivieres[st.station] = {
    riviere: st.riviere,
    lieu: st.lieu,
    seuil: {
      valeur: seuilPourcent,
      base: "qmna5"
    },
    annees,
    previsions: {
      methode: "theil-sen",
      annees: previsionsAnnees
    }
  };
}

const DATA_PAGE2 = {
  meta: {
    fake: false,
    anneesHistorique: [dataPage1.meta.anneeMin, dataPage1.meta.anneeMax],
    anneesPrevision: [2026, 2030],
    nbBarresMax: null,
    unite: "%",
    sources: ["Hub'Eau hydrométrie", "Open-Meteo Archive"]
  },
  rivieres
};

// Contrôle sur l'Isère réelle (W1410010)
console.log("\nVérification données réelles Isère (W1410010) :");
console.log(JSON.stringify({
  riviere: DATA_PAGE2.rivieres["W1410010"].riviere,
  lieu: DATA_PAGE2.rivieres["W1410010"].lieu,
  seuil: DATA_PAGE2.rivieres["W1410010"].seuil,
  top2Annees: DATA_PAGE2.rivieres["W1410010"].annees.slice(0, 2),
  previsions: DATA_PAGE2.rivieres["W1410010"].previsions
}, null, 2));

await writeFile("data/data_page2.json", JSON.stringify(DATA_PAGE2, null, 2));
await writeFile(
  "data/data_page2.js",
  `// Généré automatiquement par scripts/05_data_page2.js (données réelles Hub'Eau + Open-Meteo)\nconst DATA_PAGE2 = ${JSON.stringify(DATA_PAGE2, null, 2)};\n`
);

console.log("\n→ data/data_page2.json et data/data_page2.js générés avec toutes les vraies données !");


// 4. Compléter la page 1 avec la météo de chaque station
//    (l'étape 04 laisse tMoyEte et precipCumul à null : la météo n'est connue qu'ici)
for (const ligne of dataPage1.annees) {
  const meteo = meteoParStation.get(ligne.station)?.get(ligne.annee);

  ligne.tMoyEte = meteo?.tMoyEte ?? null;
  ligne.precipCumul = meteo?.precipCumul ?? null;
}

dataPage1.meta.sources = ["Hub'Eau hydrométrie", "Open-Meteo Archive"];

await writeFile("data/data_page1.json", JSON.stringify(dataPage1, null, 2));
await writeFile(
  "data/data_page1.js",
  `// Généré automatiquement par scripts/04_assembler_data.js, météo ajoutée par scripts/05_data_page2.js\nconst DATA = ${JSON.stringify(dataPage1, null, 2)};\n`
);

console.log("→ data/data_page1.json et data/data_page1.js complétés avec tMoyEte et precipCumul");

