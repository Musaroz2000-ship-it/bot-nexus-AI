export class ModuleRegistry {
    modules = new Map();
    register(module) {
        this.modules.set(module.name, module);
    }
    get(name) {
        return this.modules.get(name);
    }
    require(name) {
        const module = this.modules.get(name);
        if (!module) {
            throw new Error(`Module "${name}" is not registered`);
        }
        return module;
    }
    list() {
        return [...this.modules.values()];
    }
    has(name) {
        return this.modules.has(name);
    }
}
//# sourceMappingURL=module-registry.js.map