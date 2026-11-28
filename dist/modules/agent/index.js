import { ValidationError } from '../../utils/errors.js';
import { AgentService } from './agent-service.js';
export class AgentModule {
    core;
    name = 'agent';
    description = 'Autonomous agent: planning, tool use, retries, progress persistence, resumable runs, reports';
    dangerousOperations = ['external irreversible actions'];
    service = null;
    constructor(core) {
        this.core = core;
    }
    getService() {
        if (!this.service)
            this.service = new AgentService(this.core);
        return this.service;
    }
    async handleTask(ctx) {
        const payload = ctx.payload;
        const service = this.getService();
        switch (payload.action) {
            case 'run': {
                if (!payload.goal)
                    throw new ValidationError('goal is required');
                await ctx.reportProgress(15, 'agent: planning');
                const maxIter = Math.max(1, Math.min(12, payload.maxIter ?? 8));
                const result = await service.startRun(ctx.userId, payload.goal, maxIter);
                await ctx.reportProgress(90, 'agent: report ready');
                return {
                    summary: result.report,
                    data: {
                        runId: result.runId.toString(),
                        status: result.status,
                        steps: result.steps.length,
                    },
                };
            }
            case 'resume': {
                if (!payload.runId)
                    throw new ValidationError('runId is required');
                const result = await service.resumeRun(BigInt(payload.runId));
                if (!result)
                    return { summary: 'Активных задач для возобновления не найдено.' };
                return { summary: result.report };
            }
            case 'list': {
                const runs = await service.listActiveRuns(ctx.userId);
                return {
                    summary: runs.length === 0
                        ? 'Активных задач агента нет.'
                        : runs.map((r) => `• #${r.id} — ${r.goal.slice(0, 80)} (${r.state})`).join('\n'),
                };
            }
            default:
                throw new ValidationError(`Unknown agent action: ${String(payload.action)}`);
        }
    }
}
//# sourceMappingURL=index.js.map