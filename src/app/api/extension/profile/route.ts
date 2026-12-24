import { NextResponse } from "next/server";

import { extensionCorsHeaders, verifyExtensionBearer } from "@/lib/extension-auth";
import { loadDripConfig } from "@/lib/outreach/drip-engine";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";

export function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: extensionCorsHeaders(request.headers.get("origin")),
  });
}

export async function GET(request: Request) {
  const headers = extensionCorsHeaders(request.headers.get("origin"));
  const ok = await verifyExtensionBearer(request.headers.get("authorization"));
  if (!ok) {
    return NextResponse.json({ ok: false, error: "Invalid or missing Almanac pairing token." }, { status: 401, headers });
  }

  const [profile, dripConfig, ghAccount, settings] = await Promise.all([
    loadProfile(),
    loadDripConfig(),
    prisma.gitHubAccount.findFirst({ orderBy: { createdAt: "asc" }, select: { username: true } }).catch(() => null),
    loadSettings().catch(() => null),
  ]);

  const fullName = profile.basics.name.trim();
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] ?? "";
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";
  const city = profile.basics.city.trim();
  const country = profile.basics.country.trim();
  const location = [city, country].filter(Boolean).join(", ");
  const inferredGithub = profile.projects
    .map((p) => p.link.trim())
    .find((link) => /^https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9-]{1,39}(?:\/|$)/i.test(link))
    ?.match(/^(https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9-]{1,39})/i)?.[1] ?? "";
  const github =
    dripConfig.githubUrl ||
    (ghAccount?.username ? `https://github.com/${ghAccount.username}` : "") ||
    inferredGithub;
  const website = dripConfig.portfolioUrl || profile.basics.website.trim();
  const currentExp = profile.experience.find((e) => e.current) ?? profile.experience[0] ?? null;

  return NextResponse.json(
    {
      ok: true,
      profile: {
        fullName,
        firstName,
        lastName,
        email: profile.basics.email.trim(),
        phone: profile.basics.phone.trim(),
        city,
        country,
        location,
        website,
        linkedin: profile.basics.linkedin.trim(),
        github,
        headline: profile.basics.headline.trim(),
        summary: profile.basics.summary.trim(),
        skills: profile.skills.map((s) => s.name).filter(Boolean).slice(0, 25),
        currentCompany: currentExp?.company.trim() ?? "",
        currentRole: currentExp?.role.trim() ?? "",
        topProjects: profile.projects.slice(0, 4).map((p) => ({
          name: p.name.trim(),
          link: p.link.trim(),
          summary: p.bullets.split("\n").map((l) => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean).slice(0, 2).join(" "),
        })),
        education: profile.education.slice(0, 3).map((ed) => ({
          degree: ed.degree.trim(),
          school: ed.school.trim(),
        })),
        hasBaseResume: Boolean(settings?.baseResumeMode === "uploaded" && settings.uploadedBaseResumeName) || Boolean(fullName),
      },
    },
    { headers },
  );
}
