"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import styles from "./signature-asset-library.module.css";

type SignatureAsset = {
  id: string;
  display_name: string;
  storage_path: string;
  mime_type: string;
  byte_size: number;
  width: number;
  height: number;
  checksum_sha256: string;
  created_at: string;
};

const BUCKET = "pactora-signature-assets";
const MAX_BYTES = 5 * 1024 * 1024;

export function SignatureAssetLibrary({ organizationId }: { organizationId: string }) {
  const [assets, setAssets] = useState<SignatureAsset[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Les signatures enregistrées restent privées à cette organisation.");
  const [error, setError] = useState("");

  const loadAssets = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    const { data, error: queryError } = await supabase
      .from("signature_assets")
      .select("id,display_name,storage_path,mime_type,byte_size,width,height,checksum_sha256,created_at")
      .eq("organization_id", organizationId)
      .eq("upload_status", "ready")
      .order("created_at", { ascending: false });
    if (queryError) { setError("Impossible de charger le coffre privé des signatures."); return; }
    const rows = (data ?? []) as SignatureAsset[];
    setAssets(rows);
    const signed = await Promise.all(rows.map(async (asset) => {
      const result = await supabase.storage.from(BUCKET).createSignedUrl(asset.storage_path, 60 * 5);
      return [asset.id, result.data?.signedUrl ?? ""] as const;
    }));
    setUrls(Object.fromEntries(signed.filter(([, url]) => Boolean(url))));
  }, [organizationId]);

  useEffect(() => { void loadAssets(); }, [loadAssets]);

  async function saveFile(file?: File) {
    if (!file) return;
    setError("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Formats acceptés : PNG, JPG et WebP."); return;
    }
    if (file.size < 1 || file.size > MAX_BYTES) {
      setError("La signature doit peser 5 Mio maximum."); return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      const { width, height } = bitmap;
      bitmap.close();
      if (width > 4000 || height > 4000) throw new Error("Dimensions maximales : 4 000 × 4 000 pixels.");
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const checksum = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const id = crypto.randomUUID();
      const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
      const path = `${organizationId}/${id}/signature.${extension}`;
      const supabase = createSupabaseBrowserClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Votre session a expiré. Reconnectez-vous.");
      const { error: insertError } = await supabase.from("signature_assets").insert({
        id, organization_id: organizationId, created_by: auth.user.id,
        display_name: (name.trim() || file.name.replace(/\.[^.]+$/, "") || "Signature").slice(0, 120),
        storage_path: path, mime_type: file.type, byte_size: file.size, width, height,
        checksum_sha256: checksum, upload_status: "pending",
      });
      if (insertError) throw insertError;
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
        contentType: file.type, upsert: false, cacheControl: "300",
      });
      if (uploadError) throw uploadError;
      const { error: finalizeError } = await supabase.rpc("complete_signature_asset_upload", { target_asset_id: id });
      if (finalizeError) throw finalizeError;
      setName("");
      setMessage("Signature enregistrée dans le coffre privé de l’organisation.");
      await loadAssets();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enregistrement impossible. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  async function chooseForPdf(asset: SignatureAsset) {
    const supabase = createSupabaseBrowserClient();
    const { data, error: urlError } = await supabase.storage.from(BUCKET).createSignedUrl(asset.storage_path, 60 * 5);
    if (urlError || !data?.signedUrl) { setError("Impossible de préparer cette signature pour le PDF."); return; }
    window.dispatchEvent(new CustomEvent("pactora:signature-asset-selected", {
      detail: { url: data.signedUrl, mimeType: asset.mime_type, displayName: asset.display_name },
    }));
    setMessage("Signature transmise à l’éditeur PDF. Vous pouvez la positionner sur le document.");
  }

  async function download(asset: SignatureAsset) {
    const supabase = createSupabaseBrowserClient();
    const { data, error: downloadError } = await supabase.storage.from(BUCKET).download(asset.storage_path);
    if (downloadError || !data) { setError("Téléchargement impossible : accès privé ou fichier indisponible."); return; }
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    const extension = asset.mime_type === "image/jpeg" ? "jpg" : asset.mime_type === "image/webp" ? "webp" : "png";
    link.download = `${asset.display_name.replace(/[^\\p{L}\\p{N}._-]+/gu, "-") || "signature"}.${extension}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return <section className={styles.library} aria-labelledby="signature-assets-title">
    <div className="signature-studio-heading">
      <p className="eyebrow">COFFRE PRIVÉ</p>
      <h2 id="signature-assets-title">Bibliothèque de signatures</h2>
      <p>Centralisez les images de signature de l’organisation. Seuls les membres actifs peuvent consulter les éléments enregistrés.</p>
    </div>
    <div className={styles.upload}>
      <label>Nom de la signature <input className={styles.nameInput} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Ex. Signature du directeur" /></label>
      <label className="signature-upload"><span>Importer une signature (PNG, JPG, WebP · 5 Mio max.)</span><input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(event) => { void saveFile(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
    </div>
    <p role="status" aria-live="polite" className={error ? "signature-error" : "signature-status"}>{error || message}</p>
    {busy && <p className="signature-status">Enregistrement sécurisé en cours…</p>}
    {assets.length ? <div className={styles.grid}>{assets.map((asset) => <article className={styles.card} key={asset.id}>
      <div className={styles.preview}>{urls[asset.id] ? <Image src={urls[asset.id]} alt={asset.display_name} width={800} height={400} unoptimized /> : <span>Aperçu privé indisponible</span>}</div>
      <div><h3>{asset.display_name}</h3><p>{new Date(asset.created_at).toLocaleDateString("fr-FR")} · {(asset.byte_size / 1024).toFixed(0)} Ko</p></div>
      <div className={styles.actions}><button type="button" className="quiet-button" onClick={() => void chooseForPdf(asset)}>Utiliser dans le PDF</button><button type="button" className="quiet-button" onClick={() => void download(asset)}>Télécharger</button></div>
    </article>)}</div> : <div className="workspace-empty"><h3>Aucune signature enregistrée.</h3><p>Importez un PNG transparent créé dans l’atelier pour constituer la bibliothèque de l’organisation.</p></div>}
    <p className="signature-studio-note">Le fichier est privé et téléchargeable via une URL temporaire. Son empreinte SHA-256 est calculée dans le navigateur à l’import ; le service de preuve devra la recalculer côté serveur avant de l’utiliser comme preuve.</p>
  </section>;
}
