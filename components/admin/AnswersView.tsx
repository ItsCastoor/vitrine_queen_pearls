import type { AnswerGroup } from "@/lib/forms/view";

/** Les réponses d'une candidature, section par section (voir lib/forms/view.ts). */
export function AnswersView({
  groups,
  hideFileUrl,
}: {
  groups: AnswerGroup[];
  /** Image déjà montrée ailleurs sur la carte (ex. logo en en-tête) : pas répétée ici. */
  hideFileUrl?: string | null;
}) {
  return (
    <div className="mt-4 space-y-6">
      {groups.map((group) => (
        <section key={group.id}>
          <h4 className="qp-overline mb-2">{group.title}</h4>
          <dl className="space-y-3">
            {group.lines.map((line) => {
              if (line.fileUrl && line.fileUrl === hideFileUrl) return null;
              return (
                <div key={line.id}>
                  <dt className="whitespace-pre-line text-sm font-medium text-ink/70">
                    {line.label}
                  </dt>
                  <dd className="mt-0.5 whitespace-pre-line font-serif text-ink/90">
                    {line.fileUrl ? (
                      <a
                        href={line.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-or-deep underline"
                      >
                        Voir l&apos;image jointe ↗
                      </a>
                    ) : (
                      line.value || <span className="italic text-greypearl">—</span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
  );
}
