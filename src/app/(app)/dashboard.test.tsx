import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MorningBriefingData } from "@/lib/daily-briefing/data";
import type { DashboardFigures } from "@/lib/dashboard";

import { rememberQuietDays } from "./actions";
import { Dashboard } from "./dashboard";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("./actions", () => ({
  rememberDashboardPeriod: vi.fn(),
  rememberQuietDays: vi.fn(async () => ({ ok: true, data: null })),
}));
vi.mock("@/lib/daily-briefing/actions", () => ({}));
vi.mock("@/lib/automation/actions", () => ({}));
vi.mock("@/lib/google/actions", () => ({}));
vi.mock("@/components/toast", () => ({ toast: vi.fn(), toastResult: (result: unknown) => result }));
vi.mock("@paper-design/shaders-react", () => ({
  MeshGradient: () => null,
  GrainGradient: () => null,
  GodRays: () => null,
  Heatmap: () => null,
}));

const figures: DashboardFigures = {
  total: 9,
  byStatus: { DRAFT: 2, SENT: 2, SCREENING: 1, INTERVIEW: 1, OFFER: 1, ACCEPTED: 0, REJECTED: 1, DECLINED: 1 },
  funnel: [
    { stage: "SENT", count: 7, conversion: null, stopped: { open: 2, rejected: 0, declined: 0, archived: 0 } },
    { stage: "SCREENING", count: 5, conversion: 71, stopped: { open: 1, rejected: 1, declined: 0, archived: 0 } },
    { stage: "INTERVIEW", count: 3, conversion: 60, stopped: { open: 1, rejected: 0, declined: 0, archived: 0 } },
    { stage: "OFFER", count: 2, conversion: 67, stopped: { open: 1, rejected: 0, declined: 1, archived: 0 } },
    { stage: "ACCEPTED", count: 0, conversion: 0, stopped: { open: 0, rejected: 0, declined: 0, archived: 0 } },
  ],
  sent: 7,
  heardBack: 5,
  heardBackPercent: 71,
  reachedInterview: 3,
  attention: [
    {
      id: "oaken",
      company: "Oaken Studio",
      role: "Design Systems Lead",
      status: "OFFER",
      reason: "An offer is waiting on your decision.",
      action: "Review",
    },
    {
      id: "brightline",
      company: "Brightline Transit",
      role: "Senior Service Designer",
      status: "DRAFT",
      reason: "Still a draft, and applications close 3 Oct.",
      action: "Finish",
    },
  ],
  weeks: [],
};
const props = { figures, firstName: "Jane", period: "afternoon" as const, empty: false };

afterEach(() => vi.useRealTimers());

describe("the simplified Today command center", () => {
  it("greets by local time, shows 4 BoardUI KPI stat cards, and summarizes job pipeline pulse", () => {
    vi.useFakeTimers({ now: new Date(2026, 8, 28, 9), toFake: ["Date"] });
    render(<Dashboard {...props} />);
    expect(screen.getByRole("heading", { level: 1, name: "Good morning, Jane" })).toBeInTheDocument();
    expect(screen.getByText("2 things need you")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New application" })).toHaveAttribute("href", "/new?fresh=1");
    expect(screen.getByText("Active pipeline")).toBeInTheDocument();
    expect(screen.getByText("Interviews & offers")).toBeInTheDocument();
    expect(screen.getByText("Learning focus")).toBeInTheDocument();
    expect(screen.getByText("Signals waiting")).toBeInTheDocument();
    const pipeline = screen.getByRole("region", { name: "Job pipeline" });
    expect(within(pipeline).getByText("7 applications sent · 5 heard back (71%)")).toBeInTheDocument();
    expect(within(pipeline).getByRole("link", { name: "Funnel analytics →" })).toHaveAttribute(
      "href",
      "/applications/analytics",
    );
    expect(document.cookie).toMatch(/dossier-tz=/);
  });

  it("lists what's worth a look, each opening its application", () => {
    render(<Dashboard {...props} />);
    const attention = screen.getByRole("region", { name: "Needs you today" });
    expect(within(attention).getByText("2 things")).toBeInTheDocument();
    const [offer] = within(attention).getAllByRole("link");
    expect(offer).toHaveAttribute("href", "/applications/oaken");
    expect(offer).toHaveTextContent("Oaken Studio, Design Systems LeadAn offer is waiting on your decision.Review →");
  });

  it("flags an interview today or tomorrow (E9-9)", () => {
    const interview = {
      id: "northstar",
      company: "Northstar Health",
      role: "Lead Product Designer",
      status: "INTERVIEW" as const,
      reason: "Interview tomorrow at 14:00. Worth re-reading your tailored letter first.",
      action: "Open" as const,
      soon: true,
    };
    render(<Dashboard {...props} figures={{ ...figures, attention: [interview, ...figures.attention] }} />);
    const [first, second] = within(screen.getByRole("region", { name: "Needs you today" })).getAllByRole("link");
    expect(first).toHaveTextContent("Northstar Health, Lead Product DesignerSoonInterview tomorrow at 14:00.");
    expect(second).not.toHaveTextContent("Soon");
  });

  it("sets how long without news before a follow-up is suggested (E9-9)", async () => {
    const user = userEvent.setup();
    render(<Dashboard {...props} quietDays={7} />);
    const threshold = within(screen.getByRole("region", { name: "Needs you today" })).getByLabelText(
      "Suggest a follow-up after",
    );
    expect(threshold).toHaveValue("7");
    await user.selectOptions(threshold, "14");
    expect(rememberQuietDays).toHaveBeenCalledWith({ days: 14 });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it("is all caught up when nothing needs attention", () => {
    render(<Dashboard {...props} figures={{ ...figures, attention: [] }} />);
    expect(screen.getByText("All caught up.")).toBeInTheDocument();
  });

  it("segregates Learning focus from passive Signals digests (Work, Inbox, Bookmarks)", () => {
    const briefing: MorningBriefingData = {
      lastNightlyRunAt: "2026-09-28T09:14:00.000Z",
      nightlyCronHour: 6,
      nightlyProblem: "GitHub: sync failed",
      work: {
        accountCount: 0,
        day: null,
        summary: "",
        officeHighlights: [],
        personalHighlights: [],
        attentionItems: [],
        officeCommits: 0,
        personalCommits: 0,
        openPrs: 0,
        openIssues: 0,
      },
      email: { gmailAccountCount: 0, summary: "", spamRescuedCount: 0, usefulEmails: [] },
      outreach: {
        repliedCount: 0,
        recentReplies: [],
        dueFollowUps: [
          {
            id: "c1",
            toName: "Sam",
            toEmail: "sam@example.com",
            company: "Oaken",
            subject: "Hello",
            followUpAt: "2026-09-28T00:00:00.000Z",
          },
        ],
      },
      dailyJobs: [],
      learning: { summary: "", studyHighlights: [], suggestedNextStep: "", openGoals: [], vault: [] },
      bookmarks: { summary: "No bookmarks yet.", unreadCount: 0, hiringCount: 0, nudges: [] },
    };
    render(<Dashboard {...props} briefing={briefing} timeZone="UTC" />);
    expect(screen.getByText("4 things need you · Last synced Sep 28, 9:14 AM")).toBeInTheDocument();
    const list = within(screen.getByRole("region", { name: "Needs you today" })).getAllByRole("link");
    expect(list.map((link) => link.getAttribute("href"))).toEqual([
      "/settings",
      "/outreach",
      "/applications/oaken",
      "/applications/brightline",
    ]);
    for (const name of ["Job pipeline", "Learning", "Work", "Inbox", "Bookmarks"]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Sync" })).toBeInTheDocument();
  });

  it("welcomes a new user and renders calendar cleanly", () => {
    const calendar = <section aria-label="Calendar" />;
    render(<Dashboard {...props} empty figures={{ ...figures, sent: 0 }} calendar={calendar} />);
    expect(screen.getByRole("heading", { name: "Welcome to Almanac" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fill in your profile" })).toHaveAttribute("href", "/profile");
    expect(screen.getByRole("region", { name: "Calendar" })).toBeInTheDocument();
  });
});
