"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

export function ImageField({
  name,
  defaultValue,
  category,
  required,
}: {
  name: string;
  defaultValue?: string | null;
  category?: string;
  required?: boolean;
}) {
  const [url, setUrl] = useState(defaultValue ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlInput = useRef<HTMLInputElement>(null);

  // Pendant un téléversement, le formulaire ne peut pas être envoyé : sinon il part avec une
  // adresse d'image vide (le fichier n'a pas fini d'arriver).
  useEffect(() => {
    urlInput.current?.setCustomValidity(busy ? "Téléversement en cours… patientez." : "");
  }, [busy]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);

    const fd = new FormData();
    fd.append("file", file);
    fd.append("category", category ?? "misc");

    try {
      const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
      if (res.ok) {
        const data = await res.json();
        setUrl(data.url);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Échec de l'upload.");
      }
    } catch {
      setError("Échec de l'upload (connexion interrompue).");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <input type="hidden" name={name} value={url} />

      {url && (
        <div className="relative h-40 w-full max-w-xs overflow-hidden rounded-lg border border-or/30">
          <Image src={url} alt="aperçu" fill className="object-cover" />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept="image/*,video/mp4,video/webm"
          onChange={onFile}
          className="text-sm"
        />
        {busy && <span className="text-xs text-greypearl">Téléversement…</span>}
        {url && (
          <button
            type="button"
            onClick={() => setUrl("")}
            className="text-xs text-rose-pearl underline"
          >
            Retirer
          </button>
        )}
      </div>

      <input
        ref={urlInput}
        type="text"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        required={required}
        placeholder="ou collez une URL"
        className="w-full rounded-lg border border-or/30 bg-white/70 px-3 py-2 text-sm outline-none focus:border-or"
      />
      {error && <p className="text-xs text-rose-pearl">{error}</p>}
    </div>
  );
}
