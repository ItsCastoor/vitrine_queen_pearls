import type {Metadata} from "next";
import Image from "next/image";
import {getStaff, getStaffRecruitmentStatus} from "@/lib/data";
import {loadAllForms} from "@/lib/forms/store";
import {STAFF_FORMS} from "@/lib/recruitment/staff-forms";
import type {FormKey} from "@/lib/forms/registry";
import {PageHeader} from "@/components/PageHeader";
import {EmptyState} from "@/components/EmptyState";
import {PearlDivider} from "@/components/PearlDivider";
import {StaffRecruitmentSection} from "@/components/recruitment/StaffRecruitmentSection";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Équipe" };

export default async function EquipePage() {
  const members = await getStaff();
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

      <section className="mx-auto max-w-6xl px-6 py-12">
        {members.length === 0 ? (
          <EmptyState message="L'équipe sera bientôt présentée ici." />
        ) : (
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {members.map((m) => (
              <article key={m.id} className="qp-card overflow-hidden text-center">
                <div className="relative mx-auto mt-8 h-32 w-32 overflow-hidden rounded-full border border-or/40">
                  {m.avatarUrl ? (
                    <Image src={m.avatarUrl} alt={m.name} fill className="object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-rose to-or/30 qp-title text-3xl text-or-deep">
                      {m.name.charAt(0)}
                    </div>
                  )}
                </div>
                <div className="p-6">
                  <h3 className="qp-title text-2xl text-ink">{m.name}</h3>
                  <p className="qp-overline mt-1">{m.role}</p>
                  {m.description && (
                    <p className="mt-4 font-serif text-base leading-relaxed text-greypearl">
                      {m.description}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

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
