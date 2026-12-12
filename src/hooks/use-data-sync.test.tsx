import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useDataSync } from "./use-data-sync";
import { useAuthStore } from "@/lib/store/auth-store";
import { useQuestionStore } from "@/lib/store/question-store";
import { useJobStore } from "@/lib/store/job-store";
import { useInterviewStore } from "@/lib/store/interview-store";
import { syncService } from "@/lib/store/sync-service";

vi.mock("@/lib/store/sync-service", () => ({ syncService: {
  syncAnswerRecordsFromApi: vi.fn(), syncFavoritesFromApi: vi.fn(),
  syncJobsFromApi: vi.fn(), syncInterviewsFromApi: vi.fn(), syncMockInterviewsFromApi: vi.fn(),
} }));

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ isLoggedIn: true, user: { id: "a", username: "A", email: "a@example.com" } });
  useQuestionStore.setState({ favorites: new Set(["old"]), answerRecords: { old: { questionId: "old", note: "private", status: "review", updatedAt: 1 } } });
  useJobStore.getState().resetJobs();
  useInterviewStore.setState({ history: [] });
  vi.mocked(syncService.syncAnswerRecordsFromApi).mockResolvedValue({});
  vi.mocked(syncService.syncFavoritesFromApi).mockResolvedValue(new Set());
  vi.mocked(syncService.syncJobsFromApi).mockResolvedValue([]);
  vi.mocked(syncService.syncInterviewsFromApi).mockResolvedValue([]);
  vi.mocked(syncService.syncMockInterviewsFromApi).mockResolvedValue([]);
});

it("applies successful empty collections", async () => {
  renderHook(() => useDataSync());
  await waitFor(() => expect(useQuestionStore.getState().favorites.size).toBe(0));
  expect(useQuestionStore.getState().answerRecords).toEqual({});
});

it("keeps current data when a resource failed to load", async () => {
  vi.mocked(syncService.syncFavoritesFromApi).mockResolvedValue(null);
  renderHook(() => useDataSync());
  await waitFor(() => expect(useQuestionStore.getState().answerRecords).toEqual({}));
  expect([...useQuestionStore.getState().favorites]).toEqual(["old"]);
});

it("drops a previous account response after switching accounts", async () => {
  let finish!: (value: Set<string>) => void;
  vi.mocked(syncService.syncFavoritesFromApi).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  renderHook(() => useDataSync());
  act(() => useAuthStore.setState({ user: { id: "b", username: "B", email: "b@example.com" } }));
  await waitFor(() => expect(syncService.syncFavoritesFromApi).toHaveBeenCalledTimes(2));
  await act(async () => { finish(new Set(["private-a"])); });
  expect(useQuestionStore.getState().favorites.has("private-a")).toBe(false);
});

it("drops an in-flight response after logout", async () => {
  let finish!: (value: Set<string>) => void;
  vi.mocked(syncService.syncFavoritesFromApi).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  renderHook(() => useDataSync());
  act(() => {
    useAuthStore.setState({ isLoggedIn: false, user: null });
    useQuestionStore.setState({ favorites: new Set(["guest"]) });
  });
  await act(async () => { finish(new Set(["private-a"])); });
  expect([...useQuestionStore.getState().favorites]).toEqual(["guest"]);
});
