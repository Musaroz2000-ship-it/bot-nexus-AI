export interface NexusSessionData {
  flow:
    | null
    | 'chat'
    | 'agent'
    | 'cyber'
    | 'dev_generate'
    | 'dev_project'
    | 'memory_save'
    | 'memory_search'
    | 'settings_key';
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  data: Record<string, string>;
}

export interface NexusSession {
  readonly data: NexusSessionData;
}

export function emptySession(): NexusSessionData {
  return { flow: null, history: [], data: {} };
}
