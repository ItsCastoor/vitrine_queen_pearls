import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getStaff, getStaffRecruitmentStatus } from "@/lib/data";
import { loadAllForms } from "@/lib/forms/store";
import { STAFF_FORMS } from "@/lib/recruitment/staff-forms";
import type { FormKey } from "@/lib/forms/registry";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { PearlDivider } from "@/components/PearlDivider";
import { StaffRecruitmentSection } from "@/components/recruitment/StaffRecruitmentSection";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Équipe" };

type Fiche = Awaited<ReturnType<typeof getStaff>>[number];

/** Chaque carte mène au profil public de la personne (`/equipe/<id>`). */
function Carte({ f }: { f: Fiche }) {
  return (
    <Link
      href={`/equipe/${f.id}`}
      className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-or-deep"
    >
      <article className="qp-card h-full overflow-hidden text-center">
        <div className="relative mx-auto mt-8 h-32 w-32 overflow-hidden rounded-full border border-or/40">
          {f.avatarUrl ? (
            <Image src={f.avatarUrl} alt={f.name} fill className="object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-rose to-or/30 qp-title text-3xl text-or-deep">
              {f.name.charAt(0)}
            </div>
          )}
        </div>
        <div className="p-6">
          <h3 className="qp-title text-2xl text-ink">{f.name}</h3>
          <p className="qp-overline mt-1">{f.role}</p>
          {f.description && (
            <p className="mt-4 font-serif text-base leading-relaxed text-greypearl">
              {f.description}
            </p>
          )}
        </div>
      </article>
    </Link>
  );
}

export default async function EquipePage() {
  const fiches = await getStaff();
  const leStaff = fiches.filter((f) => f.isStaff);
  const membres = fiches.filter((f) => !f.isStaff);
  const staffRecruitmentStatus = await getStaffRecruitmentStatus();
  const forms = await loadAllForms();
  const staffForms = STAFF_FORMS.map((f) => ({
    id: f.id,
    discipline: f.discipline,
    image: f.image,
    definition: forms[f.id as FormKey].definition,
  }));

  return (
    <>
      <PageHeader
        overline="Le Staff"
        title="Notre Équipe"
        intro="Les visages qui font vivre la maison, jour après jour, avec passion et exigence."
      />

      {fiches.length === 0 && (
        <section className="mx-auto max-w-6xl px-6 py-12">
          <EmptyState message="L'équipe sera bientôt présentée ici." />
        </section>
      )}

      {leStaff.length > 0 && (
        <section className="mx-auto max-w-6xl px-6 py-12">
          {membres.length > 0 && (
            <div className="mx-auto mb-10 max-w-2xl text-center">
              <p className="qp-overline">Celles qui guident</p>
              <h2 className="qp-title mt-1 text-3xl text-ink">Le Staff</h2>
            </div>
          )}
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {leStaff.map((f) => (
              <Carte key={f.id} f={f} />
            ))}
          </div>
        </section>
      )}

      {membres.length > 0 && (
        <section className="mx-auto max-w-6xl px-6 pb-12">
          {leStaff.length > 0 && <PearlDivider />}
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <p className="qp-overline">La Maison</p>
            <h2 className="qp-title mt-1 text-3xl text-ink">Nos membres</h2>
          </div>
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {membres.map((f) => (
              <Carte key={f.id} f={f} />
            ))}
          </div>
        </section>
      )}

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <PearlDivider />
        <div className="mx-auto max-w-2xl text-center">
          <p className="qp-overline">Rejoindre l&apos;équipe</p>
          <h2 className="qp-title mt-1 text-3xl text-ink">
            Devenir instructrice
          </h2>
          <p className="mt-3 font-serif text-lg text-greypearl">
            Tu rêves de transmettre ta passion ? Choisis ta discipline et
            dépose ta candidature. La sélection est exigeante, mais l&apos;aventure
            en vaut la peine. 🤍
          </p>
        </div>
        <div className="mt-10">
          <StaffRecruitmentSection forms={staffForms} staffOpen={staffRecruitmentStatus} />
        </div>
      </section>
    </>
  );
}
