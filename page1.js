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
const stations = d3.sort(DATA.stations, d => -d.debitMoyen);
const nomStation = new Map(stations.map(s => [s.station, s.riviere]));

const x = d3.scalePoint()
  .domain(stations.map(s => s.station))
  .range([0, largeurInt])
  .padding(0.5);

const y = d3.scaleLinear()
  .domain([-100, 100])
  .range([hauteurInt, 0])
  .clamp(true);

const rayon = d3.scaleSqrt()
  .domain([0, d3.max(stations, s => s.debitMoyen)])
  .range([0, 40]);
const r = debit => Math.max(4, rayon(debit));

// ---------- 5. Axes ----------
g.append("g")
  .call(d3.axisLeft(y).ticks(10).tickFormat(d => d + " %"));

g.append("g")
  .attr("transform", `translate(0,${hauteurInt})`)
  .call(d3.axisBottom(x).tickFormat(code => nomStation.get(code)))
  .selectAll("text")
    .attr("text-anchor", "end")
    .attr("transform", "rotate(-40)")
    .attr("dx", "-0.5em")
    .attr("dy", "0.3em");

g.append("line")
  .attr("x1", 0).attr("x2", largeurInt)
  .attr("y1", y(0)).attr("y2", y(0))
  .attr("stroke", "#888")
  .attr("stroke-dasharray", "4 4");

g.append("text")
  .attr("transform", "rotate(-90)")
  .attr("x", -hauteurInt / 2)
  .attr("y", -50)
  .attr("text-anchor", "middle")
  .attr("font-size", 12)
  .text("Écart du QMNA à la normale 1996-2005");

// ---------- 6. Préparation des bulles ----------
// Code de station → débit moyen (pour la taille)
const debitParStation = new Map(stations.map(s => [s.station, s.debitMoyen]));

// Bornes des années, lues dans les données
const anneeMin = DATA.meta.anneeMin;   // 1996
const anneeMax = DATA.meta.anneeMax;   // 2025

// Durée d'une transition entre deux années (en millisecondes)
const DUREE = 700;

// Grande année en fond (créée avant les bulles pour être derrière)
const texteAnnee = g.append("text")
  .attr("x", largeurInt - 10)
  .attr("y", 60)
  .attr("text-anchor", "end")
  .attr("font-size", 64)
  .attr("fill", "#e5e5e5");

// Groupe qui contiendra uniquement les bulles
const calqueBulles = g.append("g");

// ---------- 7. Dessiner une année ----------
function dessiner(annee) {
  // Les lignes de cette année seulement
  const donnees = DATA.annees.filter(d => d.annee === annee);

  // Mettre à jour les textes et le slider
  texteAnnee.text(annee);
  d3.select("#labelAnnee").text(annee);
  d3.select("#slider").property("value", annee);

  // Un cercle par ligne, identifié par sa station
  calqueBulles.selectAll("circle")
    .data(donnees, d => d.station)
    .join(
      // Nouvelles bulles : elles naissent avec un rayon 0
      enter => enter.append("circle")
        .attr("cx", d => x(d.station))
        .attr("cy", d => y(d.ecart))
        .attr("r", 0)
        .attr("fill", "steelblue")
        .attr("fill-opacity", 0.7)
        .attr("stroke", "white"),
      // Bulles déjà là : rien de spécial, elles seront animées plus bas
      update => update,
      // Bulles sans donnée cette année : elles rétrécissent puis disparaissent
      exit => exit.transition().duration(DUREE)
        .attr("r", 0)
        .remove()
    )
    // Animation vers la nouvelle position et la bonne taille
    .transition().duration(DUREE)
      .attr("cy", d => y(d.ecart))
      .attr("r", d => r(debitParStation.get(d.station)));
}

// ---------- 8. Slider ----------
let anneeCourante = anneeMin;

d3.select("#slider")
  .attr("min", anneeMin)
  .attr("max", anneeMax)
  .attr("step", 1)
  .on("input", event => {
    arreter();                              // on stoppe le Play si on touche au slider
    anneeCourante = +event.target.value;    // le + convertit le texte en nombre
    dessiner(anneeCourante);
  });

// ---------- 9. Bouton Play / Pause ----------
const boutonPlay = d3.select("#play");
let minuterie = null;   // null = l'animation ne tourne pas

function lancer() {
  // Si on est déjà à la fin, on repart du début
  if (anneeCourante >= anneeMax) {
    anneeCourante = anneeMin;
    dessiner(anneeCourante);
  }
  boutonPlay.text("⏸ Pause");

  // Toutes les 800 ms : année suivante
  minuterie = d3.interval(() => {
    anneeCourante++;
    dessiner(anneeCourante);
    if (anneeCourante >= anneeMax) arreter();
  }, DUREE + 100);
}

function arreter() {
  if (minuterie) minuterie.stop();
  minuterie = null;
  boutonPlay.text("▶ Play");
}

boutonPlay.on("click", () => {
  if (minuterie) arreter();
  else lancer();
});

// ---------- Premier affichage ----------
dessiner(anneeCourante);