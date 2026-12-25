"use client";

import { NodeType, type PaletteItemOrGroup, WorkflowBuilder } from "@workflowbuilder/sdk";
import "@workflowbuilder/sdk/style.css";

const nodeTypes: PaletteItemOrGroup[] = [
  {
    label: "PACTORA · Déclencheurs",
    isOpen: true,
    groupItems: [{
      type: "pactora-trigger",
      label: "Déclencheur",
      description: "Démarre un scénario à partir d’un événement PACTORA.",
      icon: "Database",
      templateType: NodeType.StartNode,
      isStartNode: true,
      accent: "green",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, event: { type: "string", label: "Événement", options: [
        { label: "Réponse à un formulaire", value: "form.response.created" },
        { label: "Nouveau document", value: "document.created" },
        { label: "Document émis", value: "document.issued" },
        { label: "Paiement enregistré", value: "payment.recorded" },
        { label: "Remboursement enregistré", value: "refund.recorded" },
        { label: "Contrat modifié", value: "contract.updated" },
      ] } }, required: ["event"] },
      defaultPropertiesData: { label: "Quand un événement arrive", description: "", event: "form.response.created" },
    }, {
      type: "pactora-schedule",
      label: "Planification",
      description: "Démarre automatiquement chaque jour, chaque lundi ou le premier jour du mois.",
      icon: "Gear",
      templateType: NodeType.StartNode,
      isStartNode: true,
      accent: "blue",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, schedule: { type: "string", label: "Fréquence", options: [
        { label: "Chaque jour", value: "daily" }, { label: "Chaque semaine", value: "weekly" }, { label: "Chaque mois", value: "monthly" },
      ] } }, required: ["schedule"] },
      defaultPropertiesData: { label: "Planification", description: "", schedule: "daily" },
    }, {
      type: "pactora-webhook-trigger",
      label: "Webhook entrant",
      description: "Déclenche un scénario à la réception d’un événement externe.",
      icon: "Globe",
      templateType: NodeType.StartNode,
      isStartNode: true,
      accent: "green",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, method: { type: "string", label: "Méthode HTTP", options: [{ label: "POST", value: "POST" }] } }, required: ["method"] },
      defaultPropertiesData: { label: "Webhook entrant", description: "Déclenche le scénario à la réception d’une requête signée.", method: "POST" },
    }, {
      type: "pactora-manual-trigger",
      label: "Lancement manuel",
      description: "Permet à un membre autorisé de lancer le scénario.",
      icon: "Play",
      templateType: NodeType.StartNode,
      isStartNode: true,
      accent: "blue",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, confirmation: { type: "string", label: "Confirmation", options: [{ label: "Aucune", value: "none" }, { label: "Confirmer avant lancement", value: "required" }] } }, required: ["confirmation"] },
      defaultPropertiesData: { label: "Lancement manuel", description: "", confirmation: "required" },
    }],
  },
  {
    label: "PACTORA · Actions",
    isOpen: true,
    groupItems: [{
      type: "pactora-document-action",
      label: "Créer un document",
      description: "Créer un devis, une facture ou une facture pro forma en brouillon.",
      icon: "Database",
      templateType: NodeType.Node,
      accent: "violet",
      schema: { properties: {
        label: { type: "string" }, description: { type: "string" },
        documentType: { type: "string", label: "Type de document", options: [
          { label: "Devis", value: "quote" }, { label: "Facture", value: "invoice" }, { label: "Facture pro forma", value: "proforma" },
        ] },
        contactId: { type: "string", label: "ID du contact (facultatif, accepte les variables)" },
        currency: { type: "string", label: "Devise ISO" },
        issueDate: { type: "string", label: "Date d’émission (AAAA-MM-JJ)" },
        dueDate: { type: "string", label: "Échéance (AAAA-MM-JJ, facultatif)" },
        notes: { type: "string", label: "Notes (variables acceptées)" },
        linesJson: { type: "string", label: "Lignes du document (JSON, variables acceptées)" },
      }, required: ["documentType", "currency", "linesJson"] },
      defaultPropertiesData: { label: "Créer un document", description: "", documentType: "quote",
        contactId: "", currency: "XOF", issueDate: "", dueDate: "", notes: "",
        linesJson: '[{"description":"Prestation","quantity":1,"unit_price_minor":0,"tax_rate":0}]' },
    }, {
      type: "pactora-notification",
      label: "Envoyer une notification",
      description: "Préparer une notification pour les membres de l’organisation.",
      icon: "StatusActive",
      templateType: NodeType.Node,
      accent: "orange",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, message: { type: "string", label: "Message" } }, required: ["message"] },
      defaultPropertiesData: { label: "Notifier l’équipe", description: "", message: "Une action nécessite votre attention." },
    }, {
      type: "pactora-task-action",
      label: "Créer une tâche",
      description: "Créer une tâche réelle dans le module Tâches de l’organisation.",
      icon: "ClipboardList",
      templateType: NodeType.Node,
      accent: "violet",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, title: { type: "string", label: "Titre de la tâche" }, details: { type: "string", label: "Description de la tâche" }, priority: { type: "string", label: "Priorité", options: [{ label: "Basse", value: "low" }, { label: "Normale", value: "normal" }, { label: "Haute", value: "high" }] }, dueInDays: { type: "number", label: "Échéance (jours)", minimum: 0, maximum: 365 } }, required: ["title", "priority"] },
      defaultPropertiesData: { label: "Créer une tâche", description: "", title: "Vérifier le dossier", details: "", priority: "normal", dueInDays: 3 },
    }, {
      type: "pactora-delay",
      label: "Attendre un délai",
      description: "Insérer une attente avant la prochaine étape.",
      icon: "Clock",
      templateType: NodeType.Node,
      accent: "orange",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, duration: { type: "number", label: "Durée", minimum: 1, maximum: 365 }, unit: { type: "string", label: "Unité", options: [{ label: "Minutes", value: "minutes" }, { label: "Heures", value: "hours" }, { label: "Jours", value: "days" }] } }, required: ["duration", "unit"] },
      defaultPropertiesData: { label: "Attendre", description: "", duration: 1, unit: "hours" },
    }],
  },
  {
    label: "PACTORA · Conditions",
    isOpen: true,
    groupItems: [{
      type: "pactora-condition",
      label: "Condition",
      description: "Séparer le scénario selon une règle métier.",
      icon: "StatusDraft",
      templateType: NodeType.DecisionNode,
      accent: "blue",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, field: { type: "string", label: "Champ à vérifier" }, operator: { type: "string", label: "Opérateur", options: [
        { label: "Égal à", value: "equals" }, { label: "Différent de", value: "not_equals" }, { label: "Supérieur à", value: "gt" }, { label: "Supérieur ou égal", value: "gte" }, { label: "Inférieur à", value: "lt" }, { label: "Contient", value: "contains" },
      ] }, value: { type: "string", label: "Valeur attendue" } }, required: ["field", "operator", "value"] },
      defaultPropertiesData: { label: "Vérifier une condition", description: "", field: "amount", operator: "gt", value: "0" },
    }],
  },
];

export function WorkflowEditorCanvas({ organizationId, workflowId, workflowName }: { organizationId: string; workflowId: string; workflowName: string }) {
  return (
    <div className="pactora-workflow-canvas">
      <WorkflowBuilder.Root
        name={workflowName}
        layoutDirection="DOWN"
        nodeTypes={nodeTypes}
        integration={{
          strategy: "api",
          endpoints: {
            load: `/api/organizations/${organizationId}/workflows/${workflowId}`,
            save: `/api/organizations/${organizationId}/workflows/${workflowId}`,
          },
          autoSave: true,
        }}
      />
    </div>
  );
}
