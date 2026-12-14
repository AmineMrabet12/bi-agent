# Prompt pour générer la présentation Google Slides (Agent BI)

*Copiez le texte ci-dessous et collez-le dans **Gemini / ChatGPT** pour générer automatiquement le contenu détaillé de vos slides.*

***

**Prompt à copier :**

Agis en tant qu'expert en présentations d'entreprise et architecte logiciel de haut niveau. Je souhaite que tu me génères le texte complet, diapositive par diapositive, pour une présentation professionnelle en français destinée à être mise en forme sur Google Slides. Cette présentation porte sur notre projet "Agent BI" (Business Intelligence propulsé par l'IA de nouvelle génération).

L'objectif de cette présentation est de faire un état des lieux technologique exhaustif, d'expliquer l'architecture, de détailler chaque étape du produit actuel (avec une transparence totale sur l'utilisation du LLM vs le code classique), et enfin de présenter notre feuille de route.

Voici les contraintes et les détails techniques précis que tu dois obligatoirement inclure et structurer dans les slides :

**Partie 1 : L'État des Lieux (Ce que nous avons aujourd'hui) et Architecture Technique**
1. **Sécurité et Confidentialité Data :** Insister fortement sur le fait que nous utilisons la **version payante et intégrée de Gemini** (via APIs sécurisées). Par conséquent, les données de nos clients sont strictement confidentielles et **ne sont jamais transférées** vers les centres de données d'entraînement publics de Google.
2. **Stack Technologique Complète & Déploiement :** 
   - **Frontend :** Développé en React/Next.js (interface moderne et réactive).
   - **Backend :** API REST asynchrone ultra-rapide avec **FastAPI** (Python).
   - **Base de Données & Authentification :** **Supabase** (PostgreSQL).
   - **Déploiement actuel :** Actuellement en production et hébergé sur **Vercel**.
   - **Infrastructure pérenne :** Une architecture par conteneurs utilisant **Docker Compose** est finalisée et prête à être déployée sur **Google Cloud Run** pour assurer une séparation stricte des ressources et une scalabilité illimitée.

**Partie 2 : Les Fondations du Projet (Code Déterministe vs IA)**
Expliquer clairement que notre plateforme ne fait pas de calcul data "au hasard" avec le LLM. L'ingénierie des données est solide : 
- Le traitement des données, les calculs mathématiques et le filtrage se font à l'aide de bibliothèques Python classiques (**Pandas, Numpy**). C'est le **code déterministe**.
- Le LLM (Gemini) n'ingère pas toutes les données, il agit en tant que "cerveau" ou chef d'orchestre : il analyse la structure (les métadonnées), rédige le code de Dataviz (génération de configurations Plotly en JSON), et suggère les nettoyages.

**Partie 3 : Le Parcours Utilisateur Détaillé (Le pipeline Agent-BI)**
Je veux que tu consacres une ou plusieurs slides détaillant les 11 étapes fonctionnelles suivantes de notre pipeline. Pour **chacune** de ces étapes, tu dois préciser ce qu'elle fait, la **stack technique utilisée**, et mentionner explicitement si l'étape est **Basée sur le Code (Code-based)**, **Générée par LLM (LLM-generated)**, ou hybride :

1. **Login (Connexion) :** Sécurisation et authentification utilisateur. *Stack : Supabase Auth, React, FastAPI.* **Type : Code-based.**
2. **Upload (Import Data) :** Import rapide de fichiers (CSV, Excel) ou connexion SQL. *Stack : React (Uploader), FastAPI, Pandas.* **Type : Code-based.**
3. **Data Summary (Synthèse des données) :** Profilage statistique brut instantané (détection automatique des lignes, colonnes, types, et volume de valeurs manquantes). *Stack : Pandas (`describe()`, `info()`).* **Type : Code-based.**
4. **Modeling (Modélisation) :** Génération des logiques de jointures (joins) et de l'analyse des relations si plusieurs tables sont uploadées. *Stack : Gemini LLM (pour inférer le schéma), Python.* **Type : LLM-generated.**
5. **Quality (Qualité de la donnée) :** Génération de graphiques évaluant la qualité de la donnée (missing values, doublons, radar de scores). *Stack : Gemini LLM (génère la configuration des graphiques basée sur la data summary), Plotly.js / React.* **Type : Hybride (LLM génère le code du graphique, le Code l'affiche).**
6. **Cleaning (Nettoyage) :** Détection intelligente des erreurs et proposition d'opérations de nettoyage (ex: remplacer les nuls, supprimer les doublons). L'utilisateur valide, et l'opération est appliquée mathématiquement. *Stack : Gemini LLM (propose les opérations) + FastAPI/Pandas (exécute les transformations).* **Type : Hybride (LLM propose, Code exécute).**
7. **TCD (Tableau Croisé Dynamique / Pivot) :** L'agent suggère automatiquement les regroupements les plus intelligents pour analyser des KPIs de manière croisée. *Stack : Gemini LLM (logique de sélection sémantique des colonnes) + Pandas `pivot_table` / AG Grid.* **Type : Hybride.**
8. **Dash (Dashboard) :** Génération instantanée de multiples graphiques interactifs (Barres, Camemberts, Courbes de tendance) hautement pertinents. *Stack : Gemini LLM (génère le code Python/Plotly et le JSON), Plotly.js, React.* **Type : Hybride (LLM écrit le code visuel, le Code l'affiche).**
9. **Reporting (Rapports Insights) :** Génération textuelle de rapports exécutifs et "insights" business basés sur l'évolution des graphiques générés. *Stack : Gemini LLM.* **Type : LLM-generated.**
10. **Save Project (Sauvegarde) :** Enregistrement de l'état "nettoyé" des données, de la configuration du dashboard, et des modèles. *Stack : Supabase (PostgreSQL), FastAPI.* **Type : Code-based.**
11. **Gallery (Galerie) :** Page listant les projets sauvegardés pour permettre un rechargement en un clic de l'espace de travail. *Stack : Supabase, React.* **Type : Code-based.**

**Partie 4 : La Feuille de Route (Nos projets futurs)**
Pour la suite, nous allons implémenter ces fonctionnalités innovantes (à répartir sur plusieurs slides) :
- **Q&A Data Interactif :** Interaction type Chatbot où l'agent répond avec précision à des questions spontanées en allant fouiller mathématiquement les données.
- **Génération de Dashboards orientés "Persona" :** L'agent adaptera le dashboard au rôle de l'utilisateur visé (ex: CEO = Macro, Finances, ROI ; Sales = Funnel, performances de ventes).
- **Respect de la Charte Graphique Corporate :** Ingestion et application automatique de la charte de l'entreprise (couleurs, polices, logo) sur la Dataviz.
- **Sauvegarde Multivariantes :** Possibilité de sauvegarder et naviguer entre de multiples versions de graphiques générés pour les mêmes données.
- **Espace de Travail Multi-onglets (Type PowerBI) :** Dashboard sous forme d'application complète avec plusieurs onglets thématiques (ex: "Ventes", "Marketing", "Stock").
- **Agent de Machine Learning :** Implémentation de modèles ML interactifs pour du forecasting (prédictions), de la classification, et de la génération de graphiques avancés.
- **Exportation Universelle :** Pont direct pour exporter son travail depuis l'Agent BI vers des écosystèmes clients comme **PowerBI, Looker, et Amazon QuickSight**.

**Format attendu de ta réponse :**
Structure la présentation en ~15 slides. Pour chacune :
- **Titre de la diapositive**
- **Bullet points professionnels**
- **Notes de l'orateur (Speaker notes)** : Explique avec fluidité les aspects techniques. Surtout sur la partie "Parcours", l'orateur doit pouvoir bien expliquer la ligne claire entre ce qui est du "vrai code" sans erreur (Pandas) et ce qui est de l'IA (génération structure/logique).

Le ton doit être très "Tech Leadership", digne d'un CTO présentant devant des investisseurs.

***
