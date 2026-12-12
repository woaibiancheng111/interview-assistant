import { beforeEach, expect, it, vi } from "vitest";
import { runResumeAnalysis } from "./resume-analysis";
import { extractHighlights, analyzeKeywordMatch, optimizeForJD } from "../api/ai";
import { useResumeStore } from "../store/resume-store";
import { createDataBackup, importDataBackup } from "../store/data-backup";

vi.mock("../api/ai", () => ({ extractHighlights: vi.fn(), analyzeKeywordMatch: vi.fn(), optimizeForJD: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
  useResumeStore.setState(useResumeStore.getInitialState(), true);
});

it("stores a current result through the existing API client", async () => {
  const highlights = [{ category: "测试", content: "项目", suggestion: "补充数据" }];
  vi.mocked(extractHighlights).mockResolvedValue(highlights);
  expect(await runResumeAnalysis("qwen-plus")).toBe("highlights");
  expect(useResumeStore.getState().aiAnalysis.highlights).toEqual(highlights);
  expect(useResumeStore.getState().aiAnalysis.isAnalyzing).toBe(false);
});

it.each(["resolve", "reject"])("discards an AI request that finishes with %s after import", async outcome => {
  const backup = JSON.stringify(createDataBackup());
  const request = deferred<Awaited<ReturnType<typeof extractHighlights>>>();
  vi.mocked(extractHighlights).mockReturnValue(request.promise);
  const task = runResumeAnalysis("qwen-plus");
  importDataBackup(backup);
  const restored = useResumeStore.getState();
  if (outcome === "resolve") request.resolve([{ category: "old", content: "old", suggestion: "old" }]);
  else request.reject(new Error("old request failed"));
  expect(await task).toBeNull();
  expect(useResumeStore.getState()).toBe(restored);
});

it("stops a stale multi-step analysis before starting the next paid request", async () => {
  useResumeStore.getState().updateJDText("a job description");
  const backup = JSON.stringify(createDataBackup());
  const request = deferred<Awaited<ReturnType<typeof analyzeKeywordMatch>>>();
  vi.mocked(analyzeKeywordMatch).mockReturnValue(request.promise);
  const task = runResumeAnalysis("qwen-plus");
  importDataBackup(backup);
  request.resolve({ overallMatchScore: 1, matchedKeywords: [], missingKeywords: [], categories: [] });
  expect(await task).toBeNull();
  expect(extractHighlights).not.toHaveBeenCalled();
  expect(optimizeForJD).not.toHaveBeenCalled();
});

it("discards results after the panel unmounts and clears the current spinner", async () => {
  let active = true;
  const request = deferred<Awaited<ReturnType<typeof extractHighlights>>>();
  vi.mocked(extractHighlights).mockReturnValue(request.promise);
  const task = runResumeAnalysis("qwen-plus", () => active);
  active = false;
  request.resolve([]);
  expect(await task).toBeNull();
  expect(useResumeStore.getState().aiAnalysis.highlights).toBeNull();
  expect(useResumeStore.getState().aiAnalysis.isAnalyzing).toBe(false);
});

it("discards a result for an edited résumé and still clears its spinner", async () => {
  const request = deferred<Awaited<ReturnType<typeof extractHighlights>>>();
  vi.mocked(extractHighlights).mockReturnValue(request.promise);
  const task = runResumeAnalysis("qwen-plus");
  useResumeStore.getState().updatePersonalInfo({ name: "new résumé" });
  request.resolve([]);
  expect(await task).toBeNull();
  expect(useResumeStore.getState().aiAnalysis.highlights).toBeNull();
  expect(useResumeStore.getState().aiAnalysis.isAnalyzing).toBe(false);
});
