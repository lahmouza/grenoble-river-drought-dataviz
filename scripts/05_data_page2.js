import * as d3 from "d3";
import { readFile, writeFile } from "node:fs/promises";

// 1. Chargement des données réelles Hub'Eau déjà traitées à l'étape 4
const dataPage1 = JSON.parse(await readFile("data/data.json", "utf8"));

const SECTEURS = [
  { id: "grenoble", lat: 45.19, lon: 5.72 },
  { id: "vercors",  lat: 45.05, lon: 5.52 },
  { id: "oisans",   lat: 45.02, lon: 5.95 },
  { id: "chambery", lat: 45.56, lon: 5.92 }
];

const SECTEUR_PAR_RIVIERE = {
  W1410010: "grenoble", W2832011: "grenoble",
  W3340001: "vercors",  W3335212: "vercors",  W2804020: "vercors",
  W2767211: "oisans",   W2750002: "oisans",   W2314010: "oisans",   W2335210: "oisans", W2405010: "oisans",
  V1315020: "chambery", V1316440: "chambery", V1318210: "chambery", W1105010: "chambery", V1504010: "chambery", V1515010: "chambery"
};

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
process.stdout.write("Interrogation API météo (1996-2025)... ");

const params = new URLSearchParams({
  latitude: SECTEURS.map(s => s.lat).join(","),
  longitude: SECTEURS.map(s => s.lon).join(","),
  start_date: "1996-01-01",
  end_date: "2025-12-31",
  daily: "temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum",
  timezone: "Europe/Paris"
});

const reponse = await fetchRobuste(`https://archive-api.open-meteo.com/v1/archive?${params}`);
const resultats = Array.isArray(reponse) ? reponse : [reponse];

const meteoParSecteur = new Map();
SECTEURS.forEach((sec, idx) => {
  meteoParSecteur.set(sec.id, agregerDailyParAnnee(resultats[idx].daily));
});
console.log("OK");

// 3. Construction du JSON réel pour les 16 rivières
const rivieres = {};

for (const st of dataPage1.stations) {
  const idSecteur = SECTEUR_PAR_RIVIERE[st.station] ?? "grenoble";
  const meteoParAnnee = meteoParSecteur.get(idSecteur);

  const seuilPourcent = Math.round(((st.qmnaRef - st.qmna5) / st.qmnaRef) * 1000) / 10;
  const anneesStation = dataPage1.annees.filter(a => a.station === st.station);

  // Tri de la plus sèche à la plus humide
  const annees = d3.sort(anneesStation, d => d.qmna).map(d => {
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

