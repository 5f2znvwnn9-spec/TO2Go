# TO2Go

Application web de préparation de vol **hors ligne** pour iPhone et iPad.

- **Briefing** : importer un ou deux dossiers AvioBook (aller + retour). L'appli sort une préparation au format des briefings PPV : mission, PAX, technique, NOTAM, météo au créneau utile, fuel proposé, FMS, TEM.
- **MRC** : l'appli MRC v7.1 (cartes calées, position GPS, STAR) intégrée en onglet, aux couleurs de TO2Go.
- **Bibliothèque** : dossiers AOI, MRC, AFC, MANEX et Autres pour stocker manuels et cartes dans l'appli, avec recherche plein texte, consultable sans réseau.
- Tout est lu et stocké **sur l'appareil**. Aucun dossier de vol ni document de la compagnie n'est envoyé sur Internet ou sur GitHub.

## Installation sur iPhone / iPad

1. Ouvrir l'adresse GitHub Pages de l'appli dans **Safari**.
2. Bouton Partager → **Sur l'écran d'accueil**.
3. Ouvrir TO2Go depuis l'icône une fois en ligne : l'appli est ensuite disponible hors ligne.

Ne pas supprimer l'icône de l'écran d'accueil : cela effacerait aussi les documents stockés.

## Développement

Site statique, sans étape de build. Pour tester en local :

```sh
python3 -m http.server 8000
```

À chaque mise à jour, changer `VERSION` dans `sw.js` pour que les appareils téléchargent la nouvelle version.

## Ne jamais committer

Dossiers de vol, manuels, cartes ou tout document de la compagnie. Ils restent sur l'appareil.

## Licences

PDF.js (Mozilla, Apache 2.0) dans `vendor/`.

## Publier une nouvelle version

Changer le numéro partout (imports `?v=`, `sw.js`, `APP_VERSION`, en-tête) en une commande :

```sh
OLD=0.6.0 NEW=0.6.1; grep -rlF "$OLD" --include=*.js --include=*.html --include=version.json --exclude-dir=data --exclude-dir=vendor . | xargs sed -i "s/\(v=\|v\|'\|\"\)$OLD/\1$NEW/g"   # jamais data/*.json (coordonnées)
```

## In-Flight
Carte hors ligne du vol analysé dans Dispatch :
- tracé et points du log de nav ;
- heure de décollage réglable et curseur le long du vol ;
- ombre jour / nuit et crépuscules ;
- lever et coucher du soleil ;
- terrains cliquables (METAR, TAF utile, piste probable, approche) ;
- entrées de FIR.

Le bouton « Carte hors ligne » met les 14 Mo de tuiles en cache. Ce cache est gardé lors des mises à jour. Sources et licences : voir DATA-LICENSES.md.

## Mises à jour
À chaque ouverture avec du réseau, l'appli lit `version.json`. Si la version a changé, elle se recharge toute seule une fois. La Bibliothèque et la carte hors ligne restent en place. À chaque version, mettre à jour `version.json` en même temps que les `?v=` (commande ci-dessus, qui couvre aussi les fichiers .json si on ajoute `--include=version.json`).
