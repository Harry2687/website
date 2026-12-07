export type QueryPresetId = 'about' | 'experience' | 'education_research' | 'unified_timeline';

export interface QueryPreset {
  id: QueryPresetId;
  label: string;
  sql: string;
}

export interface TableSchema {
  name: string;
  description: string;
  columns: string[];
}
