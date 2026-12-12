import { beforeEach, describe, expect, it, vi } from "vitest";
import { switchAccountData } from "./account-data";
import { useQuestionStore } from "./question-store";
import { useJobStore } from "./job-store";
import { useResumeStore } from "./resume-store";
import { useInterviewStore } from "./interview-store";

beforeEach(() => {
  vi.restoreAllMocks();
  switchAccountData(null, null);
  localStorage.clear();
  useQuestionStore.setState({ answerRecords: {}, favorites: new Set() });
  useJobStore.getState().resetJobs();
  useResumeStore.getState().resetResume();
  useInterviewStore.setState({ history: [] });
});

describe("account data isolation", () => {
  it("keeps guest data separate and restores it on logout", () => {
    useQuestionStore.setState({ favorites: new Set(["guest-question"]) });
    useResumeStore.getState().updatePersonalInfo({ name: "Guest" });
    switchAccountData("account-a", null);
    expect(useQuestionStore.getState().favorites.size).toBe(0);
    expect(useResumeStore.getState().personalInfo.name).toBe("");
    useQuestionStore.setState({ favorites: new Set(["account-question"]) });
    useResumeStore.getState().updatePersonalInfo({ name: "Account A" });
    switchAccountData(null, "account-a");
    expect([...useQuestionStore.getState().favorites]).toEqual(["guest-question"]);
    expect(useResumeStore.getState().personalInfo.name).toBe("Guest");
    switchAccountData("account-a", null);
    expect([...useQuestionStore.getState().favorites]).toEqual(["account-question"]);
    expect(useResumeStore.getState().personalInfo.name).toBe("Account A");
  });

  it("new accounts do not inherit a previous account or active interview", () => {
    switchAccountData("account-a", null);
    useQuestionStore.setState({ favorites: new Set(["private"]) });
    useInterviewStore.setState({ status: "in-progress", messages: [{ id: "1", role: "user", content: "private", timestamp: 1 }] });
    switchAccountData("account-b", "account-a");
    expect(useQuestionStore.getState().favorites.size).toBe(0);
    expect(useInterviewStore.getState().messages).toEqual([]);
    expect(useInterviewStore.getState().status).toBe("idle");
  });

  it("migration associates legacy browser data with the persisted account", () => {
    useQuestionStore.setState({ favorites: new Set(["legacy-a"]) });
    switchAccountData("account-b", "account-a");
    expect(useQuestionStore.getState().favorites.size).toBe(0);
    switchAccountData("account-a", "account-b");
    expect([...useQuestionStore.getState().favorites]).toEqual(["legacy-a"]);
  });

  it("clears private memory even when browser writes fail", () => {
    switchAccountData("account-a", null);
    useQuestionStore.setState({ favorites: new Set(["private-a"]) });
    useResumeStore.getState().updatePersonalInfo({ name: "Private A" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("QuotaExceededError"); });
    expect(() => switchAccountData("account-b", "account-a")).not.toThrow();
    expect(useQuestionStore.getState().favorites.size).toBe(0);
    expect(useResumeStore.getState().personalInfo.name).toBe("");
  });

  it("ignores malformed collection fields in a cached account", () => {
    localStorage.setItem("interview-assistant:account:account-b", JSON.stringify({
      question: { favorites: 123, answerRecords: [] }, jobs: { jobList: {}, interviewRecords: "bad" },
      interview: { history: false },
    }));
    expect(() => switchAccountData("account-b", null)).not.toThrow();
    expect(useQuestionStore.getState().favorites.size).toBe(0);
    expect(useJobStore.getState().jobList).toEqual([]);
    expect(useInterviewStore.getState().history).toEqual([]);
  });
});
