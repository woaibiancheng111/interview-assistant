import { useQuestionStore, type AnswerRecord } from "./question-store";
import { useJobStore } from "./job-store";
import { useInterviewStore } from "./interview-store";
import { useResumeStore } from "./resume-store";

const OWNER_KEY = "interview-assistant:data-owner";
const snapshotKey = (owner: string) => `interview-assistant:account:${encodeURIComponent(owner)}`;
let memoryOwner: string | undefined;

function safely<T>(operation: () => T): T | undefined {
  try { return operation(); }
  catch { console.error("Account data storage is unavailable"); }
}

function read(key: string): string | null | undefined {
  return safely(() => localStorage.getItem(key));
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

export function switchAccountData(userId: string | null, previousUserId: string | null) {
  if (typeof window === "undefined") return;
  const nextOwner = userId ?? "guest";
  const storedOwner = read(OWNER_KEY);
  const previousOwner = previousUserId ?? memoryOwner ?? storedOwner ?? "guest";
  memoryOwner = nextOwner;
  if (previousOwner === nextOwner) {
    safely(() => localStorage.setItem(OWNER_KEY, nextOwner));
    return;
  }

  const question = useQuestionStore.getState();
  const jobs = useJobStore.getState();
  const interview = useInterviewStore.getState();
  const resume = useResumeStore.getState();
  safely(() => localStorage.setItem(snapshotKey(previousOwner), JSON.stringify({
    question: { answerRecords: question.answerRecords, favorites: [...question.favorites] },
    jobs: { jobList: jobs.jobList, interviewRecords: jobs.interviewRecords },
    interview: { history: interview.history },
    resume,
  })));

  // persist 写盘可能失败，但 Zustand 内存仍已更新；每个清理独立执行。
  safely(() => useQuestionStore.setState({ answerRecords: {}, favorites: new Set() }));
  safely(() => useJobStore.getState().resetJobs());
  safely(() => useInterviewStore.getState().resetInterview());
  safely(() => useInterviewStore.setState({ history: [] }));
  safely(() => useResumeStore.getState().resetResume());
  safely(() => localStorage.setItem(OWNER_KEY, nextOwner));

  const stored = read(snapshotKey(nextOwner));
  if (!stored) return;
  try {
    const snapshot = object(JSON.parse(stored));
    const question = object(snapshot.question);
    const jobs = object(snapshot.jobs);
    const interview = object(snapshot.interview);
    const favorites = Array.isArray(question.favorites)
      ? question.favorites.filter((item): item is string => typeof item === "string") : [];
    const records = object(question.answerRecords);
    safely(() => useQuestionStore.setState({
      answerRecords: records as Record<string, AnswerRecord>,
      favorites: new Set(favorites),
    }));
    safely(() => useJobStore.setState({
      jobList: Array.isArray(jobs.jobList) ? jobs.jobList : [],
      interviewRecords: Array.isArray(jobs.interviewRecords) ? jobs.interviewRecords : [],
    }));
    safely(() => useInterviewStore.setState({ history: Array.isArray(interview.history) ? interview.history : [] }));
    const resume = object(snapshot.resume);
    const initialResume = useResumeStore.getInitialState();
    const resumeData = Object.fromEntries(Object.keys(initialResume)
      .filter(key => typeof initialResume[key as keyof typeof initialResume] !== "function" && key in resume)
      .map(key => [key, resume[key]]));
    safely(() => useResumeStore.setState(resumeData));
  } catch {
    // 损坏的本地缓存不能阻止切换账号；该账号可以重新从服务端同步。
    console.error("Unable to restore account data");
  }
}
