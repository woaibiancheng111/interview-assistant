import { expect, it, vi } from "vitest";
import { useJobStore } from "./job-store";

vi.mock("./sync-service", () => ({
  syncService: { saveJob: vi.fn(), saveInterview: vi.fn() },
}));

it("按岗位计算面试转化率，排除初筛淘汰和取消的面试", () => {
  const store = useJobStore.getState();
  store.resetJobs();
  expect(store.getStatistics().interviewRate).toBe(0);
  for (const status of ["rejected", "rejected", "offered", "interviewing"] as const) {
    store.addJob({
      companyName: "公司", position: "开发", status, salary: "", location: "",
      jobUrl: "", notes: "", appliedDate: "2026-01-01",
    });
  }
  expect(store.getStatistics().interviewRate).toBe(50);
  const [first, second] = useJobStore.getState().jobList;
  for (const result of ["cancelled", "passed", "failed"] as const) {
    store.addInterview({
      jobId: result === "cancelled" ? first.id : second.id, result,
      companyName: "公司", position: "开发", round: "一面", date: "2026-01-02",
      time: "10:00", notes: "", interviewer: "",
    });
  }
  expect(store.getStatistics().interviewRate).toBe(75);
  store.resetJobs();
});
