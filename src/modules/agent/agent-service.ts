import type { PrismaClient } from '@prisma/client';
import type { NexusCore } from '../../core/nexus-core.js';
import type { ChatMessage } from '../../ai/openrouter-client.js';
import { buildPlan, type AgentPlan, type PlanStep } from './planner.js';
import { runTool } from './tools.js';
import { MemoryService } from '../memory/memory-service.js';
import { GitHubClient } from '../../integrations/github/github-client.js';
import { analyzePromptInjection } from '../../security/prompt-injection.js';
import { ValidationError } from '../../utils/errors.js';
import { childLogger } from '../../utils/logger.js';

const log = childLogger('agent');

export interface AgentStepResult {
  step: PlanStep;
  ok: boolean;
  output: string;
  attempts: number;
}

export interface AgentExecutionResult {
  runId: bigint;
  plan: AgentPlan;
  steps: AgentStepResult[];
  report: string;
  status: 'completed' | 'failed' | 'paused_confirmation';
}

export class AgentService {
  private readonly prisma: PrismaClient;
  private readonly core: NexusCore;

  constructor(core: NexusCore) {
    this.core = core;
    this.prisma = core.prisma;
  }

  public async startRun(userId: bigint, goal: string, maxIter = 8): Promise<AgentExecutionResult> {
    const injection = analyzePromptInjection(goal);
    if (injection.risky) {
      throw new ValidationError(
        'Goal rejected by prompt-injection filter',
        'Цель отклонена фильтром безопасности.',
      );
    }

    const run = await this.prisma.agentRun.create({
      data: {
        userId,
        goal,
        state: 'planning',
        status: 'active',
        maxIter,
      },
    });

    const plan = await this.buildPlanForUser(userId, goal);
    await this.prisma.agentRun.update({
      where: { id: run.id },
      data: { plan: plan as unknown as object, state: 'executing' },
    });

    return this.executeRun(run.id, userId, plan);
  }

  public async resumeRun(runId: bigint): Promise<AgentExecutionResult | null> {
    const run = await this.prisma.agentRun.findUnique({ where: { id: runId } });
    if (!run || run.status !== 'active') return null;
    const plan = (run.plan as unknown as AgentPlan | null) ?? { goal: run.goal, steps: [] };
    return this.executeRun(run.id, run.userId, plan);
  }

  public async executeRun(
    runId: bigint,
    userId: bigint,
    plan: AgentPlan,
  ): Promise<AgentExecutionResult> {
    const memory = new MemoryService(
      this.prisma,
      this.core.ai,
      this.core.env.OPENROUTER_EMBEDDING_MODEL,
    );
    const github = new GitHubClient(this.core.env.GITHUB_TOKEN);
    const toolCtx = { userId, memory, github };

    const steps: AgentStepResult[] = [];
    const transcript: string[] = [];
    let paused = false;

    const existing = await this.prisma.agentRun.findUniqueOrThrow({ where: { id: runId } });
    const previousTranscript = (existing.transcript as unknown as string[]) ?? [];

    let iterations = existing.iterations;

    for (const step of plan.steps) {
      if (iterations >= existing.maxIter) {
        paused = false;
        break;
      }

      let attempts = 0;
      let output = '';
      let ok = false;

      while (attempts < 2 && !ok) {
        attempts += 1;
        try {
          const result = await runTool(step.tool, toolCtx, step.input);
          ok = result.ok;
          output = result.content;
        } catch (error) {
          output = `Tool error: ${error instanceof Error ? error.message : String(error)}`;
          if (attempts >= 2) {
            log.warn({ err: error, tool: step.tool }, 'agent tool failed twice');
          }
        }
      }

      iterations += 1;
      steps.push({ step, ok, output, attempts });
      transcript.push(
        `[step ${step.id}] ${step.name} (${step.tool}) → ${ok ? 'ok' : 'fail'}: ${output.slice(0, 1000)}`,
      );

      await this.prisma.agentRun.update({
        where: { id: runId },
        data: {
          transcript: [...previousTranscript, ...transcript] as unknown as object,
          iterations,
        },
      });
    }

    if (paused) {
      await this.prisma.agentRun.update({
        where: { id: runId },
        data: { state: 'awaiting_confirmation', status: 'active' },
      });
      return {
        runId,
        plan,
        steps,
        report: 'Остановлено: требуется подтверждение опасного действия.',
        status: 'paused_confirmation',
      };
    }

    const report = await this.generateReport(userId, plan, steps);
    await this.prisma.agentRun.update({
      where: { id: runId },
      data: {
        state: 'done',
        status: 'completed',
        report: report.slice(0, 8000),
        transcript: [...previousTranscript, ...transcript] as unknown as object,
        iterations,
      },
    });

    return { runId, plan, steps, report, status: 'completed' };
  }

  public async listActiveRuns(userId: bigint) {
    return this.prisma.agentRun.findMany({
      where: { userId, status: 'active' },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
  }

  private async buildPlanForUser(userId: bigint, goal: string): Promise<AgentPlan> {
    const chat = async (messages: ChatMessage[]) => {
      const settings = await this.prisma.userSettings.findUnique({ where: { userId } });
      const model = settings?.agentModel ?? this.core.env.OPENROUTER_AGENT_MODEL;
      const response = await this.core.ai.chat({
        model,
        messages,
        userId,
        module: 'agent',
        maxTokens: 1500,
      });
      return response.content;
    };
    return buildPlan(chat, goal);
  }

  private async generateReport(
    userId: bigint,
    plan: AgentPlan,
    steps: AgentStepResult[],
  ): Promise<string> {
    const settings = await this.prisma.userSettings.findUnique({ where: { userId } });
    const model = settings?.agentModel ?? this.core.env.OPENROUTER_AGENT_MODEL;

    const transcriptText = steps
      .map(
        (s) =>
          `step ${s.step.id} (${s.step.tool}): ${s.ok ? 'OK' : 'FAIL'} — ${s.output.slice(0, 1500)}`,
      )
      .join('\n');

    if (!this.core.ai.configured) {
      return [
        `Цель: ${plan.goal}`,
        '',
        ...steps.map(
          (s) =>
            `• ${s.step.name} [${s.step.tool}] — ${s.ok ? 'успех' : 'ошибка'}\n  ${s.output.slice(0, 500)}`,
        ),
      ].join('\n');
    }

    const response = await this.core.ai.chat({
      model,
      userId,
      module: 'agent',
      maxTokens: 2048,
      messages: [
        {
          role: 'system',
          content:
            "You are NEXUS AGENT. Summarize the executed plan into a concise actionable report in the user's language. Include what was done, findings, and next steps.",
        },
        {
          role: 'user',
          content: `Goal: ${plan.goal}\n\nExecution transcript:\n${transcriptText}`,
        },
      ],
    });
    return response.content;
  }
}
