import * as d3 from "d3";
import { mkdir, writeFile } from "node:fs/promises";

const BASE = "https://hubeau.eaufrance.fr/api/v2/hydrometrie";
const GRENOBLE = { lon: 5.7245, lat: 45.1885 };
const RAYON_KM = 50;

const params = new URLSearchParams({
  latitude: GRENOBLE.lat,
  longitude: GRENOBLE.lon,
  distance: RAYON_KM,
  size: 1000
});
const url = `${BASE}/referentiel/sites?${params}`;
console.log("GET", url);

const reponse = await d3.json(url);
console.log(`${reponse.data.length} sites reçus sur ${reponse.count}`);
if (reponse.data.length < reponse.count) console.warn("⚠ il reste des pages : il faudra paginer");

const sites = d3.sort(
  reponse.data.map(d => {
    const premiereDonnee = d.date_premiere_donnee_dispo_site?.slice(0, 10) ?? null;
    return {
      code_site: d.code_site,
      libelle: d.libelle_site,
      riviere: d.libelle_cours_eau,
      commune: d.libelle_commune?.[0] ?? null,
      bv_km2: d.surface_bv,
      premiereDonnee,
      depuis1996: premiereDonnee ? premiereDonnee <= "1996-12-31" : null,
      influence: d.influence_generale_site,
      lon: d.longitude_site,
      lat: d.latitude_site,
      distanceKm: Math.round(
        d3.geoDistance([d.longitude_site, d.latitude_site], [GRENOBLE.lon, GRENOBLE.lat]) * 6371 * 10
      ) / 10
    };
  }),
  d => d.distanceKm
);

console.table(sites.map(({ lon, lat, ...reste }) => reste));

// fichiers intermédiaires rangés dans data/raw/hubeau/
await mkdir("data/raw/hubeau", { recursive: true });
await writeFile("data/raw/hubeau/sites_candidats.json", JSON.stringify(sites, null, 2));
console.log("→ data/raw/hubeau/sites_candidats.json écrit");