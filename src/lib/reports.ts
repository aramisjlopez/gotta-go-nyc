import type { LatLon, ReportKind, ReportSummary } from './types.ts';

/** Stand-in: nobody has reported anything. */
export async function loadReports(): Promise<Record<string, ReportSummary>> {
  return {};
}

export async function sendReport(_id: string, _kind: ReportKind): Promise<'sent' | 'queued' | 'failed'> {
  return 'failed';
}

export interface Suggestion extends LatLon {
  name: string;
  /** How to find it and how to get in. */
  how: string;
}

export async function sendSuggestion(_suggestion: Suggestion): Promise<'sent' | 'queued' | 'failed'> {
  return 'failed';
}
