export interface ToolSeoQaEntry {
  status?: string;
  humanReviewed?: boolean;
  reviewer?: string | null;
}

export declare function isHumanReviewedToolSeoTranslation(entry: ToolSeoQaEntry | null | undefined): boolean;
