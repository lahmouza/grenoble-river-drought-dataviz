import * as d3 from "d3";
import { readFile, writeFile } from "node:fs/promises";

// ---------- Choix des sites ----------
//
// Règles :
//   - statut "OK" dans couverture_sites.json  :
//     au moins 85 % des mois présents sur 1996-2025 et sur 1996-2005 ;
//   - un seul site par rivière ;
//   - choix manuel parmi les 21 rivières "OK", pour couvrir les massifs et vallées
//     autour de Grenoble, en mélangeant grandes rivières aménagées et petits cours d'eau :
//       Grenoble / Grésivaudan  : Isère, Gélon
//       Drac / Matheysine        : Drac, Bonne, Roizonne, Jonche, Gresse
//       Oisans                   : Romanche, Eau d'Olle
//       Vercors                  : Bourne, Vernaisson
//       Chartreuse               : Guiers, Guiers Vif
//       Bassin de Chambéry       : Leysse, Hyère, Albanne
//

const SITES_RETENUS = [
  {
    code: "W1410010",
    riviere: "Isère",
    raison: "site à Grenoble même (Bastille, 0,5 km) ; préféré aux 4 autres sites OK de l'Isère (Montmélian, Barraux, Le Cheylas, Saint-Gervais)"
  },
  {
    code: "W2832011",
    riviere: "Drac",
    raison: "site le plus en aval, à Fontaine (3 km), juste avant la confluence avec l'Isère ; préféré à Corps (Le Sautet, amont)"
  },
  {
    code: "W2767211",
    riviere: "Romanche",
    raison: "site aval à Livet-et-Gavet ; préféré à Mizoën (Chambon amont), qui ne reflète que la haute vallée"
  },
  {
    code: "W3340001",
    riviere: "Bourne",
    raison: "seul site OK, en aval près de la confluence avec l'Isère ; principale rivière du Vercors"
  },
  {
    code: "W2750002",
    riviere: "Eau d'Olle",
    raison: "seul site OK ; affluent de la Romanche peu influencé (code 1)."
  },
  {
    code: "V1315020",
    riviere: "Leysse",
    raison: "site aval à La Motte-Servolex (bassin 280 km²) ; préféré à La Ravoire (88 km²). En limite des 50 km"
  },
  {
    code: "V1504010",
    riviere: "Guiers",
    raison: "seul site OK ; représente la Chartreuse"
  },
  {
    code: "V1515010",
    riviere: "Guiers Vif",
    raison: "seul site OK ; Chartreuse, peu influencé"
  },
  {
    code: "W2314010",
    riviere: "Bonne",
    raison: "seul site OK ; affluent du Drac, Valbonnais"
  },
  {
    code: "W2335210",
    riviere: "Roizonne",
    raison: "seul site OK ; affluent de la Bonne, Matheysine, peu influencé"
  },
  {
    code: "V1316440",
    riviere: "Hyère",
    raison: "seul site OK ; petit affluent de la Leysse, bassin de Chambéry"
  },
  {
    code: "W3335212",
    riviere: "Vernaisson",
    raison: "seul site OK ; affluent de la Bourne, Vercors (Pont-en-Royans)"
  },
  {
    code: "W1105010",
    riviere: "Gélon",
    raison: "seul site OK ; affluent de l'Isère en Combe de Savoie, en amont du Grésivaudan"
  },
  {
    code: "V1318210",
    riviere: "Albanne",
    raison: "seul site OK ; petit affluent de la Leysse, bassin de Chambéry (gardé pour la couverture géographique)"
  },
  {
    code: "W2405010",
    riviere: "Jonche",
    raison: "seul site OK ; petit affluent du Drac, plateau de La Mure (gardé pour la couverture géographique)"
  },
  {
    code: "W2804020",
    riviere: "Gresse",
    raison: "seul site OK ; affluent du Drac, haute vallée (Gresse-en-Vercors) (gardé pour la couverture géographique)"
  }
];

// Rivières "OK" volontairement écartées, et pourquoi
const SITES_ECARTES = {
  W3335210: "Adouin : dans le bassin de la Vernaisson, déjà représentée (même zone W333)",
  W3315010: "Méaudret : affluent de la Bourne, déjà représentée ; très faible débit ",
  V1725020: "Hien : Nord-Isère, en dehors des vallées alpines autour de Grenoble",
  V3404310: "Raille : débit très influencé (code 4), plaine de la Bièvre",
  V1535210: "Ruisseau de Pra Long : ruisseau (26,6 km²), à Novalaise, hors du secteur étudié"
};

const CODES_RETENUS = SITES_RETENUS.map(s => s.code);

// Paramètres conformes à ton objet DATA.meta
const ANNEE_MIN = 1996;
const ANNEE_MAX = 2025;
const PERIODE_QMNA = [1, 12]; // [1, 12] = année entière, [6, 10] = juin-octobre
const MIN_MOIS_PAR_AN = 10;   // Au moins 10 mois valides sur 12 pour valider le QMNA annuel

// 1. Chargement des fichiers existants
const sitesCandidats = JSON.parse(await readFile("data/raw/hubeau/sites_candidats.json", "utf8"));
const qmmBrut = JSON.parse(await readFile("data/raw/hubeau/qmm_brut.json", "utf8"));

const couverture = JSON.parse(await readFile("data/raw/hubeau/couverture_sites.json", "utf8"));

const infoSites = d3.index(sitesCandidats, d => d.code_site);
const infoCouverture = d3.index(couverture.resume, d => d.code_site);


// ---------- Vérification du choix des sites ----------

// chaque site retenu doit être "OK" : sinon on arrête tout
for (const site of SITES_RETENUS) {
  const info = infoCouverture.get(site.code);

  if (!info) {
    throw new Error(`${site.code} (${site.riviere}) absent de couverture_sites.json`);
  }

  if (info.statut !== "OK") {
    throw new Error(`${site.code} (${site.riviere}) a le statut "${info.statut}" au lieu de "OK"`);
  }
}

// un seul site par rivière : sinon on arrête tout
const rivieresRetenues = CODES_RETENUS.map(code => infoCouverture.get(code).riviere);
const doublons = rivieresRetenues.filter((r, i) => rivieresRetenues.indexOf(r) !== i);

if (doublons.length > 0) {
  throw new Error(`Plusieurs sites retenus pour : ${doublons.join(", ")}`);
}

// une rivière "OK" ni retenue ni écartée explicitement : on prévient seulement
const oublies = couverture.resume.filter(r =>
  r.statut === "OK" &&
  !rivieresRetenues.includes(r.riviere) &&
  !(r.code_site in SITES_ECARTES)
);

if (oublies.length > 0) {
  console.warn("⚠ Rivières OK ni retenues ni écartées (à ajouter dans SITES_RETENUS ou SITES_ECARTES) :");
  console.warn(oublies.map(r => `  ${r.code_site} ${r.riviere}`).join("\n"));
}

console.log(`Choix des sites vérifié : ${SITES_RETENUS.length} retenus, ${Object.keys(SITES_ECARTES).length} écartés`);


// 2. Nettoyage et agrégation par (code_site, annee, mois)
const observationsPropres = [];

for (const codeSite of CODES_RETENUS) {
  // Extraction adaptée que qmmBrut soit un objet { codeSite: [...] } ou un tableau plat [...]
  const brutSite = Array.isArray(qmmBrut)
    ? qmmBrut.filter(d => d.station?.startsWith(codeSite))
    : (qmmBrut[codeSite] ?? []);

  // on garde les débits nuls : un mois à 0 = rivière à sec
  const lignesSite = brutSite.filter(d => d.q != null && d.q >= 0);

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
const bilan = CODES_RETENUS.map(code => {
  const info = infoSites.get(code);
  const series = qmnaAnnuels.filter(d => d.station === code);
  const anneesRef = series.filter(d => d.annee >= 1996 && d.annee <= 2005);
  return {
    station: code,
    riviere: info?.riviere ?? "?",
    lieu: info?.commune ?? "?",
    nbAnneesOK: series.length,
    nbAnneesRef: anneesRef.length,
    minQmna: d3.min(series, d => d.qmna),
    maxQmna: d3.max(series, d => d.qmna)
  };
});

console.table(bilan);

await writeFile("data/raw/hubeau/qmna_annuels.json", JSON.stringify(qmnaAnnuels, null, 2));
console.log(`→ data/raw/hubeau/qmna_annuels.json écrit (${qmnaAnnuels.length} lignes station-année)`);