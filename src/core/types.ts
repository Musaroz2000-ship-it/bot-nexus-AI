export type NexusModuleName = 'cyber' | 'agent' | 'dev' | 'memory' | 'chat';

export interface NexusUser {
  id: bigint;
  telegramId: string;
  username?: string | null;
}

export interface NexusTaskPayload {
  [key: string]: unknown;
}

export interface TaskExecutionContext {
  taskId: bigint;
  userId: bigint;
  module: NexusModuleName;
  title: string;
  payload: NexusTaskPayload;
  confirmed: boolean;
  reportProgress: (percent: number, note?: string) => Promise<void>;
}

export interface TaskResult {
  summary: string;
  data?: Record<string, unknown>;
  artifacts?: Array<{ kind: 'file' | 'text'; name: string; content: string }>;
}

export interface ModuleCapabilities {
  name: NexusModuleName;
  description: string;
  dangerousOperations: string[];
}

export interface NexusModule {
  readonly name: NexusModuleName;
  readonly description: string;
  readonly dangerousOperations: string[];
  handleTask(ctx: TaskExecutionContext): Promise<TaskResult>;
}

export function isNexusModuleName(value: string): value is NexusModuleName {
  return (
    value === 'cyber' ||
    value === 'agent' ||
    value === 'dev' ||
    value === 'memory' ||
    value === 'chat'
  );
}
