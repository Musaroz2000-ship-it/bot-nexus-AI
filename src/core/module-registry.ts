import type { NexusModule, NexusModuleName } from './types.js';

export class ModuleRegistry {
  private readonly modules = new Map<NexusModuleName, NexusModule>();

  public register(module: NexusModule): void {
    this.modules.set(module.name, module);
  }

  public get(name: NexusModuleName): NexusModule | undefined {
    return this.modules.get(name);
  }

  public require(name: NexusModuleName): NexusModule {
    const module = this.modules.get(name);
    if (!module) {
      throw new Error(`Module "${name}" is not registered`);
    }
    return module;
  }

  public list(): NexusModule[] {
    return [...this.modules.values()];
  }

  public has(name: NexusModuleName): boolean {
    return this.modules.has(name);
  }
}
