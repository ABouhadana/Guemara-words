# App Guémara — vocabulaire de la Guémara

Application mobile et web (Expo / React Native, iPhone, Android et navigateur), interface en français.

## Version web

https://abouhadana.github.io/Guemara-words/ — publiée automatiquement par GitHub Actions à chaque modification de la branche `main`.
Dans le navigateur, choisissez Google pour la traduction (DeepL refuse les appels depuis une page web).

## Lancer l'app sur votre téléphone

1. Sur un ordinateur, installez **Node.js** (version 20 ou plus) : https://nodejs.org
2. Sur le téléphone, installez **Expo Go** (App Store ou Google Play).
3. Clonez ce dépôt, ouvrez un terminal dedans, puis :
   ```
   npm install
   npx expo start
   ```
4. Scannez le QR code affiché (appareil photo sur iPhone, Expo Go sur Android).
   Le téléphone et l'ordinateur doivent être sur le même Wi-Fi (sinon : `npx expo start --tunnel`).

## Premier usage

1. Créez votre profil (ex. « Alexandre »).
2. **Réglages** : collez votre clé Claude (console.anthropic.com) et votre clé DeepL
   (gratuite sur deepl.com/pro-api, elle finit par `:fx`) ou Google Translate. Enregistrez.
   Les clés restent sur l'appareil, jamais dans le code.
3. La page par défaut est **Beitza 14a** ; « Changer de page » permet de choisir n'importe quel traité et page.
4. « Commencer le quiz du jour » : la préparation prend 1 à 2 minutes la première fois
   (1,5 s entre chaque appel à Sefaria), puis tout est gardé sur l'appareil.

## Comment ça marche

- **Sefaria seulement** : araméen (William Davidson, vocalisé), anglais Koren–Steinsaltz, Rashi et Tosafot,
  recherche dans le Talmud Bavli. Cache local, 1,5 s entre deux appels, aucun téléchargement en masse.
- **Vocabulaire de base : le Lexique 500** (`src/data/lexique-500.json`) remplace l'ancienne liste de 200 mots.
  Hébreu/araméen, anglais et français exactement comme dans le PDF du Lexique. Les phrases du Bavli de chaque mot
  sont préparées une fois, sans IA (`scripts/lexicon.ts` → `public/data/lexicon.json`).
- **Vérification · Core et mots du daf** (mode éditeur, décisions du 2026-12-13) : recherche (araméen, anglais ou N°),
  filtres Type (Tout / ★ Core / mots du daf), Traité, Daf, niveau et série (Core), statut (à revoir, sources divergentes,
  ⚑ doutes, revus, avec note) ; le progrès suit les filtres (dont « confirmé tel que proposé / changé »).
  **Une seule fiche d'édition** pour tous les mots (`src/screens/EditCard.tsx`, `src/lib/edit.ts`) : rien n'est présélectionné
  sur une fiche jamais revue ; « Skip › » ou « ✓ Confirm » ; notes (fiche et chaque sens) enregistrées tout de suite sans
  changer le statut ; « ⚑ Doubt » est un drapeau, pas un statut ; au plus 2 autres sens gardés, chacun avec sa phrase
  (« + Add another meaning » : suggérée ou choisie par traité / daf) ; « Why was it wrong? » (privé) quand le sens change.
  Core : `public/data/lexicon-reviews.json` ; mots du daf : `public/data/corrections.json`.
  Badges des sources : ✓ vert = d'accord, ≈ jaune = partiel (« · context »), ✗ orange = autre sens, blanc = sens alternatif,
  ○ gris pointillé = source pas encore vérifiée ; « ⓘ Badges » ouvre la légende. Toucher un badge montre ce que dit la source
  (`public/data/lexicon-evidence.json`, `scripts/lexicon-evidence.ts` ; images de Frank par `scripts/frank_crops.py`).
  « All places › » liste les passages de chaque sens (`public/data/lexicon-places/<n>.json`).
  Images ArtScroll et Frank (`src/components/Pictures.tsx`) : sur la carte, la section ArtScroll entière où est le mot (du bandeau
  de titre au suivant, recollée sur deux écrans si elle déborde, mots cités en jaune) et l'entrée Frank entière (du mot-vedette au
  suivant, colonnes et pages recollées ; un simple renvoi « SEE: X » montre X dessous ; les autres renvois sont des boutons
  « See also: X › »). Toucher l'image ou « Enlarge › » : plein écran (`src/components/ZoomViewer.tsx`, téléphone à l'horizontale,
  pincer / double-toucher). « Whole page › » : la ou les pages d'origine en largeur d'écran, défilement de haut en bas.
  Données : `scripts/artscroll-sections/` et `scripts/frank_crops.py`.
- **Ce que voient les élèves** : un mot Core n'est enseigné qu'une fois revu. Un mot du daf est montré avec « ✓ Reviewed »
  (revu sur ce daf, ou même mot validé ailleurs avec le même sens ici) ou « Not yet reviewed » (sens de Sefaria).
  Mots à plusieurs sens (`src/lib/ask.ts`, `study.ts`) : sens 1 d'abord, chaque autre sens ensuite dans sa propre phrase,
  puis un contrôle de maîtrise (une phrase par sens) ; les rappels d'un tel mot sont aussi un contrôle de maîtrise.
  « I don't know » montre la réponse (compte comme pas encore su). ✎ Edit (éditeur) sur les fiches Learn et Test.
  Historique d'apprentissage remis à zéro une fois sur chaque appareil le 2026-12-13 (profils et réglages gardés).
- **Ancienne liste** (`src/data/gemara-mots.json`, 200 mots) : gardée comme archive, encore utilisée par la préparation des pages.
- **Mots de la page** : proposés par Claude, gardés seulement si l'araméen est bien dans le segment
  et si l'anglais se trouve mot pour mot dans la traduction Sefaria.
- **Sens anglais** : passage exact de la traduction Sefaria (vérifié mot pour mot, sinon rejeté).
- **Français** : DeepL ou Google, à partir de l'anglais de Sefaria. Le français et l'anglais de la liste
  ne sont pas affichés ; ils servent seulement de réponses acceptées en plus.
- **Quiz** : 5 mots de la liste + 5 mots de la page, leçon avant le test ; dimanche et lundi en choix multiples,
  ensuite réponse écrite. Exact = 1, proche/synonyme = 0,75 (retesté), faux = 0 (retesté).
- **Répétition espacée** (boîtes de Leitner : 1, 1, 3, 7, 14, 30 jours). Un mot est « maîtrisé » à partir de la boîte 3.
- **Suivi par profil** : scores, mots maîtrisés, mots difficiles.

## Organisation du code

- `App.tsx` : navigation entre les écrans
- `src/lib/sefaria.ts` : appels Sefaria (cache + délai)
- `src/lib/hebrew.ts` : comparaison de l'araméen (sans voyelles, préfixes ו/ד) et surlignage
- `src/lib/ai.ts` : appels Claude + vérification mot pour mot
- `src/lib/translate.ts` : DeepL / Google
- `src/lib/words.ts`, `src/lib/prepare.ts` : fiches de mots et quiz du jour
- `src/lib/progress.ts`, `src/lib/grading.ts` : profils, répétition espacée, correction
- `src/screens/` : écrans

La traduction anglaise de Sefaria est sous licence CC-BY-NC : usage personnel, non commercial.
