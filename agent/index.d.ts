export type Cleanup = () => void;
export type StorageOptions = {
  name?: string;
  area?: "storage" | "keychain" | "keystore";
  methods?: string[];
  values?: boolean;
  showNames?: boolean;
  /** Explicit non-secret development entries for this library, only on desktop reveal. */
  previewEntries?: () =>
    Record<string, unknown> | Promise<Record<string, unknown>>;
};
export type SnapshotOptions = Pick<StorageOptions, "name" | "showNames">;
export type Options = {
  mode?: "light" | "inspect" | "profile";
  profileComponent?: (name: string) => boolean;
  build?: string;
  device?: string;
  /** Optional per-install alias to distinguish simulators sharing a name. Use an opaque local ID. */
  deviceId?: string;
  endpoint?: string;
  /** Maximum wait for a normal batch in milliseconds. Defaults to 75, minimum 40. */
  interval?: number;
  samples?: boolean;
  thread?: boolean;
  memory?: boolean;
  network?: boolean;
  sockets?: boolean;
  allowMocks?: boolean;
  mock?: {
    method: string;
    url: string;
    status: number;
    delay?: number;
    body?: unknown;
  };
  bodies?: boolean;
  stateValues?: boolean;
  /** Allow ephemeral live state in the desktop app. Explicit stateValues: false also disables it unless overridden. */
  liveState?: boolean;
  /** The store label is the first segment. Return false to redact a branch. */
  allowStatePath?: (path: readonly string[]) => boolean;
  /** Dev-only, loopback-only opt-in for per-library previewEntries callbacks. */
  dangerAccess?: boolean;
  renders?: boolean;
  errors?: boolean;
  include?: (component: string) => boolean;
  ignoreURL?: (url: string) => boolean;
  filter?: (
    event: Readonly<{ type: string; [key: string]: unknown }>,
  ) => boolean;
};

type TransitionEvent = { data: { closing: boolean } };
type Subscription = { subscribe(listener: (event: any) => void): Cleanup };
export type PluginV1 = {
  id: string;
  api: 1;
  setup(tools: {
    metric(name: string, value: number, unit?: string): void;
    state(name: string, changes: unknown): void;
    error(error: unknown): void;
  }): Cleanup | void;
};
export type Agent = {
  install(plugin: PluginV1): Cleanup;
  readonly session: Readonly<{
    id: string;
    build: string;
    device: string;
    source: "rn";
  }>;
  use(plugin: (api: Agent) => Cleanup | void): Cleanup;
  /** Report a measured UI-thread callback rate separately from JS frames. */
  uiFps(value: number): void;
  metric(plugin: string, name: string, value: number, unit?: string): void;
  storage(store: object, options?: StorageOptions): Cleanup;
  observeStorage<T extends object>(store: T, options: StorageOptions): T;
  scope(
    name: string,
  ): Pick<
    Agent,
    | "redux"
    | "mobx"
    | "zustand"
    | "form"
    | "query"
    | "jotai"
    | "xstate"
    | "apollo"
  >;
  keychain(provider: object, options?: SnapshotOptions): Promise<number | null>;
  keystore(provider: object, options?: SnapshotOptions): Promise<number | null>;
  xstate(actor: {
    subscribe(fn: (snapshot: any) => void): { unsubscribe(): void };
  }): Cleanup;
  form(form: { subscribe(options: any): Cleanup }): Cleanup;
  apollo(
    client: { cache: { watch(options: any): Cleanup } },
    query: unknown,
    variables?: object,
  ): Cleanup;
  inspectState(name: string, read: () => unknown): Cleanup;
  state(plugin: string, name: string, changes: unknown): void;
  checkpoint(name: string): void;
  track(name: string): Cleanup;
  mark(name: string): void;
  screen(name: string, ms: number): void;
  startScreen(name: string): Cleanup;
  screenListeners(input: { route: { name: string; key: string } }): {
    transitionStart(event: TransitionEvent): void;
    transitionEnd(event: TransitionEvent): void;
    beforeRemove(): void;
  };
  captureError(error: unknown, source?: string): void;
  redux(store: {
    getState(): unknown;
  }): (next: (action: unknown) => unknown) => (action: unknown) => unknown;
  zustand<T>(
    store: { subscribe(listener: (state: T, previous: T) => void): Cleanup },
    name?: string,
  ): Cleanup;
  mobx(
    spy: (listener: (event: any) => void) => Cleanup,
    read?: () => unknown,
  ): Cleanup;
  query(client: {
    getQueryCache(): Subscription;
    getMutationCache?(): Subscription;
  }): Cleanup;
  jotai<A>(
    store: {
      get(atom: A): unknown;
      sub(atom: A, listener: () => void): Cleanup;
    },
    atom: A,
    name?: string,
  ): Cleanup;
  flush(): Promise<void>;
  stop(): Promise<void>;
};
export function start(options?: Options): Agent;
