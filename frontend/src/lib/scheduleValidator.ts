import type { GuideStep, POIItem } from '../types';

const TIME_WINDOW_RE =
  /(\d{1,2})\s*[:：]\s*(\d{2})\s*[-~—至到]\s*(\d{1,2})\s*[:：]\s*(\d{2})/g;
const SINGLE_TIME_RE = /(\d{1,2})\s*[:：]\s*(\d{2})/;

function fmtMinutes(totalMin: number): string {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseOpenWindows(hoursText: string): [number, number][] {
  const text = (hoursText || '').trim();
  if (!text) return [];
  if (text.includes('24小时') || text.includes('全天营业') || text === '全天') {
    return [[0, 1440]];
  }

  const windows: [number, number][] = [];
  TIME_WINDOW_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TIME_WINDOW_RE.exec(text)) !== null) {
    const sh = Number(match[1]);
    const sm = Number(match[2]);
    const eh = Number(match[3]);
    const em = Number(match[4]);
    if (sh > 24 || sm >= 60 || eh > 24 || em >= 60) continue;
    const startMin = sh * 60 + sm;
    let endMin = eh * 60 + em;
    if (endMin <= startMin) {
      endMin += 1440;
    }
    windows.push([startMin, endMin]);
  }
  return windows;
}

export function parseStepSlot(timeSlot: string): [number, number] | null {
  const text = (timeSlot || '').trim();
  if (!text) return null;
  const wins = parseOpenWindows(text);
  if (wins.length > 0) return wins[0];
  const m = SINGLE_TIME_RE.exec(text);
  if (m) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h <= 24 && min < 60) {
      const start = h * 60 + min;
      return [start, start + 60];
    }
  }
  return null;
}

export function checkStepTimeConflict(hoursText: string, timeSlot: string): string {
  const slot = parseStepSlot(timeSlot);
  const windows = parseOpenWindows(hoursText);
  if (!slot || windows.length === 0) return '';

  const [sStart, sEnd] = slot;
  const candidates: [number, number][] = [
    [sStart, sEnd],
    [sStart + 1440, sEnd + 1440],
  ];

  for (const [cs, ce] of candidates) {
    for (const [ws, we] of windows) {
      const overlap = Math.min(ce, we) - Math.max(cs, ws);
      if (overlap >= 15) return '';
    }
  }

  const winDesc = windows
    .map(([ws, we]) => `${fmtMinutes(ws)}-${fmtMinutes(we)}`)
    .join(', ');
  return `⚠️ 计划时段 ${timeSlot} 超出营业时间（${winDesc}），到店可能已打烊或未开门`;
}

export function validateRouteSchedule(
  steps: GuideStep[],
  pois: POIItem[],
): GuideStep[] {
  const poiMap = new Map(pois.map((p) => [p.id, p]));
  const dayCounters = new Map<number, number>();

  return steps.map((step) => {
    const day = Math.max(1, Number(step.day || 1));
    const idxInDay = dayCounters.get(day) || 0;
    dayCounters.set(day, idxInDay + 1);

    let timeSlot = (step.time_slot || '').trim();
    if (!timeSlot) {
      let startMin = 9 * 60 + 30 + idxInDay * 90;
      let endMin = startMin + 75;
      if (startMin >= 23 * 60) {
        startMin = 21 * 60;
        endMin = 22 * 60 + 15;
      }
      timeSlot = `${fmtMinutes(startMin)}-${fmtMinutes(endMin)}`;
    }

    const matchedPoi = step.poi_id ? poiMap.get(step.poi_id) : undefined;
    const warning =
      matchedPoi && matchedPoi.business_hours
        ? checkStepTimeConflict(matchedPoi.business_hours, timeSlot)
        : step.time_warning || '';

    return {
      ...step,
      day,
      time_slot: timeSlot,
      time_warning: warning,
    };
  });
}
