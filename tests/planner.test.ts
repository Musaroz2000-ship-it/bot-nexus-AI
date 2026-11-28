import { describe, expect, it } from 'vitest';
import { extractPlan, isValidTool } from '../src/modules/agent/planner.js';

describe('agent planner', () => {
  it('extracts a valid plan from JSON output', () => {
    const raw = JSON.stringify({
      goal: 'Find info about example.com',
      steps: [
        { id: 1, name: 'search', tool: 'web_search', input: 'example.com security' },
        { id: 2, name: 'report', tool: 'report', input: '' },
      ],
    });
    const plan = extractPlan(raw, 'fallback');
    expect(plan.goal).toBe('Find info about example.com');
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[0]!.tool).toBe('web_search');
  });

  it('appends a report step when missing', () => {
    const raw = JSON.stringify({
      steps: [{ id: 1, name: 's', tool: 'memory_search', input: 'q' }],
    });
    const plan = extractPlan(raw, 'g');
    expect(plan.steps[plan.steps.length - 1]!.tool).toBe('report');
  });

  it('falls back to a single report step on garbage output', () => {
    const plan = extractPlan('I cannot plan this', 'original goal');
    expect(plan.goal).toBe('original goal');
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0]!.tool).toBe('report');
  });

  it('filters unknown tools', () => {
    const raw = JSON.stringify({
      steps: [
        { id: 1, tool: 'web_search', input: 'q', name: 'a' },
        { id: 2, tool: 'delete_everything', input: '', name: 'b' },
        { id: 3, tool: 'report', input: '', name: 'c' },
      ],
    });
    const plan = extractPlan(raw, 'g');
    expect(plan.steps.map((s) => s.tool)).toEqual(['web_search', 'report']);
  });

  it('validates tool ids', () => {
    expect(isValidTool('web_search')).toBe(true);
    expect(isValidTool('rm -rf')).toBe(false);
  });
});
