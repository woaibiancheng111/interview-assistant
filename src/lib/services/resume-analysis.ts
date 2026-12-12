import { analyzeKeywordMatch, extractHighlights, optimizeForJD } from "../api/ai";
import type { ResumeSnapshot } from "./ai-service";
import { useResumeStore } from "../store/resume-store";

let activeRun = 0;

export async function runResumeAnalysis(model: string, isActive: () => boolean = () => true) {
  const run = ++activeRun;
  const initial = useResumeStore.getState();
  const snapshot: ResumeSnapshot = {
    personalInfo: initial.personalInfo,
    educationList: initial.educationList,
    workExperienceList: initial.workExperienceList,
    projectExperienceList: initial.projectExperienceList,
    skillCategories: initial.skillCategories,
  };
  const jdText = initial.aiAnalysis.jdText;
  const hasJD = jdText.trim().length > 0;
  const sameData = () => {
    const state = useResumeStore.getState();
    return run === activeRun && state.aiAnalysis.jdText === jdText &&
      Object.entries(snapshot).every(([key, value]) => state[key as keyof ResumeSnapshot] === value);
  };
  const current = () => isActive() && sameData() && useResumeStore.getState().aiAnalysis.isAnalyzing;
  initial.setIsAnalyzing(true);
  initial.setAnalysisError(null);
  try {
    if (hasJD) {
      const keywords = await analyzeKeywordMatch(model, jdText, snapshot);
      if (!current()) return null;
      useResumeStore.getState().setKeywordAnalysis(keywords);
    }
    const highlights = await extractHighlights(model, snapshot);
    if (!current()) return null;
    useResumeStore.getState().setHighlights(highlights);
    if (hasJD) {
      const result = await optimizeForJD(model, jdText, snapshot);
      if (!current()) return null;
      useResumeStore.getState().setOptimizationResult(result);
    }
    return hasJD ? "keywords" : "highlights";
  } catch (error) {
    if (current()) useResumeStore.getState().setAnalysisError(error instanceof Error ? error.message : "分析失败，请重试");
    return null;
  } finally {
    // Imports reset the spinner. An older run must not stop a newer request.
    if (run === activeRun && useResumeStore.getState().aiAnalysis.isAnalyzing) {
      useResumeStore.getState().setIsAnalyzing(false);
    }
  }
}
