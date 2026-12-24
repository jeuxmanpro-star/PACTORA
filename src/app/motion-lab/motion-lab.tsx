"use client";

import { useState } from "react";
import {
  PactoraBarChart,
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

      <footer className="motion-lab-footer"><span>{reduced ? "Mode de mouvement réduit actif" : "Animations adaptées à votre préférence"}</span><span>Les chiffres affichés sont fictifs.</span></footer>
    </main>
  );
}
