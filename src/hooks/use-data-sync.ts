import { useEffect, useCallback, useRef } from "react";
import { useAuthStore } from "@/lib/store/auth-store";
import { useQuestionStore } from "@/lib/store/question-store";
import { useJobStore } from "@/lib/store/job-store";
import { useInterviewStore } from "@/lib/store/interview-store";
import { syncService } from "@/lib/store/sync-service";

export function useDataSync() {
  const userId = useAuthStore((state) => state.isLoggedIn ? state.user?.id : undefined);
  const generation = useRef(0);

  const syncFromApi = useCallback(async () => {
    if (!userId) return;
    const requestGeneration = ++generation.current;

    try {
      const [answerRecords, favorites, jobs, interviews, mockInterviews] = await Promise.all([
        syncService.syncAnswerRecordsFromApi(),
        syncService.syncFavoritesFromApi(),
        syncService.syncJobsFromApi(),
        syncService.syncInterviewsFromApi(),
        syncService.syncMockInterviewsFromApi(),
      ]);

      const auth = useAuthStore.getState();
      if (generation.current !== requestGeneration || !auth.isLoggedIn || auth.user?.id !== userId) return;

      const { setAnswerRecords, setFavorites } = useQuestionStore.getState();
      const { setJobList, setInterviewRecords } = useJobStore.getState();
      const { setHistory } = useInterviewStore.getState();

      if (answerRecords !== null) {
        setAnswerRecords(answerRecords);
      }
      if (favorites !== null) {
        setFavorites(favorites);
      }

      if (jobs !== null) {
        setJobList(jobs);
      }
      if (interviews !== null) {
        setInterviewRecords(interviews);
      }
      if (mockInterviews !== null) {
        setHistory(mockInterviews);
      }
    } catch (error) {
      console.error("Data sync failed:", error);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) {
      syncFromApi();
    }
    return () => { generation.current += 1; };
  }, [userId, syncFromApi]);

  return {
    syncFromApi,
    isLoggedIn: !!userId,
  };
}
