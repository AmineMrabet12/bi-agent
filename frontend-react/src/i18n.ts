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
