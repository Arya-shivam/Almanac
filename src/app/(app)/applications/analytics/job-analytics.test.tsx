import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DashboardFigures } from "@/lib/dashboard";

import { JobAnalytics } from "./job-analytics";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/applications/analytics",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../actions", () => ({
  rememberDashboardPeriod: vi.fn(),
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
  attention: [],
  weeks: [],
};

describe("JobAnalytics (/applications/analytics)", () => {
  it("renders the funnel figures, period summary, and where things stand breakdown", () => {
    render(<JobAnalytics figures={figures} range="30d" />);
    expect(screen.getByText("In the last 30 days you sent 7 applications and heard back from 5.")).toBeInTheDocument();

    const funnel = screen.getByRole("region", { name: "Your funnel" });
    expect(within(funnel).getAllByRole("definition").map((v) => v.textContent)).toEqual(["7", "71%", "3"]);

    const standing = screen.getByRole("region", { name: "Where things stand" });
    expect(within(standing).getByRole("link", { name: "Open board" })).toHaveAttribute("href", "/applications?view=board");
    expect(within(standing).getByText("Accepted").closest("li")).toHaveTextContent("Accepted0");
  });

  it("shows empty guidance before any applications exist", () => {
    render(<JobAnalytics figures={{ ...figures, total: 0, sent: 0 }} />);
    expect(screen.getByRole("heading", { name: "No pipeline data yet" })).toBeInTheDocument();
  });
});
