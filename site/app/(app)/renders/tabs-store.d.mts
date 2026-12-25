export type TabRender = { id: string; type: string; title: string; kind?: string; session?: string; icon?: string };
export function openTogether(list: TabRender[], go?: string | null): string;
