export type Cleanup = () => void;
export type PersistOptions = {
  /** Optional label for this instance in the Storage panel. */
  name?: string;
  /** Supply known keys or a fresh list when the adapter cannot enumerate. */
  keys?:
    readonly string[] | (() => Iterable<string> | Promise<Iterable<string>>);
  /** Optional reader for a custom storage API. May return a promise. */
  read?: (key: string) => unknown;
};
export type StorageOptions = {
  name?: string;
  /** secure chooses Keychain on iOS and Keystore on Android. */
  area?: "storage" | "keychain" | "keystore" | "secure";
  methods?: string[];
  /** A secure app adapter with getAllKeys and getItem may show an individual entry on demand. */
  browse?: boolean;
  /** Override live enumeration with an app-owned snapshot reader. */
  previewEntries?: () =>
    Record<string, unknown> | Promise<Record<string, unknown>>;
  /** Record ordinary storage values in history, including keys such as token. */
  values?: boolean;
  /** Include secure key names in the recorded history. */
  showNames?: boolean;
};
export type SnapshotOptions = Pick<StorageOptions, "name" | "showNames">;
export type Options = {
  /** Initial recording preset. Defaults to light. */
  mode?: "light" | "inspect" | "profile";
  /** Disable desktop control over recording for this app. */
  desktop?: boolean;
  /** Stable non-secret application label for saved settings. */
  appId?: string;
  /** Skip non-HTTP(S) fetch and XHR traffic. Defaults to true. */
  httpOnly?: boolean;
  /** Block action history and Redux/Zustand comparisons with false. Live snapshots are independent. */
  stateHistory?: boolean;
  storageHistory?: boolean;
  liveState?: boolean;
  liveStorage?: boolean;
  /** Allow live inspection of observed secure entries. False cannot be overridden. */
  dangerAccess?: boolean;
  /** Live leaves as paths or fields grouped by prefix. Empty denies all. * matches a segment and # a numeric index. */
  statePaths?: readonly string[] | Readonly<Record<string, readonly string[]>>;
  /** Allow Redux middleware to list root slice names omitted by statePaths. Values stay restricted. */
  reduxSliceNames?: boolean;
  /** Additional app-owned predicate evaluated before visiting a property. */
  allowStatePath?: (path: readonly string[]) => boolean;
  profileComponent?: (name: string) => boolean;
  build?: string;
  device?: string;
  /** Optional per-install alias to distinguish simulators sharing a name. Use an opaque local ID. */
  deviceId?:
    | string
    | {
        /** A dedicated non-secret key. A missing alias is generated once. */
        key: string;
        store: {
          getString(key: string): string | undefined | null;
          set(key: string, value: string): unknown;
        };
      };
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
  /** Record state change values in Timeline. Does not affect the live tree. */
  stateValues?: boolean;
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
  /** Inspect ordinary MMKV, Redux Persist, Zustand persist or key/value storage without wrapping operations. */
  persist(store: object, options?: PersistOptions): Cleanup;
  storage(store: object, options?: StorageOptions): Cleanup;
  /** Register a read-only projection without wrapping or enumerating the store. */
  inspectStorage(
    name: string,
    read: NonNullable<StorageOptions["previewEntries"]>,
  ): Cleanup;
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
  }): <Action, Result>(
    next: (action: Action) => Result,
  ) => (action: Action) => Result;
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
