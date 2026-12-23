import { describe, expect, it } from "vitest";
import type { JiraActivity } from "@/bindings";
import { activityText } from "./activity";

const event = (patch: Partial<JiraActivity>): JiraActivity => ({
  kind: "status",
  author: "Tim",
  at: "2026-12-08T08:00:00.000+0100",
  from: null,
  to: null,
  text: null,
  url: "https://jira.example.org/browse/CRT-719",
  ...patch,
});

describe("Latest", () => {
  it("says each event in a short sentence", () => {
    expect(activityText(event({ to: "Review" }))).toBe("Tim moved it to Review");
    expect(activityText(event({ kind: "assignee", to: "Daniel" }))).toBe("Tim assigned it to Daniel");
    expect(activityText(event({ kind: "assignee" }))).toBe("Tim unassigned it");
    expect(activityText(event({ kind: "fixVersion", to: "v0.3.0" }))).toBe("Tim set the fix version to v0.3.0");
    expect(activityText(event({ kind: "sprint", to: "Sprint 12" }))).toBe("Tim moved it to sprint Sprint 12");
    expect(activityText(event({ kind: "criteria" }))).toBe("Tim edited the acceptance criteria");
    expect(activityText(event({ kind: "comment", text: "Approved" }))).toBe("Tim commented: Approved");
    expect(activityText(event({ kind: "description", author: null }))).toBe("Someone edited the description");
    expect(activityText(event({ kind: "priority", from: "Medium", to: "High" }))).toBe("Tim set the priority to High");
    expect(activityText(event({ kind: "priority", from: "High" }))).toBe("Tim removed the priority");
    expect(activityText(event({ kind: "created" }))).toBe("Tim created it");
    expect(activityText(event({ kind: "attachment", to: "late-order.png" }))).toBe("Tim attached late-order.png");
    expect(activityText(event({ kind: "attachment", from: "old.png" }))).toBe("Tim removed the attachment old.png");
    expect(activityText(event({ kind: "link", to: "CRT-741" }))).toBe("Tim linked it to CRT-741");
    expect(activityText(event({ kind: "link", from: "CRT-741" }))).toBe("Tim removed the link to CRT-741");
  });
});
