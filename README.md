# Sécheresse des rivières autour de Grenoble

Visualisation de données interactive (D3.js) sur l'évolution des débits d'étiage des rivières autour de Grenoble entre 1996 et 2025, réalisée en projet Open Data à l'Ensimag.

Chaque rivière est représentée par une bulle : sa taille suit le débit moyen, et sa position verticale l'écart de son débit minimal annuel (QMNA) par rapport à la période de référence 1996-2005.

## Sources de données

- [Hub'Eau, hydrométrie](https://hubeau.eaufrance.fr/) : débits mesurés aux stations
- Météo-France : températures et précipitations à chaque station
- VigiEau : restrictions d'eau liées à la sécheresse

## Pipeline de données

Les scripts Node.js de `scripts/` récupèrent et préparent les données :

| Étape | Script | Rôle |
|---|---|---|
| 1 | `01_sites_candidats.js` | Liste les stations hydrométriques candidates autour de Grenoble |
| 2 | `02_couverture.js` | Vérifie la couverture des mesures (au moins 85 % des mois sur 1996-2025) |
| 3 | `03_calcul_qmna.js` | Choisit une station par rivière et calcule le QMNA de chaque année |
| 4 | `04_assembler_data.js` | Assemble les données de la page 1 (`data/data_page1.js`) |
| 5 | `05_data_page2.js` | Prépare les données de la page 2 (`data/data_page2.js`), avec la météo de chaque station |

```bash
npm install
npm run donnees:tout   # tout le pipeline, y compris les appels Hub'Eau
npm run donnees        # recalcule seulement les étapes 3 à 5
npm run fake           # régénère la fausse base de développement (data/fake/)
```

Le format attendu des données est décrit dans `data/page1_format.txt` et `data/page2_format.txt`.

## Lancer la visualisation

Ouvrez `page1.html` dans un navigateur. Les données sont chargées depuis des fichiers `.js`, donc la page fonctionne aussi en `file://`, sans serveur.

## Équipe

Yasser Namaty, Mohyieddine Kamal, Amine Lahmouz
