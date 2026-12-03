"use client";

import type { FormDefinition } from "@/lib/forms/types";
import { submitPartnership } from "@/app/actions/public";
import { RecruitmentWizard } from "@/components/recruitment/RecruitmentWizard";

export function PartnershipForm({ definition }: { definition: FormDefinition }) {
  return (
    <RecruitmentWizard
      sections={definition.sections}
      formTitle={definition.title}
      action={submitPartnership}
      successTitle={definition.successTitle}
      successMessage={definition.successMessage}
    />
  );
}
