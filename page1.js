// 1. Dimensions 
const largeur = 960;
const hauteur = 540;
const marge = { haut: 50, droite: 30, bas: 80, gauche: 70 };

const largeurInt = largeur - marge.gauche - marge.droite;   // 860
const hauteurInt = hauteur - marge.haut - marge.bas;        // 410

//  2. Zone de dessin 
const svg = d3.select("#bulles")
  .attr("viewBox", [0, 0, largeur, hauteur]);

const g = svg.append("g")
  .attr("transform", `translate(${marge.gauche},${marge.haut})`);

//  3. Échelles 
const stations = d3.sort(DATA.stations, d => -d.debitMoyen);
const nomStation = new Map(stations.map(s => [s.station, s.riviere]));
const infoStation = new Map(stations.map(s => [s.station, s]));

// Station → position gauche-droite
const x = d3.scalePoint()
  .domain(stations.map(s => s.station))
  .range([0, largeurInt])
  .padding(1);   // assez de place à gauche pour la grosse bulle de l'Isère

// Écart (%) → position haut-bas
const y = d3.scaleLinear()
  .domain([-100, 100])
  .range([hauteurInt, 0])
  .clamp(true);

// Débit moyen → rayon, minimum 4 px
const rayon = d3.scaleSqrt()
  .domain([0, d3.max(stations, s => s.debitMoyen)])
  .range([0, 40]);
const r = debit => Math.max(4, rayon(debit));

// Mois d'étiage → saison → couleur
const NOMS_MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet",
                   "août", "septembre", "octobre", "novembre", "décembre"];

function saison(mois) {
  if (mois === 12 || mois <= 3) return "hiver";
  if (mois >= 6 && mois <= 10) return "ete";
  return "autre";
}

const SAISONS = [
  { cle: "ete",   libelle: "Étiage juin-octobre (sécheresse d'été)",  couleur: "#d9822b" },
  { cle: "hiver", libelle: "Étiage décembre-mars (neige, gel)",       couleur: "#4a90c2" },
  { cle: "autre", libelle: "Étiage avril-mai ou novembre",            couleur: "#9e9e9e" }
];

const couleur = d3.scaleOrdinal()
  .domain(SAISONS.map(s => s.cle))
  .range(SAISONS.map(s => s.couleur));

// Une valeur est "hors échelle" si elle dépasse ±100 % (elle est collée au bord)
const horsEchelle = d => Math.abs(d.ecart) > 100;

//  4. Axes et repères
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

// Ligne du zéro = la normale
g.append("line")
  .attr("x1", 0).attr("x2", largeurInt)
  .attr("y1", y(0)).attr("y2", y(0))
  .attr("stroke", "#888")
  .attr("stroke-dasharray", "4 4");

g.append("text")
  .attr("x", largeurInt)
  .attr("y", y(0) - 6)
  .attr("text-anchor", "end")
  .attr("font-size", 11)
  .attr("fill", "#888")
  .text("normale 1996-2005");

// Sens de lecture de l'axe Y
g.append("text")
  .attr("x", 8).attr("y", 14)
  .attr("font-size", 11).attr("fill", "#4a90c2")
  .text("▲ plus d'eau que la normale");

g.append("text")
  .attr("x", 8).attr("y", hauteurInt - 8)
  .attr("font-size", 11).attr("fill", "#d9822b")
  .text("▼ plus sec que la normale");

// Titre de l'axe Y
g.append("text")
  .attr("transform", "rotate(-90)")
  .attr("x", -hauteurInt / 2)
  .attr("y", -50)
  .attr("text-anchor", "middle")
  .attr("font-size", 12)
  .text("Écart du QMNA à la normale 1996-2005");

//  5. Legende (dans la marge du haut) 
const legende = svg.append("g")
  .attr("transform", `translate(${marge.gauche}, 18)`);

let decalage = 0;
for (const s of SAISONS) {
  const item = legende.append("g").attr("transform", `translate(${decalage}, 0)`);
  item.append("circle").attr("r", 6).attr("fill", s.couleur).attr("fill-opacity", 0.8);
  item.append("text").attr("x", 11).attr("y", 4).attr("font-size", 12).text(s.libelle);
  decalage += 30 + s.libelle.length * 6.2;   // largeur approximative du texte
}

const itemHors = legende.append("g").attr("transform", `translate(${decalage}, 0)`);
itemHors.append("circle").attr("r", 6)
  .attr("fill", "white").attr("stroke", "#333").attr("stroke-dasharray", "2 2");
itemHors.append("text").attr("x", 11).attr("y", 4).attr("font-size", 12)
  .text("au-delà de ±100 %");

legende.append("text")
  .attr("x", 0).attr("y", 24)
  .attr("font-size", 11).attr("fill", "#666")
  .text("Taille des bulles : débit moyen de la rivière. Cliquer sur une bulle pour voir le détail de la rivière.");

//  6. Preparation des bulles 
const anneeMin = DATA.meta.anneeMin;
const anneeMax = DATA.meta.anneeMax;
const DUREE = 700;

const texteAnnee = g.append("text")
  .attr("x", largeurInt - 10)
  .attr("y", 70)
  .attr("text-anchor", "end")
  .attr("font-size", 64)
  .attr("fill", "#e5e5e5");

const calqueBulles = g.append("g");

// Infobulle : un <div> HTML qui suit la souris
const infobulle = d3.select("body").append("div").attr("class", "infobulle");
const formatEcart = d3.format("+.1f");
const formatDebit = d3.format(".2~f");

function texteInfobulle(d) {
  const s = infoStation.get(d.station);
  const hors = horsEchelle(d) ? " <em>(hors échelle)</em>" : "";
  return `<strong>${s.riviere}</strong> à ${s.lieu}<br>
          Année ${d.annee}<br>
          Écart à la normale : <strong>${formatEcart(d.ecart)} %</strong>${hors}<br>
          QMNA : ${formatDebit(d.qmna)} m³/s (normale : ${formatDebit(s.qmnaRef)})<br>
          Mois le plus sec : ${NOMS_MOIS[d.moisEtiage - 1]}<br>
          Débit moyen : ${formatDebit(s.debitMoyen)} m³/s<br>
          <em>Cliquer pour le détail</em>`;
}

//  7. Dessiner une anne 
function dessiner(annee) {
  const donnees = DATA.annees.filter(d => d.annee === annee);

  texteAnnee.text(annee);
  d3.select("#labelAnnee").text(annee);
  d3.select("#slider").property("value", annee);

  calqueBulles.selectAll("circle")
    .data(donnees, d => d.station)
    .join(
      enter => enter.append("circle")
        .attr("cx", d => x(d.station))
        .attr("cy", d => y(d.ecart))
        .attr("r", 0)
        .attr("fill-opacity", 0.75)
        .attr("stroke-width", 1.5)
        // Survol : on affiche l'infobulle et on souligne la bulle
        .on("mouseenter", (event, d) => {
          d3.select(event.currentTarget).attr("stroke-width", 3);
          infobulle.html(texteInfobulle(d)).style("opacity", 1);
        })
        .on("mousemove", event => {
          infobulle
            .style("left", `${event.pageX + 14}px`)
            .style("top", `${event.pageY - 10}px`);
        })
        .on("mouseleave", event => {
          d3.select(event.currentTarget).attr("stroke-width", 1.5);
          infobulle.style("opacity", 0);
        })
        // Clic : page de detail de la riviere
        .on("click", (event, d) => {
          window.location.href = `page2.html?station=${d.station}`;
        }),
      update => update,
      exit => exit.transition().duration(DUREE)
        .attr("r", 0)
        .remove()
    )
    // Les grosse bulle derriere, les petites devant
    .sort((a, b) => d3.descending(infoStation.get(a.station).debitMoyen,
                                  infoStation.get(b.station).debitMoyen))
    .transition().duration(DUREE)
      .attr("cy", d => y(d.ecart))
      .attr("r", d => r(infoStation.get(d.station).debitMoyen))
      .attr("fill", d => couleur(saison(d.moisEtiage)))
      .attr("stroke", d => horsEchelle(d) ? "#333" : "white")
      .attr("stroke-dasharray", d => horsEchelle(d) ? "4 3" : null);
}

//  8. Sliderr 
let anneeCourante = anneeMin;

d3.select("#slider")
  .attr("min", anneeMin)
  .attr("max", anneeMax)
  .attr("step", 1)
  .on("input", event => {
    arreter();
    anneeCourante = +event.target.value;
    dessiner(anneeCourante);
  });

//  9. Boutton Play / Pause 
const boutonPlay = d3.select("#play");
let minuterie = null;

function lancer() {
  if (anneeCourante >= anneeMax) {
    anneeCourante = anneeMin;
    dessiner(anneeCourante);
  }
  boutonPlay.text("⏸ Pause");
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

// Premir affichage 
dessiner(anneeCourante);
