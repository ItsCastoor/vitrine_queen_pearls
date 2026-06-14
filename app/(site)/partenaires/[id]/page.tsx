import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getPartnerById,
  getPartnerPosts,
  getPartnerEvents,
  getPartnerGalleryItems,
} from "@/lib/data";
import { PageHeader } from "@/components/PageHeader";
import { PearlDivider } from "@/components/PearlDivider";
import { SCHEDULE_DAYS, parseSchedule } from "@/lib/partnership/schedule";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const partner = await getPartnerById(Number(id));
  return { title: partner ? `Queen Pearls × ${partner.name}` : "Partenariat" };
}

export default async function PartnerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const partnerId = Number(id);
  if (Number.isNaN(partnerId)) notFound();

  const partner = await getPartnerById(partnerId);
  if (!partner) notFound();

  const [posts, events, gallery] = await Promise.all([
    getPartnerPosts(partnerId),
    getPartnerEvents(partnerId),
    getPartnerGalleryItems(partnerId),
  ]);

  const schedule = parseSchedule(partner.scheduleJson);
  const scheduleDays = SCHEDULE_DAYS.filter((d) => (schedule[d.key] ?? "").trim());

  const members = (partner.members ?? "")
    .split("\n")
    .map((m) => m.trim())
    .filter(Boolean);

  const photos = gallery.filter((g) => g.type === "photo");
  const videos = gallery.filter((g) => g.type === "video");

  return (
    <>
      <PageHeader overline="Collaboration" title={`Queen Pearls × ${partner.name}`} />

      <section className="mx-auto max-w-4xl px-6 py-12">
        <Link href="/partenaires" className="qp-navlink">
          ← Tous les partenaires
        </Link>

        <div className="mt-8 flex flex-col items-center gap-6 sm:flex-row sm:justify-center">
          <div className="relative h-28 w-28 shrink-0">
            <Image src="/logo.png" alt="Queen Pearls" fill className="object-contain" />
          </div>
          <span className="qp-title text-5xl text-or-deep">×</span>
          <div className="relative h-28 w-28 shrink-0">
            {partner.logoUrl ? (
              <Image src={partner.logoUrl} alt={partner.name} fill className="object-contain" />
            ) : (
              <div className="flex h-full w-full items-center justify-center qp-title text-center text-lg text-or-deep/60">
                {partner.name}
              </div>
            )}
          </div>
        </div>

        {partner.description && (
          <p className="mx-auto mt-8 max-w-2xl text-center font-serif text-lg text-greypearl">
            {partner.description}
          </p>
        )}

        {partner.url && (
          <div className="mt-6 text-center">
            <a
              href={partner.url}
              target="_blank"
              rel="noopener noreferrer"
              className="qp-btn"
            >
              Découvrir leur univers →
            </a>
          </div>
        )}

        {scheduleDays.length > 0 && (
          <>
            <PearlDivider />
            <div>
              <h2 className="qp-title text-center text-3xl text-ink">
                Emploi du temps
              </h2>
              <div className="mx-auto mt-6 max-w-2xl space-y-2">
                {scheduleDays.map((d) => (
                  <div
                    key={d.key}
                    className="flex items-center gap-4 rounded-lg bg-white/60 px-5 py-3"
                  >
                    <span className="w-28 shrink-0 qp-overline text-or-deep">
                      {d.label}
                    </span>
                    <span className="font-serif text-ink/90">{schedule[d.key]}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {members.length > 0 && (
          <>
            <PearlDivider />
            <div>
              <h2 className="qp-title text-center text-3xl text-ink">
                Membres concernés
              </h2>
              <ul className="mx-auto mt-6 flex max-w-2xl flex-wrap justify-center gap-3">
                {members.map((m, i) => (
                  <li
                    key={i}
                    className="rounded-full border border-or/30 bg-white/60 px-4 py-1.5 text-sm text-ink/80"
                  >
                    {m}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        {events.length > 0 && (
          <>
            <PearlDivider />
            <div>
              <h2 className="qp-title text-center text-3xl text-ink">
                Événements
              </h2>
              <div className="mt-6 grid gap-6 sm:grid-cols-2">
                {events.map((e) => (
                  <Link
                    key={e.id}
                    href={`/evenements/${e.slug}`}
                    className="qp-card overflow-hidden"
                  >
                    {e.coverUrl && (
                      <div className="relative h-40 w-full">
                        <Image src={e.coverUrl} alt={e.title} fill className="object-cover" />
                      </div>
                    )}
                    <div className="p-5">
                      <h3 className="qp-title text-xl text-ink">{e.title}</h3>
                      {e.startsAt && (
                        <p className="mt-1 text-xs text-greypearl">
                          {formatDate(e.startsAt)}
                        </p>
                      )}
                      {e.excerpt && (
                        <p className="mt-2 text-sm text-greypearl">{e.excerpt}</p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </>
        )}

        {photos.length > 0 && (
          <>
            <PearlDivider />
            <div>
              <h2 className="qp-title text-center text-3xl text-ink">Photos</h2>
              <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
                {photos.map((p) => (
                  <div
                    key={p.id}
                    className="relative aspect-square overflow-hidden rounded-lg"
                  >
                    <Image
                      src={p.url}
                      alt={p.caption ?? partner.name}
                      fill
                      className="object-cover"
                    />
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {videos.length > 0 && (
          <>
            <PearlDivider />
            <div>
              <h2 className="qp-title text-center text-3xl text-ink">Vidéos</h2>
              <div className="mt-6 grid gap-6 sm:grid-cols-2">
                {videos.map((vid) => (
                  <video
                    key={vid.id}
                    src={vid.url}
                    poster={vid.thumbnailUrl ?? undefined}
                    controls
                    className="w-full rounded-lg"
                  />
                ))}
              </div>
            </div>
          </>
        )}

        {posts.length > 0 && (
          <>
            <PearlDivider />
            <div>
              <h2 className="qp-title text-center text-3xl text-ink">Articles</h2>
              <div className="mt-6 grid gap-6 sm:grid-cols-2">
                {posts.map((post) => (
                  <Link
                    key={post.id}
                    href={`/journal/${post.slug}`}
                    className="qp-card overflow-hidden"
                  >
                    {post.coverUrl && (
                      <div className="relative h-40 w-full">
                        <Image src={post.coverUrl} alt={post.title} fill className="object-cover" />
                      </div>
                    )}
                    <div className="p-5">
                      <h3 className="qp-title text-xl text-ink">{post.title}</h3>
                      {post.excerpt && (
                        <p className="mt-2 text-sm text-greypearl">{post.excerpt}</p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
