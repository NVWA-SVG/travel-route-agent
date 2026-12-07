import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildAmapAppScheme,
  buildFullRouteWebUrl,
  buildGpxXml,
  buildKmlXml,
  buildSegmentNavUrl,
} from '../src/lib/navigation';
import {
  chooseHybridLegMode,
  clearRouteCache,
  computeRoute,
  getRouteCacheSize,
} from '../src/lib/routeCompute';
import { evaluateRoute } from '../src/lib/routeEvaluator';
import {
  checkStepTimeConflict,
  parseOpenWindows,
  parseStepSlot,
  validateRouteSchedule,
} from '../src/lib/scheduleValidator';
import type { ResolvedPOI, RouteMetrics } from '../src/types';

function makePoi(
  id: string,
  name: string,
  lng: number,
  lat: number,
  extra: Partial<ResolvedPOI> = {},
): ResolvedPOI {
  return {
    id,
    name,
    search_keyword: name,
    category: 'food',
    avg_price: 50,
    price_text: '¥50',
    highlight_tag: '测试亮点',
    reason: '口碑很好',
    must_try: ['招牌'],
    tips: '',
    rating: 4.7,
    is_featured: false,
    vehicle_access: 'direct',
    order: 1,
    lng,
    lat,
    address: '测试地址',
    verified: true,
    ...extra,
  };
}

describe('routeEvaluator', () => {
  it('flags dense pedestrian alley routes for driving and recommends walking', () => {
    const alleyStops = [
      makePoi('p1', '老巷店1', 114.151, 22.285, { vehicle_access: 'pedestrian_only' }),
      makePoi('p2', '老巷店2', 114.152, 22.284, { vehicle_access: 'pedestrian_only' }),
      makePoi('p3', '老巷店3', 114.153, 22.283, { vehicle_access: 'pedestrian_only' }),
    ];
    const shortMetrics: RouteMetrics = {
      distanceMeters: 1800,
      durationSeconds: 1500,
      path: [],
      segments: [
        {
          fromId: 'p1',
          toId: 'p2',
          fromName: '老巷店1',
          toName: '老巷店2',
          distanceMeters: 900,
          durationSeconds: 750,
          isFallback: false,
        },
        {
          fromId: 'p2',
          toId: 'p3',
          fromName: '老巷店2',
          toName: '老巷店3',
          distanceMeters: 900,
          durationSeconds: 750,
          isFallback: false,
        },
      ],
      resolvedStopCount: 3,
      requestedStopCount: 3,
    };

    const drivingEval = evaluateRoute('driving', alleyStops, shortMetrics);
    expect(drivingEval).not.toBeNull();
    expect(drivingEval?.level).toBe('bad');
    expect(drivingEval?.recommendedMode).toBe('walking');
    expect(drivingEval?.restrictedPois).toEqual(['老巷店1', '老巷店2', '老巷店3']);

    const walkingEval = evaluateRoute('walking', alleyStops, shortMetrics);
    expect(walkingEval?.level).toBe('good');
    expect(walkingEval?.score).toBe(100);
  });

  it('recommends hybrid mode for long multi-area routes containing pedestrian stops', () => {
    const stops = [
      makePoi('p1', '老巷美食', 120.15, 30.25, { vehicle_access: 'pedestrian_only' }),
      makePoi('p2', '跨区景点', 120.22, 30.29, { vehicle_access: 'direct' }),
    ];
    const longMetrics: RouteMetrics = {
      distanceMeters: 12000,
      durationSeconds: 2400,
      path: [],
      segments: [
        {
          fromId: 'p1',
          toId: 'p2',
          fromName: '老巷美食',
          toName: '跨区景点',
          distanceMeters: 6000,
          durationSeconds: 1200,
          isFallback: false,
        },
      ],
      resolvedStopCount: 2,
      requestedStopCount: 2,
    };

    const walkingLong = evaluateRoute('walking', stops, longMetrics);
    expect(walkingLong?.level).toBe('bad');
    expect(walkingLong?.recommendedMode).toBe('hybrid');

    const hybridEval = evaluateRoute('hybrid', stops, longMetrics);
    expect(hybridEval?.level).toBe('good');
  });
});

describe('scheduleValidator', () => {
  it('parses split windows, overnight windows, and 24-hour text', () => {
    expect(parseOpenWindows('08:30-14:00, 17:00-21:30')).toEqual([
      [510, 840],
      [1020, 1290],
    ]);
    expect(parseOpenWindows('18:00-02:00')).toEqual([[1080, 1560]]);
    expect(parseOpenWindows('24小时营业')).toEqual([[0, 1440]]);
    expect(parseStepSlot('09:30-10:45')).toEqual([570, 645]);
    expect(parseStepSlot('18:30')).toEqual([1110, 1170]);
  });

  it('flags business hour conflicts and auto-assigns missing slots per day', () => {
    expect(checkStepTimeConflict('08:30-14:00', '10:00-11:15')).toBe('');
    expect(checkStepTimeConflict('18:00-02:00', '23:30-00:45')).toBe('');
    expect(checkStepTimeConflict('08:30-14:00', '18:00-19:15')).toContain('超出营业时间');

    const validated = validateRouteSchedule(
      [
        { step: 1, day: 1, title: '早茶', detail: '', poi_id: 'p1' },
        { step: 2, day: 1, title: '夜宵', detail: '', poi_id: 'p2' },
        { step: 3, day: 2, title: '第二天早茶', detail: '', poi_id: 'p1' },
      ],
      [
        makePoi('p1', '早茶铺', 120.1, 30.2, { business_hours: '06:30-13:30' }),
        makePoi('p2', '烧烤夜宵', 120.2, 30.2, { business_hours: '18:00-02:00' }),
      ],
    );

    expect(validated[0].time_slot).toBe('09:30-10:45');
    expect(validated[0].time_warning).toBe('');
    expect(validated[1].time_slot).toBe('11:00-12:15');
    expect(validated[1].time_warning).toContain('超出营业时间');
    expect(validated[2].day).toBe(2);
    expect(validated[2].time_slot).toBe('09:30-10:45');
    expect(validated[2].time_warning).toBe('');
  });
});

describe('navigation builders', () => {
  it('generates valid AMap web URLs, native schemes, and escaped GPX/KML XML', () => {
    const stops = [
      makePoi('p1', '起点 & 茶室', 120.16, 30.25),
      makePoi('p2', '终点 <美食>', 120.17, 30.26),
    ];

    expect(buildSegmentNavUrl(stops[1], 'hybrid', stops[0])).toContain('mode=bus');
    expect(buildFullRouteWebUrl(stops, 'walking')).toContain('mode=walk');
    expect(buildAmapAppScheme(stops, 'walking', 'android')).toMatch(
      /^amapuri:\/\/route\/plan\//,
    );
    expect(buildAmapAppScheme(stops, 'walking', 'ios')).toMatch(/^iosamap:\/\/path/);

    const gpx = buildGpxXml('测试 & 路线', stops, [
      [120.16, 30.25],
      [120.17, 30.26],
    ]);
    const kml = buildKmlXml('测试 & 路线', stops, [
      [120.16, 30.25],
      [120.17, 30.26],
    ]);

    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('&amp;');
    expect(gpx).toContain('&lt;美食&gt;');
    expect(kml).toContain('<kml');
    expect(kml).toContain('<Placemark>');
  });
});

describe('routeCompute caching & hybrid leg splitting', () => {
  beforeEach(() => {
    clearRouteCache();
  });

  it('caches computed routes and splits hybrid legs into walking + transit', async () => {
    expect(getRouteCacheSize()).toBe(0);
    let sdkCalls = 0;
    const modesCalled: string[] = [];

    class MockPlanner {
      kind: string;
      constructor(kind: string) {
        this.kind = kind;
      }
      search(
        from: [number, number],
        to: [number, number],
        cb: (status: string, result: unknown) => void,
      ) {
        sdkCalls += 1;
        modesCalled.push(this.kind);
        if (this.kind === 'transit') {
          cb('complete', {
            plans: [
              {
                distance: 4500,
                time: 900,
                segments: [
                  {
                    transit: {
                      path: [
                        { lng: from[0], lat: from[1] },
                        { lng: to[0], lat: to[1] },
                      ],
                    },
                  },
                ],
              },
            ],
          });
        } else {
          cb('complete', {
            routes: [
              {
                distance: 500,
                time: 400,
                steps: [
                  {
                    path: [
                      { lng: from[0], lat: from[1] },
                      { lng: to[0], lat: to[1] },
                    ],
                  },
                ],
              },
            ],
          });
        }
      }
    }

    const mockAMap = {
      Walking: class extends MockPlanner {
        constructor() {
          super('walking');
        }
      },
      Transfer: class extends MockPlanner {
        constructor() {
          super('transit');
        }
      },
      Driving: class extends MockPlanner {
        constructor() {
          super('driving');
        }
      },
      Riding: class extends MockPlanner {
        constructor() {
          super('riding');
        }
      },
    };

    const p1 = makePoi('p1', '近点A', 120.16, 30.25);
    const p2 = makePoi('p2', '近点B', 120.163, 30.251);
    const p3 = makePoi('p3', '远点C', 120.22, 30.28);

    expect(chooseHybridLegMode(p1, p2, 310)).toBe('walking');
    expect(
      chooseHybridLegMode(
        makePoi('p4', '步行街', 120.16, 30.25, { vehicle_access: 'pedestrian_only' }),
        p2,
        1600,
      ),
    ).toBe('walking');
    expect(chooseHybridLegMode(p2, p3, 6400)).toBe('transit');

    const first = await computeRoute(mockAMap, 'hybrid', [p1, p2, p3], '杭州', [
      'p1',
      'p2',
      'p3',
    ]);
    expect(sdkCalls).toBe(2);
    expect(modesCalled).toEqual(['walking', 'transit']);
    expect(first.segments[0].legMode).toBe('walking');
    expect(first.segments[1].legMode).toBe('transit');
    expect(getRouteCacheSize()).toBe(1);

    const second = await computeRoute(mockAMap, 'hybrid', [p1, p2, p3], '杭州', [
      'p1',
      'p2',
      'p3',
    ]);
    expect(sdkCalls).toBe(2);
    expect(second.distanceMeters).toBe(first.distanceMeters);
  });

  it('falls back gracefully to straight-line estimates when SDK fails', async () => {
    const failingAMap = {
      Walking: class {
        search(_f: [number, number], _t: [number, number], cb: (s: string, r: unknown) => void) {
          cb('error', { info: 'UNKNOWN_ERROR' });
        }
      },
    };
    const p1 = makePoi('p1', '点1', 120.16, 30.25);
    const p2 = makePoi('p2', '点2', 120.17, 30.26);

    const res = await computeRoute(failingAMap, 'walking', [p1, p2], '杭州', ['p1', 'p2']);
    expect(res.segments).toHaveLength(1);
    expect(res.segments[0].isFallback).toBe(true);
    expect(res.distanceMeters).toBeGreaterThan(0);
    expect(res.path).toHaveLength(2);
  });
});
