import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
    en: {
        translation: {
            // User Menu
            saveProject: "Save Project",
            gallery: "Gallery",
            upgradePlan: "Upgrade Plan",
            eraseWorkspace: "Erase Workspace",
            signOut: "Sign Out",
            restartGuidedTour: "Restart Guided Tour",
            backToWorkspace: "Back to Workspace",
            language: "Language",

            // Workflow / Main
            pipelineTitle: "BI Agent Pipeline",
            pipelineSubtitle: "Transform your data into actionable insights",
            loadAllData: "Load all data",
            showFirst5: "Show first 5 rows only",
            originalDataSummary: "Original Data Summary",
            cleanedDataSummary: "Cleaned Data Summary",

            // Steps
            stepUpload: "Upload Data",
            stepModeling: "Modeling",
            stepDataQuality: "Data Quality",
            stepCleanData: "Clean Data",
            stepPivotTables: "Pivot Tables",
            stepDashboard: "Dashboard",
            stepReport: "Report",

            // Data Lab
            lab: {
                title: "Data Lab",
                tabs: { connectors: "Connectors", agent: "Lab Agent", blueprints: "Blueprints", runs: "Runs", resources: "Resources & costs" },
                soonTitle: "Coming in a later release",
                soonBody: "Connect a cloud account first: the Lab Agent, blueprints, runs and costs build on it.",
                heroTitle: "Bring your clouds, or start with ours",
                heroBody: "Connect your AWS account and the Lab Agent designs pipelines, lakes and warehouses there. Nothing is deployed without your approval.",
                createLab: "Create my Data Lab",
                createLabSoon: "Managed accounts are coming soon",
                connectAccount: "Connect my account",
                connections: "Cloud connections",
                noConnections: "No cloud account connected yet. Connect one to let the Lab Agent read your data.",
                colName: "Name", colMode: "Mode", colAccount: "Account", colStatus: "Status", colDatasets: "Datasets", colChecked: "Last check",
                modeByo: "Your account", modeManaged: "Managed",
                status: { pending: "Not verified", connected: "Connected", error: "Error", managed: "Managed" },
                never: "Never",
                verify: "Verify", verifying: "Verifying…", browse: "Browse data", browseSoon: "Dataset discovery comes with the Lab Agent",
                remove: "Remove", removeTitle: "Remove this connection?",
                removeBody: "Agent BI stops using this account. The roles stay in your AWS account until you delete the CloudFormation stack.",
                removed: "Connection removed",
                providers: "Cloud providers",
                connect: "Connect", comingLater: "Coming later", connectedCount: "{{count}} connected",
                otherSources: "Other sources",
                otherSourcesBody: "Warehouses and databases you already use, through Agent BI's live data sources.",
                openSources: "Open data sources",
                viewerNote: "You can view connections. Editors and owners can connect accounts.",
                planNote: "Cloud connections are included from the Pro plan.",
                planLimit: "Your plan allows {{count}} cloud connection(s).",
                upgrade: "Upgrade",
                copy: "Copy",
                cancel: "Cancel",
                aws: {
                    title: "Connect your AWS account",
                    step1: "Create the access roles", step2: "Paste the stack outputs", step3: "Verify",
                    rolesIntro: "A CloudFormation stack creates two roles in your account. Agent BI can use them only with this workspace's ExternalId, and never stores access keys.",
                    readRole: "AgentBIRead: lists and reads your data, catalog and query results.",
                    deployRole: "AgentBIDeploy: creates only agentbi-* resources, and only after you approve a blueprint.",
                    externalId: "Your ExternalId",
                    platformAccount: "Agent BI account",
                    launch: "Launch stack in AWS", download: "Download template",
                    notConfigured: "Data Lab is not configured on this server yet. Ask your administrator to set LAB_AWS_PLATFORM_ACCOUNT_ID.",
                    noQuickCreate: "Download the template and create the stack in the CloudFormation console. Tick “I acknowledge that AWS CloudFormation might create IAM resources with custom names”.",
                    stackDone: "The stack is created",
                    name: "Connection name", namePlaceholder: "Production account",
                    accountId: "AWS account id", region: "Region",
                    readArn: "Read role ARN (ReadRoleArn)", deployArn: "Deploy role ARN (DeployRoleArn)",
                    outputsHint: "Find these in the stack's Outputs tab.",
                    back: "Back", save: "Save and verify", saving: "Saving…",
                    checking: "Agent BI is assuming the read role and listing your buckets and Glue databases…",
                    ok: "Connected. Agent BI can see {{buckets}} bucket(s) and {{databases}} Glue database(s).",
                    failed: "Verification failed", retry: "Try again", done: "Done",
                    savedNotVerified: "The connection is saved. Once the issue is fixed, verify it again from the list."
                }
            },
            // Agent Power
            agentPower: "Agent Power",
        }
    },
    fr: {
        translation: {
            // User Menu
            saveProject: "Sauvegarder le Projet",
            gallery: "Galerie",
            upgradePlan: "Changer de Forfait",
            eraseWorkspace: "Effacer l'Espace",
            signOut: "Se Déconnecter",
            restartGuidedTour: "Redémarrer la Visite",
            backToWorkspace: "Retour à l'Espace",
            language: "Langue",

            // Workflow / Main
            pipelineTitle: "Pipeline de l'Agent BI",
            pipelineSubtitle: "Transformez vos données en informations exploitables",
            loadAllData: "Charger toutes les données",
            showFirst5: "Afficher seulement les 5 premières lignes",
            originalDataSummary: "Résumé des Données Originales",
            cleanedDataSummary: "Résumé des Données Nettoyées",

            // Steps
            stepUpload: "Importer",
            stepModeling: "Modélisation",
            stepDataQuality: "Qualité",
            stepCleanData: "Nettoyage",
            stepPivotTables: "TCD",
            stepDashboard: "Tableau de Bord",
            stepReport: "Rapport",

            // Data Lab
            lab: {
                title: "Data Lab",
                tabs: { connectors: "Connecteurs", agent: "Agent Lab", blueprints: "Blueprints", runs: "Déploiements", resources: "Ressources et coûts" },
                soonTitle: "Disponible dans une prochaine version",
                soonBody: "Connectez d'abord un compte cloud : l'Agent Lab, les blueprints, les déploiements et les coûts s'appuient dessus.",
                heroTitle: "Apportez vos clouds, ou commencez avec le nôtre",
                heroBody: "Connectez votre compte AWS : l'Agent Lab y conçoit pipelines, lacs et entrepôts de données. Rien n'est déployé sans votre accord.",
                createLab: "Créer mon Data Lab",
                createLabSoon: "Les comptes gérés arrivent bientôt",
                connectAccount: "Connecter mon compte",
                connections: "Connexions cloud",
                noConnections: "Aucun compte cloud connecté. Connectez-en un pour que l'Agent Lab puisse lire vos données.",
                colName: "Nom", colMode: "Mode", colAccount: "Compte", colStatus: "Statut", colDatasets: "Jeux de données", colChecked: "Dernière vérification",
                modeByo: "Votre compte", modeManaged: "Géré",
                status: { pending: "Non vérifiée", connected: "Connectée", error: "Erreur", managed: "Géré" },
                never: "Jamais",
                verify: "Vérifier", verifying: "Vérification…", browse: "Parcourir", browseSoon: "La découverte des données arrive avec l'Agent Lab",
                remove: "Retirer", removeTitle: "Retirer cette connexion ?",
                removeBody: "Agent BI n'utilisera plus ce compte. Les rôles restent dans votre compte AWS jusqu'à la suppression de la pile CloudFormation.",
                removed: "Connexion retirée",
                providers: "Fournisseurs cloud",
                connect: "Connecter", comingLater: "Bientôt", connectedCount: "{{count}} connecté(s)",
                otherSources: "Autres sources",
                otherSourcesBody: "Les entrepôts et bases que vous utilisez déjà, via les sources de données d'Agent BI.",
                openSources: "Ouvrir les sources",
                viewerNote: "Vous pouvez consulter les connexions. Les éditeurs et propriétaires peuvent connecter des comptes.",
                planNote: "Les connexions cloud sont incluses à partir du forfait Pro.",
                planLimit: "Votre forfait permet {{count}} connexion(s) cloud.",
                upgrade: "Changer de forfait",
                copy: "Copier",
                cancel: "Annuler",
                aws: {
                    title: "Connecter votre compte AWS",
                    step1: "Créer les rôles d'accès", step2: "Coller les sorties de la pile", step3: "Vérifier",
                    rolesIntro: "Une pile CloudFormation crée deux rôles dans votre compte. Agent BI ne peut les utiliser qu'avec l'ExternalId de cet espace, et ne stocke jamais de clés d'accès.",
                    readRole: "AgentBIRead : liste et lit vos données, votre catalogue et les résultats de requêtes.",
                    deployRole: "AgentBIDeploy : crée uniquement des ressources agentbi-*, et seulement après votre validation d'un blueprint.",
                    externalId: "Votre ExternalId",
                    platformAccount: "Compte Agent BI",
                    launch: "Lancer la pile dans AWS", download: "Télécharger le modèle",
                    notConfigured: "Le Data Lab n'est pas encore configuré sur ce serveur. Demandez à votre administrateur de définir LAB_AWS_PLATFORM_ACCOUNT_ID.",
                    noQuickCreate: "Téléchargez le modèle et créez la pile dans la console CloudFormation. Cochez « Je reconnais qu'AWS CloudFormation peut créer des ressources IAM avec des noms personnalisés ».",
                    stackDone: "La pile est créée",
                    name: "Nom de la connexion", namePlaceholder: "Compte de production",
                    accountId: "Identifiant du compte AWS", region: "Région",
                    readArn: "ARN du rôle de lecture (ReadRoleArn)", deployArn: "ARN du rôle de déploiement (DeployRoleArn)",
                    outputsHint: "Ils figurent dans l'onglet Sorties de la pile.",
                    back: "Retour", save: "Enregistrer et vérifier", saving: "Enregistrement…",
                    checking: "Agent BI assume le rôle de lecture et liste vos buckets et bases Glue…",
                    ok: "Connecté. Agent BI voit {{buckets}} bucket(s) et {{databases}} base(s) Glue.",
                    failed: "La vérification a échoué", retry: "Réessayer", done: "Terminé",
                    savedNotVerified: "La connexion est enregistrée. Une fois le problème corrigé, vérifiez-la à nouveau depuis la liste."
                }
            },
            // Agent Power
            agentPower: "Agent Power",
        }
    }
};

i18n
    .use(initReactI18next)
    .init({
        resources,
        lng: 'en', // Default language
        fallbackLng: 'en',
        interpolation: {
            escapeValue: false // React already escapes by default
        }
    });

export default i18n;
