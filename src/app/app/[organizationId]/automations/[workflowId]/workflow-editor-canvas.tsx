"use client";

import { type PaletteItemOrGroup, WorkflowBuilder } from "@workflowbuilder/sdk";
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
      templateType: "start-node",
      isStartNode: true,
      accent: "green",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, event: { type: "string", label: "Événement", options: [
        { label: "Nouveau document", value: "document.created" },
        { label: "Facture payée", value: "invoice.paid" },
        { label: "Dépense créée", value: "expense.created" },
        { label: "Échéance de contrat", value: "contract.due" },
      ] } }, required: ["event"] },
      defaultPropertiesData: { label: "Quand un événement arrive", description: "", event: "document.created" },
    }, {
      type: "pactora-schedule",
      label: "Planification",
      description: "Démarre à une date ou selon une fréquence.",
      icon: "Gear",
      templateType: "start-node",
      isStartNode: true,
      accent: "blue",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, schedule: { type: "string", label: "Fréquence", options: [
        { label: "Chaque jour", value: "daily" }, { label: "Chaque semaine", value: "weekly" }, { label: "Chaque mois", value: "monthly" },
      ] } }, required: ["schedule"] },
      defaultPropertiesData: { label: "Planification", description: "", schedule: "daily" },
    }],
  },
  {
    label: "PACTORA · Actions",
    isOpen: true,
    groupItems: [{
      type: "pactora-document-action",
      label: "Créer un document",
      description: "Préparer un devis, une facture ou un reçu.",
      icon: "Database",
      templateType: "node",
      accent: "violet",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, documentType: { type: "string", label: "Type de document", options: [
        { label: "Devis", value: "quote" }, { label: "Facture", value: "invoice" }, { label: "Reçu", value: "receipt" },
      ] } }, required: ["documentType"] },
      defaultPropertiesData: { label: "Créer un document", description: "", documentType: "quote" },
    }, {
      type: "pactora-notification",
      label: "Envoyer une notification",
      description: "Préparer une notification pour les membres de l’organisation.",
      icon: "StatusActive",
      templateType: "node",
      accent: "orange",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, message: { type: "string", label: "Message" } }, required: ["message"] },
      defaultPropertiesData: { label: "Notifier l’équipe", description: "", message: "Une action nécessite votre attention." },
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
      templateType: "decision-node",
      accent: "blue",
      schema: { properties: { label: { type: "string" }, description: { type: "string" }, field: { type: "string", label: "Champ à vérifier" }, operator: { type: "string", label: "Opérateur", options: [
        { label: "Égal à", value: "equals" }, { label: "Supérieur à", value: "gt" }, { label: "Contient", value: "contains" },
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
