"use server";

import { z } from "zod";
import { db } from "@/lib/db/client";
import {
  recruitmentApplications,
  guestbookEntries,
  partnershipApplications,
} from "@/lib/db/schema";
import { notifyDiscord } from "@/lib/discord";
import { saveUpload } from "@/lib/uploads";
import { answerToText, sanitizeAnswers, type Answers } from "@/lib/forms/answers";
import { FORM_REGISTRY, isFormKey, type FormKey } from "@/lib/forms/registry";
import { getFormDefinition } from "@/lib/forms/store";
import { flattenQuestions } from "@/lib/forms/types";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "";

const recruitmentSchema = z.object({
  pseudo: z.string().trim().min(2, "Pseudo trop court.").max(120),
  discord: z.string().trim().max(120).optional().or(z.literal("")),
  message: z.string().trim().max(2000).optional().or(z.literal("")),
});

const guestbookSchema = z.object({
  author: z.string().trim().min(2, "Nom trop court.").max(120),
  message: z.string().trim().min(3, "Message trop court.").max(1000),
});

export type ActionState = { ok: boolean; error?: string };

const UNREADABLE = "Données du formulaire illisibles.";
const MAX_PAYLOAD_CHARS = 200_000;

type Prepared = { ok: true; answers: Answers } | { ok: false; error: string };

/**
 * Lit et contrôle l'envoi d'un formulaire dynamique.
 *
 * Le formulaire de référence est celui du moment (modifié depuis l'admin, ou
 * version d'origine), jamais ce que le navigateur prétend : réponses hors
 * options, questions inventées et textes démesurés sont refusés ou écartés.
 * Les images jointes (questions de type fichier) sont enregistrées ici et leur
 * adresse remplace la réponse.
 */
async function prepareSubmission(key: FormKey, formData: FormData): Promise<Prepared> {
  const definition = await getFormDefinition(key);

  const raw = formData.get("payload");
  if (typeof raw !== "string" || raw.length > MAX_PAYLOAD_CHARS) {
    return { ok: false, error: UNREADABLE };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { ok: false, error: UNREADABLE };
  }

  const files = new Map<string, File>();
  for (const q of flattenQuestions(definition.sections)) {
    if (q.type !== "file") continue;
    const file = formData.get(q.id);
    if (file instanceof File && file.size > 0) files.set(q.id, file);
  }

  const result = sanitizeAnswers(definition, payload, new Set(files.keys()));
  if (!result.ok) return { ok: false, error: result.error };

  for (const [id, file] of files) {
    if (!file.type.startsWith("image/")) {
      return { ok: false, error: "Le fichier joint doit être une image." };
    }
    try {
      const saved = await saveUpload(file, FORM_REGISTRY[key].uploadCategory);
      result.answers[id] = saved.url;
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Erreur lors de l'envoi du fichier.",
      };
    }
  }

  return { ok: true, answers: result.answers };
}

export async function submitRecruitment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = recruitmentSchema.safeParse({
    pseudo: formData.get("pseudo"),
    discord: formData.get("discord"),
    message: formData.get("message"),
  });

  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides." };
  }

  try {
    await db.insert(recruitmentApplications).values({
      pseudo: parsed.data.pseudo,
      discord: parsed.data.discord || null,
      message: parsed.data.message || null,
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "Impossible d'envoyer la candidature pour le moment." };
  }
}

export async function submitMemberRecruitment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const prepared = await prepareSubmission("member", formData);
  if (!prepared.ok) return { ok: false, error: prepared.error };
  const { answers } = prepared;

  const pseudo = answerToText(answers.sso_pseudo).slice(0, 191) || "Candidate";

  try {
    await db.insert(recruitmentApplications).values({
      pseudo,
      discord: answerToText(answers.discord_pseudo).slice(0, 191) || null,
      age: answerToText(answers.age).slice(0, 32) || null,
      type: "member",
      message: answerToText(answers.motivation) || null,
      answers: JSON.stringify(answers),
    });
    void notifyDiscord(process.env.DISCORD_WEBHOOK_RECRUTEMENT, {
      title: "🌸 Nouvelle candidature · Membre",
      color: 0xc9a66b,
      url: `${SITE_URL}/admin/recrutement`,
      fields: [
        { name: "Pseudo SSO", value: pseudo, inline: true },
        { name: "Discord", value: answerToText(answers.discord_pseudo) || "—", inline: true },
        { name: "Type", value: "Membre", inline: true },
      ],
      footer: { text: "Queen Pearls — Candidatures" },
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "Impossible d'envoyer la candidature pour le moment." };
  }
}

export async function submitStaffRecruitment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const formId = formData.get("formId");
  if (!isFormKey(formId) || !formId.startsWith("staff_")) {
    return { ok: false, error: "Formulaire inconnu." };
  }

  const prepared = await prepareSubmission(formId, formData);
  if (!prepared.ok) return { ok: false, error: prepared.error };
  const { answers } = prepared;

  const pseudo = answerToText(answers.pseudo_sso).slice(0, 191) || "Candidate";

  try {
    await db.insert(recruitmentApplications).values({
      pseudo,
      discord: answerToText(answers.discord).slice(0, 191) || null,
      age: answerToText(answers.age).slice(0, 32) || null,
      type: "staff",
      message: answerToText(answers.pourquoi_instructrice) || null,
      answers: JSON.stringify({ __formId: formId, ...answers }),
    });
    void notifyDiscord(process.env.DISCORD_WEBHOOK_RECRUTEMENT, {
      title: "⭐ Nouvelle candidature · Staff",
      color: 0xc9a66b,
      url: `${SITE_URL}/admin/recrutement`,
      fields: [
        { name: "Pseudo SSO", value: pseudo, inline: true },
        { name: "Discord", value: answerToText(answers.discord) || "—", inline: true },
        { name: "Type", value: "Staff", inline: true },
        { name: "Formulaire", value: formId, inline: true },
      ],
      footer: { text: "Queen Pearls — Candidatures" },
    });
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Impossible d'envoyer la candidature pour le moment.",
    };
  }
}

export async function submitPartnership(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const prepared = await prepareSubmission("partnership", formData);
  if (!prepared.ok) return { ok: false, error: prepared.error };
  const { answers } = prepared;

  const clubName = answerToText(answers.club_nom).slice(0, 191) || "Club";
  const logo = answerToText(answers.club_logo);
  const logoUrl = logo.startsWith("/uploads/") ? logo : null;

  try {
    await db.insert(partnershipApplications).values({
      clubName,
      server: answerToText(answers.serveur).slice(0, 191) || null,
      contactName: answerToText(answers.responsable).slice(0, 191) || null,
      contact: answerToText(answers.moyen_contact).slice(0, 255) || null,
      links: answerToText(answers.lien_reseaux).slice(0, 512) || null,
      message: answerToText(answers.pourquoi) || null,
      answers: JSON.stringify(answers),
      logoUrl,
    });
    void notifyDiscord(
      process.env.DISCORD_WEBHOOK_PARTENARIAT ?? process.env.DISCORD_WEBHOOK_RECRUTEMENT,
      {
        title: "🤝 Nouvelle demande de partenariat",
        color: 0xc9a66b,
        url: `${SITE_URL}/admin/partenaires`,
        fields: [
          { name: "Club", value: clubName, inline: true },
          { name: "Serveur", value: answerToText(answers.serveur) || "—", inline: true },
          { name: "Contact", value: answerToText(answers.responsable) || "—", inline: true },
        ],
        footer: { text: "Queen Pearls — Partenariats" },
      },
    );
    return { ok: true };
  } catch {
    return { ok: false, error: "Impossible d'envoyer la demande pour le moment." };
  }
}

export async function submitGuestbook(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = guestbookSchema.safeParse({
    author: formData.get("author"),
    message: formData.get("message"),
  });

  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides." };
  }

  try {
    await db.insert(guestbookEntries).values({
      author: parsed.data.author,
      message: parsed.data.message,
      isPublished: false,
    });
    const excerpt =
      parsed.data.message.length > 150
        ? parsed.data.message.slice(0, 150) + "…"
        : parsed.data.message;
    void notifyDiscord(process.env.DISCORD_WEBHOOK_LIVRE_OR, {
      title: "📖 Nouveau message — Livre d'or",
      color: 0xe8b4bc,
      url: `${SITE_URL}/admin/livre-or`,
      fields: [
        { name: "Auteur", value: parsed.data.author, inline: true },
        { name: "Message", value: excerpt },
      ],
      footer: { text: "Queen Pearls — Livre d'or · En attente de validation" },
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "Impossible d'envoyer le message pour le moment." };
  }
}
