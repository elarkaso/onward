// TS17: hodnoty, které global-setup.js předává testům přes `inject()`.
import 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUrl: string;
    mongoContainerId: string;
  }
}
