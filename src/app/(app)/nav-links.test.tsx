import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { NavLinks } from "./nav-links";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({ href, ...props }: ComponentProps<"a">) => <a href={href} {...props} />,
}));

function currentItem(path: string) {
  pathname = path;
  const { unmount } = render(<NavLinks />);
  const current = screen
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);
  unmount();
  return current;
}

describe("NavLinks", () => {
  it("lists the 5 focused hubs plus Settings in order", () => {
    render(<NavLinks />);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Today",
      "Jobs",
      "Learning",
      "Signals",
      "Career Kit",
      "Settings",
    ]);
  });

  it("marks exactly one current hub across primary and sub-tab routes", () => {
    expect(currentItem("/")).toEqual(["Today"]);
    expect(currentItem("/learning")).toEqual(["Learning"]);
    expect(currentItem("/signals")).toEqual(["Signals"]);
    expect(currentItem("/inbox")).toEqual(["Signals"]);
    expect(currentItem("/work")).toEqual(["Signals"]);
    expect(currentItem("/bookmarks")).toEqual(["Signals"]);
    expect(currentItem("/resume")).toEqual(["Career Kit"]);
    expect(currentItem("/profile")).toEqual(["Career Kit"]);
    expect(currentItem("/settings")).toEqual(["Settings"]);
  });

  it("keeps Jobs current across Pipeline, Find Jobs, Outreach, Analytics, and New Application", () => {
    expect(currentItem("/applications")).toEqual(["Jobs"]);
    expect(currentItem("/applications/abc123")).toEqual(["Jobs"]);
    expect(currentItem("/applications/analytics")).toEqual(["Jobs"]);
    expect(currentItem("/jobs")).toEqual(["Jobs"]);
    expect(currentItem("/outreach")).toEqual(["Jobs"]);
    expect(currentItem("/new")).toEqual(["Jobs"]);
  });

  it("doesn't treat a path that only starts with the same letters as a match", () => {
    expect(currentItem("/profiles")).toEqual([]);
    expect(currentItem("/newsletter")).toEqual([]);
  });
});
