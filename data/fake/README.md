# Fausse base de données (pages 1 et 2)

Données **inventées** pour développer la visualisation sans attendre le nettoyage des vraies données.
Elles suivent exactement les formats de [`../page1_format.txt`](../page1_format.txt) et [`../page2_format.txt`](../page2_format.txt) :
quand les vraies données seront prêtes, il suffira de remplacer les fichiers.

Ne pas utiliser pour l'analyse : les débits, tendances et sécheresses sont plausibles mais faux.
Les codes station sont `FAKE0001` à `FAKE0012` (pas des codes Hub'Eau), et `meta.fake` vaut `true`.

## Fichiers

| Fichier | Contenu | Utilisation |
|---|---|---|
| `page1.js` | `const DATA = {...}` | `<script src="data/fake/page1.js"></script>` (marche aussi en `file://`) |
| `page2.js` | `const DATA_PAGE2 = {...}` | `<script src="data/fake/page2.js"></script>` |
| `page1.json`, `page2.json` | mêmes données en JSON | `d3.json("data/fake/page1.json")` (nécessite un serveur local) |
| `generate_fake_db.js` | le générateur | `node data/fake/generate_fake_db.js [seed]` |

Le seed par défaut est 42 : relancer le script redonne exactement les mêmes fichiers.

## Contenu

- 12 rivières, 1996-2025 (360 lignes dans `annees` de la page 1), prévisions 2026-2030.
- Clé commune entre les deux pages : `station` (page 1) = clé de `rivieres` (page 2).
- Les valeurs sont cohérentes entre les pages : même `qmna`, même `ecart`, `secheresse = -ecart`,
  `ecart = (qmna - qmnaRef) / qmnaRef × 100`, prévisions = `valeurDebut + pente × (annee - 1996)`.

## Cas à tester, présents exprès dans les données

- **Valeurs manquantes** : environ 4 % des années ont `tMoyEte`, `precipCumul`, `tMoy`, `tMax`, `tMin`, `joursSansPluie` à `null`.
- **VigiEau avant 2012** : `niveauAlerte` et `joursRestriction` sont `null` avant 2012.
- **Alerte de la page 2** :
  - Romanche : aucune année prévue au-dessus du seuil (pas d'alerte) ;
  - Arc : seuil dépassé seulement à partir de 2029 ;
  - toutes les autres : seuil dépassé dès 2026.
- **Écarts de taille** : débit moyen de 1 m³/s (Fure) à 180 m³/s (Isère), pour tester l'échelle des bulles.
- **Années humides** : certaines années ont `ecart > 0` (`secheresse < 0`), donc des barres sous zéro.
- **Étiage d'hiver** : les rivières glaciaires (Arc, Romanche, Eau d'Olle) ont `moisEtiage` entre 1 et 3, les autres en août-septembre.
