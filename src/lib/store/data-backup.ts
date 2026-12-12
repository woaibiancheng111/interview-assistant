import { useQuestionStore, type AnswerRecord } from "./question-store";
import { useInterviewStore, type InterviewHistory } from "./interview-store";
import { useJobStore, type JobApplication, type InterviewRecord } from "./job-store";
import { useResumeStore, type ResumeState } from "./resume-store";
import { useSettingsStore, type AISettings } from "./settings-store";

export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
const FORMAT = "cs-interview-assistant";
const VERSION = 1;
type ResumeData = Pick<ResumeState, "personalInfo" | "educationList" | "workExperienceList" |
  "projectExperienceList" | "skillCategories" | "selectedTemplate" | "jobIntent">;

export interface BackupData {
  questions: { answerRecords: Record<string, AnswerRecord>; favorites: string[] };
  interview: { history: InterviewHistory[] };
  jobs: { jobList: JobApplication[]; interviewRecords: InterviewRecord[] };
  resume: ResumeData;
  settings: { aiSettings: AISettings };
}

type Validator<T> = (value: unknown, path: string) => T;
function fail(path: string): never {
  throw new Error(`备份字段无效：${path}`);
}
function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path);
  return value as Record<string, unknown>;
}
const text: Validator<string> = (value, path) => {
  if (typeof value !== "string" || value.length > 100_000) fail(path);
  return value;
};
const id: Validator<string> = (value, path) => {
  const result = text(value, path);
  if (!result || result.length > 256 || ["__proto__", "prototype", "constructor"].includes(result)) fail(path);
  return result;
};
const number: Validator<number> = (value, path) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) fail(path);
  return value;
};
const integer: Validator<number> = (value, path) => {
  const result = number(value, path);
  if (!Number.isSafeInteger(result)) fail(path);
  return result;
};
function oneOf<const T extends string>(...values: T[]): Validator<T> {
  return (value, path) => {
    if (typeof value !== "string" || !values.includes(value as T)) fail(path);
    return value as T;
  };
}
function array<T>(validate: Validator<T>): Validator<T[]> {
  return (value, path) => {
    if (!Array.isArray(value) || value.length > 20_000) fail(path);
    return value.map((item, index) => validate(item, `${path}[${index}]`));
  };
}
function identifiedArray<T extends { id: string }>(validate: Validator<T>): Validator<T[]> {
  return (value, path) => {
    const result = array(validate)(value, path);
    if (new Set(result.map(item => item.id)).size !== result.length) fail(`${path}.id 重复`);
    return result;
  };
}
function shape<T>(fields: { [K in keyof T]: Validator<T[K]> }): Validator<T> {
  return (value, path) => {
    const source = record(value, path);
    const result = {} as T;
    for (const key of Object.keys(fields) as (keyof T & string)[]) {
      if (!Object.hasOwn(source, key)) fail(`${path}.${key}`);
      result[key] = fields[key](source[key], `${path}.${key}`);
    }
    return result;
  };
}
const strings = array(text);
const answer = shape<AnswerRecord>({ questionId: id, status: oneOf("none", "completed", "review"), note: text, updatedAt: integer });
const answers: Validator<Record<string, AnswerRecord>> = (value, path) => {
  const entries = Object.entries(record(value, path));
  if (entries.length > 20_000) fail(path);
  return Object.fromEntries(entries.map(([key, value]) => {
    id(key, path);
    const result = answer(value, `${path}.${key}`);
    if (result.questionId !== key) fail(`${path}.${key}.questionId`);
    return [key, result];
  }));
};
const favorites: Validator<string[]> = (value, path) => {
  // Legacy exports encoded Sets as objects. Never revive arbitrary objects.
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const legacy = record(value, path);
    if (legacy.__type !== "Set") fail(path);
    value = legacy.value;
  }
  return [...new Set(array(id)(value, path))];
};
const job = shape<JobApplication>({
  id, companyName: text, position: text, status: oneOf("applied", "interviewing", "offered", "rejected"),
  salary: text, location: text, jobUrl: text, notes: text, appliedDate: text, lastUpdated: text,
});
const interviewRecord = shape<InterviewRecord>({
  id, jobId: (value, path) => value === null ? null : id(value, path), companyName: text, position: text,
  round: text, date: text, time: text, result: oneOf("pending", "passed", "failed", "cancelled"),
  notes: text, interviewer: text, updatedAt: text,
});
const history = shape<InterviewHistory>({
  id, type: oneOf("technical", "hr", "behavioral"), typeLabel: text, date: text,
  overallScore: number, maxScore: number, questionCount: integer,
});
const resume = shape<ResumeData>({
  personalInfo: shape({ name: text, email: text, phone: text, github: text, website: text, summary: text }),
  educationList: identifiedArray(shape({ id, school: text, major: text, degree: text, startDate: text, endDate: text, description: text })),
  workExperienceList: identifiedArray(shape({ id, company: text, position: text, startDate: text, endDate: text, description: text, techStack: strings })),
  projectExperienceList: identifiedArray(shape({ id, name: text, role: text, description: text, techStack: strings, achievements: strings })),
  skillCategories: identifiedArray(shape({ id, category: text, skills: strings })),
  selectedTemplate: oneOf("classic", "modern", "minimal"),
  jobIntent: shape({ desiredPositions: strings, desiredLocations: strings, salaryRange: text, employmentType: strings,
    industries: strings, keySkills: strings, careerGoals: text, availability: text }),
});
const data = shape<BackupData>({
  questions: shape({ answerRecords: answers, favorites }),
  interview: shape({ history: identifiedArray(history) }),
  jobs: shape({ jobList: identifiedArray(job), interviewRecords: identifiedArray(interviewRecord) }),
  resume,
  settings: shape({ aiSettings: shape({ dashscopeModel: oneOf("qwen-turbo", "qwen-plus", "qwen-max", "qwen-plus-latest") }) }),
});

export function createDataBackup() {
  const question = useQuestionStore.getState();
  return {
    format: FORMAT,
    version: VERSION,
    exportDate: new Date().toISOString(),
    data: data({
      questions: { answerRecords: question.answerRecords, favorites: [...question.favorites] },
      interview: useInterviewStore.getState(),
      jobs: useJobStore.getState(),
      resume: useResumeStore.getState(),
      settings: useSettingsStore.getState(),
    }, "data"),
  };
}

function checkSize(json: string) {
  if (new TextEncoder().encode(json).length > MAX_BACKUP_BYTES) throw new Error("备份文件不能超过 10 MiB");
}

export function serializeDataBackup(): string {
  const json = JSON.stringify(createDataBackup(), null, 2);
  checkSize(json);
  return json;
}

export function parseDataBackup(json: string): BackupData {
  checkSize(json);
  const source = record(JSON.parse(json), "backup");
  if (Object.hasOwn(source, "version") || Object.hasOwn(source, "format")) {
    if (source.version !== VERSION || source.format !== FORMAT) throw new Error("不支持的备份版本");
    return data(source.data, "data");
  }
  return data(source, "backup");
}

export function importDataBackup(json: string): void {
  const restored = parseDataBackup(json);
  const previous = [useQuestionStore.getState(), useInterviewStore.getState(), useJobStore.getState(),
    useResumeStore.getState(), useSettingsStore.getState()] as const;
  try {
    useQuestionStore.setState({ ...restored.questions, favorites: new Set(restored.questions.favorites) });
    const initialInterview = useInterviewStore.getInitialState();
    useInterviewStore.setState({ ...initialInterview, history: restored.interview.history });
    useJobStore.setState(restored.jobs);
    const initialResume = useResumeStore.getInitialState();
    useResumeStore.setState({ ...restored.resume, aiAnalysis: initialResume.aiAnalysis,
      resumeScore: initialResume.resumeScore, matchResults: [] });
    useResumeStore.getState().calculateScore();
    useSettingsStore.setState(restored.settings);
  } catch (error) {
    // Zustand updates memory before persist writes. Restore every store even if storage stays unavailable.
    const rollback = [() => useQuestionStore.setState(previous[0], true),
      () => useInterviewStore.setState(previous[1], true), () => useJobStore.setState(previous[2], true),
      () => useResumeStore.setState(previous[3], true), () => useSettingsStore.setState(previous[4], true)];
    for (const restore of rollback) { try { restore(); } catch { /* Continue restoring memory. */ } }
    throw error;
  }
}
