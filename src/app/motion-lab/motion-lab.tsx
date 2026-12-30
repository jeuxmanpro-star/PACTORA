"use client";

import { useState } from "react";
import {
  PactoraBarChart,
  PactoraWaterfallChart,
  PactoraFunnelChart,
  PactoraHeatmap,
  PactoraTreemap,
  PactoraSankey,
  PactoraTimeline,
  PactoraProgressRing,
  PactoraDonutChart,
  PactoraKpi,
  PactoraLineChart,
  PactoraLoader,
  PactoraSkeleton,
  PactoraStatusBadge,
  PactoraToast,
  usePactoraMotion,
} from "@/components/motion";

const revenue = [
  { label: "Juil.", value: 180000 },
  { label: "Août", value: 245000 },
  { label: "Sept.", value: 212000 },
  { label: "Oct.", value: 310000 },
  { label: "Nov.", value: 286000 },
  { label: "Déc.", value: 372000 },
];

export default function MotionLab() {
  const [toast, setToast] = useState(false);
  const { preference, reduced, setPreference } = usePactoraMotion();

  return (
    <main className="motion-lab-page">
      <header className="motion-lab-header">
        <div>
          <span className="motion-lab-eyebrow">PACTORA DESIGN SYSTEM</span>
          <h1>Motion & interface lab</h1>
          <p>Un aperçu vivant des composants, des états et des graphiques de la plateforme.</p>
        </div>
        <div className="motion-lab-controls">
          <label htmlFor="motion-preference">Animations</label>
          <select id="motion-preference" value={preference} onChange={(event) => setPreference(event.target.value as "system" | "full" | "reduced")}>
            <option value="system">Selon le système</option>
            <option value="full">Activées</option>
            <option value="reduced">Réduites</option>
          </select>
        </div>
      </header>

      <section className="motion-lab-section">
        <div className="motion-lab-section-heading"><div><span>01 / APERÇU</span><h2>Indicateurs & activité</h2></div><PactoraStatusBadge status="success">Données de démonstration</PactoraStatusBadge></div>
        <div className="motion-lab-kpis">
          <PactoraKpi label="Chiffre d’affaires" value="1 605 000 F" delta="+12,8 % ce mois" trend="up" />
          <PactoraKpi label="Factures réglées" value="38" delta="+4 ce mois" trend="up" />
          <PactoraKpi label="En attente" value="245 000 F" delta="2 échéances proches" trend="neutral" />
          <PactoraKpi label="Taux de règlement" value="86,4 %" delta="-1,2 % ce mois" trend="down" />
        </div>
        <div className="motion-lab-charts">
          <PactoraLineChart data={revenue} label="Évolution du chiffre d’affaires (FCFA)" />
          <PactoraDonutChart label="État des factures" data={[{label:"Réglées",value:38,color:"#25845b"},{label:"En attente",value:9,color:"#d39a35"},{label:"En retard",value:4,color:"#c65353"}]} />
        </div>
        <PactoraBarChart label="Activité par mois" data={revenue.map((item) => ({...item,value:item.value/1000}))} />
      </section>

      <section className="motion-lab-section">
        <div className="motion-lab-section-heading"><div><span>02 / ÉTATS</span><h2>Feedback & chargement</h2></div></div>
        <div className="motion-lab-state-grid">
          <div className="motion-lab-demo-card"><h3>Statuts</h3><div className="motion-lab-badges"><PactoraStatusBadge status="success">Validé</PactoraStatusBadge><PactoraStatusBadge status="warning">En attente</PactoraStatusBadge><PactoraStatusBadge status="danger">En retard</PactoraStatusBadge><PactoraStatusBadge status="info">En cours</PactoraStatusBadge></div></div>
          <div className="motion-lab-demo-card"><h3>Chargement</h3><div className="motion-lab-loading"><PactoraLoader label="Chargement" /><PactoraLoader label="Chargement" size="lg" /><span className="motion-lab-loading-label">Préparation de l’espace…</span></div><PactoraSkeleton width="100%" height={11}/><PactoraSkeleton width="72%" height={11}/></div>
          <div className="motion-lab-demo-card"><h3>Confirmation</h3><p>Les retours visuels restent sobres et explicites, sans masquer l’action principale.</p><button className="motion-lab-action" type="button" onClick={() => { setToast(true); window.setTimeout(() => setToast(false), 3200); }}>Tester une notification</button>{toast && <div className="motion-lab-toast"><PactoraToast title="Modifications enregistrées" message="Votre espace est à jour." onClose={() => setToast(false)} /></div>}</div>
        </div>
      </section>


      <section className="motion-lab-section">
        <div className="motion-lab-section-heading"><div><span>03 / ANALYSE AVANCÉE</span><h2>Plusieurs lectures d’une même activité</h2></div><PactoraStatusBadge status="info">Exemples fictifs</PactoraStatusBadge></div>
        <p className="motion-lab-data-note">Ces visualisations sont des composants de présentation. Elles ne créent aucune donnée métier et doivent recevoir les valeurs calculées par les modules PACTORA.</p>
        <div className="motion-lab-advanced-grid">
          <div className="motion-lab-demo-card"><h3>Passage du devis à l’encaissement</h3><PactoraFunnelChart ariaLabel="Entonnoir commercial de démonstration" stages={[{label:"Devis émis",value:120},{label:"Acceptés",value:86},{label:"Facturés",value:72},{label:"Encaissés",value:59}]}/></div>
          <div className="motion-lab-demo-card"><h3>Répartition des charges</h3><PactoraTreemap ariaLabel="Treemap des charges de démonstration" items={[{label:"Personnel",value:420},{label:"Achats",value:280},{label:"Transport",value:120},{label:"Services",value:90},{label:"Autres",value:45}]}/></div>
          <div className="motion-lab-demo-card"><h3>Contribution au résultat</h3><PactoraWaterfallChart ariaLabel="Cascade financière de démonstration" items={[{label:"Ventes",value:950,total:true},{label:"Achats",value:-310},{label:"Charges",value:-225},{label:"Autres",value:-65},{label:"Résultat",value:350,total:true}]}/></div>
          <div className="motion-lab-demo-card"><h3>Activité par jour et période</h3><PactoraHeatmap ariaLabel="Carte thermique de démonstration" rows={["Lun.","Mar.","Mer.","Jeu.","Ven."]} columns={["S1","S2","S3","S4"]} values={[[3,5,2,8],[4,6,5,7],[2,8,4,9],[6,3,7,5],[8,7,9,6]]}/></div>
          <div className="motion-lab-demo-card"><h3>Flux de documents</h3><PactoraSankey ariaLabel="Flux documentaire de démonstration" nodes={[{id:"draft",label:"Brouillons",column:0},{id:"sent",label:"Envoyés",column:1},{id:"paid",label:"Réglés",column:2},{id:"late",label:"En retard",column:2}]} links={[{source:"draft",target:"sent",value:80},{source:"sent",target:"paid",value:58},{source:"sent",target:"late",value:22}]}/></div>
          <div className="motion-lab-demo-card"><h3>Progression des objectifs</h3><div className="motion-lab-progress-row"><PactoraProgressRing value={0.72} label="72 %"/><PactoraProgressRing value={1.08} label="108 %"/><PactoraProgressRing value={0.41} label="41 %" tone="success"/></div></div>
        </div>
        <div className="motion-lab-demo-card motion-lab-timeline-card"><h3>Chronologie des opérations</h3><PactoraTimeline ariaLabel="Chronologie fictive" items={[{id:"1",date:"08:15",title:"Devis préparé",description:"Brouillon créé",tone:"brand"},{id:"2",date:"09:40",title:"Devis accepté",description:"Validation client",tone:"success"},{id:"3",date:"11:05",title:"Facture émise",description:"Document envoyé",tone:"brand"},{id:"4",date:"14:20",title:"Paiement attendu",description:"Échéance à suivre",tone:"warning"}]}/></div>
      </section>

      <footer className="motion-lab-footer"><span>{reduced ? "Mode de mouvement réduit actif" : "Animations adaptées à votre préférence"}</span><span>Les chiffres affichés sont fictifs.</span></footer>
    </main>
  );
}
