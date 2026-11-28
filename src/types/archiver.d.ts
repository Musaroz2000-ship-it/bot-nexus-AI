declare module "archiver" {
  import { Transform } from "node:stream";

  export interface ArchiverOptions {
    zlib?: { level?: number };
    gzip?: Record<string, unknown>;
  }

  export interface EntryData {
    name: string;
    mode?: number;
    date?: Date;
  }

  export class Archiver extends Transform {
    constructor(options?: ArchiverOptions);
    pipe<T extends NodeJS.WritableStream>(destination: T, options?: { end?: boolean }): T;
    directory(dirpath: string, destpath?: string | false, data?: Partial<EntryData>): this;
    file(filepath: string, data?: Partial<EntryData>): this;
    append(source: string | Buffer | NodeJS.ReadableStream, data?: Partial<EntryData>): this;
    finalize(): Promise<void>;
    pointer(): number;
    abort(): Promise<boolean>;
    on(event: "error", listener: (error: Error) => void): this;
    on(event: "warning", listener: (error: Error & { code?: string }) => void): this;
    on(event: "entry", listener: (entry: { name: string }) => void): this;
    on(event: "progress", listener: (progress: Record<string, unknown>) => void): this;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }

  export class ZipArchive extends Archiver {
    constructor(options?: ArchiverOptions);
  }

  export class TarArchive extends Archiver {
    constructor(options?: ArchiverOptions);
  }
}
