import type {
  ClientConfig,
  HistorySummary,
  ImportedNoteItem,
  PlanRequestPayload,
  RefineRequestPayload,
  RefineResponse,
  ReplanRequestPayload,
  ReplanResponse,
  StreamEvent,
  TravelPlanResponse,
} from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) {
        message = String(body.detail);
      }
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function fetchConfig(): Promise<ClientConfig> {
  return requestJson<ClientConfig>('/api/config');
}

export function fetchDemoPlan(weekday?: number): Promise<TravelPlanResponse> {
  const qs = typeof weekday === 'number' ? `?weekday=${weekday}` : '';
  return requestJson<TravelPlanResponse>(`/api/demo${qs}`);
}

export function generatePlan(payload: PlanRequestPayload): Promise<TravelPlanResponse> {
  return requestJson<TravelPlanResponse>('/api/plan', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function generatePlanStream(
  payload: PlanRequestPayload,
  onEvent: (event: StreamEvent) => void,
): Promise<TravelPlanResponse> {
  const res = await fetch('/api/plan/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!res.body) {
    return generatePlan(payload);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finalPlan: TravelPlanResponse | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';

    for (const chunk of chunks) {
      const dataLines = chunk
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim());
      if (dataLines.length === 0) continue;

      try {
        const parsed = JSON.parse(dataLines.join('\n')) as StreamEvent;
        onEvent(parsed);
        if (parsed.type === 'complete') {
          finalPlan = parsed.plan;
        } else if (parsed.type === 'error') {
          throw new Error(parsed.message || '规划流式执行失败');
        }
      } catch (err) {
        if (err instanceof Error && err.message !== 'Unexpected end of JSON input') {
          throw err;
        }
      }
    }
  }

  if (!finalPlan) {
    throw new Error('未收到完整规划结果');
  }
  return finalPlan;
}

export function replanCustomRoute(payload: ReplanRequestPayload): Promise<ReplanResponse> {
  return requestJson<ReplanResponse>('/api/replan', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchHistory(): Promise<HistorySummary[]> {
  return requestJson<HistorySummary[]>('/api/history');
}

export function fetchHistoryPlan(planId: string): Promise<TravelPlanResponse> {
  return requestJson<TravelPlanResponse>(`/api/history/${encodeURIComponent(planId)}`);
}

export function deleteHistoryPlan(planId: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(`/api/history/${encodeURIComponent(planId)}`, {
    method: 'DELETE',
  });
}

export function refinePlan(payload: RefineRequestPayload): Promise<RefineResponse> {
  return requestJson<RefineResponse>('/api/refine', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchImportedNotes(): Promise<ImportedNoteItem[]> {
  return requestJson<ImportedNoteItem[]>('/api/imported-notes');
}

export function deleteImportedNote(noteId: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(`/api/imported-notes/${encodeURIComponent(noteId)}`, {
    method: 'DELETE',
  });
}
