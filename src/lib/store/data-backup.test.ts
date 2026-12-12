import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDataBackup, importDataBackup, parseDataBackup, serializeDataBackup, MAX_BACKUP_BYTES } from "./data-backup";
import { useQuestionStore } from "./question-store";
import { useInterviewStore } from "./interview-store";
import { useJobStore } from "./job-store";
import { useResumeStore } from "./resume-store";
import { useSettingsStore } from "./settings-store";

const stores = [useQuestionStore, useInterviewStore, useJobStore, useResumeStore, useSettingsStore] as const;
const snapshots = () => stores.map(store => store.getState());

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  useQuestionStore.setState(useQuestionStore.getInitialState(), true);
  useInterviewStore.setState(useInterviewStore.getInitialState(), true);
  useJobStore.setState(useJobStore.getInitialState(), true);
  useResumeStore.setState(useResumeStore.getInitialState(), true);
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
});

describe("data backups", () => {
  it("round trips user data and keeps actions and the bundled question bank", () => {
    useQuestionStore.setState({ favorites: new Set(["q1"]), answerRecords: {
      q1: { questionId: "q1", note: "自己的笔记", status: "review", updatedAt: 123 },
    } });
    useResumeStore.getState().updatePersonalInfo({ name: "张三" });
    useResumeStore.getState().updateJobIntent({ desiredPositions: ["测试开发"] });
    useSettingsStore.getState().setDashscopeModel("qwen-max");
    const before = snapshots();
    const json = JSON.stringify(createDataBackup());
    useQuestionStore.setState({ favorites: new Set(), answerRecords: {} });
    useResumeStore.getState().resetResume();
    importDataBackup(json);
    expect(useQuestionStore.getState().favorites).toEqual(new Set(["q1"]));
    expect(useQuestionStore.getState().answerRecords.q1.note).toBe("自己的笔记");
    expect(useResumeStore.getState().personalInfo.name).toBe("张三");
    expect(useResumeStore.getState().jobIntent.desiredPositions).toEqual(["测试开发"]);
    expect(useSettingsStore.getState().aiSettings.dashscopeModel).toBe("qwen-max");
    expect(useQuestionStore.getState().allQuestions).toBe(before[0].allQuestions);
    expect(useQuestionStore.getState().markQuestion).toBe(before[0].markQuestion);
    expect(useResumeStore.getState().updatePersonalInfo).toBe(before[3].updatePersonalInfo);
  });

  it("exports only data needed to move user records", () => {
    const backup = createDataBackup();
    expect(backup).toMatchObject({ format: "cs-interview-assistant", version: 1 });
    expect(Object.keys(backup.data.questions).sort()).toEqual(["answerRecords", "favorites"]);
    expect(Object.keys(backup.data.interview)).toEqual(["history"]);
    expect(backup.data.resume).not.toHaveProperty("aiAnalysis");
    expect(backup.data.resume).not.toHaveProperty("resumeScore");
    expect(backup.data.resume).not.toHaveProperty("matchResults");
    expect(JSON.stringify(backup)).not.toContain("allQuestions");
    expect(JSON.stringify(backup)).not.toContain("isTyping");
  });

  it("reads the previous full-store export and its Set encoding", () => {
    const legacy = {
      questions: { ...useQuestionStore.getState(), favorites: { __type: "Set", value: ["legacy"] } },
      interview: useInterviewStore.getState(), jobs: useJobStore.getState(),
      resume: useResumeStore.getState(), settings: useSettingsStore.getState(),
      exportDate: "2026-12-12T00:00:00.000Z",
    };
    importDataBackup(JSON.stringify(legacy));
    expect(useQuestionStore.getState().favorites).toEqual(new Set(["legacy"]));
  });

  it("ignores fields that could replace actions or inject static and temporary state", () => {
    const backup = createDataBackup();
    Object.assign(backup.data.questions, { markQuestion: "broken", allQuestions: [], filters: null });
    Object.assign(backup.data.settings, { resetAISettings: null });
    Object.assign(backup.data.resume, { aiAnalysis: { isAnalyzing: true }, calculateScore: "broken" });
    const before = snapshots();
    importDataBackup(JSON.stringify(backup));
    expect(useQuestionStore.getState().markQuestion).toBe(before[0].markQuestion);
    expect(useQuestionStore.getState().allQuestions).toBe(before[0].allQuestions);
    expect(useSettingsStore.getState().resetAISettings).toBe(before[4].resetAISettings);
    expect(useResumeStore.getState().aiAnalysis.isAnalyzing).toBe(false);
  });

  it.each([
    ["missing section", (b: ReturnType<typeof createDataBackup>) => { Reflect.deleteProperty(b.data, "jobs"); }],
    ["bad final section", (b: ReturnType<typeof createDataBackup>) => { b.data.settings.aiSettings.dashscopeModel = "unknown"; }],
    ["invalid collection", (b: ReturnType<typeof createDataBackup>) => { Object.assign(b.data.questions, { favorites: { __type: "Set", value: "q1" } }); }],
    ["invalid enum", (b: ReturnType<typeof createDataBackup>) => { Object.assign(b.data.jobs, { jobList: [{ id: "1", status: "unknown" }] }); }],
    ["wrong primitive", (b: ReturnType<typeof createDataBackup>) => { Object.assign(b.data.resume.personalInfo, { name: 123 }); }],
    ["prototype key", (b: ReturnType<typeof createDataBackup>) => { b.data.questions.favorites = ["__proto__"]; }],
    ["mismatched record id", (b: ReturnType<typeof createDataBackup>) => { b.data.questions.answerRecords.q1 = { questionId: "q2", note: "", status: "review", updatedAt: 1 }; }],
    ["negative timestamp", (b: ReturnType<typeof createDataBackup>) => { b.data.questions.answerRecords.q1 = { questionId: "q1", note: "", status: "review", updatedAt: -1 }; }],
  ])("rejects %s before changing any store", (_name, corrupt) => {
    const backup = createDataBackup();
    backup.data.questions.favorites = ["must-not-apply"];
    corrupt(backup);
    const before = snapshots();
    expect(() => importDataBackup(JSON.stringify(backup))).toThrow();
    snapshots().forEach((state, index) => expect(state).toBe(before[index]));
  });

  it.each(["null", "[]", "{", '{"version":2,"format":"cs-interview-assistant"}'])
    ("rejects invalid or unsupported envelopes: %s", json => {
      const before = snapshots();
      expect(() => importDataBackup(json)).toThrow();
      snapshots().forEach((state, index) => expect(state).toBe(before[index]));
    });

  it("rejects files larger than the byte limit", () => {
    expect(() => parseDataBackup(" ".repeat(MAX_BACKUP_BYTES + 1))).toThrow("10 MiB");
  });

  it("does not export a file that exceeds its own import size limit", () => {
    useQuestionStore.setState({ answerRecords: Object.fromEntries(Array.from({ length: 110 }, (_, index) => {
      const questionId = `q${index}`;
      return [questionId, { questionId, note: "x".repeat(100_000), status: "none" as const, updatedAt: 1 }];
    })) });
    expect(() => serializeDataBackup()).toThrow("10 MiB");
  });

  it("restores memory if persistence throws after an earlier store was changed", () => {
    const backup = createDataBackup();
    backup.data.questions.favorites = ["new"];
    const before = snapshots();
    const write = localStorage.setItem.bind(localStorage);
    let writes = 0;
    vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
      if (++writes === 3) throw new Error("quota");
      write(key, value);
    });
    expect(() => importDataBackup(JSON.stringify(backup))).toThrow("quota");
    snapshots().forEach((state, index) => expect(state).toBe(before[index]));
    expect(JSON.parse(localStorage.getItem("question-store")!).state.favorites).toEqual([]);
  });

  it("restores memory even if storage keeps rejecting rollback writes", () => {
    const backup = createDataBackup();
    const before = snapshots();
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(() => importDataBackup(JSON.stringify(backup))).toThrow("quota");
    snapshots().forEach((state, index) => expect(state).toBe(before[index]));
  });

  it.each(["jobs", "interviewRecords", "history", "education", "work", "project", "skills"])
    ("rejects duplicate IDs in %s", domain => {
      const backup = createDataBackup();
      const job = { id: "dup", companyName: "", position: "", status: "applied" as const, salary: "", location: "", jobUrl: "", notes: "", appliedDate: "", lastUpdated: "" };
      const record = { id: "dup", jobId: null, companyName: "", position: "", round: "", date: "", time: "", result: "pending" as const, notes: "", interviewer: "", updatedAt: "" };
      const history = { id: "dup", type: "hr" as const, typeLabel: "", date: "", overallScore: 0, maxScore: 100, questionCount: 0 };
      if (domain === "jobs") backup.data.jobs.jobList = [job, job];
      if (domain === "interviewRecords") backup.data.jobs.interviewRecords = [record, record];
      if (domain === "history") backup.data.interview.history = [history, history];
      if (domain === "education") {
        const item = { id: "dup", school: "", major: "", degree: "", startDate: "", endDate: "", description: "" };
        backup.data.resume.educationList = [item, item];
      }
      if (domain === "work") {
        const item = { id: "dup", company: "", position: "", startDate: "", endDate: "", description: "", techStack: [] };
        backup.data.resume.workExperienceList = [item, item];
      }
      if (domain === "project") {
        const item = { id: "dup", name: "", role: "", description: "", techStack: [], achievements: [] };
        backup.data.resume.projectExperienceList = [item, item];
      }
      if (domain === "skills") backup.data.resume.skillCategories = [{ id: "dup", category: "", skills: [] }, { id: "dup", category: "", skills: [] }];
      const before = snapshots();
      expect(() => importDataBackup(JSON.stringify(backup))).toThrow("重复");
      snapshots().forEach((state, index) => expect(state).toBe(before[index]));
    });

  it.each(["answer", "next"])("discards a pending interview %s callback after import", action => {
    vi.useFakeTimers();
    try {
      const backup = JSON.stringify(createDataBackup());
      useInterviewStore.getState().startInterview("technical");
      if (action === "answer") useInterviewStore.getState().submitAnswer("test answer");
      else useInterviewStore.getState().nextQuestion();
      importDataBackup(backup);
      const restored = useInterviewStore.getState();
      vi.runAllTimers();
      expect(useInterviewStore.getState()).toBe(restored);
      expect(restored.messages).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it.each(["answer", "next"])("does not leak a pending %s into a new interview", action => {
    vi.useFakeTimers();
    try {
      const backup = JSON.stringify(createDataBackup());
      useInterviewStore.getState().startInterview("technical");
      if (action === "answer") useInterviewStore.getState().submitAnswer("test answer");
      else useInterviewStore.getState().nextQuestion();
      importDataBackup(backup);
      useInterviewStore.getState().startInterview("technical");
      const restarted = useInterviewStore.getState();
      vi.runAllTimers();
      expect(useInterviewStore.getState()).toBe(restarted);
    } finally { vi.useRealTimers(); }
  });
});
