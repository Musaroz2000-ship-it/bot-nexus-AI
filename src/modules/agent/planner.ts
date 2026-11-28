import type { ChatMessage } from '../../ai/openrouter-client.js';
import { sanitizeUntrusted } from '../../security/prompt-injection.js';

export interface PlanStep {
  id: number;
  name: string;
  tool: string;
  input: string;
}

export interface AgentPlan {
  goal: string;
  steps: PlanStep[];
}

export const AVAILABLE_TOOLS = [
  { id: 'web_search', description: 'Search the web (DuckDuckGo) and return results' },
  { id: 'fetch_page', description: 'Fetch a URL and return readable page text' },
  { id: 'memory_save', description: 'Save a note/preference into long-term memory' },
  { id: 'memory_search', description: 'Semantic search in long-term memory' },
  { id: 'dev_loc', description: "Count lines of code in the user's default project" },
  { id: 'cyber_dns', description: 'Passive DNS analysis of a domain' },
  { id: 'github_repo', description: 'Fetch GitHub repository metadata (owner/repo format)' },
  { id: 'report', description: 'Produce the final report; no more tools needed' },
] as const;

const PLANNER_SYSTEM = `You are NEXUS AGENT planner. Given a goal, produce a short ordered plan.
Available tools:
${AVAILABLE_TOOLS.map((tool) => `- ${tool.id}: ${tool.description}`).join('\n')}

Rules:
- 1 to 6 steps; last step must be "report".
- Each step input is one line of plain text (a query, URL, note content, or "owner/repo").
- Use only the listed tools.
- If the goal cannot be fulfilled with these tools, use only "report" and explain why.
Return STRICT JSON: {"goal": "...", "steps": [{"id": 1, "name": "...", "tool": "...", "input": "..."}]}`;

export async function buildPlan(
  chat: (messages: ChatMessage[]) => Promise<string>,
  goal: string,
  context?: string,
): Promise<AgentPlan> {
  const messages: ChatMessage[] = [
    { role: 'system', content: PLANNER_SYSTEM },
    {
      role: 'user',
      content: `Goal: ${sanitizeUntrusted(goal)}${context ? `\n\nContext:\n${sanitizeUntrusted(context.slice(0, 2000))}` : ''}`,
    },
  ];

  const raw = await chat(messages);
  const parsed = extractPlan(raw, goal);
  return parsed;
}

export function extractPlan(raw: string, fallbackGoal: string): AgentPlan {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start !== -1 && end !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1)) as {
        goal?: unknown;
        steps?: Array<{ id?: unknown; name?: unknown; tool?: unknown; input?: unknown }>;
      };
      const steps = (parsed.steps ?? [])
        .map((step, index) => ({
          id: typeof step.id === 'number' ? step.id : index + 1,
          name: typeof step.name === 'string' ? step.name : `step-${index + 1}`,
          tool: typeof step.tool === 'string' ? step.tool : 'report',
          input: typeof step.input === 'string' ? step.input : '',
        }))
        .filter((step) => isValidTool(step.tool))
        .slice(0, 6);

      if (steps.length > 0) {
        if (steps[steps.length - 1]!.tool !== 'report') {
          steps.push({ id: steps.length + 1, name: 'report', tool: 'report', input: '' });
        }
        return {
          goal: typeof parsed.goal === 'string' ? parsed.goal : fallbackGoal,
          steps,
        };
      }
    } catch {
      /* fall through to default plan */
    }
  }
  return {
    goal: fallbackGoal,
    steps: [{ id: 1, name: 'report', tool: 'report', input: fallbackGoal }],
  };
}

export function isValidTool(tool: string): boolean {
  return (AVAILABLE_TOOLS as ReadonlyArray<{ id: string }>).some((t) => t.id === tool);
}
