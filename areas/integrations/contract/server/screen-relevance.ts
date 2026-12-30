export type ScreenRelevanceState = Readonly<{
  draft: string;
  chatOrigin: string | null;
  lastAnswer: string | null;
  page: Readonly<{
    title: string;
    area: string;
    record: string | null;
    sections: readonly string[];
  }>;
}>;
