# ChatGPT vs Claude vs Kimi : recréer Genshin Impact

Bienvenue sur le dépôt lié à la vidéo de la chaîne YouTube **Aywen** !

Dans cette expérience, j'ai mis au défi 3 des meilleures intelligences artificielles du moment pour voir laquelle était capable de recréer la meilleure version web du célèbre jeu **Genshin Impact**. Cette vidéo a été réalisée **en collaboration avec Genshin Impact**. Ce dépôt regroupe l'intégralité du code généré par ces IA lors de la vidéo.

Vous trouverez dans ce dépôt un dossier dédié pour chaque IA testée :

- 📁 `/claude` : Le code généré par **Anthropic (Claude)** — three.js / WebGPU
- 📁 `/gpt` : Le code généré par **OpenAI (ChatGPT)** — Babylon.js
- 📁 `/kimi` : Le code généré par **Moonshot AI (Kimi)** — three.js / WebGPU

## 🚀 Lancer un projet

Chaque dossier est un projet indépendant (TypeScript + Vite). Depuis le dossier d'une IA :

```bash
npm install
npm run dev
```

---

## ⚠️ Avertissements et Décharges de Responsabilité (IMPORTANT)

**À lire attentivement avant d'utiliser ou d'analyser le code.**

### 1. But Éducatif et Expérimental 🔬

Ce code est fourni **strictement à des fins éducatives et expérimentales**. L'objectif de ce projet est d'analyser, de comparer et de comprendre les capacités (et les limites) de génération de code des intelligences artificielles actuelles, et non de créer un jeu complet ou commercialisable.

### 2. Code fourni « Tel Quel » (As Is) 🚧

Les fichiers présents dans ce dépôt sont le résultat des générations des IA. Le code est fourni **« tel quel », sans aucune garantie**. Il contient très probablement :

- Des bugs et des crashs.
- Du code mal optimisé (fuites de mémoire, chutes de FPS).
- De mauvaises pratiques de développement.
- De potentielles failles de sécurité.

Je n'ai pas corrigé ni « nettoyé » le code des IA afin de préserver l'authenticité de l'expérience montrée en vidéo — seuls des fichiers de développement/debug (scripts de test, builds intermédiaires, assets bruts) ont été retirés avant publication.

### 3. Déclin de Responsabilité ⚖️

Je décline toute responsabilité quant à l'utilisation que vous pourriez faire de ce code. Je ne pourrai en aucun cas être tenu responsable de tout dommage direct ou indirect (plantage de navigateur, surcharge de votre machine, etc.) lié au téléchargement, à l'exécution ou à la modification de ces fichiers. **Vous exécutez ce code à vos propres risques.**

### 4. Droits d'Auteur et HoYoverse 🛑

Ce projet est une initiative personnelle et n'est **ni affilié, ni associé, ni autorisé, ni approuvé, ni sponsorisé par HoYoverse** (miHoYo / COGNOSPHERE PTE. LTD.). *Genshin Impact* est une marque déposée de HoYoverse. La vidéo associée a été réalisée en collaboration avec Genshin Impact, mais cela ne constitue en aucun cas une licence sur la propriété intellectuelle du jeu. Ce projet ne cherche en aucun cas à concurrencer le jeu original ni à distribuer ses assets officiels. Si vous aimez Genshin Impact, allez jouer au jeu officiel sur [genshin.hoyoverse.com](https://genshin.hoyoverse.com) !

### 5. Assets Générés par IA 🎨

Les assets présents dans ce dépôt (modèles 3D, animations, textures, sons, musiques, images) ont été **générés par des outils d'intelligence artificielle** — notamment **Meshy AI** pour les modèles et animations 3D, ainsi que d'autres services de génération (images, audio, voix).

**Ces assets peuvent être soumis à des droits d'auteur** :

- Ceux de **HoYoverse**, car ils s'inspirent de personnages, créatures et lieux de l'univers de Genshin Impact.
- Ceux liés aux **conditions d'utilisation des services d'IA** ayant servi à les générer (Meshy AI, etc.), qui peuvent restreindre leur réutilisation ou leur exploitation commerciale.

Ces assets sont partagés uniquement pour permettre l'exécution des projets dans leur état montré en vidéo. **Toute réutilisation de ces assets en dehors de ce cadre se fait sous votre propre responsabilité.** Ne les utilisez pas dans un projet commercial.
