# NYOT.AI · Coin cozy

Page 3D immersive autonome pour le Coin paisible de NYOT.AI.

- Le gaming room Blender est servi depuis `assets/gaming-room.glb`.
- Glisser fait tourner la pièce; pincer ou utiliser la molette règle le zoom.
- Toucher un des moniteurs permet de choisir une photo. La tour permet de choisir un écran.
- Toucher la télévision permet de choisir une vidéo qui s'affiche sur son écran.
- Le sélecteur accepte tout fichier; les vidéos et sons sont lus si le téléphone prend en charge leur codec. MP4 H.264 est le meilleur choix de compatibilité; un fichier très flou ou en 140p reste affiché à sa résolution d'origine.
- Dans l’application NYOT.AI, le bouton lance « Falling Behind » de Laufey depuis le fichier audio local de l’APK. La piste n’est pas publiée sur ce dépôt. Depuis un navigateur externe, le site indique qu’il faut ouvrir le Coin cozy dans NYOT.AI pour écouter le morceau.
- Le bouton retour envoie un signal à la WebView NYOT.AI pour revenir dans l'application.

## Déploiement

Le workflow GitHub Actions publie le contenu statique à chaque mise à jour de `main`. Active **Settings → Pages → Build and deployment → Source: GitHub Actions** une première fois.

URL prévue : https://dokiasi15-lgtm.github.io/nyota-cozy-room/

Three.js est chargé depuis jsDelivr. Le GLB et la page sont hébergés dans ce dépôt.
