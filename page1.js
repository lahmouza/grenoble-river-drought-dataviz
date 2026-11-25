// ---------- 1. Vérifier que les données sont chargées ----------
console.log("meta :", DATA.meta);
console.log(DATA.stations.length, "stations");
console.log(DATA.annees.length, "lignes station-année");

// ---------- 2. Dimensions ----------
const largeur = 960;
const hauteur = 520;
const marge = { haut: 30, droite: 30, bas: 80, gauche: 60 };

const largeurInt = largeur - marge.gauche - marge.droite;   // 870
const hauteurInt = hauteur - marge.haut - marge.bas;        // 410

// ---------- 3. Zone de dessin ----------
const svg = d3.select("#bulles")
  .attr("viewBox", [0, 0, largeur, hauteur]);

const g = svg.append("g")
  .attr("transform", `translate(${marge.gauche},${marge.haut})`);

// Cadre temporaire, pour voir la zone intérieure (on l'enlèvera)
g.append("rect")
  .attr("width", largeurInt)
  .attr("height", hauteurInt)
  .attr("fill", "none")
  .attr("stroke", "#ccc");