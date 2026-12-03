"use client";

import type { FormDefinition } from "@/lib/forms/types";
import { submitMemberRecruitment } from "@/app/actions/public";
import { RecruitmentWizard } from "./RecruitmentWizard";

export function MemberRecruitmentForm({ definition }: { definition: FormDefinition }) {
  return (
    <RecruitmentWizard
      sections={definition.sections}
      formTitle={definition.title}
      action={submitMemberRecruitment}
      successTitle={definition.successTitle}
      successMessage={definition.successMessage}
    />
  );
}
