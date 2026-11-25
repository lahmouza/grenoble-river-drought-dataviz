// ---------- 1. Vérifier que les données sont chargées ----------
console.log("meta :", DATA.meta);
console.log(DATA.stations.length, "stations");
console.log(DATA.annees.length, "lignes station-année");

// ---------- 2. Dimensions ----------
const largeur = 960;
const hauteur = 520;
const marge = { haut: 30, droite: 30, bas: 80, gauche: 70 };

const largeurInt = largeur - marge.gauche - marge.droite;   // 860
const hauteurInt = hauteur - marge.haut - marge.bas;        // 410

// ---------- 3. Zone de dessin ----------
const svg = d3.select("#bulles")
  .attr("viewBox", [0, 0, largeur, hauteur]);

const g = svg.append("g")
  .attr("transform", `translate(${marge.gauche},${marge.haut})`);

// ---------- 4. Échelles ----------
// Stations triées par débit moyen, de la plus grosse à la plus petite
const stations = d3.sort(DATA.stations, d => -d.debitMoyen);

// Pour retrouver le nom d'une rivière à partir de son code
const nomStation = new Map(stations.map(s => [s.station, s.riviere]));

// Règle 1 : station → cx (position gauche-droite)
const x = d3.scalePoint()
  .domain(stations.map(s => s.station))
  .range([0, largeurInt])
  .padding(0.5);

// Règle 2 : écart (%) → cy (position haut-bas)
const y = d3.scaleLinear()
  .domain([-100, 100])
  .range([hauteurInt, 0])
  .clamp(true);

// Règle 3 : débit moyen → r (taille), avec un minimum de 4 px
const rayon = d3.scaleSqrt()
  .domain([0, d3.max(stations, s => s.debitMoyen)])
  .range([0, 40]);
const r = debit => Math.max(4, rayon(debit));

// ---------- 5. Axes ----------
// Axe Y à gauche, graduations en %
g.append("g")
  .call(d3.axisLeft(y).ticks(10).tickFormat(d => d + " %"));

// Axe X en bas, avec les noms des rivières inclinés
g.append("g")
  .attr("transform", `translate(0,${hauteurInt})`)
  .call(d3.axisBottom(x).tickFormat(code => nomStation.get(code)))
  .selectAll("text")
    .attr("text-anchor", "end")
    .attr("transform", "rotate(-40)")
    .attr("dx", "-0.5em")
    .attr("dy", "0.3em");

// Ligne pointillée du zéro = la normale
g.append("line")
  .attr("x1", 0).attr("x2", largeurInt)
  .attr("y1", y(0)).attr("y2", y(0))
  .attr("stroke", "#888")
  .attr("stroke-dasharray", "4 4");

// Titre de l'axe Y (tourné à la verticale)
g.append("text")
  .attr("transform", "rotate(-90)")
  .attr("x", -hauteurInt / 2)
  .attr("y", -50)
  .attr("text-anchor", "middle")
  .attr("font-size", 12)
  .text("Écart du QMNA à la normale 1996-2005");

// ---------- Tests des 3 règles ----------
console.log("cx Isère =", x("W1410010"), " cx Gresse =", x("W2804020"));
console.log("cy(0) =", y(0), " cy(-35.5) =", y(-35.5), " cy(222) =", y(222));
console.log("r Isère =", r(172.51), " r Gresse =", r(0.47));