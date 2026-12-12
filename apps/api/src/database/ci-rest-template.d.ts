import 'vitest';

declare module 'vitest' {
  interface ProvidedContext {
    readonly ciRestTemplate?: string;
  }
}
